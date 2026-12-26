import { Router } from "express";
import { z } from "zod";
import { optionalAuth } from "../middleware/auth.js";
import type { AuthService } from "../services/authService.js";
import type { CatalogService } from "../services/catalogService.js";

const optionalNumber = z.preprocess((v) => {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? v : n;
}, z.number().optional());

const optionalBool = z.preprocess((v) => {
  if (v === undefined || v === null || v === "") return undefined;
  if (v === true || v === "true" || v === "1") return true;
  if (v === false || v === "false" || v === "0") return false;
  return v;
}, z.boolean().optional());

const searchRestaurantsQuery = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  veg_type: z.string().optional(),
  diet: z.string().optional(),
  min_rating: optionalNumber,
  max_price: optionalNumber,
  max_eta: optionalNumber,
  is_open: optionalBool,
  q: z.string().optional(),
  lat: optionalNumber,
  lng: optionalNumber,
  limit: optionalNumber,
  offset: optionalNumber,
});

const menuQuery = z.object({
  veg_type: z.string().optional(),
  jain_friendly: optionalBool,
  max_price: optionalNumber,
  max_spice: optionalNumber,
  min_spice: optionalNumber,
  exclude_allergens: z.string().optional(),
  q: z.string().optional(),
  lat: optionalNumber,
  lng: optionalNumber,
});

export function createCatalogRoutes(
  catalogService: CatalogService,
  authService: AuthService
): Router {
  const router = Router();

  router.get("/restaurants", optionalAuth, (req, res, next) => {
    try {
      const q = searchRestaurantsQuery.parse(req.query);
      const userProfile = req.user ? authService.getUserProfile(req.user.id) : null;
      const result = catalogService.searchRestaurants(
        {
          city: q.city,
          cuisine: q.cuisine,
          vegType: q.veg_type,
          diet: q.diet,
          minRating: q.min_rating,
          maxPrice: q.max_price,
          maxEta: q.max_eta,
          isOpen: q.is_open,
          query: q.q,
          lat: q.lat,
          lng: q.lng,
          limit: q.limit,
          offset: q.offset,
        },
        userProfile
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/restaurants/:id", optionalAuth, (req, res, next) => {
    try {
      const userProfile = req.user ? authService.getUserProfile(req.user.id) : null;
      const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
      const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
      const coords =
        lat !== undefined && lng !== undefined && !Number.isNaN(lat) && !Number.isNaN(lng)
          ? { lat, lng }
          : null;
      const restaurant = catalogService.getRestaurantById(
        String(req.params.id),
        userProfile,
        coords
      );
      res.status(200).json({ restaurant });
    } catch (err) {
      next(err);
    }
  });

  router.get("/restaurants/:id/menu", optionalAuth, (req, res, next) => {
    try {
      const q = menuQuery.parse(req.query);
      const userProfile = req.user ? authService.getUserProfile(req.user.id) : null;
      const coords =
        q.lat !== undefined && q.lng !== undefined ? { lat: q.lat, lng: q.lng } : null;
      const excludeAllergens = q.exclude_allergens
        ? q.exclude_allergens
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

      const result = catalogService.getRestaurantMenu(
        String(req.params.id),
        {
          vegType: q.veg_type,
          jainFriendly: q.jain_friendly,
          maxPrice: q.max_price,
          maxSpice: q.max_spice,
          minSpice: q.min_spice,
          excludeAllergens,
          query: q.q,
        },
        userProfile,
        coords
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
