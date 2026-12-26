import { Router } from "express";
import { z } from "zod";
import { clearAuthCookie, requireAuth, setAuthCookie } from "../middleware/auth.js";
import type { AuthService } from "../services/authService.js";

const registerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(255),
  password: z.string().min(6).max(128),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().int().positive().nullable().optional(),
  address: z
    .object({
      label: z.string().trim().min(1).max(60).optional(),
      addressLine: z.string().trim().min(3).max(300),
      city: z.string().optional(),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    })
    .optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const evalTokenSchema = z.object({
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().int().positive().nullable().optional(),
  name: z.string().optional(),
  addressLine: z.string().optional(),
});

export function createAuthRoutes(authService: AuthService): Router {
  const router = Router();

  router.post("/auth/register", async (req, res, next) => {
    try {
      const body = registerSchema.parse(req.body);
      const result = await authService.register(body);
      setAuthCookie(res, result.token);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/login", async (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      const result = await authService.login(body.email, body.password);
      setAuthCookie(res, result.token);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/logout", (_req, res) => {
    clearAuthCookie(res);
    res.status(200).json({ ok: true });
  });

  router.get("/auth/me", requireAuth, (req, res, next) => {
    try {
      const user = authService.getUserProfile(req.user!.id);
      res.status(200).json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post("/eval/token", async (req, res, next) => {
    try {
      const body = evalTokenSchema.parse(req.body ?? {});
      const { token } = await authService.createEvalToken(body);
      res.status(201).json({ token });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
