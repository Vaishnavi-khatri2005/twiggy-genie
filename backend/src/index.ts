import { config } from "./config.js";
import { createApp } from "./app.js";

if (
  config.nodeEnv === "production" &&
  config.jwtSecret === "twiggy-dev-secret-change-in-production"
) {
  console.error(
    "FATAL: JWT_SECRET must be set to a strong random secret when NODE_ENV=production."
  );
  process.exit(1);
}

const { app, db, simulator, seedResult, closeMcpSessions } = createApp();

if (seedResult) {
  console.log("Seeded dataset on startup:", seedResult);
}

const server = app.listen(config.port, () => {
  console.log(`Twiggy Commerce Backend listening on http://localhost:${config.port}`);
  console.log(`Twiggy MCP Streamable HTTP endpoint: http://localhost:${config.port}/mcp`);
});

async function shutdown() {
  simulator.stopAll();
  await closeMcpSessions();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
