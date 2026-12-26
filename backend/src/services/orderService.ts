import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import { config } from "../config.js";
import { AppError } from "../errors.js";
import { calculateDeliveryEtaMinutes } from "../utils/geo.js";
import { AuthService, dbTransaction } from "./authService.js";
import { CatalogService } from "./catalogService.js";
import { CartService, computeCartHash } from "./cartService.js";
import { checkDishSafety } from "./dietaryGuard.js";
import {
  OrderSimulator,
  type OrderStatus,
  type StatusHistoryEntry,
} from "./orderSimulator.js";

export interface OrderPreviewDto {
  confirmation_id: string;
  expires_at: string;
  restaurant_id: string;
  restaurant_name: string;
  address_id: string;
  delivery_address: string;
  items: Array<{
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total_amount: number;
  estimated_eta_mins: number;
  distance_km: number;
  requires_high_value_ack: boolean;
}

export interface OrderItemDto {
  id: string;
  dish_id: string;
  dish_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface OrderDto {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  address_id: string;
  confirmation_id: string;
  status: OrderStatus;
  items: OrderItemDto[];
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total_amount: number;
  estimated_eta_mins: number;
  delivery_address_snapshot: string;
  status_history: StatusHistoryEntry[];
  created_at: string;
  updated_at: string;
}

interface OrderRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  address_id: string;
  confirmation_id: string;
  status: OrderStatus;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total_amount: number;
  estimated_eta_mins: number;
  delivery_address_snapshot: string;
  status_history_json: string;
  created_at: string;
  updated_at: string;
}

interface ConfirmationRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  address_id: string;
  cart_snapshot_json: string;
  cart_hash: string;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total_amount: number;
  estimated_eta_mins: number;
  requires_high_value_ack: number;
  high_value_acknowledged: number;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

const CANCELLABLE_STATUSES = new Set<OrderStatus>(["PLACED", "ACCEPTED"]);

export class OrderService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly authService: AuthService,
    private readonly catalogService: CatalogService,
    private readonly cartService: CartService,
    private readonly simulator: OrderSimulator,
    private readonly options: {
      confirmationTtlMins?: number;
      highValueThresholdInr?: number;
    } = {}
  ) {}

  private get confirmationTtlMins(): number {
    return this.options.confirmationTtlMins ?? config.confirmationTtlMins;
  }

  private get highValueThresholdInr(): number {
    return this.options.highValueThresholdInr ?? config.highValueThresholdInr;
  }

  private validateCartForOrder(userId: string, addressId?: string) {
    const user = this.authService.getUserProfile(userId);
    const cart = this.cartService.getCart(userId);

    if (cart.items.length === 0 || !cart.restaurant_id) {
      throw new AppError(400, "EMPTY_CART", "Your cart is empty");
    }

    const restaurant = this.catalogService.getRestaurantById(cart.restaurant_id);
    if (!restaurant.is_open) {
      throw new AppError(
        409,
        "RESTAURANT_CLOSED",
        `Restaurant '${restaurant.name}' (${restaurant.id}) is closed and cannot accept orders`
      );
    }

    for (const item of cart.items) {
      const safety = checkDishSafety(
        {
          id: item.dish_id,
          name: item.name,
          vegType: item.veg_type,
          jainFriendly: item.jain_friendly,
          allergens: item.allergens,
        },
        user.diet,
        user.allergens
      );
      if (safety.allergenViolations.length > 0) {
        throw new AppError(
          422,
          "ALLERGEN_VIOLATION",
          `Cart item '${item.name}' contains restricted allergen(s): ${safety.allergenViolations.join(", ")}`,
          { dish_id: item.dish_id, allergens: safety.allergenViolations }
        );
      }
      if (safety.dietViolation) {
        throw new AppError(422, "DIETARY_VIOLATION", safety.dietViolation, {
          dish_id: item.dish_id,
        });
      }
    }

    if (user.budget !== null && cart.total > user.budget) {
      throw new AppError(
        422,
        "BUDGET_EXCEEDED",
        `Order total ₹${cart.total} exceeds your budget limit of ₹${user.budget}`,
        { total_amount: cart.total, budget_limit: user.budget }
      );
    }

    const address = addressId
      ? this.authService.getAddressForUser(userId, addressId)
      : this.authService.getDefaultAddress(userId);

    if (!address) {
      throw new AppError(
        400,
        "ADDRESS_NOT_FOUND",
        "No valid delivery address found for your account"
      );
    }

    const maxPrep = Math.max(...cart.items.map((i) => i.prep_minutes));
    const eta = calculateDeliveryEtaMinutes(
      maxPrep,
      { lat: restaurant.lat, lng: restaurant.lng },
      { lat: address.lat, lng: address.lng }
    );

    const cartHash = computeCartHash(restaurant.id, cart.items);

    return { user, cart, restaurant, address, eta, cartHash };
  }

  previewOrder(userId: string, addressId?: string): OrderPreviewDto {
    const { cart, restaurant, address, eta, cartHash } = this.validateCartForOrder(
      userId,
      addressId
    );

    const confirmationId = `CONF-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + this.confirmationTtlMins * 60 * 1000
    ).toISOString();
    const requiresHighValueAck = cart.total > this.highValueThresholdInr;

    const snapshotItems = cart.items.map((i) => ({
      dish_id: i.dish_id,
      name: i.name,
      unit_price: i.unit_price,
      quantity: i.quantity,
      line_total: i.line_total,
    }));

    this.db
      .prepare(
        `INSERT INTO order_confirmations (
          id, user_id, restaurant_id, address_id, cart_snapshot_json, cart_hash,
          subtotal, delivery_fee, tax, total_amount, estimated_eta_mins,
          requires_high_value_ack, high_value_acknowledged, expires_at, used_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?)`
      )
      .run(
        confirmationId,
        userId,
        restaurant.id,
        address.id,
        JSON.stringify(snapshotItems),
        cartHash,
        cart.subtotal,
        cart.delivery_fee,
        cart.tax,
        cart.total,
        eta.totalEtaMinutes,
        requiresHighValueAck ? 1 : 0,
        expiresAt,
        now.toISOString()
      );

    return {
      confirmation_id: confirmationId,
      expires_at: expiresAt,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      address_id: address.id,
      delivery_address: `${address.label}: ${address.addressLine}, ${address.city}`,
      items: snapshotItems,
      subtotal: cart.subtotal,
      delivery_fee: cart.delivery_fee,
      tax: cart.tax,
      total_amount: cart.total,
      estimated_eta_mins: eta.totalEtaMinutes,
      distance_km: eta.distanceKm,
      requires_high_value_ack: requiresHighValueAck,
    };
  }

  placeOrder(
    userId: string,
    input: { confirmationId: string; highValueAcknowledged?: boolean }
  ): OrderDto {
    if (!input.confirmationId || !input.confirmationId.trim()) {
      throw new AppError(
        400,
        "CONFIRMATION_REQUIRED",
        "A valid confirmation_id from /api/orders/preview is required to place an order"
      );
    }

    const conf = this.db
      .prepare("SELECT * FROM order_confirmations WHERE id = ? AND user_id = ?")
      .get(input.confirmationId.trim(), userId) as unknown as
      | ConfirmationRow
      | undefined;

    if (!conf) {
      throw new AppError(
        403,
        "INVALID_CONFIRMATION",
        "Confirmation ID is invalid or does not belong to your account"
      );
    }

    if (conf.used_at !== null) {
      throw new AppError(
        409,
        "CONFIRMATION_ALREADY_USED",
        "This confirmation ID has already been used"
      );
    }

    if (new Date(conf.expires_at).getTime() < Date.now()) {
      throw new AppError(
        410,
        "CONFIRMATION_EXPIRED",
        "Confirmation ID has expired. Please preview your order again."
      );
    }

    if (conf.requires_high_value_ack === 1 && !input.highValueAcknowledged) {
      throw new AppError(
        422,
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Orders above ₹${this.highValueThresholdInr} require explicit high_value_acknowledged: true confirmation`,
        { total_amount: conf.total_amount, threshold: this.highValueThresholdInr }
      );
    }

    const { cart, restaurant, address, cartHash } = this.validateCartForOrder(
      userId,
      conf.address_id
    );

    if (cartHash !== conf.cart_hash || restaurant.id !== conf.restaurant_id) {
      throw new AppError(
        409,
        "CART_MODIFIED",
        "Your cart changed after the order preview was created. Please preview again."
      );
    }

    const orderId = `ORD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const now = new Date().toISOString();
    const deliverySnapshot = `${address.label}: ${address.addressLine}, ${address.city}`;
    const statusHistory: StatusHistoryEntry[] = [
      {
        status: "PLACED",
        timestamp: now,
        note: "Order placed and awaiting restaurant confirmation",
      },
    ];

    dbTransaction(this.db, () => {
      const claim = this.db
        .prepare(
          `UPDATE order_confirmations
           SET used_at = ?, high_value_acknowledged = ?
           WHERE id = ? AND user_id = ? AND used_at IS NULL`
        )
        .run(now, input.highValueAcknowledged ? 1 : 0, conf.id, userId);

      if (claim.changes !== 1) {
        throw new AppError(
          409,
          "CONFIRMATION_ALREADY_USED",
          "This confirmation ID has already been used"
        );
      }

      this.db
        .prepare(
          `INSERT INTO orders (
            id, user_id, restaurant_id, restaurant_name, address_id, confirmation_id,
            status, subtotal, delivery_fee, tax, total_amount, estimated_eta_mins,
            delivery_address_snapshot, status_history_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderId,
          userId,
          restaurant.id,
          restaurant.name,
          address.id,
          conf.id,
          conf.subtotal,
          conf.delivery_fee,
          conf.tax,
          conf.total_amount,
          conf.estimated_eta_mins,
          deliverySnapshot,
          JSON.stringify(statusHistory),
          now,
          now
        );

      const insertItem = this.db.prepare(
        `INSERT INTO order_items (id, order_id, dish_id, dish_name, unit_price, quantity)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const item of cart.items) {
        insertItem.run(
          `oi_${crypto.randomUUID().slice(0, 12)}`,
          orderId,
          item.dish_id,
          item.name,
          item.unit_price,
          item.quantity
        );
      }

      // Clear user's cart
      const cartRow = this.db
        .prepare("SELECT id FROM carts WHERE user_id = ?")
        .get(userId) as { id: string } | undefined;
      if (cartRow) {
        this.db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cartRow.id);
        this.db
          .prepare("UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?")
          .run(now, cartRow.id);
      }
    });

    this.simulator.schedule(orderId);
    return this.getOrder(userId, orderId);
  }

  private mapOrder(row: OrderRow): OrderDto {
    const items = (
      this.db
        .prepare(
          "SELECT id, dish_id, dish_name, unit_price, quantity FROM order_items WHERE order_id = ? ORDER BY id ASC"
        )
        .all(row.id) as unknown as Array<{
        id: string;
        dish_id: string;
        dish_name: string;
        unit_price: number;
        quantity: number;
      }>
    ).map((i) => ({
      ...i,
      line_total: i.unit_price * i.quantity,
    }));

    return {
      id: row.id,
      user_id: row.user_id,
      restaurant_id: row.restaurant_id,
      restaurant_name: row.restaurant_name,
      address_id: row.address_id,
      confirmation_id: row.confirmation_id,
      status: row.status,
      items,
      subtotal: row.subtotal,
      delivery_fee: row.delivery_fee,
      tax: row.tax,
      total_amount: row.total_amount,
      estimated_eta_mins: row.estimated_eta_mins,
      delivery_address_snapshot: row.delivery_address_snapshot,
      status_history: JSON.parse(row.status_history_json) as StatusHistoryEntry[],
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  listOrders(userId: string): OrderDto[] {
    const rows = this.db
      .prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as unknown as OrderRow[];
    return rows.map((r) => this.mapOrder(r));
  }

  getOrder(userId: string, orderId: string): OrderDto {
    const row = this.db
      .prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?")
      .get(orderId.trim(), userId) as unknown as OrderRow | undefined;

    if (!row) {
      throw new AppError(404, "ORDER_NOT_FOUND", `Order '${orderId}' not found`);
    }
    return this.mapOrder(row);
  }

  cancelOrder(userId: string, orderId: string): OrderDto {
    const order = this.getOrder(userId, orderId);
    if (!CANCELLABLE_STATUSES.has(order.status)) {
      throw new AppError(
        409,
        "CANNOT_CANCEL_ORDER",
        `Order '${order.id}' cannot be cancelled because its status is '${order.status}' (only PLACED or ACCEPTED orders can be cancelled)`
      );
    }

    this.simulator.cancel(order.id);
    const now = new Date().toISOString();
    const history: StatusHistoryEntry[] = [
      ...order.status_history,
      { status: "CANCELLED", timestamp: now, note: "Order cancelled by user" },
    ];

    this.db
      .prepare(
        "UPDATE orders SET status = 'CANCELLED', status_history_json = ?, updated_at = ? WHERE id = ? AND user_id = ?"
      )
      .run(JSON.stringify(history), now, order.id, userId);

    return this.getOrder(userId, order.id);
  }
}
