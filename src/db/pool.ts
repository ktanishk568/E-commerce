import { Pool, type PoolClient } from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { getConfig } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { SCHEMA_STATEMENTS } from './schema.js';
import type {
  CartItemView,
  CartSummary,
  Database,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  PaginatedResult,
  ProductQueryFilter,
  ProductRecord,
  UserRecord,
  UserRole,
} from './types.js';

let sharedPool: Pool | null = null;
let schemaInitPromise: Promise<void> | null = null;

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getPool(): Pool {
  if (sharedPool) return sharedPool;

  const { databaseUrl } = getConfig();
  if (!databaseUrl) {
    throw new AppError(
      503,
      'Database is not configured. Set DATABASE_URL (or DATABASE_URL_POOLED) in environment variables.',
      'DATABASE_UNCONFIGURED',
    );
  }

  const requiresSsl =
    databaseUrl.includes('sslmode=require') ||
    databaseUrl.includes('neon.tech') ||
    databaseUrl.includes('prisma.io') ||
    databaseUrl.includes('supabase');

  sharedPool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
    ssl: requiresSsl ? { rejectUnauthorized: false } : undefined,
  });

  attachDatabasePool(sharedPool);
  return sharedPool;
}

export async function closePool(): Promise<void> {
  if (sharedPool) {
    const pool = sharedPool;
    sharedPool = null;
    schemaInitPromise = null;
    await pool.end();
  }
}

interface RawUserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawProductRow {
  id: string;
  name: string;
  description: string;
  price: string | number;
  category: string;
  stock: number;
  image_url: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawOrderRow {
  id: string;
  customer_id: string;
  customer_name?: string;
  customer_email?: string;
  total_amount: string | number;
  status: OrderStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawOrderItemRow {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  unit_price: string | number;
  quantity: number;
  subtotal: string | number;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapUser(row: RawUserRow): UserRecord {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapProduct(row: RawProductRow): ProductRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: Number(row.price),
    category: row.category,
    stock: Number(row.stock),
    imageUrl: row.image_url,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapOrderItem(row: RawOrderItemRow): OrderItemRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    productId: row.product_id,
    productName: row.product_name,
    unitPrice: Number(row.unit_price),
    quantity: Number(row.quantity),
    subtotal: Number(row.subtotal),
  };
}

async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function fetchOrdersWithItems(
  orderRows: RawOrderRow[],
  client: Pool | PoolClient = getPool(),
): Promise<OrderRecord[]> {
  if (orderRows.length === 0) return [];

  const orderIds = orderRows.map((o) => o.id);
  const { rows: itemRows } = await client.query<RawOrderItemRow>(
    `SELECT id, order_id, product_id, product_name, unit_price, quantity, subtotal
     FROM order_items
     WHERE order_id = ANY($1::uuid[])
     ORDER BY id ASC`,
    [orderIds],
  );

  const itemsByOrder = new Map<string, OrderItemRecord[]>();
  for (const row of itemRows) {
    const mapped = mapOrderItem(row);
    const list = itemsByOrder.get(mapped.orderId) ?? [];
    list.push(mapped);
    itemsByOrder.set(mapped.orderId, list);
  }

  return orderRows.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    ...(row.customer_name ? { customerName: row.customer_name } : {}),
    ...(row.customer_email ? { customerEmail: row.customer_email } : {}),
    totalAmount: Number(row.total_amount),
    status: row.status,
    items: itemsByOrder.get(row.id) ?? [],
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  }));
}

export class PostgresDatabase implements Database {
  async ensureSchema(): Promise<void> {
    if (!schemaInitPromise) {
      schemaInitPromise = (async () => {
        const pool = getPool();
        for (const stmt of SCHEMA_STATEMENTS) {
          await pool.query(stmt);
        }
      })().catch((err) => {
        schemaInitPromise = null;
        throw err;
      });
    }
    return schemaInitPromise;
  }

  async healthCheck(): Promise<boolean> {
    const { databaseUrl } = getConfig();
    if (!databaseUrl) return false;
    await this.ensureSchema();
    await getPool().query('SELECT 1');
    return true;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    await this.ensureSchema();
    const { rows } = await getPool().query<RawUserRow>(
      `SELECT id, name, email, password_hash, role, created_at, updated_at
       FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email],
    );
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    await this.ensureSchema();
    const { rows } = await getPool().query<RawUserRow>(
      `SELECT id, name, email, password_hash, role, created_at, updated_at
       FROM users WHERE id = $1 LIMIT 1`,
      [id],
    );
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<UserRecord> {
    await this.ensureSchema();
    try {
      const { rows } = await getPool().query<RawUserRow>(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, LOWER($2), $3, $4)
         RETURNING id, name, email, password_hash, role, created_at, updated_at`,
        [input.name, input.email, input.passwordHash, input.role],
      );
      return mapUser(rows[0]);
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        throw new AppError(409, 'A user with this email already exists', 'EMAIL_TAKEN');
      }
      throw err;
    }
  }

  async listProducts(filter: ProductQueryFilter): Promise<PaginatedResult<ProductRecord>> {
    await this.ensureSchema();
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.search) {
      params.push(`%${filter.search}%`);
      const idx = params.length;
      conditions.push(`(name ILIKE $${idx} OR description ILIKE $${idx} OR category ILIKE $${idx})`);
    }
    if (filter.category) {
      params.push(filter.category);
      conditions.push(`LOWER(category) = LOWER($${params.length})`);
    }
    if (filter.minPrice !== undefined) {
      params.push(filter.minPrice);
      conditions.push(`price >= $${params.length}`);
    }
    if (filter.maxPrice !== undefined) {
      params.push(filter.maxPrice);
      conditions.push(`price <= $${params.length}`);
    }
    if (filter.inStock) {
      conditions.push(`stock > 0`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sortMap: Record<NonNullable<ProductQueryFilter['sort']>, string> = {
      newest: 'created_at DESC',
      price_asc: 'price ASC, created_at DESC',
      price_desc: 'price DESC, created_at DESC',
      name_asc: 'LOWER(name) ASC, created_at DESC',
    };
    const orderBy = sortMap[filter.sort ?? 'newest'];

    const countRes = await getPool().query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM products ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const offset = (filter.page - 1) * filter.limit;
    const itemParams = [...params, filter.limit, offset];
    const { rows } = await getPool().query<RawProductRow>(
      `SELECT id, name, description, price, category, stock, image_url, created_at, updated_at
       FROM products
       ${whereClause}
       ORDER BY ${orderBy}
       LIMIT $${itemParams.length - 1} OFFSET $${itemParams.length}`,
      itemParams,
    );

    return {
      items: rows.map(mapProduct),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async findProductById(id: string): Promise<ProductRecord | null> {
    await this.ensureSchema();
    const { rows } = await getPool().query<RawProductRow>(
      `SELECT id, name, description, price, category, stock, image_url, created_at, updated_at
       FROM products WHERE id = $1 LIMIT 1`,
      [id],
    );
    return rows[0] ? mapProduct(rows[0]) : null;
  }

  async createProduct(input: {
    name: string;
    description: string;
    price: number;
    category: string;
    stock: number;
    imageUrl: string;
  }): Promise<ProductRecord> {
    await this.ensureSchema();
    const { rows } = await getPool().query<RawProductRow>(
      `INSERT INTO products (name, description, price, category, stock, image_url)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, description, price, category, stock, image_url, created_at, updated_at`,
      [input.name, input.description, input.price, input.category, input.stock, input.imageUrl],
    );
    return mapProduct(rows[0]);
  }

  async updateProduct(
    id: string,
    input: Partial<{
      name: string;
      description: string;
      price: number;
      category: string;
      stock: number;
      imageUrl: string;
    }>,
  ): Promise<ProductRecord | null> {
    await this.ensureSchema();
    const sets: string[] = [];
    const params: unknown[] = [];

    const addField = (column: string, value: unknown) => {
      if (value !== undefined) {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      }
    };

    addField('name', input.name);
    addField('description', input.description);
    addField('price', input.price);
    addField('category', input.category);
    addField('stock', input.stock);
    addField('image_url', input.imageUrl);

    if (sets.length === 0) {
      return this.findProductById(id);
    }

    sets.push('updated_at = NOW()');
    params.push(id);

    const { rows } = await getPool().query<RawProductRow>(
      `UPDATE products
       SET ${sets.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, name, description, price, category, stock, image_url, created_at, updated_at`,
      params,
    );
    return rows[0] ? mapProduct(rows[0]) : null;
  }

  async deleteProduct(id: string): Promise<boolean> {
    await this.ensureSchema();
    const res = await getPool().query(`DELETE FROM products WHERE id = $1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async getCart(userId: string): Promise<CartSummary> {
    await this.ensureSchema();
    const { rows } = await getPool().query<{
      product_id: string;
      name: string;
      description: string;
      category: string;
      image_url: string;
      price: string | number;
      stock: number;
      quantity: number;
    }>(
      `SELECT p.id AS product_id, p.name, p.description, p.category, p.image_url, p.price, p.stock, c.quantity
       FROM cart_items c
       JOIN products p ON p.id = c.product_id
       WHERE c.user_id = $1
       ORDER BY c.created_at ASC`,
      [userId],
    );

    const items: CartItemView[] = rows.map((row) => {
      const unitPrice = Number(row.price);
      const quantity = Number(row.quantity);
      const subtotal = roundCurrency(unitPrice * quantity);
      return {
        productId: row.product_id,
        name: row.name,
        description: row.description,
        category: row.category,
        imageUrl: row.image_url,
        unitPrice,
        availableStock: Number(row.stock),
        quantity,
        subtotal,
      };
    });

    const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
    const totalAmount = roundCurrency(items.reduce((sum, item) => sum + item.subtotal, 0));

    return {
      items,
      itemCount: items.length,
      totalItems,
      totalAmount,
    };
  }

  async addCartItem(userId: string, productId: string, quantity: number): Promise<CartSummary> {
    await this.ensureSchema();
    await withTransaction(async (client) => {
      const { rows: productRows } = await client.query<{ id: string; stock: number; name: string }>(
        `SELECT id, stock, name FROM products WHERE id = $1 FOR SHARE`,
        [productId],
      );
      const product = productRows[0];
      if (!product) {
        throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
      }

      const { rows: existingRows } = await client.query<{ quantity: number }>(
        `SELECT quantity FROM cart_items WHERE user_id = $1 AND product_id = $2`,
        [userId, productId],
      );
      const nextQuantity = (existingRows[0]?.quantity ?? 0) + quantity;
      if (nextQuantity > product.stock) {
        throw new AppError(
          400,
          `Insufficient stock for "${product.name}". Available: ${product.stock}, requested total: ${nextQuantity}`,
          'INSUFFICIENT_STOCK',
        );
      }

      await client.query(
        `INSERT INTO cart_items (user_id, product_id, quantity)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, product_id)
         DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity, updated_at = NOW()`,
        [userId, productId, quantity],
      );
    });

    return this.getCart(userId);
  }

  async setCartItemQuantity(
    userId: string,
    productId: string,
    quantity: number,
  ): Promise<CartSummary> {
    await this.ensureSchema();
    if (quantity === 0) {
      return this.removeCartItem(userId, productId);
    }

    await withTransaction(async (client) => {
      const { rows: productRows } = await client.query<{ id: string; stock: number; name: string }>(
        `SELECT id, stock, name FROM products WHERE id = $1 FOR SHARE`,
        [productId],
      );
      const product = productRows[0];
      if (!product) {
        throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
      }
      if (quantity > product.stock) {
        throw new AppError(
          400,
          `Insufficient stock for "${product.name}". Available: ${product.stock}, requested: ${quantity}`,
          'INSUFFICIENT_STOCK',
        );
      }

      const res = await client.query(
        `UPDATE cart_items SET quantity = $3, updated_at = NOW()
         WHERE user_id = $1 AND product_id = $2`,
        [userId, productId, quantity],
      );
      if ((res.rowCount ?? 0) === 0) {
        throw new AppError(404, 'Product is not in your cart', 'CART_ITEM_NOT_FOUND');
      }
    });

    return this.getCart(userId);
  }

  async removeCartItem(userId: string, productId: string): Promise<CartSummary> {
    await this.ensureSchema();
    const res = await getPool().query(
      `DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2`,
      [userId, productId],
    );
    if ((res.rowCount ?? 0) === 0) {
      throw new AppError(404, 'Product is not in your cart', 'CART_ITEM_NOT_FOUND');
    }
    return this.getCart(userId);
  }

  async clearCart(userId: string): Promise<CartSummary> {
    await this.ensureSchema();
    await getPool().query(`DELETE FROM cart_items WHERE user_id = $1`, [userId]);
    return this.getCart(userId);
  }

  async placeOrderFromCart(customerId: string): Promise<OrderRecord> {
    await this.ensureSchema();
    return withTransaction(async (client) => {
      const { rows: cartRows } = await client.query<{ product_id: string; quantity: number }>(
        `SELECT product_id, quantity
         FROM cart_items
         WHERE user_id = $1
         ORDER BY product_id ASC`,
        [customerId],
      );

      if (cartRows.length === 0) {
        throw new AppError(400, 'Your shopping cart is empty', 'EMPTY_CART');
      }

      const productIds = cartRows.map((row) => row.product_id);
      const { rows: lockedProducts } = await client.query<RawProductRow>(
        `SELECT id, name, description, price, category, stock, image_url, created_at, updated_at
         FROM products
         WHERE id = ANY($1::uuid[])
         ORDER BY id ASC
         FOR UPDATE`,
        [productIds],
      );

      const productMap = new Map(lockedProducts.map((p) => [p.id, mapProduct(p)]));

      const lineItems: Array<{
        productId: string;
        productName: string;
        unitPrice: number;
        quantity: number;
        subtotal: number;
      }> = [];

      for (const cartRow of cartRows) {
        const product = productMap.get(cartRow.product_id);
        if (!product) {
          throw new AppError(
            404,
            `Product ${cartRow.product_id} is no longer available`,
            'PRODUCT_NOT_FOUND',
          );
        }
        if (product.stock < cartRow.quantity) {
          throw new AppError(
            400,
            `Insufficient stock for "${product.name}". Available: ${product.stock}, requested: ${cartRow.quantity}`,
            'INSUFFICIENT_STOCK',
          );
        }

        const subtotal = roundCurrency(product.price * cartRow.quantity);
        lineItems.push({
          productId: product.id,
          productName: product.name,
          unitPrice: product.price,
          quantity: cartRow.quantity,
          subtotal,
        });
      }

      const totalAmount = roundCurrency(
        lineItems.reduce((sum, item) => sum + item.subtotal, 0),
      );

      const { rows: orderRows } = await client.query<RawOrderRow>(
        `INSERT INTO orders (customer_id, total_amount, status)
         VALUES ($1, $2, 'Pending')
         RETURNING id, customer_id, total_amount, status, created_at, updated_at`,
        [customerId, totalAmount],
      );
      const createdOrder = orderRows[0];

      for (const item of lineItems) {
        await client.query(
          `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, subtotal)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            createdOrder.id,
            item.productId,
            item.productName,
            item.unitPrice,
            item.quantity,
            item.subtotal,
          ],
        );

        await client.query(
          `UPDATE products
           SET stock = stock - $2, updated_at = NOW()
           WHERE id = $1`,
          [item.productId, item.quantity],
        );
      }

      await client.query(`DELETE FROM cart_items WHERE user_id = $1`, [customerId]);

      const [hydrated] = await fetchOrdersWithItems([createdOrder], client);
      return hydrated;
    });
  }

  async listOrdersByCustomer(customerId: string): Promise<OrderRecord[]> {
    await this.ensureSchema();
    const { rows } = await getPool().query<RawOrderRow>(
      `SELECT id, customer_id, total_amount, status, created_at, updated_at
       FROM orders
       WHERE customer_id = $1
       ORDER BY created_at DESC`,
      [customerId],
    );
    return fetchOrdersWithItems(rows);
  }

  async listAllOrders(filter: {
    status?: OrderStatus;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<OrderRecord>> {
    await this.ensureSchema();
    const params: unknown[] = [];
    const whereClause = filter.status
      ? (() => {
          params.push(filter.status);
          return `WHERE o.status = $1`;
        })()
      : '';

    const countRes = await getPool().query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM orders o ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const offset = (filter.page - 1) * filter.limit;
    const itemParams = [...params, filter.limit, offset];
    const { rows } = await getPool().query<RawOrderRow>(
      `SELECT o.id, o.customer_id, u.name AS customer_name, u.email AS customer_email,
              o.total_amount, o.status, o.created_at, o.updated_at
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       ${whereClause}
       ORDER BY o.created_at DESC
       LIMIT $${itemParams.length - 1} OFFSET $${itemParams.length}`,
      itemParams,
    );

    const items = await fetchOrdersWithItems(rows);
    return {
      items,
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async findOrderById(orderId: string): Promise<OrderRecord | null> {
    await this.ensureSchema();
    const { rows } = await getPool().query<RawOrderRow>(
      `SELECT o.id, o.customer_id, u.name AS customer_name, u.email AS customer_email,
              o.total_amount, o.status, o.created_at, o.updated_at
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       WHERE o.id = $1
       LIMIT 1`,
      [orderId],
    );
    if (!rows[0]) return null;
    const [order] = await fetchOrdersWithItems(rows);
    return order;
  }

  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<OrderRecord | null> {
    await this.ensureSchema();
    return withTransaction(async (client) => {
      const { rows: existingRows } = await client.query<RawOrderRow>(
        `SELECT id, customer_id, total_amount, status, created_at, updated_at
         FROM orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const existing = existingRows[0];
      if (!existing) return null;

      if (existing.status === 'Cancelled' && status !== 'Cancelled') {
        throw new AppError(
          400,
          'A cancelled order cannot be transitioned back to an active status',
          'INVALID_STATUS_TRANSITION',
        );
      }

      if (status === 'Cancelled' && existing.status !== 'Cancelled') {
        const { rows: items } = await client.query<{ product_id: string | null; quantity: number }>(
          `SELECT product_id, quantity FROM order_items WHERE order_id = $1`,
          [orderId],
        );
        for (const item of items) {
          if (item.product_id) {
            await client.query(
              `UPDATE products SET stock = stock + $2, updated_at = NOW() WHERE id = $1`,
              [item.product_id, item.quantity],
            );
          }
        }
      }

      const { rows: updatedRows } = await client.query<RawOrderRow>(
        `UPDATE orders
         SET status = $2, updated_at = NOW()
         WHERE id = $1
         RETURNING id, customer_id, total_amount, status, created_at, updated_at`,
        [orderId, status],
      );
      const [order] = await fetchOrdersWithItems(updatedRows, client);
      return order;
    });
  }
}
