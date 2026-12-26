import { AppError } from "../errors.js";
import {
  buildSystemInstructionWithProfile,
  executeGuardedMcpToolCall,
  type LlmToolLoopParams,
  type LlmToolLoopResult,
  type LlmUsage,
} from "./llmProvider.js";

export type GeminiUsage = LlmUsage;
export type GeminiToolLoopResult = LlmToolLoopResult;

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

/**
 * Recursively strips JSON Schema Draft-07 keywords unsupported by Gemini's
 * functionDeclarations parameter schema ($schema, additionalProperties, default,
 * exclusiveMinimum, minLength, etc.) while preserving type, description,
 * properties, required, enum, and items.
 */
export function sanitizeSchemaForGemini(
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!schema || typeof schema !== "object") {
    return { type: "object", properties: {} };
  }

  const out: Record<string, unknown> = {};
  if (typeof schema.type === "string") {
    out.type = schema.type;
  }
  if (typeof schema.description === "string") {
    out.description = schema.description;
  }
  if (Array.isArray(schema.enum)) {
    out.enum = schema.enum;
  }
  if (Array.isArray(schema.required) && schema.required.length > 0) {
    out.required = schema.required;
  }

  if (schema.properties && typeof schema.properties === "object") {
    const cleanProps: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema.properties as Record<string, unknown>)) {
      if (v && typeof v === "object") {
        cleanProps[k] = sanitizeSchemaForGemini(v as Record<string, unknown>);
      }
    }
    out.properties = cleanProps;
  } else if (out.type === "object") {
    out.properties = {};
  }

  if (schema.items && typeof schema.items === "object") {
    out.items = sanitizeSchemaForGemini(schema.items as Record<string, unknown>);
  }

  return out;
}

function parseRetryDelayMs(res: Response, json: any): number | null {
  const retryAfter = res.headers.get("retry-after");
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs * 1000);
    const dt = Date.parse(retryAfter);
    if (!Number.isNaN(dt)) return Math.max(0, dt - Date.now());
  }

  const details = json?.error?.details;
  if (Array.isArray(details)) {
    for (const d of details) {
      if (typeof d?.retryDelay === "string") {
        const m = d.retryDelay.match(/^(\d+(?:\.\d+)?)s$/);
        if (m) return Math.ceil(Number(m[1]) * 1000);
      }
    }
  }

  const msg = String(json?.error?.message ?? "");
  const msgMatch = msg.match(/retry\s+in\s+(\d+(?:\.\d+)?)s/i);
  if (msgMatch) return Math.ceil(Number(msgMatch[1]) * 1000);

  return null;
}

export async function runGeminiToolLoop(
  params: LlmToolLoopParams
): Promise<GeminiToolLoopResult> {
  const {
    apiKey,
    model,
    systemPrompt,
    userMessage,
    profile,
    history,
    state,
    mcp,
    isExplicitConfirmation,
    maxSteps = 10,
    maxRetries = 3,
    baseRetryDelayMs = 4000,
    fetchImpl = fetch,
  } = params;

  const mcpTools = await mcp.listTools();
  const functionDeclarations = mcpTools.map((t) => ({
    name: t.name,
    description: t.description ?? "",
    parameters: sanitizeSchemaForGemini(
      t.inputSchema as Record<string, unknown> | undefined
    ),
  }));

  const fullSystemInstruction = buildSystemInstructionWithProfile(
    systemPrompt,
    profile,
    state
  );

  const contents: GeminiContent[] = history.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const usage: GeminiUsage = {
    promptTokens: 0,
    candidateTokens: 0,
    totalTokens: 0,
  };

  // Pass API key exclusively via x-goog-api-key header (never in URL or error logs)
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  let apiCalls = 0;
  let retries = 0;
  let rateLimitHits = 0;

  for (let step = 0; step < maxSteps; step++) {
    let res!: Response;
    let rawBody = "";
    let json: any = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      apiCalls++;
      try {
        res = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: fullSystemInstruction }],
            },
            contents,
            tools: [{ functionDeclarations }],
            generationConfig: {
              temperature: 0.2,
            },
          }),
        });
      } catch (networkErr) {
        const msg =
          networkErr instanceof Error ? networkErr.message : "Network error";
        throw new AppError(
          502,
          "GEMINI_API_ERROR",
          `Failed to reach Gemini API (${model}): ${msg}`
        );
      }

      rawBody = await res.text();
      try {
        json = rawBody ? JSON.parse(rawBody) : null;
      } catch {
        json = null;
      }

      if (res.status === 429 || res.status === 503) {
        if (res.status === 429) rateLimitHits++;
        if (attempt < maxRetries) {
          retries++;
          const hintedMs = parseRetryDelayMs(res, json);
          const expMs = baseRetryDelayMs * Math.pow(2, attempt);
          const jitterMs = Math.floor(Math.random() * 1000);
          const waitMs = Math.min(35_000, Math.max(hintedMs ?? 0, expMs) + jitterMs);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
      }
      break;
    }

    if (!res.ok) {
      const apiMsg =
        json?.error?.message ||
        json?.message ||
        `HTTP ${res.status} ${res.statusText}`;
      const statusCode = res.status === 429 ? 429 : 502;
      throw new AppError(
        statusCode,
        res.status === 429 ? "GEMINI_RATE_LIMITED" : "GEMINI_API_ERROR",
        `Gemini API error (${model}, HTTP ${res.status}): ${apiMsg}`,
        { apiCalls, retries, rateLimitHits }
      );
    }

    if (json?.usageMetadata) {
      usage.promptTokens += Number(json.usageMetadata.promptTokenCount || 0);
      usage.candidateTokens += Number(
        json.usageMetadata.candidatesTokenCount || 0
      );
      usage.totalTokens += Number(json.usageMetadata.totalTokenCount || 0);
    }

    const candidate = json?.candidates?.[0];
    const modelParts: GeminiPart[] = candidate?.content?.parts ?? [];
    if (modelParts.length === 0) {
      const finishReason = candidate?.finishReason ?? "UNKNOWN";
      throw new AppError(
        502,
        "GEMINI_EMPTY_RESPONSE",
        `Gemini returned an empty response (finishReason: ${finishReason})`
      );
    }

    const functionCalls = modelParts
      .filter((p) => Boolean(p.functionCall))
      .map((p) => p.functionCall!);

    // Preserve exact model parts (including functionCall and thoughtSignature) in conversation history
    contents.push({ role: "model", parts: modelParts });

    if (functionCalls.length === 0) {
      const textReply = modelParts
        .filter((p) => typeof p.text === "string" && !p.thought)
        .map((p) => p.text!)
        .join("")
        .trim();

      return {
        reply: textReply || "How can I help with your order?",
        state,
        provider: "gemini",
        model,
        usage,
        apiCalls,
        retries,
        rateLimitHits,
      };
    }

    // Execute all requested MCP tools and return structured functionResponse parts
    const responseParts: GeminiPart[] = [];

    for (const fc of functionCalls) {
      const args = fc.args && typeof fc.args === "object" ? fc.args : {};
      const payload = await executeGuardedMcpToolCall({
        toolName: fc.name,
        args,
        userMessage,
        state,
        mcp,
        isExplicitConfirmation,
      });

      responseParts.push({
        functionResponse: {
          name: fc.name,
          response: payload,
        },
      });
    }

    contents.push({
      role: "user",
      parts: responseParts,
    });
  }

  throw new AppError(
    502,
    "GEMINI_MAX_STEPS_EXCEEDED",
    `Gemini exceeded the maximum of ${maxSteps} sequential tool-calling steps without returning a final response`
  );
}
