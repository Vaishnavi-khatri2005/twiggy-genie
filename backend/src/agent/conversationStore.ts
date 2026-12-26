import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import { AppError } from "../errors.js";
import type { ToolTraceEntry } from "./mcpClient.js";

export interface ConversationState {
  lastRestaurantId?: string;
  lastRestaurantName?: string;
  lastDishes?: Array<{
    dish_id: string;
    name: string;
    price: number;
    spice_level: number;
    veg_type: string;
    jain_friendly: boolean;
    restaurant_id: string;
    restaurant_name: string;
    eligible: boolean;
  }>;
  lastAddedDishId?: string;
  lastAddedDishName?: string;
  lastOrderId?: string;
  pendingConfirmationId?: string;
  pendingRequiresHighValueAck?: boolean;
  pendingTotalAmount?: number;
  highValuePrompted?: boolean;
  lastConstraints?: {
    city?: string;
    cuisine?: string;
    maxPrice?: number;
    maxEta?: number;
    minSpice?: number;
    maxSpice?: number;
    diet?: string;
  };
}

export interface ConversationDto {
  id: string;
  user_id: string;
  title: string;
  state: ConversationState;
  created_at: string;
  updated_at: string;
}

export interface ConversationMessageDto {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  tool_trace: ToolTraceEntry[];
  created_at: string;
}

export class ConversationStore {
  constructor(private readonly db: DatabaseSync) {}

  listConversations(userId: string): ConversationDto[] {
    const rows = this.db
      .prepare(
        "SELECT id, user_id, title, state_json, created_at, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC"
      )
      .all(userId) as unknown as Array<{
      id: string;
      user_id: string;
      title: string;
      state_json: string;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      title: r.title,
      state: JSON.parse(r.state_json || "{}") as ConversationState,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));
  }

  createConversation(userId: string, title = "New Chat"): ConversationDto {
    const id = `conv_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO conversations (id, user_id, title, state_json, created_at, updated_at) VALUES (?, ?, ?, '{}', ?, ?)"
      )
      .run(id, userId, title, now, now);
    return this.getConversation(userId, id);
  }

  getConversation(userId: string, conversationId: string): ConversationDto {
    const row = this.db
      .prepare(
        "SELECT id, user_id, title, state_json, created_at, updated_at FROM conversations WHERE id = ? AND user_id = ?"
      )
      .get(conversationId, userId) as
      | {
          id: string;
          user_id: string;
          title: string;
          state_json: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!row) {
      throw new AppError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
    }

    return {
      id: row.id,
      user_id: row.user_id,
      title: row.title,
      state: JSON.parse(row.state_json || "{}") as ConversationState,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  getMessages(userId: string, conversationId: string): ConversationMessageDto[] {
    this.getConversation(userId, conversationId); // enforces ownership
    const rows = this.db
      .prepare(
        "SELECT id, conversation_id, role, content, tool_trace_json, created_at FROM conversation_messages WHERE conversation_id = ? ORDER BY created_at ASC"
      )
      .all(conversationId) as unknown as Array<{
      id: string;
      conversation_id: string;
      role: "user" | "assistant";
      content: string;
      tool_trace_json: string;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      conversation_id: r.conversation_id,
      role: r.role,
      content: r.content,
      tool_trace: JSON.parse(r.tool_trace_json || "[]") as ToolTraceEntry[],
      created_at: r.created_at,
    }));
  }

  addMessage(
    userId: string,
    conversationId: string,
    role: "user" | "assistant",
    content: string,
    toolTrace: ToolTraceEntry[] = []
  ): ConversationMessageDto {
    const conv = this.getConversation(userId, conversationId);
    const id = `msg_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        "INSERT INTO conversation_messages (id, conversation_id, role, content, tool_trace_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(id, conversationId, role, content, JSON.stringify(toolTrace), now);

    // Auto-title conversation from first user message
    let nextTitle = conv.title;
    if (role === "user" && conv.title === "New Chat") {
      nextTitle = content.trim().slice(0, 48) + (content.trim().length > 48 ? "…" : "");
    }

    this.db
      .prepare("UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?")
      .run(nextTitle, now, conversationId);

    return {
      id,
      conversation_id: conversationId,
      role,
      content,
      tool_trace: toolTrace,
      created_at: now,
    };
  }

  updateState(
    userId: string,
    conversationId: string,
    patch: Partial<ConversationState>
  ): ConversationState {
    const conv = this.getConversation(userId, conversationId);
    const next: ConversationState = { ...conv.state, ...patch };
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE conversations SET state_json = ?, updated_at = ? WHERE id = ? AND user_id = ?")
      .run(JSON.stringify(next), now, conversationId, userId);
    return next;
  }

  deleteConversation(userId: string, conversationId: string): void {
    this.getConversation(userId, conversationId);
    this.db
      .prepare("DELETE FROM conversations WHERE id = ? AND user_id = ?")
      .run(conversationId, userId);
  }
}
