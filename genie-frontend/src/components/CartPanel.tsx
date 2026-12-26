import React from "react";
import type { Cart } from "../types";

interface CartPanelProps {
  cart: Cart | null;
  onPreviewOrder: () => void;
  onClearCart: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const CartPanel: React.FC<CartPanelProps> = ({
  cart,
  onPreviewOrder,
  onClearCart,
  mobileOpen,
  onCloseMobile,
}) => {
  const items = cart?.items ?? [];
  const deliveryFee = cart?.delivery_fee ?? cart?.delivery_charges ?? 0;
  const overBudget =
    cart && cart.budget_limit !== null && cart.total > cart.budget_limit;
  const closedRest = cart && cart.restaurant_is_open === false;
  const isValid = items.length > 0 && !overBudget && !closedRest;

  return (
    <aside className={`cart-panel ${mobileOpen ? "mobile-open" : ""}`}>
      <div className="panel-title">
        <span>🛒 Live Cart ({cart?.item_count ?? 0})</span>
        {mobileOpen && (
          <button type="button" className="btn-secondary" onClick={onCloseMobile}>
            Close
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div
          style={{
            padding: "28px 14px",
            textAlign: "center",
            color: "var(--text-muted)",
            fontSize: 13,
            background: "var(--bg-cream)",
            borderRadius: "var(--radius-md)",
            border: "1px dashed var(--border)",
          }}
        >
          Your cart is empty. Ask Genie to recommend dishes or add items to get started!
        </div>
      ) : (
        <>
          <div className="cart-rest-banner">
            <div style={{ fontWeight: 700 }}>{cart?.restaurant_name}</div>
            <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
              {cart?.restaurant_is_open ? "● Open & accepting orders" : "● Currently closed"}
            </div>
          </div>

          <div className={`status-pill ${isValid ? "valid" : "invalid"}`}>
            {isValid
              ? "✓ Cart validated (diet, allergens & budget OK)"
              : closedRest
                ? "✕ Restaurant is closed"
                : `✕ Exceeds budget limit (₹${cart?.budget_limit})`}
          </div>

          <div className="cart-items">
            {items.map((item) => (
              <div key={item.dish_id} className="cart-item">
                <div>
                  <div style={{ fontWeight: 600 }}>{item.name}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    ₹{item.unit_price} × {item.quantity}
                  </div>
                </div>
                <div style={{ fontWeight: 700 }}>₹{item.line_total}</div>
              </div>
            ))}
          </div>

          <div className="cart-totals">
            <div className="total-row">
              <span>Subtotal</span>
              <span>₹{cart?.subtotal ?? 0}</span>
            </div>
            <div className="total-row">
              <span>Delivery charges</span>
              <span>₹{deliveryFee}</span>
            </div>
            <div className="total-row">
              <span>Tax (5%)</span>
              <span>₹{cart?.tax ?? 0}</span>
            </div>
            <div className="total-row grand">
              <span>Total</span>
              <span>₹{cart?.total ?? 0}</span>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn-primary"
              style={{ flex: 1 }}
              onClick={() => {
                onPreviewOrder();
                onCloseMobile();
              }}
            >
              Preview Order
            </button>
            <button type="button" className="btn-secondary" onClick={onClearCart}>
              Clear
            </button>
          </div>
        </>
      )}
    </aside>
  );
};
