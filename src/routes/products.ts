import { Router } from 'express';
import { z } from 'zod';
import type { Database } from '../db/types.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { parseBody, parseQuery, parseUuid } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';

const listProductsQuerySchema = z
  .object({
    search: z.string().trim().max(120).optional(),
    q: z.string().trim().max(120).optional(),
    category: z.string().trim().max(80).optional(),
    minPrice: z.coerce.number().finite().min(0).optional(),
    maxPrice: z.coerce.number().finite().min(0).optional(),
    inStock: z
      .enum(['true', 'false', '1', '0'])
      .optional()
      .transform((val) => (val === 'true' || val === '1' ? true : undefined)),
    sort: z.enum(['newest', 'price_asc', 'price_desc', 'name_asc']).optional().default('newest'),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  })
  .refine(
    (data) =>
      data.minPrice === undefined ||
      data.maxPrice === undefined ||
      data.minPrice <= data.maxPrice,
    { message: 'minPrice cannot be greater than maxPrice', path: ['minPrice'] },
  );

const productPayloadSchema = z
  .object({
    name: z.string().trim().min(1, 'Product name is required').max(180),
    description: z.string().trim().max(2000).optional().default(''),
    price: z.coerce.number().finite().min(0, 'Price must be non-negative'),
    category: z.string().trim().min(1, 'Category is required').max(80),
    stock: z.coerce.number().int('Stock must be an integer').min(0, 'Stock cannot be negative'),
    imageUrl: z.string().trim().max(1000).optional(),
    image_url: z.string().trim().max(1000).optional(),
  })
  .transform(({ imageUrl, image_url, ...rest }) => ({
    ...rest,
    imageUrl: imageUrl ?? image_url ?? '',
  }));

const productUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(180).optional(),
    description: z.string().trim().max(2000).optional(),
    price: z.coerce.number().finite().min(0).optional(),
    category: z.string().trim().min(1).max(80).optional(),
    stock: z.coerce.number().int().min(0).optional(),
    imageUrl: z.string().trim().max(1000).optional(),
    image_url: z.string().trim().max(1000).optional(),
  })
  .transform(({ imageUrl, image_url, ...rest }) => ({
    ...rest,
    ...(imageUrl !== undefined || image_url !== undefined
      ? { imageUrl: imageUrl ?? image_url }
      : {}),
  }));

export function createProductsRouter(db: Database): Router {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const query = parseQuery(listProductsQuerySchema, req.query);
      const search = query.search || query.q || undefined;
      const result = await db.listProducts({
        search,
        category: query.category || undefined,
        minPrice: query.minPrice,
        maxPrice: query.maxPrice,
        inStock: query.inStock,
        sort: query.sort,
        page: query.page,
        limit: query.limit,
      });

      res.json({
        products: result.items,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const id = parseUuid(req.params.id, 'product id');
      const product = await db.findProductById(id);
      if (!product) {
        throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
      }
      res.json({ product });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', authenticate, requireRole('admin'), async (req, res, next) => {
    try {
      const body = parseBody(productPayloadSchema, req.body);
      const product = await db.createProduct(body);
      res.status(201).json({
        message: 'Product created successfully',
        product,
      });
    } catch (err) {
      next(err);
    }
  });

  const handleUpdate = async (
    req: Parameters<Router['patch']>[1] extends (...args: infer A) => unknown ? A[0] : never,
    res: Parameters<Router['patch']>[1] extends (...args: infer A) => unknown ? A[1] : never,
    next: Parameters<Router['patch']>[1] extends (...args: infer A) => unknown ? A[2] : never,
  ) => {
    try {
      const id = parseUuid(req.params.id, 'product id');
      const body = parseBody(productUpdateSchema, req.body);
      if (Object.keys(body).length === 0) {
        throw new AppError(400, 'At least one field must be provided to update', 'EMPTY_UPDATE');
      }
      const product = await db.updateProduct(id, body);
      if (!product) {
        throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
      }
      res.json({
        message: 'Product updated successfully',
        product,
      });
    } catch (err) {
      next(err);
    }
  };

  router.put('/:id', authenticate, requireRole('admin'), handleUpdate);
  router.patch('/:id', authenticate, requireRole('admin'), handleUpdate);

  router.delete('/:id', authenticate, requireRole('admin'), async (req, res, next) => {
    try {
      const id = parseUuid(req.params.id, 'product id');
      const deleted = await db.deleteProduct(id);
      if (!deleted) {
        throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
      }
      res.json({ message: 'Product deleted successfully' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
