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

interface ProfileViewProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  onUserUpdated,
}) => {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<Allergen[]>(user.allergens);
  const [budget, setBudget] = useState(user.budget ? String(user.budget) : "");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [addrLabel, setAddrLabel] = useState("Office");
  const [addrLine, setAddrLine] = useState("");
  const [addrCity, setAddrCity] = useState(user.city);

  const toggleAllergen = (a: Allergen) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const parsedBudget = budget.trim() ? Number(budget) : null;
      const { user: updated } = await api.updateProfile({
        name,
        city,
        diet,
        allergens,
        budget: parsedBudget && parsedBudget > 0 ? parsedBudget : null,
      });
      onUserUpdated(updated);
      setSavedMsg("Profile & dietary preferences saved!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setSaving(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addrLine.trim()) return;
    setError(null);
    try {
      await api.addAddress({
        label: addrLabel.trim() || "Other",
        addressLine: addrLine.trim(),
        city: addrCity,
        isDefault: true,
      });
      const { user: fresh } = await api.me();
      onUserUpdated(fresh);
      setAddrLine("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add address");
    }
  };

  return (
    <div className="view-scroll">
      <div className="view-container">
        <div className="panel-title">👤 Profile & Dietary Preferences</div>

        {error && <div className="error-banner">{error}</div>}
        {savedMsg && (
          <div className="status-pill valid" style={{ padding: "10px 14px" }}>
            ✓ {savedMsg}
          </div>
        )}

        <form className="card form-grid" onSubmit={handleSave}>
          <div className="form-row">
            <div className="field">
              <label>Full Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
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
          </div>

          <div className="form-row">
            <div className="field">
              <label>Dietary Preference (enforced on cart & orders)</label>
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
            <div className="field">
              <label>Default Budget (₹, blank for no limit)</label>
              <input
                type="number"
                min={100}
                placeholder="No limit"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>Allergens to Strictly Block</label>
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

          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Preferences"}
          </button>
        </form>

        <div className="card form-grid">
          <div style={{ fontWeight: 700, fontSize: 15 }}>📍 Delivery Addresses</div>
          {user.addresses.map((addr) => (
            <div
              key={addr.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "10px 12px",
                background: "var(--bg-cream)",
                borderRadius: 10,
                border: "1px solid var(--border)",
                fontSize: 13,
              }}
            >
              <div>
                <strong>{addr.label}</strong>
                {addr.isDefault && (
                  <span className="badge badge-diet" style={{ marginLeft: 8 }}>
                    Default
                  </span>
                )}
                <div style={{ color: "var(--text-secondary)", fontSize: 12 }}>
                  {addr.addressLine}, {addr.city}
                </div>
              </div>
            </div>
          ))}

          <form
            className="form-grid"
            style={{ marginTop: 8 }}
            onSubmit={handleAddAddress}
          >
            <div className="form-row">
              <div className="field">
                <label>Label</label>
                <input
                  value={addrLabel}
                  onChange={(e) => setAddrLabel(e.target.value)}
                  placeholder="Office"
                />
              </div>
              <div className="field">
                <label>City</label>
                <select
                  value={addrCity}
                  onChange={(e) => setAddrCity(e.target.value)}
                >
                  {ALL_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>New Address Line</label>
              <input
                value={addrLine}
                onChange={(e) => setAddrLine(e.target.value)}
                placeholder="42 Koramangala 4th Block"
                required
              />
            </div>
            <button type="submit" className="btn-secondary">
              + Add & Set Default Address
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
