import cors from 'cors';
import express, { type Express } from 'express';
import { PostgresDatabase } from './db/pool.js';
import type { Database } from './db/types.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/auth.js';
import { createCartRouter } from './routes/cart.js';
import { createOrdersRouter } from './routes/orders.js';
import { createProductsRouter } from './routes/products.js';

const API_DOCS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Copper E-Commerce Backend API</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #faf7f2;
      --card: #ffffff;
      --ink: #1e1b18;
      --muted: #6b635b;
      --accent: #d96b38;
      --border: #ebe3d9;
      --code-bg: #f4eee6;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.5;
    }
    .wrap { max-width: 960px; margin: 0 auto; padding: 40px 20px 64px; }
    .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
    .logo {
      width: 36px; height: 36px; border-radius: 10px;
      background: var(--accent); color: #fff; font-weight: 700;
      display: grid; place-items: center;
    }
    h1 { margin: 0; font-size: 1.75rem; }
    .subtitle { color: var(--muted); margin: 4px 0 28px; }
    .card {
      background: var(--card); border: 1px solid var(--border);
      border-radius: 14px; padding: 20px 24px; margin-bottom: 20px;
    }
    h2 { margin: 0 0 12px; font-size: 1.1rem; }
    table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-weight: 600; font-size: 0.8rem; text-transform: uppercase; }
    code {
      background: var(--code-bg); padding: 2px 6px; border-radius: 6px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.85em;
    }
    .badge {
      display: inline-block; padding: 2px 8px; border-radius: 999px;
      font-size: 0.75rem; font-weight: 600; background: #f3e4da; color: #9c3f16;
    }
    .method { font-weight: 700; color: var(--accent); }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="brand">
      <div class="logo">C</div>
      <h1>Copper E-Commerce Backend API</h1>
    </div>
    <p class="subtitle">REST API with bcrypt + JWT authentication, role-based access control, product filtering, server-calculated cart totals, and transactional inventory-safe orders.</p>

    <div class="card">
      <h2>Health &amp; Discovery</h2>
      <p>Check service and PostgreSQL connectivity at <a href="/api/health"><code>GET /api/health</code></a> or browse <a href="/api/products"><code>GET /api/products</code></a>.</p>
    </div>

    <div class="card">
      <h2>API Endpoints</h2>
      <table>
        <thead>
          <tr><th>Method</th><th>Endpoint</th><th>Access</th><th>Description</th></tr>
        </thead>
        <tbody>
          <tr><td class="method">POST</td><td><code>/api/auth/register</code></td><td>Public</td><td>Register a customer (or admin with <code>adminSecret</code>)</td></tr>
          <tr><td class="method">POST</td><td><code>/api/auth/login</code></td><td>Public</td><td>Authenticate with email &amp; password, returns JWT</td></tr>
          <tr><td class="method">GET</td><td><code>/api/auth/me</code></td><td>Bearer JWT</td><td>Get current authenticated user profile</td></tr>
          <tr><td class="method">GET</td><td><code>/api/products</code></td><td>Public</td><td>List, search (<code>search</code>), filter (<code>category</code>, <code>minPrice</code>, <code>maxPrice</code>), sort &amp; paginate</td></tr>
          <tr><td class="method">GET</td><td><code>/api/products/:id</code></td><td>Public</td><td>Get product details</td></tr>
          <tr><td class="method">POST</td><td><code>/api/products</code></td><td><span class="badge">Admin</span></td><td>Create a product</td></tr>
          <tr><td class="method">PATCH / PUT</td><td><code>/api/products/:id</code></td><td><span class="badge">Admin</span></td><td>Edit a product</td></tr>
          <tr><td class="method">DELETE</td><td><code>/api/products/:id</code></td><td><span class="badge">Admin</span></td><td>Delete a product</td></tr>
          <tr><td class="method">GET</td><td><code>/api/cart</code></td><td>Bearer JWT</td><td>View cart with server-calculated total</td></tr>
          <tr><td class="method">POST</td><td><code>/api/cart</code></td><td>Bearer JWT</td><td>Add product to cart (<code>productId</code>, <code>quantity</code>)</td></tr>
          <tr><td class="method">PATCH / PUT</td><td><code>/api/cart/:productId</code></td><td>Bearer JWT</td><td>Update item quantity (<code>0</code> removes item)</td></tr>
          <tr><td class="method">DELETE</td><td><code>/api/cart/:productId</code></td><td>Bearer JWT</td><td>Remove item from cart</td></tr>
          <tr><td class="method">POST</td><td><code>/api/orders</code></td><td>Bearer JWT</td><td>Place order from cart (verifies &amp; decrements stock)</td></tr>
          <tr><td class="method">GET</td><td><code>/api/orders/my-orders</code></td><td>Bearer JWT</td><td>View own order history</td></tr>
          <tr><td class="method">GET</td><td><code>/api/orders</code></td><td><span class="badge">Admin</span></td><td>View all orders</td></tr>
          <tr><td class="method">GET</td><td><code>/api/orders/:id</code></td><td>Owner / Admin</td><td>Get single order details</td></tr>
          <tr><td class="method">PATCH</td><td><code>/api/orders/:id/status</code></td><td><span class="badge">Admin</span></td><td>Update order status (<code>Pending</code>, <code>Processing</code>, <code>Shipped</code>, <code>Delivered</code>, <code>Cancelled</code>)</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</body>
</html>`;

export function createApp(db: Database = new PostgresDatabase()): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/', (req, res) => {
    const acceptsJson =
      req.headers.accept?.includes('application/json') &&
      !req.headers.accept?.includes('text/html');

    if (acceptsJson) {
      res.json({
        name: 'Copper E-Commerce Backend API',
        status: 'running',
        health: '/api/health',
        endpoints: {
          auth: ['/api/auth/register', '/api/auth/login', '/api/auth/me'],
          products: [
            'GET /api/products',
            'GET /api/products/:id',
            'POST /api/products',
            'PATCH /api/products/:id',
            'DELETE /api/products/:id',
          ],
          cart: [
            'GET /api/cart',
            'POST /api/cart',
            'PATCH /api/cart/:productId',
            'DELETE /api/cart/:productId',
          ],
          orders: [
            'POST /api/orders',
            'GET /api/orders/my-orders',
            'GET /api/orders',
            'GET /api/orders/:id',
            'PATCH /api/orders/:id/status',
          ],
        },
      });
      return;
    }

    res.type('html').send(API_DOCS_HTML);
  });

  app.get('/api/health', async (_req, res) => {
    try {
      const dbOk = await db.healthCheck();
      res.status(dbOk ? 200 : 503).json({
        status: dbOk ? 'ok' : 'degraded',
        database: dbOk ? 'connected' : 'unconfigured',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        status: 'error',
        database: 'error',
        message: err instanceof Error ? err.message : 'Database health check failed',
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/products', createProductsRouter(db));
  app.use('/api/cart', createCartRouter(db));
  app.use('/api/orders', createOrdersRouter(db));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
