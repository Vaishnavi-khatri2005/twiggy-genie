import { AppError } from "../errors.js";
import {
  buildSystemInstructionWithProfile,
  executeGuardedMcpToolCall,
  type LlmToolLoopParams,
  type LlmToolLoopResult,
  type LlmUsage,
} from "./llmProvider.js";

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";

interface OpenRouterToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenRouterMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: OpenRouterToolCall[];
  tool_call_id?: string;
  name?: string;
}

export async function runOpenRouterToolLoop(
  params: LlmToolLoopParams
): Promise<LlmToolLoopResult> {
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
    timeoutMs = 30_000,
    fetchImpl = fetch,
  } = params;

  const mcpTools = await mcp.listTools();
  const openAiTools = mcpTools.map((t) => ({
    type: "function" as const,
    function: {
      name: t.name,
      description: t.description ?? "",
      parameters: t.inputSchema ?? { type: "object", properties: {} },
    },
  }));

  const fullSystemPrompt = buildSystemInstructionWithProfile(
    systemPrompt,
    profile,
    state
  );

  const messages: OpenRouterMessage[] = [
    { role: "system", content: fullSystemPrompt },
    ...history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
  ];

  const usage: LlmUsage = {
    promptTokens: 0,
    candidateTokens: 0,
    totalTokens: 0,
    costUsd: null,
  };

  for (let step = 0; step < maxSteps; step++) {
    let res: Response;
    try {
      res = await fetchImpl(OPENROUTER_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "http://localhost:5173",
          "X-Title": "Twiggy Genie",
        },
        body: JSON.stringify({
          model,
          messages,
          tools: openAiTools,
          tool_choice: "auto",
          temperature: 0.2,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError");
      const msg = isTimeout
        ? `Request timed out after ${timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : "Network error";
      throw new AppError(
        isTimeout ? 504 : 502,
        isTimeout ? "OPENROUTER_TIMEOUT" : "OPENROUTER_API_ERROR",
        `Failed to reach OpenRouter API (${model}): ${msg}`
      );
    }

    const rawBody = await res.text();
    let json: any = null;
    try {
      json = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      json = null;
    }

    if (!res.ok) {
      const apiMsg =
        json?.error?.message ||
        json?.message ||
        `HTTP ${res.status} ${res.statusText}`;
      const statusCode = res.status === 429 ? 429 : 502;
      throw new AppError(
        statusCode,
        res.status === 429 ? "OPENROUTER_RATE_LIMITED" : "OPENROUTER_API_ERROR",
        `OpenRouter API error (${model}, HTTP ${res.status}): ${apiMsg}`
      );
    }

    if (json?.usage) {
      usage.promptTokens += Number(json.usage.prompt_tokens || 0);
      usage.candidateTokens += Number(json.usage.completion_tokens || 0);
      usage.totalTokens += Number(json.usage.total_tokens || 0);
      if (typeof json.usage.cost === "number") {
        usage.costUsd = (usage.costUsd ?? 0) + json.usage.cost;
      }
    }

    const choiceMsg = json?.choices?.[0]?.message;
    if (!choiceMsg) {
      throw new AppError(
        502,
        "OPENROUTER_EMPTY_RESPONSE",
        "OpenRouter returned no assistant message choice"
      );
    }

    const toolCalls: OpenRouterToolCall[] = Array.isArray(choiceMsg.tool_calls)
      ? choiceMsg.tool_calls
      : [];

    messages.push({
      role: "assistant",
      content: typeof choiceMsg.content === "string" ? choiceMsg.content : null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    });

    if (toolCalls.length === 0) {
      const reply =
        typeof choiceMsg.content === "string" && choiceMsg.content.trim()
          ? choiceMsg.content.trim()
          : "How can I help with your order?";
      return {
        reply,
        state,
        provider: "openrouter",
        model,
        usage,
      };
    }

    // Execute all requested MCP tool calls and append tool messages with matching tool_call_id
    for (const tc of toolCalls) {
      const toolName = tc.function?.name;
      const rawArgs = tc.function?.arguments ?? "{}";

      let parsedArgs: Record<string, unknown>;
      try {
        const parsed = typeof rawArgs === "string" ? JSON.parse(rawArgs || "{}") : rawArgs;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Tool arguments must be a JSON object");
        }
        parsedArgs = parsed as Record<string, unknown>;
      } catch (parseErr) {
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          name: toolName,
          content: JSON.stringify({
            isError: true,
            ok: false,
            error: {
              code: "INVALID_TOOL_ARGUMENTS",
              message: `Malformed JSON arguments for '${toolName}': ${
                parseErr instanceof Error ? parseErr.message : "parse error"
              }`,
            },
          }),
        });
        continue;
      }

      const payload = await executeGuardedMcpToolCall({
        toolName,
        args: parsedArgs,
        userMessage,
        state,
        mcp,
        isExplicitConfirmation,
      });

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        name: toolName,
        content: JSON.stringify(payload),
      });
    }
  }

  throw new AppError(
    502,
    "OPENROUTER_MAX_STEPS_EXCEEDED",
    `OpenRouter exceeded the maximum of ${maxSteps} sequential tool-calling steps without returning a final response`
  );
}
