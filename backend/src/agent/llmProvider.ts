import type { UserProfile } from "../services/authService.js";
import type { ConversationState } from "./conversationStore.js";
import type { GenieMcpClient } from "./mcpClient.js";

export type LlmProviderName = "gemini" | "openrouter";

export interface LlmUsage {
  promptTokens: number;
  candidateTokens: number;
  totalTokens: number;
  costUsd?: number | null;
}

export interface LlmToolLoopParams {
  apiKey: string;
  model: string;
  systemPrompt: string;
  userMessage: string;
  profile: UserProfile;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  state: ConversationState;
  mcp: GenieMcpClient;
  isExplicitConfirmation: (text: string) => boolean;
  maxSteps?: number;
  maxRetries?: number;
  baseRetryDelayMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface LlmToolLoopResult {
  reply: string;
  state: ConversationState;
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
  apiCalls?: number;
  retries?: number;
  rateLimitHits?: number;
}

/**
 * Extracts an explicit total-budget cap from a user's natural-language message
 * (e.g., "under 300", "below ₹350", "under ₹150", "max 400").
 */
export function extractBudgetCapFromMessage(text: string): number | undefined {
  const m = text.match(
    /\b(?:under|below|less\s+than|max(?:imum)?|within|budget\s+(?:of|is)?)\s*₹?\s*(\d{2,5})\b(?!\s*(?:min|mins|minutes))/i
  );
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function buildSystemInstructionWithProfile(
  systemPrompt: string,
  profile: UserProfile,
  state: ConversationState
): string {
  const stateHint = [
    state.pendingConfirmationId
      ? `Pending confirmation_id=${state.pendingConfirmationId} (total=₹${state.pendingTotalAmount ?? "?"}, requires_high_value_ack=${Boolean(state.pendingRequiresHighValueAck)}, high_value_already_warned=${Boolean(state.highValuePrompted)})`
      : "No pending order confirmation.",
    state.lastRestaurantId
      ? `Last discussed restaurant: ${state.lastRestaurantName ?? ""} (${state.lastRestaurantId})`
      : "",
    state.lastOrderId ? `Last order_id: ${state.lastOrderId}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return [
    systemPrompt,
    "",
    `Authenticated User Profile (authoritative, enforced by backend):`,
    `- city: ${profile.city}`,
    `- diet: ${profile.diet}`,
    `- allergens: ${JSON.stringify(profile.allergens)}`,
    `- budget: ${profile.budget !== null ? `₹${profile.budget}` : "none"}`,
    `- default_address: ${profile.defaultAddress ? `${profile.defaultAddress.label}: ${profile.defaultAddress.addressLine}, ${profile.defaultAddress.city}` : profile.city}`,
    `- session_context: ${stateHint}`,
  ].join("\n");
}

export function normalizeToolPayload(
  isError: boolean,
  data: unknown
): Record<string, unknown> {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return { isError, ...(data as Record<string, unknown>) };
  }
  return { isError, result: data ?? null };
}

/**
 * Shared safety-gated MCP tool executor used by both Gemini and OpenRouter.
 * Enforces explicit order confirmation and high-value (> ₹2,000) acknowledgement
 * in code before invoking place_order, and synchronizes conversation state.
 */
export async function executeGuardedMcpToolCall(params: {
  toolName: string;
  args: Record<string, unknown>;
  userMessage: string;
  state: ConversationState;
  mcp: GenieMcpClient;
  isExplicitConfirmation: (text: string) => boolean;
}): Promise<Record<string, unknown>> {
  const { toolName, args, userMessage, state, mcp, isExplicitConfirmation } = params;

  if (toolName === "place_order" && !isExplicitConfirmation(userMessage)) {
    return {
      isError: true,
      ok: false,
      error: {
        code: "EXPLICIT_CONFIRMATION_REQUIRED",
        message:
          "Blocked: the user has not explicitly confirmed placing this order. Display the preview_order summary and ask for explicit confirmation first.",
      },
    };
  }

  if (
    toolName === "place_order" &&
    state.pendingRequiresHighValueAck &&
    !state.highValuePrompted
  ) {
    return {
      isError: true,
      ok: false,
      error: {
        code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
        message:
          "Blocked: this order exceeds ₹2,000. Explicitly warn the user about the high-value total and ask for high-value acknowledgement before calling place_order.",
      },
    };
  }

  const effectiveArgs: Record<string, unknown> = { ...args };
  if (toolName === "add_to_cart") {
    const msgBudget = extractBudgetCapFromMessage(userMessage);
    if (msgBudget !== undefined) {
      const existingMax =
        typeof effectiveArgs.max_total === "number" && effectiveArgs.max_total > 0
          ? effectiveArgs.max_total
          : undefined;
      effectiveArgs.max_total =
        existingMax !== undefined ? Math.min(existingMax, msgBudget) : msgBudget;
    }
  }

  const result = await mcp.callTool(toolName, effectiveArgs);

  if (toolName === "get_menu" && !result.isError && result.data?.restaurant) {
    state.lastRestaurantId = result.data.restaurant.restaurant_id;
    state.lastRestaurantName = result.data.restaurant.name;
  }
  if (toolName === "add_to_cart" && !result.isError && result.data?.cart) {
    state.pendingConfirmationId = undefined;
    state.pendingRequiresHighValueAck = false;
    state.highValuePrompted = false;
    if (typeof args.dish_id === "string") {
      state.lastAddedDishId = args.dish_id;
    }
  }
  if (toolName === "preview_order" && !result.isError && result.data?.preview) {
    state.pendingConfirmationId = result.data.preview.confirmation_id;
    state.pendingRequiresHighValueAck = Boolean(
      result.data.preview.requires_high_value_ack
    );
    state.pendingTotalAmount = result.data.preview.total_amount;
    state.highValuePrompted = Boolean(result.data.preview.requires_high_value_ack);
  }
  if (toolName === "place_order" && !result.isError && result.data?.order) {
    state.lastOrderId = result.data.order.id;
    state.pendingConfirmationId = undefined;
    state.pendingRequiresHighValueAck = false;
    state.highValuePrompted = false;
  }

  return normalizeToolPayload(result.isError, result.data);
}
