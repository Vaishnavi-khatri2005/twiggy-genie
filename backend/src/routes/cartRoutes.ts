import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import type { CartService } from "../services/cartService.js";

const addCartItemSchema = z.object({
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  replace_cart: z.boolean().optional().default(false),
  max_total: z.number().positive().optional(),
});

const updateCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export function createCartRoutes(cartService: CartService): Router {
  const router = Router();

  router.get("/cart", requireAuth, (req, res, next) => {
    try {
      const cart = cartService.getCart(req.user!.id);
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.post("/cart/items", requireAuth, (req, res, next) => {
    try {
      const body = addCartItemSchema.parse(req.body);
      const cart = cartService.addItem(req.user!.id, {
        dishId: body.dish_id,
        quantity: body.quantity,
        replaceCart: body.replace_cart,
        maxTotal: body.max_total,
      });
      res.status(201).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.put("/cart/items/:id", requireAuth, (req, res, next) => {
    try {
      const body = updateCartItemSchema.parse(req.body);
      const cart = cartService.updateItem(
        req.user!.id,
        String(req.params.id),
        body.quantity
      );
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/cart/items/:id", requireAuth, (req, res, next) => {
    try {
      const cart = cartService.removeItem(req.user!.id, String(req.params.id));
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/cart", requireAuth, (req, res, next) => {
    try {
      const cart = cartService.clearCart(req.user!.id);
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
