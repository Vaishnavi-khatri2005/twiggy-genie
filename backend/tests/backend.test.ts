import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, type AppContext } from "../src/app.js";
import { seedFromDataset } from "../src/db/seed.js";
import { config } from "../src/config.js";
import { calculateDeliveryEtaMinutes } from "../src/utils/geo.js";

let ctx: AppContext;
let server: Server;
let baseUrl: string;

async function api(
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.token) headers["Authorization"] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

before(async () => {
  ctx = createApp({
    dbPath: ":memory:",
    datasetDir: config.datasetDir,
    orderSimIntervalMs: 60, // Fast deterministic lifecycle for tests
  });

  await new Promise<void>((resolve) => {
    server = ctx.app.listen(0, () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  ctx.simulator.stopAll();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  ctx.db.close();
});

describe("1. Dataset Import & Health", () => {
  it("imports all 120 restaurants and 3,000 dishes with original IDs and idempotent re-seed", async () => {
    const res = await api("GET", "/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.data.restaurants, 120);
    assert.equal(res.data.dishes, 3000);

    // Preserved IDs R001 and D0001
    const menuRes = await api("GET", "/api/restaurants/R001/menu");
    assert.equal(menuRes.status, 200);
    assert.equal(menuRes.data.restaurant.id, "R001");
    assert.equal(menuRes.data.dishes.length, 25);
    assert.ok(menuRes.data.dishes.some((d: any) => d.id === "D0001"));

    // Re-seeding is idempotent and preserves exact counts
    const reseed = seedFromDataset(ctx.db, config.datasetDir);
    assert.equal(reseed.restaurantsImported, 120);
    assert.equal(reseed.dishesImported, 3000);
    const afterRes = await api("GET", "/api/health");
    assert.equal(afterRes.data.restaurants, 120);
    assert.equal(afterRes.data.dishes, 3000);
  });
});

describe("2. Authentication, Profiles & Eval Token", () => {
  it("registers, logs in, rejects invalid credentials, and returns user profile", async () => {
    const reg = await api("POST", "/api/auth/register", {
      body: {
        name: "Asha Rao",
        email: "asha@example.com",
        password: "Password123!",
        diet: "Jain",
        allergens: ["peanuts", "dairy"],
        city: "Bangalore",
        budget: 600,
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.diet, "jain");
    assert.equal(reg.data.user.city, "Bengaluru");
    assert.deepEqual(reg.data.user.allergens, ["dairy", "peanut"]);
    assert.equal(reg.data.user.budget, 600);

    // Duplicate email rejected
    const dup = await api("POST", "/api/auth/register", {
      body: {
        name: "Asha Duplicate",
        email: "asha@example.com",
        password: "Password123!",
      },
    });
    assert.equal(dup.status, 409);

    // Wrong password rejected
    const badLogin = await api("POST", "/api/auth/login", {
      body: {
        email: "asha@example.com",
        password: "WrongPassword",
      },
    });
    assert.equal(badLogin.status, 401);

    // Valid login succeeds
    const login = await api("POST", "/api/auth/login", {
      body: {
        email: "asha@example.com",
        password: "Password123!",
      },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);

    // Profile fetch & update
    const me = await api("GET", "/api/auth/me", { token: login.data.token });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, "asha@example.com");

    const upd = await api("PUT", "/api/profile", {
      token: login.data.token,
      body: { diet: "eggetarian", budget: 750 },
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.user.diet, "eggetarian");
    assert.equal(upd.data.user.budget, 750);
  });

  it("POST /api/eval/token creates a fresh isolated user per call with normalized fields", async () => {
    const t1 = await api("POST", "/api/eval/token", {
      body: {
        diet: "veg",
        allergens: ["peanuts"],
        city: "Bangalore",
        budget: 500,
      },
    });
    const t2 = await api("POST", "/api/eval/token", {
      body: {
        diet: "veg",
        allergens: ["peanuts"],
        city: "Bangalore",
        budget: 500,
      },
    });

    assert.equal(t1.status, 201);
    assert.equal(t2.status, 201);
    assert.ok(t1.data.token);
    assert.notEqual(t1.data.token, t2.data.token);

    const p1 = await api("GET", "/api/profile", { token: t1.data.token });
    const p2 = await api("GET", "/api/profile", { token: t2.data.token });
    assert.notEqual(p1.data.user.id, p2.data.user.id);
    assert.equal(p1.data.user.city, "Bengaluru");
    assert.deepEqual(p1.data.user.allergens, ["peanut"]);
    assert.equal(p1.data.user.budget, 500);
  });

  it("rejects unauthorized access to protected endpoints", async () => {
    const r1 = await api("GET", "/api/cart");
    const r2 = await api("GET", "/api/orders");
    const r3 = await api("GET", "/api/profile", { token: "invalid.jwt.token" });
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
    assert.equal(r3.status, 401);
  });
});

describe("3. Restaurant Filtering & ETA Calculation", () => {
  it("filters restaurants by city, cuisine, rating, open status, veg, max_price, and max_eta", async () => {
    const byCity = await api("GET", "/api/restaurants?city=Bangalore&is_open=true");
    assert.equal(byCity.status, 200);
    assert.ok(byCity.data.restaurants.length > 0);
    assert.ok(
      byCity.data.restaurants.every(
        (r: any) => r.city === "Bengaluru" && r.is_open === true
      )
    );

    const byFilter = await api(
      "GET",
      "/api/restaurants?city=Bengaluru&cuisine=South%20Indian&min_rating=4.0&max_price=350&veg_type=veg&max_eta=45"
    );
    assert.equal(byFilter.status, 200);
    assert.ok(byFilter.data.restaurants.length > 0);
    for (const r of byFilter.data.restaurants) {
      assert.equal(r.city, "Bengaluru");
      assert.equal(r.cuisine, "South Indian");
      assert.ok(r.rating >= 4.0);
      assert.ok(r.min_price <= 350);
      assert.ok(r.estimated_eta_mins <= 45);
    }
  });

  it("computes ETA from prep_minutes + distance-based travel time", async () => {
    const r001 = (await api("GET", "/api/restaurants/R001")).data.restaurant;
    const nearEta = calculateDeliveryEtaMinutes(
      15,
      { lat: r001.lat, lng: r001.lng },
      { lat: r001.lat + 0.005, lng: r001.lng + 0.005 }
    );
    const farEta = calculateDeliveryEtaMinutes(
      15,
      { lat: r001.lat, lng: r001.lng },
      { lat: r001.lat + 0.1, lng: r001.lng + 0.1 }
    );
    assert.ok(farEta.distanceKm > nearEta.distanceKm);
    assert.ok(farEta.totalEtaMinutes > nearEta.totalEtaMinutes);

    const apiNear = await api(
      "GET",
      `/api/restaurants/R001?lat=${r001.lat}&lng=${r001.lng}`
    );
    const apiFar = await api(
      "GET",
      `/api/restaurants/R001?lat=${r001.lat + 0.12}&lng=${r001.lng + 0.12}`
    );
    assert.ok(
      apiFar.data.restaurant.estimated_eta_mins >
        apiNear.data.restaurant.estimated_eta_mins
    );
  });
});

describe("4. Cart Ownership, Dietary/Allergen Guards, Budget & Closed Restaurants", () => {
  it("enforces allergen, diet, budget, and closed-restaurant restrictions", async () => {
    // Veg + peanut allergy + budget 400
    const { data: evalRes } = await api("POST", "/api/eval/token", {
      body: {
        diet: "veg",
        allergens: ["peanuts"],
        city: "Bengaluru",
        budget: 400,
      },
    });
    const token = evalRes.token;

    // 1. Allergen violation: D0010 (Lemon Rice) at R001 has allergen 'peanut'
    const peanutRes = await api("POST", "/api/cart/items", {
      token,
      body: { dish_id: "D0010", quantity: 1 },
    });
    assert.equal(peanutRes.status, 422);
    assert.equal(peanutRes.data.error.code, "ALLERGEN_VIOLATION");

    // 2. Dietary violation: D0002 (Chettinad Chicken) at R001 is nonveg
    const nonvegRes = await api("POST", "/api/cart/items", {
      token,
      body: { dish_id: "D0002", quantity: 1 },
    });
    assert.equal(nonvegRes.status, 422);
    assert.equal(nonvegRes.data.error.code, "DIETARY_VIOLATION");

    // 3. Closed restaurant: R013 is closed -> find a dish from R013
    const closedMenu = await api("GET", "/api/restaurants/R013/menu");
    const closedVegDish = closedMenu.data.dishes.find(
      (d: any) => d.veg_type === "veg" && !d.allergens.includes("peanut")
    );
    assert.ok(closedVegDish);
    const closedRes = await api("POST", "/api/cart/items", {
      token,
      body: { dish_id: closedVegDish.id, quantity: 1 },
    });
    assert.equal(closedRes.status, 409);
    assert.equal(closedRes.data.error.code, "RESTAURANT_CLOSED");

    // 4. Valid dish within budget: D0005 (Idli Sambar, veg, no allergens, ₹286 -> total ₹325 <= 400)
    const okAdd = await api("POST", "/api/cart/items", {
      token,
      body: { dish_id: "D0005", quantity: 1 },
    });
    assert.equal(okAdd.status, 201);
    assert.equal(okAdd.data.cart.item_count, 1);

    // 5. Budget exceeded: adding a 2nd D0005 brings subtotal to 572 > 400
    const overBudget = await api("POST", "/api/cart/items", {
      token,
      body: { dish_id: "D0005", quantity: 1 },
    });
    assert.equal(overBudget.status, 422);
    assert.equal(overBudget.data.error.code, "BUDGET_EXCEEDED");
  });

  it("enforces Jain and Eggetarian dietary restrictions accurately", async () => {
    const jainToken = (
      await api("POST", "/api/eval/token", { body: { diet: "Jain", city: "Bengaluru" } })
    ).data.token;

    // D0001 Mysore Masala Dosa is veg but jain_friendly=false -> must fail
    const notJain = await api("POST", "/api/cart/items", {
      token: jainToken,
      body: { dish_id: "D0001", quantity: 1 },
    });
    assert.equal(notJain.status, 422);
    assert.equal(notJain.data.error.code, "DIETARY_VIOLATION");

    // D0005 Idli Sambar is veg and jain_friendly=true -> must succeed
    const jainOk = await api("POST", "/api/cart/items", {
      token: jainToken,
      body: { dish_id: "D0005", quantity: 1 },
    });
    assert.equal(jainOk.status, 201);
  });

  it("isolates carts strictly per authenticated user", async () => {
    const tokenA = (await api("POST", "/api/eval/token", { body: { diet: "nonveg" } })).data
      .token;
    const tokenB = (await api("POST", "/api/eval/token", { body: { diet: "nonveg" } })).data
      .token;

    const addA = await api("POST", "/api/cart/items", {
      token: tokenA,
      body: { dish_id: "D0001", quantity: 1 },
    });
    assert.equal(addA.status, 201);
    const itemIdA = addA.data.cart.items[0].id;

    // User B sees empty cart
    const cartB = await api("GET", "/api/cart", { token: tokenB });
    assert.equal(cartB.data.cart.items.length, 0);

    // User B cannot update or delete User A's cart item
    const updB = await api("PUT", `/api/cart/items/${itemIdA}`, {
      token: tokenB,
      body: { quantity: 3 },
    });
    assert.equal(updB.status, 404);

    const delB = await api("DELETE", `/api/cart/items/${itemIdA}`, { token: tokenB });
    assert.equal(delB.status, 404);

    // User A's cart remains intact
    const cartA = await api("GET", "/api/cart", { token: tokenA });
    assert.equal(cartA.data.cart.items.length, 1);
    assert.equal(cartA.data.cart.items[0].quantity, 1);
  });
});

describe("5. Order Confirmation, Lifecycle Simulation, Cancellation & Ownership", () => {
  it("requires valid confirmation_id, progresses through full lifecycle, and enforces ownership", async () => {
    const tokenA = (
      await api("POST", "/api/eval/token", { body: { diet: "nonveg", city: "Bengaluru" } })
    ).data.token;
    const tokenB = (
      await api("POST", "/api/eval/token", { body: { diet: "nonveg", city: "Bengaluru" } })
    ).data.token;

    await api("POST", "/api/cart/items", {
      token: tokenA,
      body: { dish_id: "D0001", quantity: 1 },
    });

    // Placing order without confirmation_id is rejected
    const noConf = await api("POST", "/api/orders", { token: tokenA, body: {} });
    assert.equal(noConf.status, 400);

    // Placing order with fake confirmation_id is rejected
    const fakeConf = await api("POST", "/api/orders", {
      token: tokenA,
      body: { confirmation_id: "CONF-FAKE1234" },
    });
    assert.equal(fakeConf.status, 403);

    // Preview creates valid confirmation_id
    const preview = await api("POST", "/api/orders/preview", { token: tokenA });
    assert.equal(preview.status, 200);
    const confirmationId = preview.data.preview.confirmation_id;
    assert.ok(confirmationId.startsWith("CONF-"));

    // User B cannot use User A's confirmation_id
    const stolenConf = await api("POST", "/api/orders", {
      token: tokenB,
      body: { confirmation_id: confirmationId },
    });
    assert.equal(stolenConf.status, 403);

    // User A places order successfully
    const placed = await api("POST", "/api/orders", {
      token: tokenA,
      body: { confirmation_id: confirmationId },
    });
    assert.equal(placed.status, 201);
    const orderId = placed.data.order.id;
    assert.equal(placed.data.order.status, "PLACED");
    assert.equal(placed.data.order.items.length, 1);
    assert.equal(placed.data.order.items[0].dish_name, "Mysore Masala Dosa");
    assert.equal(placed.data.order.items[0].unit_price, 343);

    // Cart is cleared after placing order
    const cartAfter = await api("GET", "/api/cart", { token: tokenA });
    assert.equal(cartAfter.data.cart.items.length, 0);

    // Reusing confirmation_id is rejected
    const reuse = await api("POST", "/api/orders", {
      token: tokenA,
      body: { confirmation_id: confirmationId },
    });
    assert.equal(reuse.status, 409);

    // User B cannot view or cancel User A's order
    const getB = await api("GET", `/api/orders/${orderId}`, { token: tokenB });
    assert.equal(getB.status, 404);
    const cancelB = await api("POST", `/api/orders/${orderId}/cancel`, { token: tokenB });
    assert.equal(cancelB.status, 404);

    // Wait for simulator (60ms * 4 transitions = 240ms; wait 400ms)
    await new Promise((r) => setTimeout(r, 420));

    const tracked = await api("GET", `/api/orders/${orderId}`, { token: tokenA });
    assert.equal(tracked.status, 200);
    assert.equal(tracked.data.order.status, "DELIVERED");
    assert.deepEqual(
      tracked.data.order.status_history.map((h: any) => h.status),
      ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
    );

    // Cannot cancel DELIVERED order
    const cancelDelivered = await api("POST", `/api/orders/${orderId}/cancel`, {
      token: tokenA,
    });
    assert.equal(cancelDelivered.status, 409);
  });

  it("allows cancelling an order in PLACED status and enforces high-value confirmation > ₹2000", async () => {
    const token = (
      await api("POST", "/api/eval/token", { body: { diet: "nonveg", city: "Bengaluru" } })
    ).data.token;

    // 7 x ₹343 = ₹2,401 subtotal -> requires high-value acknowledgement
    await api("POST", "/api/cart/items", {
      token,
      body: { dish_id: "D0001", quantity: 7 },
    });

    const preview = await api("POST", "/api/orders/preview", { token });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.preview.requires_high_value_ack, true);

    // Without high_value_acknowledged -> 422
    const blocked = await api("POST", "/api/orders", {
      token,
      body: { confirmation_id: preview.data.preview.confirmation_id },
    });
    assert.equal(blocked.status, 422);
    assert.equal(blocked.data.error.code, "HIGH_VALUE_CONFIRMATION_REQUIRED");

    // With high_value_acknowledged: true -> 201
    const placed = await api("POST", "/api/orders", {
      token,
      body: {
        confirmation_id: preview.data.preview.confirmation_id,
        high_value_acknowledged: true,
      },
    });
    assert.equal(placed.status, 201);

    // Cancel immediately while PLACED
    const cancelled = await api("POST", `/api/orders/${placed.data.order.id}/cancel`, {
      token,
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.order.status, "CANCELLED");
  });
});
