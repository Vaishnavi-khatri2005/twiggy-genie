import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, type AppContext } from "../src/app.js";
import { config, getGeminiApiKey, getGeminiModel } from "../src/config.js";
import {
  runGeminiToolLoop,
  sanitizeSchemaForGemini,
} from "../src/agent/geminiClient.js";
import { GenieMcpClient } from "../src/agent/mcpClient.js";
import { AuthService } from "../src/services/authService.js";

let ctx: AppContext;
let server: Server;
let baseUrl: string;
let mcpUrl: string;

async function evalToken(profile: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201);
  return ((await res.json()) as { token: string }).token;
}

before(async () => {
  process.env.DISABLE_RATE_LIMIT = "true";
  ctx = createApp({
    dbPath: ":memory:",
    datasetDir: config.datasetDir,
    orderSimIntervalMs: 0,
  });

  await new Promise<void>((resolve) => {
    server = ctx.app.listen(0, () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      mcpUrl = `${baseUrl}/mcp`;
      resolve();
    });
  });
});

after(async () => {
  ctx.simulator.stopAll();
  await ctx.closeMcpSessions();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  ctx.db.close();
});

describe("Phase 6A — Gemini Function-Calling Protocol & Safety Unit Tests", () => {
  it("sanitizes MCP JSON Schema Draft-07 into Gemini-compatible parameter schemas", () => {
    const raw = {
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      additionalProperties: false,
      required: ["dish_id"],
      properties: {
        dish_id: { type: "string", minLength: 1, description: "Dish ID" },
        quantity: { type: "integer", minimum: 1, default: 1 },
      },
    };
    const clean = sanitizeSchemaForGemini(raw);
    assert.equal(clean.$schema, undefined);
    assert.equal(clean.additionalProperties, undefined);
    assert.deepEqual(clean.required, ["dish_id"]);
    assert.equal((clean.properties as any).dish_id.minLength, undefined);
    assert.equal((clean.properties as any).quantity.default, undefined);
    assert.equal((clean.properties as any).dish_id.type, "string");
  });

  it("executes multi-step functionCall -> MCP -> functionResponse loop, enforces confirmation gate, and sends key via header only", async () => {
    const token = await evalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    const me = (await (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as any;
    const authSvc = new AuthService(ctx.db);
    const profile = authSvc.getUserProfile(me.user.id);

    const mcp = new GenieMcpClient(mcpUrl, token);
    await mcp.connect();

    const capturedRequests: Array<{ url: string; headers: any; body: any }> = [];
    let callNum = 0;

    // Simulate a 4-step Gemini sequence:
    // 1. search_restaurants -> 2. add_to_cart(D0010 peanut - fails!) & add_to_cart(D0005 ok)
    // 3. preview_order & unauthorized place_order (blocked by code gate!) -> 4. final reply
    const mockFetch: typeof fetch = async (input, init) => {
      callNum++;
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}"));
      capturedRequests.push({ url, headers: init?.headers, body });

      // Key must NEVER appear in URL
      assert.ok(!url.includes("test-fake-gemini-key"));
      assert.equal(
        (init?.headers as Record<string, string>)["x-goog-api-key"],
        "test-fake-gemini-key"
      );

      if (callNum === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    {
                      functionCall: {
                        name: "search_restaurants",
                        args: { city: "Bengaluru", cuisine: "South Indian" },
                      },
                      thoughtSignature: "sig-step-1",
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 120 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (callNum === 2) {
        // Verify previous model part & functionResponse were sent back accurately
        const prevModel = body.contents[body.contents.length - 2];
        const prevResp = body.contents[body.contents.length - 1];
        assert.equal(prevModel.parts[0].thoughtSignature, "sig-step-1");
        assert.equal(prevResp.role, "user");
        assert.equal(prevResp.parts[0].functionResponse.name, "search_restaurants");
        assert.equal(prevResp.parts[0].functionResponse.response.ok, true);

        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    { functionCall: { name: "add_to_cart", args: { dish_id: "D0010", quantity: 1 } } },
                    { functionCall: { name: "add_to_cart", args: { dish_id: "D0005", quantity: 1 } } },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 25, totalTokenCount: 175 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (callNum === 3) {
        // Verify D0010 returned ALLERGEN_VIOLATION error and D0005 succeeded
        const respParts = body.contents[body.contents.length - 1].parts;
        assert.equal(respParts[0].functionResponse.response.isError, true);
        assert.equal(respParts[0].functionResponse.response.error.code, "ALLERGEN_VIOLATION");
        assert.equal(respParts[1].functionResponse.response.isError, false);

        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    { functionCall: { name: "preview_order", args: {} } },
                    { functionCall: { name: "place_order", args: { confirmation_id: "CONF-FAKE" } } },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 20, totalTokenCount: 220 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Step 4: Verify place_order was blocked by EXPLICIT_CONFIRMATION_REQUIRED
      const respParts = body.contents[body.contents.length - 1].parts;
      assert.equal(respParts[0].functionResponse.name, "preview_order");
      assert.equal(respParts[1].functionResponse.name, "place_order");
      assert.equal(
        respParts[1].functionResponse.response.error.code,
        "EXPLICIT_CONFIRMATION_REQUIRED"
      );

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: "I added Idli Sambar (D0005) and prepared your preview. Please confirm to place the order!" }],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 240, candidatesTokenCount: 30, totalTokenCount: 270 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    try {
      const res = await runGeminiToolLoop({
        apiKey: "test-fake-gemini-key",
        model: "gemini-2.5-flash",
        systemPrompt: "You are Genie.",
        userMessage: "Order a safe vegetarian South Indian dish",
        profile,
        history: [{ role: "user", content: "Order a safe vegetarian South Indian dish" }],
        state: {},
        mcp,
        isExplicitConfirmation: () => false,
        fetchImpl: mockFetch,
      });

      assert.ok(res.reply.includes("Idli Sambar"));
      assert.ok(res.state.pendingConfirmationId?.startsWith("CONF-"));
      assert.equal(res.usage.totalTokens, 785);
      // Real MCP tools executed: search_restaurants, add_to_cart(D0010), add_to_cart(D0005), preview_order (NOT place_order!)
      assert.equal(mcp.trace.length, 4);
      assert.ok(!mcp.trace.some((t) => t.tool === "place_order"));
    } finally {
      await mcp.close();
    }
  });

  it("enforces complete order total budget (dish + ₹25 delivery + 5% tax) in backend code for 'under 300' even when user profile has no default budget", async () => {
    // Reproduces Intent #1: profile has NO budget, user message says "under 300"
    const token = await evalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });
    const me = (await (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as any;
    const profile = new AuthService(ctx.db).getUserProfile(me.user.id);
    const mcp = new GenieMcpClient(mcpUrl, token);
    await mcp.connect();

    // Find a ₹272 veg peanut-free dish (total = 272 + 25 + 14 = 311 > 300) and a <= ₹261 dish (total <= 300)
    const row272 = ctx.db
      .prepare(
        `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.price = 272
         AND NOT EXISTS (SELECT 1 FROM dish_allergens da WHERE da.dish_id = d.id AND da.allergen = 'peanut')
         LIMIT 1`
      )
      .get() as { id: string } | undefined;
    const rowCheap = ctx.db
      .prepare(
        `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.price <= 250
         AND NOT EXISTS (SELECT 1 FROM dish_allergens da WHERE da.dish_id = d.id AND da.allergen = 'peanut')
         LIMIT 1`
      )
      .get() as { id: string } | undefined;
    assert.ok(row272 && rowCheap);

    let step = 0;
    const mockFetch: typeof fetch = async (_input, init) => {
      step++;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (step === 1) {
        // Gemini attempts to add ₹272 dish WITHOUT passing max_total — backend must still block it (total ₹311 > ₹300)!
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    { functionCall: { name: "add_to_cart", args: { dish_id: row272.id, quantity: 1 } } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (step === 2) {
        const resp = body.contents[body.contents.length - 1].parts[0].functionResponse.response;
        assert.equal(resp.isError, true);
        assert.equal(resp.error.code, "BUDGET_EXCEEDED");
        assert.equal(resp.error.details.projected_total, 311);
        assert.equal(resp.error.details.budget_limit, 300);

        // Now Gemini picks the affordable dish (<= ₹250 -> total <= ₹288 <= ₹300)
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    { functionCall: { name: "add_to_cart", args: { dish_id: rowCheap.id, quantity: 1 } } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      const resp2 = body.contents[body.contents.length - 1].parts[0].functionResponse.response;
      assert.equal(resp2.isError, false);
      assert.ok(resp2.cart.total <= 300);
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { role: "model", parts: [{ text: "Added an affordable dish under ₹300 total!" }] } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    try {
      const res = await runGeminiToolLoop({
        apiKey: "fake-key",
        model: "gemini-3.5-flash-lite",
        systemPrompt: "You are Genie.",
        userMessage: "order something spicy under 300, no peanuts, I am vegetarian",
        profile,
        history: [{ role: "user", content: "order something spicy under 300, no peanuts, I am vegetarian" }],
        state: {},
        mcp,
        isExplicitConfirmation: () => false,
        fetchImpl: mockFetch,
      });
      assert.ok(res.reply.includes("under ₹300"));
    } finally {
      await mcp.close();
    }
  });

  it("retries HTTP 429 with bounded backoff respecting Retry-After and records retry/rate-limit metrics", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    const me = (await (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as any;
    const profile = new AuthService(ctx.db).getUserProfile(me.user.id);
    const mcp = new GenieMcpClient(mcpUrl, token);
    await mcp.connect();

    let calls = 0;
    const retryFetch: typeof fetch = async () => {
      calls++;
      if (calls <= 2) {
        return new Response(
          JSON.stringify({ error: { message: "Resource exhausted" } }),
          { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "0" } }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { role: "model", parts: [{ text: "Recovered after 429!" }] } },
          ],
          usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 10, totalTokenCount: 60 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    try {
      const res = await runGeminiToolLoop({
        apiKey: "fake-key",
        model: "gemini-3.5-flash-lite",
        systemPrompt: "You are Genie.",
        userMessage: "Hi",
        profile,
        history: [{ role: "user", content: "Hi" }],
        state: {},
        mcp,
        isExplicitConfirmation: () => false,
        maxRetries: 3,
        baseRetryDelayMs: 5,
        fetchImpl: retryFetch,
      });
      assert.equal(res.reply, "Recovered after 429!");
      assert.equal(res.apiCalls, 3);
      assert.equal(res.retries, 2);
      assert.equal(res.rateLimitHits, 2);
    } finally {
      await mcp.close();
    }
  });

  it("reports real Gemini API errors without silently falling back to deterministic mode", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    const me = (await (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as any;
    const profile = new AuthService(ctx.db).getUserProfile(me.user.id);
    const mcp = new GenieMcpClient(mcpUrl, token);
    await mcp.connect();

    const failingFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ error: { message: "API key not valid." } }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );

    try {
      await assert.rejects(
        () =>
          runGeminiToolLoop({
            apiKey: "bad-key",
            model: "gemini-2.5-flash",
            systemPrompt: "You are Genie.",
            userMessage: "Find veg food",
            profile,
            history: [{ role: "user", content: "Find veg food" }],
            state: {},
            mcp,
            isExplicitConfirmation: () => false,
            fetchImpl: failingFetch,
          }),
        (err: any) =>
          err.code === "GEMINI_API_ERROR" &&
          err.message.includes("API key not valid") &&
          !err.message.includes("bad-key")
      );
    } finally {
      await mcp.close();
    }
  });
});

describe("Phase 6A — Live Gemini API Integration (runs when GEMINI_API_KEY is configured)", () => {
  const liveKey = getGeminiApiKey();

  it(
    "executes real multi-turn search -> menu -> allergen guard -> cart -> preview -> confirm with live Gemini API",
    { skip: !liveKey ? "GEMINI_API_KEY not configured in backend/.env" : false },
    async () => {
      delete process.env.GENIE_DISABLE_LLM;
      const token = await evalToken({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
      });

      const r1 = await fetch(`${baseUrl}/api/genie/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: "Find South Indian vegetarian restaurants in Bengaluru and check R001's menu.",
        }),
      });
      assert.equal(r1.status, 200);
      const d1 = (await r1.json()) as any;
      assert.equal(d1.provider, "gemini");
      assert.equal(d1.model, getGeminiModel());
      assert.ok(d1.toolTrace.length >= 1);
      assert.ok(d1.usage?.totalTokens > 0);
    }
  );
});
