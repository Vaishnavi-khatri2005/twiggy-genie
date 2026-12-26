import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";
import { openDatabase } from "./db/connection.js";
import { seedFromDataset, type SeedResult } from "./db/seed.js";
import { AuthService } from "./services/authService.js";
import { CatalogService } from "./services/catalogService.js";
import { CartService } from "./services/cartService.js";
import { OrderSimulator } from "./services/orderSimulator.js";
import { OrderService } from "./services/orderService.js";
import { createAuthRoutes } from "./routes/authRoutes.js";
import { createProfileRoutes } from "./routes/profileRoutes.js";
import { createCatalogRoutes } from "./routes/catalogRoutes.js";
import { createCartRoutes } from "./routes/cartRoutes.js";
import { createOrderRoutes } from "./routes/orderRoutes.js";
import { createGenieRoutes } from "./routes/genieRoutes.js";
import { ConversationStore } from "./agent/conversationStore.js";
import { GenieAgent } from "./agent/genieAgent.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requireAuth } from "./middleware/auth.js";
import {
  createRateLimiter,
  csrfProtection,
  getAllowedOrigins,
} from "./middleware/security.js";
import { checkDishSafety } from "./services/dietaryGuard.js";
import { createTwiggyMcpRouter } from "twiggy-mcp-server";
import { AppError } from "./errors.js";

export interface AppOptions {
  dbPath?: string;
  datasetDir?: string;
  orderSimIntervalMs?: number;
  confirmationTtlMins?: number;
  highValueThresholdInr?: number;
  autoSeed?: boolean;
}

export interface AppContext {
  app: Express;
  db: DatabaseSync;
  simulator: OrderSimulator;
  seedResult: SeedResult | null;
  closeMcpSessions: () => Promise<void>;
}

export function createApp(options: AppOptions = {}): AppContext {
  const dbPath = options.dbPath ?? config.dbPath;
  const datasetDir = options.datasetDir ?? config.datasetDir;
  const orderSimIntervalMs =
    options.orderSimIntervalMs ?? config.orderSimIntervalMs;

  const db = openDatabase(dbPath);
  let seedResult: SeedResult | null = null;
  if (options.autoSeed !== false) {
    const countRow = db
      .prepare("SELECT COUNT(*) as c FROM restaurants")
      .get() as { c: number };
    if (countRow.c === 0) {
      seedResult = seedFromDataset(db, datasetDir);
    }
  }

  const authService = new AuthService(db);
  const catalogService = new CatalogService(db);
  const cartService = new CartService(db, authService, catalogService);
  const simulator = new OrderSimulator(db, orderSimIntervalMs);
  simulator.resumeActiveOrders();
  const orderService = new OrderService(
    db,
    authService,
    catalogService,
    cartService,
    simulator,
    {
      confirmationTtlMins: options.confirmationTtlMins,
      highValueThresholdInr: options.highValueThresholdInr,
    }
  );

  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet({ contentSecurityPolicy: false }));
  const allowedOrigins = getAllowedOrigins();
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.has(origin)) {
          cb(null, true);
        } else {
          cb(new AppError(403, "CORS_REJECTED", `Origin '${origin}' is not allowed`));
        }
      },
      credentials: true,
      exposedHeaders: ["Mcp-Session-Id"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "Mcp-Session-Id",
        "Last-Event-ID",
      ],
    })
  );
  app.use(express.json({ limit: "256kb" }));
  app.use(csrfProtection);

  const authRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });
  const genieRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 120 });
  app.use("/api/auth/login", authRateLimiter);
  app.use("/api/auth/register", authRateLimiter);
  app.use("/api/genie", genieRateLimiter);

  app.get("/api/health", (_req, res) => {
    const restCount = (
      db.prepare("SELECT COUNT(*) as c FROM restaurants").get() as { c: number }
    ).c;
    const dishCount = (
      db.prepare("SELECT COUNT(*) as c FROM dishes").get() as { c: number }
    ).c;
    res.status(200).json({
      status: "ok",
      service: "twiggy-commerce-backend",
      mcp_endpoint: "/mcp",
      restaurants: restCount,
      dishes: dishCount,
    });
  });

  const mcpHandle = createTwiggyMcpRouter({
    authService,
    catalogService,
    cartService,
    orderService,
    checkDishSafety,
  });
  app.use("/mcp", requireAuth, mcpHandle.router);

  const conversationStore = new ConversationStore(db);
  const genieAgent = new GenieAgent(
    authService,
    cartService,
    orderService,
    conversationStore
  );

  app.use("/api", createAuthRoutes(authService));
  app.use("/api", createProfileRoutes(authService));
  app.use("/api", createCatalogRoutes(catalogService, authService));
  app.use("/api", createCartRoutes(cartService));
  app.use("/api", createOrderRoutes(orderService));
  app.use("/api", createGenieRoutes(genieAgent, conversationStore));

  // Serve built Genie React SPA on same origin when genie-frontend/dist exists
  const frontendDistDir = process.env.FRONTEND_DIST_DIR
    ? path.resolve(process.env.FRONTEND_DIST_DIR)
    : path.resolve(config.datasetDir, "..", "..", "genie-frontend", "dist");

  if (fs.existsSync(path.join(frontendDistDir, "index.html"))) {
    app.use(express.static(frontendDistDir));
    app.get(/^(?!\/api(?:\/|$)|\/mcp(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(frontendDistDir, "index.html"));
    });
  }

  app.use((_req, _res, next) => {
    next(new AppError(404, "NOT_FOUND", "Endpoint not found"));
  });

  app.use(errorHandler);

  return {
    app,
    db,
    simulator,
    seedResult,
    closeMcpSessions: mcpHandle.closeAllSessions,
  };
}
