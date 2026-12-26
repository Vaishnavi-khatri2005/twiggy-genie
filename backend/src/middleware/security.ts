import type { NextFunction, Request, Response } from "express";
import { config } from "../config.js";
import { AppError } from "../errors.js";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function getAllowedOrigins(): Set<string> {
  const origins = [
    config.frontendOrigin,
    process.env.RENDER_EXTERNAL_URL || "",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4000",
    "http://127.0.0.1:4000",
    "http://localhost:6274", // MCP Inspector default UI origin
    "http://127.0.0.1:6274",
  ].filter(Boolean);
  return new Set(origins);
}

/**
 * CSRF protection for cookie-authenticated state-changing requests.
 * Requests carrying an explicit Authorization: Bearer header are immune to browser CSRF.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    next();
    return;
  }

  // Bearer-authenticated API/MCP clients are not vulnerable to cookie CSRF
  if (req.headers.authorization?.startsWith("Bearer ")) {
    next();
    return;
  }

  // Only enforce Origin/Referer check when an auth cookie is actually present
  const cookieHeader = req.headers.cookie || "";
  if (!cookieHeader.includes("twiggy_token=")) {
    next();
    return;
  }

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const allowed = getAllowedOrigins();

  if (origin) {
    if (!allowed.has(origin)) {
      next(
        new AppError(
          403,
          "CSRF_REJECTED",
          "Cross-origin state-changing request blocked by CSRF protection"
        )
      );
      return;
    }
    next();
    return;
  }

  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!allowed.has(refOrigin)) {
        next(
          new AppError(
            403,
            "CSRF_REJECTED",
            "Cross-origin referer blocked by CSRF protection"
          )
        );
        return;
      }
      next();
      return;
    } catch {
      next(new AppError(403, "CSRF_REJECTED", "Invalid Referer header"));
      return;
    }
  }

  // Same-origin non-browser clients (e.g. curl with cookie) without Origin/Referer
  next();
}

/**
 * Lightweight sliding-window in-memory rate limiter (no external dependency).
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
}) {
  const hits = new Map<string, number[]>();

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (process.env.DISABLE_RATE_LIMIT === "true") {
      next();
      return;
    }

    const key = `${req.ip || "local"}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const timestamps = (hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= options.maxRequests) {
      next(
        new AppError(
          429,
          "RATE_LIMITED",
          "Too many requests. Please wait a moment and try again."
        )
      );
      return;
    }

    timestamps.push(now);
    hits.set(key, timestamps);
    next();
  };
}
