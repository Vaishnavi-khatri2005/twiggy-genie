import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { normalizeAllergen, normalizeCity } from "../utils/normalizers.js";

interface RawRestaurant {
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
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface SeedResult {
  restaurantsImported: number;
  dishesImported: number;
  allergensImported: number;
  skippedRestaurants: number;
  skippedDishes: number;
}

export function seedFromDataset(db: DatabaseSync, datasetDir: string): SeedResult {
  const restaurantsPath = path.join(datasetDir, "restaurants.json");
  const dishesPath = path.join(datasetDir, "dishes.json");

  if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath)) {
    throw new Error(`Dataset files not found in ${datasetDir}`);
  }

  const rawRestaurants = JSON.parse(
    fs.readFileSync(restaurantsPath, "utf8")
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(fs.readFileSync(dishesPath, "utf8")) as RawDish[];

  const upsertRestaurant = db.prepare(`
    INSERT INTO restaurants (
      id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      city = excluded.city,
      cuisine = excluded.cuisine,
      description = excluded.description,
      lat = excluded.lat,
      lng = excluded.lng,
      rating = excluded.rating,
      open_hours = excluded.open_hours,
      is_open = excluded.is_open,
      price_band = excluded.price_band
  `);

  const upsertDish = db.prepare(`
    INSERT INTO dishes (
      id, restaurant_id, name, veg_type, jain_friendly, spice_level, price, prep_minutes, rating
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      restaurant_id = excluded.restaurant_id,
      name = excluded.name,
      veg_type = excluded.veg_type,
      jain_friendly = excluded.jain_friendly,
      spice_level = excluded.spice_level,
      price = excluded.price,
      prep_minutes = excluded.prep_minutes,
      rating = excluded.rating
  `);

  const deleteDishAllergens = db.prepare("DELETE FROM dish_allergens WHERE dish_id = ?");
  const insertDishAllergen = db.prepare(
    "INSERT OR IGNORE INTO dish_allergens (dish_id, allergen) VALUES (?, ?)"
  );

  let restaurantsImported = 0;
  let dishesImported = 0;
  let allergensImported = 0;
  let skippedRestaurants = 0;
  let skippedDishes = 0;

  const seenRestaurantIds = new Set<string>();
  const seenDishIds = new Set<string>();

  db.exec("BEGIN");
  try {
    for (const r of rawRestaurants) {
      if (!r?.id || !r?.name || seenRestaurantIds.has(r.id)) {
        skippedRestaurants++;
        continue;
      }
      seenRestaurantIds.add(r.id);
      const city = normalizeCity(r.city ?? "") ?? r.city ?? "Bengaluru";
      const priceBand = Math.min(4, Math.max(1, Number(r.price_band) || 2));
      const rating = Math.min(5, Math.max(0, Number(r.rating) || 0));

      upsertRestaurant.run(
        r.id.trim(),
        r.name.trim(),
        city,
        (r.cuisine ?? "General").trim(),
        r.description ?? "",
        Number(r.lat),
        Number(r.lng),
        rating,
        (r.open_hours ?? "10:00-23:00").trim(),
        r.is_open ? 1 : 0,
        priceBand
      );
      restaurantsImported++;
    }

    for (const d of rawDishes) {
      if (
        !d?.id ||
        !d?.restaurant_id ||
        !seenRestaurantIds.has(d.restaurant_id) ||
        seenDishIds.has(d.id)
      ) {
        skippedDishes++;
        continue;
      }
      seenDishIds.add(d.id);

      const vegType = ["veg", "egg", "nonveg"].includes(d.veg_type) ? d.veg_type : "veg";
      const spiceLevel = Math.min(5, Math.max(0, Number(d.spice_level) || 0));
      const price = Math.max(1, Math.round(Number(d.price) || 1));
      const prepMinutes = Math.max(1, Math.round(Number(d.prep_minutes) || 15));
      const rating = Math.min(5, Math.max(0, Number(d.rating) || 0));

      upsertDish.run(
        d.id.trim(),
        d.restaurant_id.trim(),
        (d.name ?? "Unnamed Dish").trim(),
        vegType,
        d.jain_friendly ? 1 : 0,
        spiceLevel,
        price,
        prepMinutes,
        rating
      );
      dishesImported++;

      deleteDishAllergens.run(d.id.trim());
      if (Array.isArray(d.allergens)) {
        for (const rawAllergen of d.allergens) {
          const norm = normalizeAllergen(String(rawAllergen));
          if (norm) {
            const res = insertDishAllergen.run(d.id.trim(), norm);
            if (res.changes > 0) allergensImported++;
          }
        }
      }
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return {
    restaurantsImported,
    dishesImported,
    allergensImported,
    skippedRestaurants,
    skippedDishes,
  };
}
