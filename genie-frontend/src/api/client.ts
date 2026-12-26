import type {
  Cart,
  ChatMessage,
  Conversation,
  Order,
  ToolTraceEntry,
  UserAddress,
  UserProfile,
} from "../types";

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers ?? {}),
    },
  });

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  // Auth (uses HttpOnly cookie; JWT is never stored in browser JS)
  me: () => request<{ user: UserProfile }>("/api/auth/me"),
  login: (email: string, password: string) =>
    request<{ user: UserProfile }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (payload: {
    name: string;
    email: string;
    password: string;
    diet: string;
    allergens: string[];
    city: string;
    budget: number | null;
    address: { label: string; addressLine: string; city: string };
  }) =>
    request<{ user: UserProfile }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),

  // Profile & Addresses
  updateProfile: (payload: {
    name?: string;
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number | null;
  }) =>
    request<{ user: UserProfile }>("/api/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  addAddress: (payload: {
    label: string;
    addressLine: string;
    city: string;
    isDefault?: boolean;
  }) =>
    request<{ address: UserAddress }>("/api/addresses", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteAddress: (id: string) =>
    request<void>(`/api/addresses/${id}`, { method: "DELETE" }),

  // Cart
  getCart: () => request<{ cart: Cart }>("/api/cart"),
  clearCart: () => request<{ cart: Cart }>("/api/cart", { method: "DELETE" }),

  // Orders
  listOrders: () => request<{ orders: Order[] }>("/api/orders"),
  cancelOrder: (orderId: string) =>
    request<{ order: Order }>(`/api/orders/${orderId}/cancel`, {
      method: "POST",
    }),

  // Genie Conversations
  listConversations: () =>
    request<{ conversations: Conversation[] }>("/api/genie/conversations"),
  createConversation: () =>
    request<{ conversation: Conversation }>("/api/genie/conversations", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  getConversation: (id: string) =>
    request<{ conversation: Conversation; messages: ChatMessage[] }>(
      `/api/genie/conversations/${id}`
    ),
  deleteConversation: (id: string) =>
    request<void>(`/api/genie/conversations/${id}`, { method: "DELETE" }),
};

export interface StreamCallbacks {
  onStatus?: (message: string) => void;
  onToolStart?: (tool: string, args: Record<string, unknown>, label: string) => void;
  onToolResult?: (entry: ToolTraceEntry) => void;
  onCartUpdate?: (cart: Cart) => void;
  onToken?: (chunk: string) => void;
  onDone?: (payload: {
    conversationId: string;
    messageId: string;
    reply: string;
    toolTrace: ToolTraceEntry[];
  }) => void;
  onError?: (message: string) => void;
}

export async function streamGenieChat(
  message: string,
  conversationId: string | undefined,
  callbacks: StreamCallbacks
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/genie/chat/stream`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      ...(conversationId ? { conversation_id: conversationId } : {}),
    }),
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error?.message || `Chat stream failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";

    for (const block of blocks) {
      if (!block.trim()) continue;
      let eventName = "message";
      let dataStr = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      const payload = JSON.parse(dataStr);
      switch (eventName) {
        case "status":
          callbacks.onStatus?.(payload.message);
          break;
        case "tool_start":
          callbacks.onToolStart?.(payload.tool, payload.arguments, payload.label);
          break;
        case "tool_result":
          callbacks.onToolResult?.(payload);
          break;
        case "cart_update":
          callbacks.onCartUpdate?.(payload.cart);
          break;
        case "token":
          callbacks.onToken?.(payload.chunk);
          break;
        case "done":
          callbacks.onDone?.(payload);
          break;
        case "error":
          callbacks.onError?.(payload.message);
          break;
      }
    }
  }
}
