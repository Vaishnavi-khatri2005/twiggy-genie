import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import type { ConversationStore } from "../agent/conversationStore.js";
import type { GenieAgent } from "../agent/genieAgent.js";

const chatSchema = z.object({
  conversation_id: z.string().trim().min(1).optional(),
  message: z.string().trim().min(1).max(2000),
});

function writeSse(res: any, event: string, data: unknown): void {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function createGenieRoutes(
  genieAgent: GenieAgent,
  store: ConversationStore
): Router {
  const router = Router();

  router.get("/genie/conversations", requireAuth, (req, res, next) => {
    try {
      const conversations = store.listConversations(req.user!.id);
      res.status(200).json({ conversations });
    } catch (err) {
      next(err);
    }
  });

  router.post("/genie/conversations", requireAuth, (req, res, next) => {
    try {
      const title =
        typeof req.body?.title === "string" && req.body.title.trim()
          ? req.body.title.trim().slice(0, 80)
          : "New Chat";
      const conversation = store.createConversation(req.user!.id, title);
      res.status(201).json({ conversation });
    } catch (err) {
      next(err);
    }
  });

  router.get("/genie/conversations/:id", requireAuth, (req, res, next) => {
    try {
      const convId = String(req.params.id);
      const conversation = store.getConversation(req.user!.id, convId);
      const messages = store.getMessages(req.user!.id, convId);
      res.status(200).json({ conversation, messages });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/genie/conversations/:id", requireAuth, (req, res, next) => {
    try {
      store.deleteConversation(req.user!.id, String(req.params.id));
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  // Non-streaming JSON chat endpoint (useful for clients & automated tests)
  router.post("/genie/chat", requireAuth, async (req, res, next) => {
    try {
      const body = chatSchema.parse(req.body);
      const mcpUrl = `${req.protocol}://${req.get("host")}/mcp`;
      const result = await genieAgent.chat({
        userId: req.user!.id,
        bearerToken: req.authToken!,
        mcpUrl,
        conversationId: body.conversation_id,
        message: body.message,
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Server-Sent Events (SSE) streaming chat endpoint
  router.post("/genie/chat/stream", requireAuth, async (req, res, next) => {
    let body: z.infer<typeof chatSchema>;
    try {
      body = chatSchema.parse(req.body);
    } catch (err) {
      next(err);
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const mcpUrl = `${req.protocol}://${req.get("host")}/mcp`;

    try {
      const result = await genieAgent.chat({
        userId: req.user!.id,
        bearerToken: req.authToken!,
        mcpUrl,
        conversationId: body.conversation_id,
        message: body.message,
        callbacks: {
          onStatus: (message) => writeSse(res, "status", { message }),
          onToolStart: (tool, args, label) =>
            writeSse(res, "tool_start", { tool, arguments: args, label }),
          onToolResult: (entry) => writeSse(res, "tool_result", entry),
          onCartUpdate: (cart) => writeSse(res, "cart_update", { cart }),
          onToken: (chunk) => writeSse(res, "token", { chunk }),
        },
      });

      writeSse(res, "done", {
        conversationId: result.conversationId,
        messageId: result.messageId,
        reply: result.reply,
        toolTrace: result.toolTrace,
        provider: result.provider,
        pendingConfirmationId: result.state.pendingConfirmationId ?? null,
      });
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Genie failed to process message";
      writeSse(res, "error", { message });
      res.end();
    }
  });

  return router;
}
