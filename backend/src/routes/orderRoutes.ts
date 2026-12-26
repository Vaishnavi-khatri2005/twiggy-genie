import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import type { OrderService } from "../services/orderService.js";

const previewOrderSchema = z.object({
  address_id: z.string().trim().min(1).optional(),
});

const placeOrderSchema = z.object({
  confirmation_id: z.string().trim().min(1),
  high_value_acknowledged: z.boolean().optional().default(false),
});

export function createOrderRoutes(orderService: OrderService): Router {
  const router = Router();

  router.post("/orders/preview", requireAuth, (req, res, next) => {
    try {
      const body = previewOrderSchema.parse(req.body ?? {});
      const preview = orderService.previewOrder(req.user!.id, body.address_id);
      res.status(200).json({ preview });
    } catch (err) {
      next(err);
    }
  });

  router.post("/orders", requireAuth, (req, res, next) => {
    try {
      const body = placeOrderSchema.parse(req.body ?? {});
      const order = orderService.placeOrder(req.user!.id, {
        confirmationId: body.confirmation_id,
        highValueAcknowledged: body.high_value_acknowledged,
      });
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.get("/orders", requireAuth, (req, res, next) => {
    try {
      const orders = orderService.listOrders(req.user!.id);
      res.status(200).json({ orders });
    } catch (err) {
      next(err);
    }
  });

  router.get("/orders/:id", requireAuth, (req, res, next) => {
    try {
      const order = orderService.getOrder(req.user!.id, String(req.params.id));
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.get("/orders/:id/stream", requireAuth, (req, res, next) => {
    const userId = req.user!.id;
    const orderId = String(req.params.id);
    let initial;
    try {
      initial = orderService.getOrder(userId, orderId);
    } catch (err) {
      next(err);
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    let lastStatus = initial.status;
    res.write(`event: order_update\ndata: ${JSON.stringify({ order: initial })}\n\n`);

    if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
      res.end();
      return;
    }

    const timer = setInterval(() => {
      try {
        const current = orderService.getOrder(userId, orderId);
        if (current.status !== lastStatus) {
          lastStatus = current.status;
          res.write(`event: order_update\ndata: ${JSON.stringify({ order: current })}\n\n`);
        }
        if (current.status === "DELIVERED" || current.status === "CANCELLED") {
          clearInterval(timer);
          res.end();
        }
      } catch {
        clearInterval(timer);
        res.end();
      }
    }, 1000);
    timer.unref();

    req.on("close", () => {
      clearInterval(timer);
    });
  });

  router.post("/orders/:id/cancel", requireAuth, (req, res, next) => {
    try {
      const order = orderService.cancelOrder(req.user!.id, String(req.params.id));
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
