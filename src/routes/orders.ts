import { Router } from 'express';
import { metric } from '@vercel/functions';
import { z } from 'zod';
import { ORDER_STATUSES, type Database, type OrderStatus } from '../db/types.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { parseBody, parseQuery, parseUuid } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';

const orderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]),
});

const listOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export function createOrdersRouter(db: Database): Router {
  const router = Router();
  router.use(authenticate);

  router.post('/', async (req, res, next) => {
    const startedAt = performance.now();
    try {
      const order = await db.placeOrderFromCart(req.user!.sub);
      metric('orders.placed', 1, { outcome: 'success' });
      res.status(201).json({
        message: 'Order placed successfully',
        order,
      });
    } catch (err) {
      metric('orders.placed', 1, { outcome: 'error' });
      next(err);
    } finally {
      metric('orders.duration_ms', performance.now() - startedAt);
    }
  });

  router.get('/my-orders', async (req, res, next) => {
    try {
      const orders = await db.listOrdersByCustomer(req.user!.sub);
      res.json({ orders });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', requireRole('admin'), async (req, res, next) => {
    try {
      const query = parseQuery(listOrdersQuerySchema, req.query);
      const result = await db.listAllOrders(query);
      res.json({
        orders: result.items,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const id = parseUuid(req.params.id, 'order id');
      const order = await db.findOrderById(id);
      if (!order) {
        throw new AppError(404, 'Order not found', 'ORDER_NOT_FOUND');
      }
      if (req.user!.role !== 'admin' && order.customerId !== req.user!.sub) {
        throw new AppError(403, 'You are not authorized to view this order', 'FORBIDDEN');
      }
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id/status', requireRole('admin'), async (req, res, next) => {
    try {
      const id = parseUuid(req.params.id, 'order id');
      const body = parseBody(orderStatusSchema, req.body);
      const order = await db.updateOrderStatus(id, body.status);
      if (!order) {
        throw new AppError(404, 'Order not found', 'ORDER_NOT_FOUND');
      }
      metric('orders.status_updated', 1, { status: body.status });
      res.json({
        message: `Order status updated to ${body.status}`,
        order,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
