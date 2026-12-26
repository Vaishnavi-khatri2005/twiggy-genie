import { DatabaseSync } from "node:sqlite";

export const ORDER_LIFECYCLE = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export type OrderStatus = (typeof ORDER_LIFECYCLE)[number] | "CANCELLED";

export interface StatusHistoryEntry {
  status: OrderStatus;
  timestamp: string;
  note: string;
}

const STAGE_NOTES: Record<OrderStatus, string> = {
  PLACED: "Order placed and awaiting restaurant confirmation",
  ACCEPTED: "Restaurant accepted the order",
  PREPARING: "Kitchen is preparing your dishes",
  OUT_FOR_DELIVERY: "Delivery partner picked up your order",
  DELIVERED: "Order delivered",
  CANCELLED: "Order cancelled by user",
};

export class OrderSimulator {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly db: DatabaseSync,
    private readonly intervalMs: number
  ) {}

  schedule(orderId: string): void {
    if (this.intervalMs <= 0) return;
    this.cancel(orderId);

    const tick = () => {
      const row = this.db
        .prepare("SELECT status, status_history_json FROM orders WHERE id = ?")
        .get(orderId) as
        | { status: OrderStatus; status_history_json: string }
        | undefined;

      if (!row || row.status === "CANCELLED" || row.status === "DELIVERED") {
        this.timers.delete(orderId);
        return;
      }

      const idx = ORDER_LIFECYCLE.indexOf(
        row.status as (typeof ORDER_LIFECYCLE)[number]
      );
      if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) {
        this.timers.delete(orderId);
        return;
      }

      const nextStatus = ORDER_LIFECYCLE[idx + 1];
      const now = new Date().toISOString();
      const history = JSON.parse(row.status_history_json) as StatusHistoryEntry[];
      history.push({
        status: nextStatus,
        timestamp: now,
        note: STAGE_NOTES[nextStatus],
      });

      this.db
        .prepare(
          "UPDATE orders SET status = ?, status_history_json = ?, updated_at = ? WHERE id = ?"
        )
        .run(nextStatus, JSON.stringify(history), now, orderId);

      if (nextStatus !== "DELIVERED") {
        const nextTimer = setTimeout(tick, this.intervalMs);
        nextTimer.unref();
        this.timers.set(orderId, nextTimer);
      } else {
        this.timers.delete(orderId);
      }
    };

    const timer = setTimeout(tick, this.intervalMs);
    timer.unref();
    this.timers.set(orderId, timer);
  }

  cancel(orderId: string): void {
    const existing = this.timers.get(orderId);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(orderId);
    }
  }

  stopAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  /**
   * Resumes lifecycle simulation for any active (non-terminal) orders after a server restart.
   */
  resumeActiveOrders(): number {
    if (this.intervalMs <= 0) return 0;
    const rows = this.db
      .prepare(
        "SELECT id FROM orders WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')"
      )
      .all() as unknown as Array<{ id: string }>;

    for (const row of rows) {
      this.schedule(row.id);
    }
    return rows.length;
  }
}
