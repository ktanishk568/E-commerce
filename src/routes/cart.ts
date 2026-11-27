import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Database } from '../db/types.js';
import { authenticate } from '../middleware/auth.js';
import { parseBody, parseUuid } from '../middleware/validate.js';

const addToCartSchema = z.object({
  productId: z.string().uuid('productId must be a valid UUID'),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(1000).default(1),
});

const updateQuantitySchema = z.object({
  quantity: z.coerce.number().int().min(0, 'Quantity must be 0 or greater').max(1000),
});

export function createCartRouter(db: Database): Router {
  const router = Router();
  router.use(authenticate);

  router.get('/', async (req, res, next) => {
    try {
      const cart = await db.getCart(req.user!.sub);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  const addItemHandler: RequestHandler = async (req, res, next) => {
    try {
      const body = parseBody(addToCartSchema, req.body);
      const cart = await db.addCartItem(req.user!.sub, body.productId, body.quantity);
      res.status(201).json({
        message: 'Item added to cart',
        cart,
      });
    } catch (err) {
      next(err);
    }
  };

  router.post('/', addItemHandler);
  router.post('/items', addItemHandler);

  const updateItemHandler: RequestHandler = async (req, res, next) => {
    try {
      const productId = parseUuid(req.params.productId, 'productId');
      const body = parseBody(updateQuantitySchema, req.body);
      const cart = await db.setCartItemQuantity(req.user!.sub, productId, body.quantity);
      res.json({
        message: body.quantity === 0 ? 'Item removed from cart' : 'Cart updated',
        cart,
      });
    } catch (err) {
      next(err);
    }
  };

  router.patch('/:productId', updateItemHandler);
  router.put('/:productId', updateItemHandler);
  router.patch('/items/:productId', updateItemHandler);
  router.put('/items/:productId', updateItemHandler);

  const removeItemHandler: RequestHandler = async (req, res, next) => {
    try {
      const productId = parseUuid(req.params.productId, 'productId');
      const cart = await db.removeCartItem(req.user!.sub, productId);
      res.json({
        message: 'Item removed from cart',
        cart,
      });
    } catch (err) {
      next(err);
    }
  };

  router.delete('/:productId', removeItemHandler);
  router.delete('/items/:productId', removeItemHandler);

  router.delete('/', async (req, res, next) => {
    try {
      const cart = await db.clearCart(req.user!.sub);
      res.json({
        message: 'Cart cleared',
        cart,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
