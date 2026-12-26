import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { AppError } from "../errors.js";

export interface AuthTokenPayload {
  sub: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
      };
      authToken?: string;
    }
  }
}

export const AUTH_COOKIE_NAME = "twiggy_token";

export function signAccessToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[AUTH_COOKIE_NAME] || null;
}

export function setAuthCookie(res: Response, token: string): void {
  const isProd = config.nodeEnv === "production";
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: isProd ? config.cookieSameSite : "lax",
    secure: isProd || config.cookieSameSite === "none",
    maxAge: 24 * 60 * 60 * 1000,
    path: "/",
  });
}

export function clearAuthCookie(res: Response): void {
  const isProd = config.nodeEnv === "production";
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: isProd ? config.cookieSameSite : "lax",
    secure: isProd || config.cookieSameSite === "none",
    path: "/",
  });
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    next(new AppError(401, "UNAUTHORIZED", "Missing or invalid authentication token"));
    return;
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret) as AuthTokenPayload;
    if (!decoded?.sub || !decoded?.email) {
      next(new AppError(401, "UNAUTHORIZED", "Malformed authentication token"));
      return;
    }
    req.user = { id: decoded.sub, email: decoded.email };
    req.authToken = token;
    next();
  } catch {
    next(new AppError(401, "UNAUTHORIZED", "Invalid or expired authentication token"));
  }
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret) as AuthTokenPayload;
    if (decoded?.sub && decoded?.email) {
      req.user = { id: decoded.sub, email: decoded.email };
      req.authToken = token;
    }
  } catch {
    // Ignore invalid token on optional routes
  }
  next();
}
