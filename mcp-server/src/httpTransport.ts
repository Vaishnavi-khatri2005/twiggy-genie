import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createTwiggyMcpServer } from "./server.js";
import type { TwiggyServices } from "./types.js";

interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
  };
}

interface McpSessionEntry {
  userId: string;
  server: McpServer;
  transport: StreamableHTTPServerTransport;
}

export interface TwiggyMcpRouterHandle {
  router: Router;
  closeAllSessions: () => Promise<void>;
}

export function createTwiggyMcpRouter(
  services: TwiggyServices
): TwiggyMcpRouterHandle {
  const router = Router();
  const sessions = new Map<string, McpSessionEntry>();

  const handleMcpRequest = async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: valid Bearer token required" },
        id: null,
      });
      return;
    }

    const sessionIdHeader = req.headers["mcp-session-id"];
    const sessionId =
      typeof sessionIdHeader === "string" ? sessionIdHeader.trim() : undefined;

    try {
      // Existing session lookup with strict user ownership check
      if (sessionId) {
        const entry = sessions.get(sessionId);
        if (!entry) {
          res.status(404).json({
            jsonrpc: "2.0",
            error: { code: -32000, message: "MCP session not found or expired" },
            id: null,
          });
          return;
        }
        if (entry.userId !== userId) {
          res.status(403).json({
            jsonrpc: "2.0",
            error: {
              code: -32003,
              message: "Forbidden: MCP session does not belong to authenticated user",
            },
            id: null,
          });
          return;
        }

        await entry.transport.handleRequest(req, res, req.body);
        return;
      }

      // New session initialization on POST
      if (req.method === "POST" && isInitializeRequest(req.body)) {
        const mcpServer = createTwiggyMcpServer(userId, services);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          onsessioninitialized: (newSessionId) => {
            sessions.set(newSessionId, {
              userId,
              server: mcpServer,
              transport,
            });
          },
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            sessions.delete(transport.sessionId);
          }
        };

        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      }

      res.status(400).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: "Bad Request: missing mcp-session-id or valid initialize request",
        },
        id: null,
      });
    } catch (err) {
      console.error("MCP transport error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal MCP server error" },
          id: null,
        });
      }
    }
  };

  router.post("/", handleMcpRequest);
  router.get("/", handleMcpRequest);
  router.delete("/", handleMcpRequest);

  return {
    router,
    closeAllSessions: async () => {
      const entries = [...sessions.values()];
      sessions.clear();
      await Promise.allSettled(
        entries.map(async (e) => {
          await e.transport.close();
          await e.server.close();
        })
      );
    },
  };
}
