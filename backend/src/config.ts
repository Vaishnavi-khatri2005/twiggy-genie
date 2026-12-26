import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "..");

dotenv.config({ path: path.resolve(backendRoot, ".env") });

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || "development",
  jwtSecret: process.env.JWT_SECRET || "twiggy-dev-secret-change-in-production",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "24h",
  dbPath: process.env.DB_PATH
    ? path.resolve(backendRoot, process.env.DB_PATH)
    : path.resolve(backendRoot, "data", "twiggy.db"),
  datasetDir: process.env.DATASET_DIR
    ? path.resolve(backendRoot, process.env.DATASET_DIR)
    : path.resolve(backendRoot, "..", "dataset", "twiggy_genie_v1"),
  orderSimIntervalMs: Number(process.env.ORDER_SIM_INTERVAL_MS ?? 5000),
  confirmationTtlMins: Number(process.env.ORDER_CONFIRMATION_TTL_MINS ?? 10),
  highValueThresholdInr: Number(process.env.HIGH_VALUE_THRESHOLD_INR ?? 2000),
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  openRouterApiKey: process.env.OPENROUTER_API_KEY || "",
  openRouterModel: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
  frontendOrigin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
  cookieSameSite: (process.env.COOKIE_SAME_SITE === "none" ? "none" : "lax") as
    | "lax"
    | "none",
};

export function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY ?? config.geminiApiKey ?? "").trim();
}

export function getGeminiModel(): string {
  return (process.env.GEMINI_MODEL ?? config.geminiModel ?? "gemini-3.5-flash-lite").trim();
}

export function getOpenRouterApiKey(): string {
  return (process.env.OPENROUTER_API_KEY ?? config.openRouterApiKey ?? "").trim();
}

export function getOpenRouterModel(): string {
  return (
    process.env.OPENROUTER_MODEL ??
    config.openRouterModel ??
    "openai/gpt-4o-mini"
  ).trim();
}

export function getConfiguredLlmProvider():
  | "auto"
  | "gemini"
  | "openrouter"
  | "deterministic" {
  const raw = (process.env.LLM_PROVIDER ?? "auto").trim().toLowerCase();
  if (raw === "gemini" || raw === "openrouter" || raw === "deterministic") {
    return raw;
  }
  return "auto";
}
