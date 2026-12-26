import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import type { AuthService } from "../services/authService.js";

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().int().positive().nullable().optional(),
});

const addAddressSchema = z.object({
  label: z.string().trim().min(1).max(60).default("Home"),
  addressLine: z.string().trim().min(3).max(300),
  city: z.string().trim().min(1),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  isDefault: z.boolean().optional(),
});

export function createProfileRoutes(authService: AuthService): Router {
  const router = Router();

  router.get("/profile", requireAuth, (req, res, next) => {
    try {
      const user = authService.getUserProfile(req.user!.id);
      res.status(200).json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.put("/profile", requireAuth, (req, res, next) => {
    try {
      const body = updateProfileSchema.parse(req.body ?? {});
      const user = authService.updateProfile(req.user!.id, body);
      res.status(200).json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.get("/addresses", requireAuth, (req, res, next) => {
    try {
      const addresses = authService.listAddresses(req.user!.id);
      res.status(200).json({ addresses });
    } catch (err) {
      next(err);
    }
  });

  router.post("/addresses", requireAuth, (req, res, next) => {
    try {
      const body = addAddressSchema.parse(req.body);
      const address = authService.addAddress(req.user!.id, body);
      res.status(201).json({ address });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/addresses/:id", requireAuth, (req, res, next) => {
    try {
      authService.deleteAddress(req.user!.id, String(req.params.id));
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
