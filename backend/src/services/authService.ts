import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { AppError } from "../errors.js";
import { signAccessToken } from "../middleware/auth.js";
import {
  normalizeAllergens,
  normalizeCity,
  normalizeDiet,
  type Allergen,
  type City,
  type Diet,
} from "../utils/normalizers.js";
import { getCityCentroid } from "../utils/geo.js";

export interface UserAddress {
  id: string;
  userId: string;
  label: string;
  addressLine: string;
  city: City;
  lat: number;
  lng: number;
  isDefault: boolean;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  diet: Diet;
  allergens: Allergen[];
  city: City;
  budget: number | null;
  defaultAddress: UserAddress | null;
  addresses: UserAddress[];
  createdAt: string;
  updatedAt: string;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  diet: Diet;
  default_city: City;
  budget_limit: number | null;
  created_at: string;
  updated_at: string;
}

interface AddressRow {
  id: string;
  user_id: string;
  label: string;
  address_line: string;
  city: City;
  lat: number;
  lng: number;
  is_default: number;
  created_at: string;
}

function mapAddress(row: AddressRow): UserAddress {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    addressLine: row.address_line,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    isDefault: row.is_default === 1,
    createdAt: row.created_at,
  };
}

export class AuthService {
  constructor(private readonly db: DatabaseSync) {}

  getUserAllergens(userId: string): Allergen[] {
    const rows = this.db
      .prepare("SELECT allergen FROM user_allergens WHERE user_id = ? ORDER BY allergen ASC")
      .all(userId) as unknown as Array<{ allergen: Allergen }>;
    return rows.map((r) => r.allergen);
  }

  listAddresses(userId: string): UserAddress[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, created_at ASC"
      )
      .all(userId) as unknown as AddressRow[];
    return rows.map(mapAddress);
  }

  getAddressForUser(userId: string, addressId: string): UserAddress | null {
    const row = this.db
      .prepare("SELECT * FROM user_addresses WHERE id = ? AND user_id = ?")
      .get(addressId, userId) as unknown as AddressRow | undefined;
    return row ? mapAddress(row) : null;
  }

  getDefaultAddress(userId: string): UserAddress | null {
    const row = this.db
      .prepare(
        "SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 1"
      )
      .get(userId) as unknown as AddressRow | undefined;
    return row ? mapAddress(row) : null;
  }

  getUserProfile(userId: string): UserProfile {
    const row = this.db
      .prepare("SELECT * FROM users WHERE id = ?")
      .get(userId) as unknown as UserRow | undefined;

    if (!row) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }

    const allergens = this.getUserAllergens(userId);
    const addresses = this.listAddresses(userId);
    const defaultAddress = addresses.find((a) => a.isDefault) ?? addresses[0] ?? null;

    return {
      id: row.id,
      email: row.email,
      name: row.name,
      diet: row.diet,
      allergens,
      city: row.default_city,
      budget: row.budget_limit,
      defaultAddress,
      addresses,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async register(input: {
    name: string;
    email: string;
    password: string;
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number | null;
    address?: {
      label?: string;
      addressLine: string;
      city?: string;
      lat?: number;
      lng?: number;
    };
  }): Promise<{ token: string; user: UserProfile }> {
    const email = input.email.trim().toLowerCase();
    const existing = this.db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email) as { id: string } | undefined;
    if (existing) {
      throw new AppError(409, "EMAIL_EXISTS", "An account with this email already exists");
    }

    const diet = input.diet ? normalizeDiet(input.diet) : "nonveg";
    if (!diet) {
      throw new AppError(
        400,
        "INVALID_DIET",
        `Unsupported diet '${input.diet}'. Allowed: veg, nonveg, jain, eggetarian`
      );
    }

    const city = input.city ? normalizeCity(input.city) : "Bengaluru";
    if (!city) {
      throw new AppError(
        400,
        "INVALID_CITY",
        `Unsupported city '${input.city}'. Allowed: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune`
      );
    }

    const { valid: allergens, invalid: invalidAllergens } = normalizeAllergens(
      input.allergens ?? []
    );
    if (invalidAllergens.length > 0) {
      throw new AppError(
        400,
        "INVALID_ALLERGEN",
        `Unsupported allergen(s): ${invalidAllergens.join(", ")}`
      );
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const userId = `usr_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const centroid = getCityCentroid(city);
    const addrCity = input.address?.city ? normalizeCity(input.address.city) ?? city : city;
    const addrCoords =
      input.address?.lat !== undefined && input.address?.lng !== undefined
        ? { lat: input.address.lat, lng: input.address.lng }
        : getCityCentroid(addrCity);

    dbTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO users (id, email, password_hash, name, diet, default_city, budget_limit, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          userId,
          email,
          passwordHash,
          input.name.trim(),
          diet,
          city,
          input.budget ?? null,
          now,
          now
        );

      const insertAllergen = this.db.prepare(
        "INSERT OR IGNORE INTO user_allergens (user_id, allergen) VALUES (?, ?)"
      );
      for (const a of allergens) {
        insertAllergen.run(userId, a);
      }

      const addressLine =
        input.address?.addressLine?.trim() || `City Center, ${addrCity}`;
      this.db
        .prepare(
          `INSERT INTO user_addresses (id, user_id, label, address_line, city, lat, lng, is_default, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          `addr_${crypto.randomUUID().slice(0, 12)}`,
          userId,
          input.address?.label?.trim() || "Home",
          addressLine,
          addrCity,
          addrCoords.lat ?? centroid.lat,
          addrCoords.lng ?? centroid.lng,
          now
        );
    });

    const token = signAccessToken({ sub: userId, email });
    return { token, user: this.getUserProfile(userId) };
  }

  async login(emailRaw: string, password: string): Promise<{ token: string; user: UserProfile }> {
    const email = emailRaw.trim().toLowerCase();
    const row = this.db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(email) as unknown as UserRow | undefined;

    if (!row) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const ok = await bcrypt.compare(password, row.password_hash);
    if (!ok) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const token = signAccessToken({ sub: row.id, email: row.email });
    return { token, user: this.getUserProfile(row.id) };
  }

  async createEvalToken(input: {
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number | null;
    name?: string;
    addressLine?: string;
  }): Promise<{ token: string; user: UserProfile }> {
    const suffix = crypto.randomBytes(6).toString("hex");
    const email = `eval_${Date.now()}_${suffix}@eval.twiggy.local`;
    const randomPassword = crypto.randomBytes(16).toString("hex");
    return this.register({
      name: input.name?.trim() || `Eval User ${suffix.slice(0, 6)}`,
      email,
      password: randomPassword,
      diet: input.diet ?? "nonveg",
      allergens: input.allergens ?? [],
      city: input.city ?? "Bengaluru",
      budget: input.budget ?? null,
      address: input.addressLine
        ? { label: "Home", addressLine: input.addressLine }
        : undefined,
    });
  }

  updateProfile(
    userId: string,
    input: {
      name?: string;
      diet?: string;
      allergens?: string[];
      city?: string;
      budget?: number | null;
    }
  ): UserProfile {
    const current = this.getUserProfile(userId);

    const diet = input.diet !== undefined ? normalizeDiet(input.diet) : current.diet;
    if (!diet) {
      throw new AppError(
        400,
        "INVALID_DIET",
        `Unsupported diet '${input.diet}'. Allowed: veg, nonveg, jain, eggetarian`
      );
    }

    const city = input.city !== undefined ? normalizeCity(input.city) : current.city;
    if (!city) {
      throw new AppError(
        400,
        "INVALID_CITY",
        `Unsupported city '${input.city}'. Allowed: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune`
      );
    }

    let allergensToSet: Allergen[] | null = null;
    if (input.allergens !== undefined) {
      const { valid, invalid } = normalizeAllergens(input.allergens);
      if (invalid.length > 0) {
        throw new AppError(
          400,
          "INVALID_ALLERGEN",
          `Unsupported allergen(s): ${invalid.join(", ")}`
        );
      }
      allergensToSet = valid;
    }

    const nextBudget = input.budget !== undefined ? input.budget : current.budget;
    const now = new Date().toISOString();

    dbTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE users SET name = ?, diet = ?, default_city = ?, budget_limit = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.name?.trim() || current.name,
          diet,
          city,
          nextBudget,
          now,
          userId
        );

      if (allergensToSet !== null) {
        this.db.prepare("DELETE FROM user_allergens WHERE user_id = ?").run(userId);
        const ins = this.db.prepare(
          "INSERT OR IGNORE INTO user_allergens (user_id, allergen) VALUES (?, ?)"
        );
        for (const a of allergensToSet) {
          ins.run(userId, a);
        }
      }
    });

    return this.getUserProfile(userId);
  }

  addAddress(
    userId: string,
    input: {
      label: string;
      addressLine: string;
      city: string;
      lat?: number;
      lng?: number;
      isDefault?: boolean;
    }
  ): UserAddress {
    const city = normalizeCity(input.city);
    if (!city) {
      throw new AppError(400, "INVALID_CITY", `Unsupported city '${input.city}'`);
    }
    const coords =
      input.lat !== undefined && input.lng !== undefined
        ? { lat: input.lat, lng: input.lng }
        : getCityCentroid(city);

    const id = `addr_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const existingCount = (
      this.db
        .prepare("SELECT COUNT(*) as c FROM user_addresses WHERE user_id = ?")
        .get(userId) as { c: number }
    ).c;
    const makeDefault = input.isDefault || existingCount === 0;

    dbTransaction(this.db, () => {
      if (makeDefault) {
        this.db
          .prepare("UPDATE user_addresses SET is_default = 0 WHERE user_id = ?")
          .run(userId);
      }
      this.db
        .prepare(
          `INSERT INTO user_addresses (id, user_id, label, address_line, city, lat, lng, is_default, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          userId,
          input.label.trim(),
          input.addressLine.trim(),
          city,
          coords.lat,
          coords.lng,
          makeDefault ? 1 : 0,
          now
        );
    });

    return this.getAddressForUser(userId, id)!;
  }

  deleteAddress(userId: string, addressId: string): void {
    const existing = this.getAddressForUser(userId, addressId);
    if (!existing) {
      throw new AppError(404, "ADDRESS_NOT_FOUND", "Address not found");
    }
    const count = (
      this.db
        .prepare("SELECT COUNT(*) as c FROM user_addresses WHERE user_id = ?")
        .get(userId) as { c: number }
    ).c;
    if (count <= 1) {
      throw new AppError(400, "LAST_ADDRESS", "Cannot delete your only delivery address");
    }

    dbTransaction(this.db, () => {
      this.db
        .prepare("DELETE FROM user_addresses WHERE id = ? AND user_id = ?")
        .run(addressId, userId);
      if (existing.isDefault) {
        this.db
          .prepare(
            `UPDATE user_addresses SET is_default = 1
             WHERE id = (SELECT id FROM user_addresses WHERE user_id = ? ORDER BY created_at ASC LIMIT 1)`
          )
          .run(userId);
      }
    });
  }
}

export function dbTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
