import React, { useState } from "react";
import { api } from "../api/client";
import {
  ALL_ALLERGENS,
  ALL_CITIES,
  ALL_DIETS,
  type Allergen,
  type Diet,
  type UserProfile,
} from "../types";

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [budget, setBudget] = useState<string>("500");
  const [addressLine, setAddressLine] = useState("100 Feet Road, Indiranagar");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleAllergen = (a: Allergen) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === "login") {
        const { user } = await api.login(email, password);
        onAuthenticated(user);
      } else {
        const parsedBudget = budget.trim() ? Number(budget) : null;
        const { user } = await api.register({
          name,
          email,
          password,
          city,
          diet,
          allergens,
          budget: parsedBudget && parsedBudget > 0 ? parsedBudget : null,
          address: {
            label: "Home",
            addressLine: addressLine.trim() || `City Center, ${city}`,
            city,
          },
        });
        onAuthenticated(user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand-header">
          <div className="brand-icon">🍜</div>
          <div>
            <div className="brand-title">Genie by Twiggy</div>
            <div className="brand-sub">AI-Powered Food Ordering Assistant</div>
          </div>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === "login" ? "active" : ""}`}
            onClick={() => {
              setMode("login");
              setError(null);
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === "register" ? "active" : ""}`}
            onClick={() => {
              setMode("register");
              setError(null);
            }}
          >
            Create Account
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <form className="form-grid" onSubmit={handleSubmit}>
          {mode === "register" && (
            <div className="field">
              <label>Full Name</label>
              <input
                type="text"
                required
                placeholder="Priya Sharma"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <label>Email</label>
            <input
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Password</label>
            <input
              type="password"
              required
              minLength={6}
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {mode === "register" && (
            <>
              <div className="form-row">
                <div className="field">
                  <label>City</label>
                  <select value={city} onChange={(e) => setCity(e.target.value)}>
                    {ALL_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as Diet)}
                  >
                    {ALL_DIETS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-row">
                <div className="field">
                  <label>Default Budget (₹, optional)</label>
                  <input
                    type="number"
                    min={100}
                    placeholder="500"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Delivery Address</label>
                  <input
                    type="text"
                    required
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label>Allergens to Avoid (enforced by Twiggy backend)</label>
                <div className="chip-group">
                  {ALL_ALLERGENS.map((a) => (
                    <button
                      key={a.value}
                      type="button"
                      className={`chip ${allergens.includes(a.value) ? "selected" : ""}`}
                      onClick={() => toggleAllergen(a.value)}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <button type="submit" className="btn-primary" disabled={loading}>
            {loading
              ? "Please wait..."
              : mode === "login"
                ? "Sign In to Genie"
                : "Create Account & Start Ordering"}
          </button>
        </form>
      </div>
    </div>
  );
};
