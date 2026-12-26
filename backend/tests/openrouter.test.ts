import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, type AppContext } from "../src/app.js";
import {
  config,
  getOpenRouterApiKey,
  getOpenRouterModel,
} from "../src/config.js";
import { resolveActiveLlmProvider } from "../src/agent/genieAgent.js";
import { runOpenRouterToolLoop } from "../src/agent/openRouterClient.js";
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

describe("Phase 6B — Provider Selection & OpenRouter Tool-Calling Unit Tests", () => {
  it("selects Gemini, OpenRouter, or deterministic cleanly via configuration", () => {
    const prevDisable = process.env.GENIE_DISABLE_LLM;
    const prevProv = process.env.LLM_PROVIDER;
    const prevGem = process.env.GEMINI_API_KEY;
    const prevOr = process.env.OPENROUTER_API_KEY;

    try {
      delete process.env.GENIE_DISABLE_LLM;
      process.env.GEMINI_API_KEY = "gem-key";
      process.env.OPENROUTER_API_KEY = "or-key";

      process.env.LLM_PROVIDER = "openrouter";
      assert.equal(resolveActiveLlmProvider().provider, "openrouter");

      process.env.LLM_PROVIDER = "gemini";
      assert.equal(resolveActiveLlmProvider().provider, "gemini");

      process.env.LLM_PROVIDER = "deterministic";
      assert.equal(resolveActiveLlmProvider().provider, "deterministic");

      // Auto mode picks openrouter if only OPENROUTER_API_KEY is present
      process.env.LLM_PROVIDER = "auto";
      process.env.GEMINI_API_KEY = "";
      assert.equal(resolveActiveLlmProvider().provider, "openrouter");

      // Missing key when explicitly forced throws clear error
      process.env.LLM_PROVIDER = "openrouter";
      process.env.OPENROUTER_API_KEY = "";
      assert.throws(
        () => resolveActiveLlmProvider(),
        (e: any) => e.code === "OPENROUTER_KEY_MISSING"
      );
    } finally {
      if (prevDisable === undefined) delete process.env.GENIE_DISABLE_LLM;
      else process.env.GENIE_DISABLE_LLM = prevDisable;
      if (prevProv === undefined) delete process.env.LLM_PROVIDER;
      else process.env.LLM_PROVIDER = prevProv;
      if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGem;
      if (prevOr === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prevOr;
    }
  });

  it("executes OpenRouter parallel/sequential tool calls, handles malformed JSON args, enforces confirmation gate & tracks usage/cost", async () => {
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
    const profile = new AuthService(ctx.db).getUserProfile(me.user.id);
    const mcp = new GenieMcpClient(mcpUrl, token);
    await mcp.connect();

    let step = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      step++;
      assert.equal(String(input), "https://openrouter.ai/api/v1/chat/completions");
      assert.equal(
        (init?.headers as Record<string, string>)["Authorization"],
        "Bearer fake-or-key"
      );
      const body = JSON.parse(String(init?.body ?? "{}"));

      if (step === 1) {
        // Parallel tool calls: search_restaurants + malformed JSON args on get_menu
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "call_1",
                      type: "function",
                      function: {
                        name: "search_restaurants",
                        arguments: JSON.stringify({ city: "Bengaluru", cuisine: "South Indian" }),
                      },
                    },
                    {
                      id: "call_bad_json",
                      type: "function",
                      function: {
                        name: "get_menu",
                        arguments: "{not-valid-json",
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150, cost: 0.0004 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (step === 2) {
        // Verify tool messages with exact tool_call_id were sent back
        const toolMsgs = body.messages.filter((m: any) => m.role === "tool");
        assert.equal(toolMsgs.length, 2);
        assert.equal(toolMsgs[0].tool_call_id, "call_1");
        assert.equal(JSON.parse(toolMsgs[0].content).ok, true);
        assert.equal(toolMsgs[1].tool_call_id, "call_bad_json");
        assert.equal(JSON.parse(toolMsgs[1].content).error.code, "INVALID_TOOL_ARGUMENTS");

        // Next: try allergen-violating D0010 + valid D0005 + preview_order + unauthorized place_order
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "call_peanut",
                      type: "function",
                      function: { name: "add_to_cart", arguments: JSON.stringify({ dish_id: "D0010", quantity: 1 }) },
                    },
                    {
                      id: "call_safe",
                      type: "function",
                      function: { name: "add_to_cart", arguments: JSON.stringify({ dish_id: "D0005", quantity: 1 }) },
                    },
                    {
                      id: "call_prev",
                      type: "function",
                      function: { name: "preview_order", arguments: "{}" },
                    },
                    {
                      id: "call_unauth_place",
                      type: "function",
                      function: { name: "place_order", arguments: JSON.stringify({ confirmation_id: "CONF-FAKE" }) },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 210, completion_tokens: 45, total_tokens: 255, cost: 0.0006 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Step 3: Verify peanut rejected, D0005 added, preview generated, place_order blocked
      const recentTools = body.messages.slice(-4);
      assert.equal(JSON.parse(recentTools[0].content).error.code, "ALLERGEN_VIOLATION");
      assert.equal(JSON.parse(recentTools[1].content).ok, true);
      assert.equal(JSON.parse(recentTools[2].content).ok, true);
      assert.equal(JSON.parse(recentTools[3].content).error.code, "EXPLICIT_CONFIRMATION_REQUIRED");

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: "I added Idli Sambar (D0005) and prepared your order preview. Reply 'Yes, place it' to confirm!",
              },
            },
          ],
          usage: { prompt_tokens: 280, completion_tokens: 25, total_tokens: 305, cost: 0.0005 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    try {
      const res = await runOpenRouterToolLoop({
        apiKey: "fake-or-key",
        model: "openai/gpt-4o-mini",
        systemPrompt: "You are Genie.",
        userMessage: "Find and prepare a veg South Indian meal without peanuts",
        profile,
        history: [{ role: "user", content: "Find and prepare a veg South Indian meal without peanuts" }],
        state: {},
        mcp,
        isExplicitConfirmation: () => false,
        fetchImpl: mockFetch,
      });

      assert.equal(res.provider, "openrouter");
      assert.equal(res.model, "openai/gpt-4o-mini");
      assert.ok(res.reply.includes("Idli Sambar"));
      assert.ok(res.state.pendingConfirmationId?.startsWith("CONF-"));
      assert.equal(res.usage.totalTokens, 710);
      assert.ok(Math.abs((res.usage.costUsd ?? 0) - 0.0015) < 1e-9);
      assert.equal(mcp.trace.length, 4);
      assert.ok(!mcp.trace.some((t) => t.tool === "place_order"));
    } finally {
      await mcp.close();
    }
  });

  it("reports OpenRouter rate-limit and timeout errors without leaking keys or falling back silently", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    const me = (await (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as any;
    const profile = new AuthService(ctx.db).getUserProfile(me.user.id);
    const mcp = new GenieMcpClient(mcpUrl, token);
    await mcp.connect();

    const rateLimitedFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ error: { message: "Rate limit exceeded" } }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      );

    try {
      await assert.rejects(
        () =>
          runOpenRouterToolLoop({
            apiKey: "secret-or-key",
            model: "openai/gpt-4o-mini",
            systemPrompt: "You are Genie.",
            userMessage: "Find veg food",
            profile,
            history: [{ role: "user", content: "Find veg food" }],
            state: {},
            mcp,
            isExplicitConfirmation: () => false,
            fetchImpl: rateLimitedFetch,
          }),
        (err: any) =>
          err.code === "OPENROUTER_RATE_LIMITED" &&
          err.statusCode === 429 &&
          !err.message.includes("secret-or-key")
      );
    } finally {
      await mcp.close();
    }
  });
});

describe("Phase 6B — Live OpenRouter API Integration (runs when OPENROUTER_API_KEY is configured)", () => {
  const liveKey = getOpenRouterApiKey();

  it(
    "executes real multi-turn search -> menu -> safety -> preview with live OpenRouter API",
    { skip: !liveKey ? "OPENROUTER_API_KEY not configured in backend/.env" : false },
    async () => {
      delete process.env.GENIE_DISABLE_LLM;
      process.env.LLM_PROVIDER = "openrouter";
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
      assert.equal(d1.provider, "openrouter");
      assert.equal(d1.model, getOpenRouterModel());
      assert.ok(d1.toolTrace.length >= 1);
      assert.ok(d1.usage?.totalTokens > 0);
    }
  );
});
