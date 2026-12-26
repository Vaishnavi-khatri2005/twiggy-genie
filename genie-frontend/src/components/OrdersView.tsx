import React, { useEffect, useState } from "react";
import { api, API_BASE } from "../api/client";
import type { Order } from "../types";

const LIFECYCLE = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export const OrdersView: React.FC = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = async () => {
    try {
      const { orders: list } = await api.listOrders();
      setOrders(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load orders");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
    const timer = setInterval(loadOrders, 4000);
    return () => clearInterval(timer);
  }, []);

  // Subscribe to SSE for the most recent active order
  useEffect(() => {
    const active = orders.find(
      (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
    );
    if (!active) return;

    const es = new EventSource(`${API_BASE}/api/orders/${active.id}/stream`, {
      withCredentials: true,
    });
    es.addEventListener("order_update", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { order: Order };
        setOrders((prev) =>
          prev.map((o) => (o.id === parsed.order.id ? parsed.order : o))
        );
      } catch {
        // ignore parse errors
      }
    });
    es.onerror = () => es.close();
    return () => es.close();
  }, [orders.map((o) => `${o.id}:${o.status}`).join(",")]);

  const handleCancel = async (orderId: string) => {
    setError(null);
    try {
      const { order } = await api.cancelOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel order");
    }
  };

  return (
    <div className="view-scroll">
      <div className="view-container">
        <div className="panel-title">
          <span>📦 Your Orders & Live Tracking</span>
          <button type="button" className="btn-secondary" onClick={loadOrders}>
            Refresh
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        {loading ? (
          <div className="card">Loading orders...</div>
        ) : orders.length === 0 ? (
          <div className="card" style={{ color: "var(--text-secondary)" }}>
            You haven't placed any orders yet. Ask Genie in the Chat tab to order food!
          </div>
        ) : (
          orders.map((order) => {
            const idx = LIFECYCLE.indexOf(
              order.status as (typeof LIFECYCLE)[number]
            );
            const canCancel =
              order.status === "PLACED" || order.status === "ACCEPTED";

            return (
              <div key={order.id} className="card">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 16 }}>
                      {order.restaurant_name}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      Order <code>{order.id}</code> · ETA ~{order.estimated_eta_mins} mins ·{" "}
                      {order.delivery_address_snapshot}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 800, fontSize: 16 }}>
                      ₹{order.total_amount}
                    </div>
                    <span
                      className={`badge ${
                        order.status === "CANCELLED"
                          ? "badge-allergen"
                          : order.status === "DELIVERED"
                            ? "badge-diet"
                            : "badge-budget"
                      }`}
                    >
                      {order.status}
                    </span>
                  </div>
                </div>

                {order.status !== "CANCELLED" && (
                  <div className="lifecycle-steps">
                    {LIFECYCLE.map((step, stepIdx) => (
                      <div
                        key={step}
                        className={`lifecycle-step ${
                          stepIdx < idx
                            ? "done"
                            : stepIdx === idx
                              ? "current"
                              : ""
                        }`}
                      >
                        {step.replace(/_/g, " ")}
                      </div>
                    ))}
                  </div>
                )}

                <div
                  style={{
                    borderTop: "1px dashed var(--border)",
                    paddingTop: 10,
                    marginTop: 8,
                    fontSize: 13,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  {order.items.map((i) => (
                    <div
                      key={i.id}
                      style={{ display: "flex", justifyContent: "space-between" }}
                    >
                      <span>
                        {i.dish_name} × {i.quantity}
                      </span>
                      <span>₹{i.line_total}</span>
                    </div>
                  ))}
                </div>

                {canCancel && (
                  <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ color: "var(--red)", borderColor: "#f5c2bc" }}
                      onClick={() => handleCancel(order.id)}
                    >
                      Cancel Order
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
