import { DatabaseSync } from "node:sqlite";
import { AppError } from "../errors.js";
import {
  normalizeAllergens,
  normalizeCity,
  normalizeDiet,
  type Allergen,
  type Diet,
} from "../utils/normalizers.js";
import {
  calculateDeliveryEtaMinutes,
  getCityCentroid,
  type Coordinates,
} from "../utils/geo.js";
import { checkDishSafety, type DietaryCheckResult } from "./dietaryGuard.js";
import type { UserProfile } from "./authService.js";

export interface RestaurantDto {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  min_price: number;
  max_price: number;
  min_prep_minutes: number;
  distance_km: number;
  travel_minutes: number;
  estimated_eta_mins: number;
}

export interface DishDto {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: Allergen[];
  price: number;
  prep_minutes: number;
  rating: number;
  estimated_eta_mins?: number;
  dietary_check?: DietaryCheckResult;
}

export interface RestaurantSearchFilters {
  city?: string;
  cuisine?: string;
  vegType?: string;
  diet?: string;
  minRating?: number;
  maxPrice?: number;
  maxEta?: number;
  isOpen?: boolean;
  query?: string;
  lat?: number;
  lng?: number;
  limit?: number;
  offset?: number;
}

export interface MenuFilters {
  vegType?: string;
  jainFriendly?: boolean;
  maxPrice?: number;
  maxSpice?: number;
  minSpice?: number;
  excludeAllergens?: string[];
  query?: string;
}

interface RestaurantAggRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
  min_price: number;
  max_price: number;
  min_prep_minutes: number;
}

interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: number;
  spice_level: number;
  price: number;
  prep_minutes: number;
  rating: number;
  allergens_csv: string | null;
}

export class CatalogService {
  constructor(private readonly db: DatabaseSync) {}

  private resolveReferenceCoords(
    restaurantCity: string,
    explicitCoords?: Coordinates | null,
    userProfile?: UserProfile | null
  ): Coordinates {
    if (explicitCoords) return explicitCoords;
    if (
      userProfile?.defaultAddress &&
      userProfile.defaultAddress.city === restaurantCity
    ) {
      return {
        lat: userProfile.defaultAddress.lat,
        lng: userProfile.defaultAddress.lng,
      };
    }
    return getCityCentroid(restaurantCity);
  }

  private mapDishRow(
    row: DishRow,
    travelMinutes?: number,
    userProfile?: UserProfile | null
  ): DishDto {
    const allergens = row.allergens_csv
      ? (row.allergens_csv.split(",").filter(Boolean).sort() as Allergen[])
      : [];

    const dto: DishDto = {
      id: row.id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      veg_type: row.veg_type,
      jain_friendly: row.jain_friendly === 1,
      spice_level: row.spice_level,
      allergens,
      price: row.price,
      prep_minutes: row.prep_minutes,
      rating: row.rating,
    };

    if (travelMinutes !== undefined) {
      dto.estimated_eta_mins = row.prep_minutes + travelMinutes;
    }

    if (userProfile) {
      dto.dietary_check = checkDishSafety(
        {
          id: dto.id,
          name: dto.name,
          vegType: dto.veg_type,
          jainFriendly: dto.jain_friendly,
          allergens: dto.allergens,
        },
        userProfile.diet,
        userProfile.allergens
      );
    }

    return dto;
  }

  searchRestaurants(
    filters: RestaurantSearchFilters = {},
    userProfile?: UserProfile | null
  ): { total: number; restaurants: RestaurantDto[] } {
    const where: string[] = [];
    const params: (string | number)[] = [];

    if (filters.city) {
      const normCity = normalizeCity(filters.city) ?? filters.city.trim();
      where.push("LOWER(r.city) = LOWER(?)");
      params.push(normCity);
    }

    if (filters.cuisine) {
      where.push("LOWER(r.cuisine) LIKE LOWER(?)");
      params.push(`%${filters.cuisine.trim()}%`);
    }

    if (filters.minRating !== undefined) {
      where.push("r.rating >= ?");
      params.push(filters.minRating);
    }

    if (filters.isOpen !== undefined) {
      where.push("r.is_open = ?");
      params.push(filters.isOpen ? 1 : 0);
    }

    if (filters.query && filters.query.trim()) {
      const q = `%${filters.query.trim()}%`;
      where.push(
        "(LOWER(r.name) LIKE LOWER(?) OR LOWER(r.cuisine) LIKE LOWER(?) OR LOWER(r.city) LIKE LOWER(?))"
      );
      params.push(q, q, q);
    }

    // Dish-level sub-filter (veg/nonveg/jain/eggetarian, maxPrice)
    const dishConditions: string[] = ["d2.restaurant_id = r.id"];
    if (filters.maxPrice !== undefined) {
      dishConditions.push("d2.price <= ?");
      params.push(filters.maxPrice);
    }

    const dietOrVeg = filters.diet ?? filters.vegType;
    if (dietOrVeg) {
      const normDiet = normalizeDiet(dietOrVeg);
      if (normDiet === "veg") {
        dishConditions.push("d2.veg_type = 'veg'");
      } else if (normDiet === "jain") {
        dishConditions.push("d2.veg_type = 'veg' AND d2.jain_friendly = 1");
      } else if (normDiet === "eggetarian") {
        dishConditions.push("d2.veg_type IN ('veg', 'egg')");
      } else if (normDiet === "nonveg") {
        dishConditions.push("d2.veg_type = 'nonveg'");
      }
    }

    if (dishConditions.length > 1) {
      where.push(`EXISTS (SELECT 1 FROM dishes d2 WHERE ${dishConditions.join(" AND ")})`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const sql = `
      SELECT
        r.id, r.name, r.city, r.cuisine, r.description, r.lat, r.lng,
        r.rating, r.open_hours, r.is_open, r.price_band,
        MIN(d.price) AS min_price,
        MAX(d.price) AS max_price,
        MIN(d.prep_minutes) AS min_prep_minutes
      FROM restaurants r
      JOIN dishes d ON d.restaurant_id = r.id
      ${whereSql}
      GROUP BY r.id
      ORDER BY r.rating DESC, r.id ASC
    `;

    const rows = this.db.prepare(sql).all(...params) as unknown as RestaurantAggRow[];
    const explicitCoords =
      filters.lat !== undefined && filters.lng !== undefined
        ? { lat: filters.lat, lng: filters.lng }
        : null;

    let mapped: RestaurantDto[] = rows.map((row) => {
      const refCoords = this.resolveReferenceCoords(row.city, explicitCoords, userProfile);
      const eta = calculateDeliveryEtaMinutes(
        row.min_prep_minutes,
        { lat: row.lat, lng: row.lng },
        refCoords
      );
      return {
        id: row.id,
        name: row.name,
        city: row.city,
        cuisine: row.cuisine,
        description: row.description,
        lat: row.lat,
        lng: row.lng,
        rating: row.rating,
        open_hours: row.open_hours,
        is_open: row.is_open === 1,
        price_band: row.price_band,
        min_price: row.min_price,
        max_price: row.max_price,
        min_prep_minutes: row.min_prep_minutes,
        distance_km: eta.distanceKm,
        travel_minutes: eta.travelMinutes,
        estimated_eta_mins: eta.totalEtaMinutes,
      };
    });

    if (filters.maxEta !== undefined) {
      mapped = mapped.filter((r) => r.estimated_eta_mins <= filters.maxEta!);
    }

    const total = mapped.length;
    const offset = Math.max(0, filters.offset ?? 0);
    const limit = Math.min(120, Math.max(1, filters.limit ?? 50));
    return {
      total,
      restaurants: mapped.slice(offset, offset + limit),
    };
  }

  getRestaurantById(
    restaurantId: string,
    userProfile?: UserProfile | null,
    explicitCoords?: Coordinates | null
  ): RestaurantDto {
    const row = this.db
      .prepare(
        `SELECT
          r.id, r.name, r.city, r.cuisine, r.description, r.lat, r.lng,
          r.rating, r.open_hours, r.is_open, r.price_band,
          MIN(d.price) AS min_price,
          MAX(d.price) AS max_price,
          MIN(d.prep_minutes) AS min_prep_minutes
        FROM restaurants r
        JOIN dishes d ON d.restaurant_id = r.id
        WHERE r.id = ?
        GROUP BY r.id`
      )
      .get(restaurantId.trim()) as unknown as RestaurantAggRow | undefined;

    if (!row) {
      throw new AppError(404, "RESTAURANT_NOT_FOUND", `Restaurant '${restaurantId}' not found`);
    }

    const refCoords = this.resolveReferenceCoords(row.city, explicitCoords, userProfile);
    const eta = calculateDeliveryEtaMinutes(
      row.min_prep_minutes,
      { lat: row.lat, lng: row.lng },
      refCoords
    );

    return {
      id: row.id,
      name: row.name,
      city: row.city,
      cuisine: row.cuisine,
      description: row.description,
      lat: row.lat,
      lng: row.lng,
      rating: row.rating,
      open_hours: row.open_hours,
      is_open: row.is_open === 1,
      price_band: row.price_band,
      min_price: row.min_price,
      max_price: row.max_price,
      min_prep_minutes: row.min_prep_minutes,
      distance_km: eta.distanceKm,
      travel_minutes: eta.travelMinutes,
      estimated_eta_mins: eta.totalEtaMinutes,
    };
  }

  getRestaurantMenu(
    restaurantId: string,
    filters: MenuFilters = {},
    userProfile?: UserProfile | null,
    explicitCoords?: Coordinates | null
  ): { restaurant: RestaurantDto; dishes: DishDto[] } {
    const restaurant = this.getRestaurantById(restaurantId, userProfile, explicitCoords);

    const where: string[] = ["d.restaurant_id = ?"];
    const params: (string | number)[] = [restaurant.id];

    if (filters.vegType) {
      const diet = normalizeDiet(filters.vegType);
      if (diet === "veg") where.push("d.veg_type = 'veg'");
      else if (diet === "jain") where.push("d.veg_type = 'veg' AND d.jain_friendly = 1");
      else if (diet === "eggetarian") where.push("d.veg_type IN ('veg', 'egg')");
      else if (diet === "nonveg") where.push("d.veg_type = 'nonveg'");
    }

    if (filters.jainFriendly) {
      where.push("d.jain_friendly = 1");
    }
    if (filters.maxPrice !== undefined) {
      where.push("d.price <= ?");
      params.push(filters.maxPrice);
    }
    if (filters.maxSpice !== undefined) {
      where.push("d.spice_level <= ?");
      params.push(filters.maxSpice);
    }
    if (filters.minSpice !== undefined) {
      where.push("d.spice_level >= ?");
      params.push(filters.minSpice);
    }
    if (filters.query && filters.query.trim()) {
      where.push("LOWER(d.name) LIKE LOWER(?)");
      params.push(`%${filters.query.trim()}%`);
    }

    const sql = `
      SELECT
        d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly,
        d.spice_level, d.price, d.prep_minutes, d.rating,
        GROUP_CONCAT(da.allergen) AS allergens_csv
      FROM dishes d
      LEFT JOIN dish_allergens da ON da.dish_id = d.id
      WHERE ${where.join(" AND ")}
      GROUP BY d.id
      ORDER BY d.rating DESC, d.price ASC, d.id ASC
    `;

    const rows = this.db.prepare(sql).all(...params) as unknown as DishRow[];
    let dishes = rows.map((row) =>
      this.mapDishRow(row, restaurant.travel_minutes, userProfile)
    );

    if (filters.excludeAllergens && filters.excludeAllergens.length > 0) {
      const { valid } = normalizeAllergens(filters.excludeAllergens);
      const excluded = new Set(valid);
      dishes = dishes.filter((d) => !d.allergens.some((a) => excluded.has(a)));
    }

    return { restaurant, dishes };
  }

  getDishById(dishId: string): DishDto | null {
    const row = this.db
      .prepare(
        `SELECT
          d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly,
          d.spice_level, d.price, d.prep_minutes, d.rating,
          GROUP_CONCAT(da.allergen) AS allergens_csv
        FROM dishes d
        LEFT JOIN dish_allergens da ON da.dish_id = d.id
        WHERE d.id = ?
        GROUP BY d.id`
      )
      .get(dishId.trim()) as unknown as DishRow | undefined;

    if (!row) return null;
    return this.mapDishRow(row);
  }
}
