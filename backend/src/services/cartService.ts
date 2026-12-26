import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import { AppError } from "../errors.js";
import type { Allergen } from "../utils/normalizers.js";
import { AuthService, dbTransaction } from "./authService.js";
import { CatalogService } from "./catalogService.js";
import { checkDishSafety } from "./dietaryGuard.js";

export const DELIVERY_FEE_INR = 25;
export const TAX_RATE = 0.05;

export interface CartItemDto {
  id: string;
  dish_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: Allergen[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartDto {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItemDto[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  budget_limit: number | null;
  updated_at: string;
}

export function computeCartPricing(subtotal: number): {
  delivery_fee: number;
  tax: number;
  total: number;
} {
  if (subtotal <= 0) {
    return { delivery_fee: 0, tax: 0, total: 0 };
  }
  const delivery_fee = DELIVERY_FEE_INR;
  const tax = Math.round(subtotal * TAX_RATE);
  return {
    delivery_fee,
    tax,
    total: subtotal + delivery_fee + tax,
  };
}

export function computeCartHash(
  restaurantId: string,
  items: Array<{ dish_id: string; quantity: number; unit_price: number }>
): string {
  const canonical = items
    .slice()
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((i) => `${i.dish_id}:${i.quantity}:${i.unit_price}`)
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${restaurantId}|${canonical}`)
    .digest("hex");
}

export class CartService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly authService: AuthService,
    private readonly catalogService: CatalogService
  ) {}

  private ensureCart(userId: string): { id: string; restaurant_id: string | null; updated_at: string } {
    const existing = this.db
      .prepare("SELECT id, restaurant_id, updated_at FROM carts WHERE user_id = ?")
      .get(userId) as
      | { id: string; restaurant_id: string | null; updated_at: string }
      | undefined;

    if (existing) return existing;

    const id = `cart_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db
      .prepare("INSERT INTO carts (id, user_id, restaurant_id, updated_at) VALUES (?, ?, NULL, ?)")
      .run(id, userId, now);
    return { id, restaurant_id: null, updated_at: now };
  }

  getCart(userId: string): CartDto {
    const user = this.authService.getUserProfile(userId);
    const cart = this.ensureCart(userId);

    const restaurant = cart.restaurant_id
      ? (this.db
          .prepare("SELECT id, name, is_open FROM restaurants WHERE id = ?")
          .get(cart.restaurant_id) as
          | { id: string; name: string; is_open: number }
          | undefined)
      : undefined;

    const rows = this.db
      .prepare(
        `SELECT
          ci.id, ci.dish_id, ci.quantity,
          d.name, d.veg_type, d.jain_friendly, d.price, d.prep_minutes,
          GROUP_CONCAT(da.allergen) AS allergens_csv
        FROM cart_items ci
        JOIN dishes d ON d.id = ci.dish_id
        LEFT JOIN dish_allergens da ON da.dish_id = d.id
        WHERE ci.cart_id = ?
        GROUP BY ci.id
        ORDER BY ci.id ASC`
      )
      .all(cart.id) as unknown as Array<{
      id: string;
      dish_id: string;
      quantity: number;
      name: string;
      veg_type: "veg" | "egg" | "nonveg";
      jain_friendly: number;
      price: number;
      prep_minutes: number;
      allergens_csv: string | null;
    }>;

    const items: CartItemDto[] = rows.map((r) => ({
      id: r.id,
      dish_id: r.dish_id,
      name: r.name,
      veg_type: r.veg_type,
      jain_friendly: r.jain_friendly === 1,
      allergens: r.allergens_csv
        ? (r.allergens_csv.split(",").filter(Boolean).sort() as Allergen[])
        : [],
      unit_price: r.price,
      quantity: r.quantity,
      line_total: r.price * r.quantity,
      prep_minutes: r.prep_minutes,
    }));

    const item_count = items.reduce((sum, i) => sum + i.quantity, 0);
    const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
    const { delivery_fee, tax, total } = computeCartPricing(subtotal);

    return {
      id: cart.id,
      user_id: userId,
      restaurant_id: restaurant?.id ?? null,
      restaurant_name: restaurant?.name ?? null,
      restaurant_is_open: restaurant ? restaurant.is_open === 1 : null,
      items,
      item_count,
      subtotal,
      delivery_fee,
      tax,
      total,
      budget_limit: user.budget,
      updated_at: cart.updated_at,
    };
  }

  addItem(
    userId: string,
    input: { dishId: string; quantity: number; replaceCart?: boolean; maxTotal?: number }
  ): CartDto {
    if (input.quantity < 1 || input.quantity > 50) {
      throw new AppError(400, "INVALID_QUANTITY", "Quantity must be between 1 and 50");
    }

    const user = this.authService.getUserProfile(userId);
    const dish = this.catalogService.getDishById(input.dishId);
    if (!dish) {
      throw new AppError(404, "DISH_NOT_FOUND", `Dish '${input.dishId}' not found`);
    }

    const restaurant = this.catalogService.getRestaurantById(dish.restaurant_id);
    if (!restaurant.is_open) {
      throw new AppError(
        409,
        "RESTAURANT_CLOSED",
        `Restaurant '${restaurant.name}' (${restaurant.id}) is currently closed and cannot accept orders`
      );
    }

    // Enforce dietary & allergen safety in backend code
    const safety = checkDishSafety(
      {
        id: dish.id,
        name: dish.name,
        vegType: dish.veg_type,
        jainFriendly: dish.jain_friendly,
        allergens: dish.allergens,
      },
      user.diet,
      user.allergens
    );

    if (safety.allergenViolations.length > 0) {
      throw new AppError(
        422,
        "ALLERGEN_VIOLATION",
        `Cannot add '${dish.name}': contains restricted allergen(s): ${safety.allergenViolations.join(", ")}`,
        { dish_id: dish.id, allergens: safety.allergenViolations }
      );
    }

    if (safety.dietViolation) {
      throw new AppError(422, "DIETARY_VIOLATION", safety.dietViolation, {
        dish_id: dish.id,
        user_diet: user.diet,
        dish_veg_type: dish.veg_type,
        jain_friendly: dish.jain_friendly,
      });
    }

    const cart = this.ensureCart(userId);
    const switchingRestaurant =
      cart.restaurant_id !== null && cart.restaurant_id !== dish.restaurant_id;

    if (switchingRestaurant && !input.replaceCart) {
      throw new AppError(
        409,
        "CART_RESTAURANT_CONFLICT",
        "Your cart contains items from another restaurant. Clear the cart or pass replace_cart: true to switch.",
        {
          current_restaurant_id: cart.restaurant_id,
          requested_restaurant_id: dish.restaurant_id,
        }
      );
    }

    // Enforce user's default budget AND any per-request maxTotal budget on COMPLETE order total (subtotal + delivery + tax)
    const currentCart = this.getCart(userId);
    const baseSubtotal = switchingRestaurant ? 0 : currentCart.subtotal;
    const projectedSubtotal = baseSubtotal + dish.price * input.quantity;
    const { delivery_fee, tax, total: projectedTotal } = computeCartPricing(projectedSubtotal);

    const limits = [user.budget, input.maxTotal].filter(
      (v): v is number => typeof v === "number" && v > 0
    );
    const effectiveBudget = limits.length > 0 ? Math.min(...limits) : null;

    if (effectiveBudget !== null && projectedTotal > effectiveBudget) {
      throw new AppError(
        422,
        "BUDGET_EXCEEDED",
        `Adding '${dish.name}' (₹${dish.price}) brings the complete order total to ₹${projectedTotal} (subtotal ₹${projectedSubtotal} + delivery ₹${delivery_fee} + tax ₹${tax}), exceeding the ₹${effectiveBudget} budget limit`,
        {
          projected_subtotal: projectedSubtotal,
          delivery_fee,
          tax,
          projected_total: projectedTotal,
          budget_limit: effectiveBudget,
        }
      );
    }

    const now = new Date().toISOString();
    dbTransaction(this.db, () => {
      if (switchingRestaurant) {
        this.db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
      }

      const existing = this.db
        .prepare("SELECT id, quantity FROM cart_items WHERE cart_id = ? AND dish_id = ?")
        .get(cart.id, dish.id) as { id: string; quantity: number } | undefined;

      if (existing) {
        const nextQty = existing.quantity + input.quantity;
        if (nextQty > 50) {
          throw new AppError(400, "INVALID_QUANTITY", "Item quantity cannot exceed 50");
        }
        this.db
          .prepare("UPDATE cart_items SET quantity = ? WHERE id = ?")
          .run(nextQty, existing.id);
      } else {
        this.db
          .prepare(
            "INSERT INTO cart_items (id, cart_id, dish_id, quantity) VALUES (?, ?, ?, ?)"
          )
          .run(`ci_${crypto.randomUUID().slice(0, 12)}`, cart.id, dish.id, input.quantity);
      }

      this.db
        .prepare("UPDATE carts SET restaurant_id = ?, updated_at = ? WHERE id = ?")
        .run(dish.restaurant_id, now, cart.id);
    });

    return this.getCart(userId);
  }

  updateItem(userId: string, itemIdOrDishId: string, quantity: number): CartDto {
    if (quantity < 0 || quantity > 50) {
      throw new AppError(400, "INVALID_QUANTITY", "Quantity must be between 0 and 50");
    }

    const cart = this.ensureCart(userId);
    const existing = this.db
      .prepare(
        `SELECT ci.id, ci.dish_id, ci.quantity, d.price
         FROM cart_items ci
         JOIN dishes d ON d.id = ci.dish_id
         WHERE ci.cart_id = ? AND (ci.id = ? OR ci.dish_id = ?)`
      )
      .get(cart.id, itemIdOrDishId, itemIdOrDishId) as
      | { id: string; dish_id: string; quantity: number; price: number }
      | undefined;

    if (!existing) {
      throw new AppError(404, "CART_ITEM_NOT_FOUND", "Cart item not found");
    }

    if (quantity === 0) {
      return this.removeItem(userId, existing.id);
    }

    const user = this.authService.getUserProfile(userId);
    const currentCart = this.getCart(userId);
    const delta = (quantity - existing.quantity) * existing.price;
    const projectedSubtotal = currentCart.subtotal + delta;
    const { total: projectedTotal } = computeCartPricing(projectedSubtotal);

    if (user.budget !== null && projectedTotal > user.budget) {
      throw new AppError(
        422,
        "BUDGET_EXCEEDED",
        `Updating quantity brings the cart total to ₹${projectedTotal}, exceeding your default budget of ₹${user.budget}`,
        {
          projected_subtotal: projectedSubtotal,
          projected_total: projectedTotal,
          budget_limit: user.budget,
        }
      );
    }

    const now = new Date().toISOString();
    dbTransaction(this.db, () => {
      this.db
        .prepare("UPDATE cart_items SET quantity = ? WHERE id = ? AND cart_id = ?")
        .run(quantity, existing.id, cart.id);
      this.db.prepare("UPDATE carts SET updated_at = ? WHERE id = ?").run(now, cart.id);
    });

    return this.getCart(userId);
  }

  removeItem(userId: string, itemIdOrDishId: string): CartDto {
    const cart = this.ensureCart(userId);
    const existing = this.db
      .prepare(
        "SELECT id FROM cart_items WHERE cart_id = ? AND (id = ? OR dish_id = ?)"
      )
      .get(cart.id, itemIdOrDishId, itemIdOrDishId) as { id: string } | undefined;

    if (!existing) {
      throw new AppError(404, "CART_ITEM_NOT_FOUND", "Cart item not found");
    }

    const now = new Date().toISOString();
    dbTransaction(this.db, () => {
      this.db
        .prepare("DELETE FROM cart_items WHERE id = ? AND cart_id = ?")
        .run(existing.id, cart.id);

      const remaining = (
        this.db
          .prepare("SELECT COUNT(*) as c FROM cart_items WHERE cart_id = ?")
          .get(cart.id) as { c: number }
      ).c;

      if (remaining === 0) {
        this.db
          .prepare("UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?")
          .run(now, cart.id);
      } else {
        this.db.prepare("UPDATE carts SET updated_at = ? WHERE id = ?").run(now, cart.id);
      }
    });

    return this.getCart(userId);
  }

  clearCart(userId: string): CartDto {
    const cart = this.ensureCart(userId);
    const now = new Date().toISOString();
    dbTransaction(this.db, () => {
      this.db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
      this.db
        .prepare("UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?")
        .run(now, cart.id);
    });
    return this.getCart(userId);
  }
}
