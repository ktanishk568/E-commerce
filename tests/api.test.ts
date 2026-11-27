import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../src/app.js';
import type {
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
} from '../src/db/types.js';
import { AppError } from '../src/utils/errors.js';

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

class InMemoryDatabase implements Database {
  users = new Map<string, UserRecord>();
  products = new Map<string, ProductRecord>();
  carts = new Map<string, Map<string, number>>();
  orders = new Map<string, OrderRecord>();

  async ensureSchema(): Promise<void> {}
  async healthCheck(): Promise<boolean> {
    return true;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const target = email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email.toLowerCase() === target) return user;
    }
    return null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<UserRecord> {
    if (await this.findUserByEmail(input.email)) {
      throw new AppError(409, 'A user with this email already exists', 'EMAIL_TAKEN');
    }
    const now = new Date().toISOString();
    const user: UserRecord = {
      id: randomUUID(),
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      role: input.role,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(user.id, user);
    return user;
  }

  async listProducts(filter: ProductQueryFilter): Promise<PaginatedResult<ProductRecord>> {
    let items = Array.from(this.products.values());

    if (filter.search) {
      const q = filter.search.toLowerCase();
      items = items.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q),
      );
    }
    if (filter.category) {
      const cat = filter.category.toLowerCase();
      items = items.filter((p) => p.category.toLowerCase() === cat);
    }
    if (filter.minPrice !== undefined) {
      items = items.filter((p) => p.price >= filter.minPrice!);
    }
    if (filter.maxPrice !== undefined) {
      items = items.filter((p) => p.price <= filter.maxPrice!);
    }
    if (filter.inStock) {
      items = items.filter((p) => p.stock > 0);
    }

    if (filter.sort === 'price_asc') items.sort((a, b) => a.price - b.price);
    else if (filter.sort === 'price_desc') items.sort((a, b) => b.price - a.price);
    else if (filter.sort === 'name_asc') items.sort((a, b) => a.name.localeCompare(b.name));
    else items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const total = items.length;
    const start = (filter.page - 1) * filter.limit;
    const paged = items.slice(start, start + filter.limit);

    return {
      items: paged,
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async findProductById(id: string): Promise<ProductRecord | null> {
    return this.products.get(id) ?? null;
  }

  async createProduct(input: {
    name: string;
    description: string;
    price: number;
    category: string;
    stock: number;
    imageUrl: string;
  }): Promise<ProductRecord> {
    const now = new Date().toISOString();
    const product: ProductRecord = {
      id: randomUUID(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.products.set(product.id, product);
    return product;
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
    const existing = this.products.get(id);
    if (!existing) return null;
    const updated: ProductRecord = {
      ...existing,
      ...input,
      updatedAt: new Date().toISOString(),
    };
    this.products.set(id, updated);
    return updated;
  }

  async deleteProduct(id: string): Promise<boolean> {
    for (const userCart of this.carts.values()) {
      userCart.delete(id);
    }
    return this.products.delete(id);
  }

  async getCart(userId: string): Promise<CartSummary> {
    const userCart = this.carts.get(userId) ?? new Map<string, number>();
    const items = Array.from(userCart.entries())
      .map(([productId, quantity]) => {
        const product = this.products.get(productId);
        if (!product) return null;
        return {
          productId: product.id,
          name: product.name,
          description: product.description,
          category: product.category,
          imageUrl: product.imageUrl,
          unitPrice: product.price,
          availableStock: product.stock,
          quantity,
          subtotal: roundCurrency(product.price * quantity),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      items,
      itemCount: items.length,
      totalItems: items.reduce((s, i) => s + i.quantity, 0),
      totalAmount: roundCurrency(items.reduce((s, i) => s + i.subtotal, 0)),
    };
  }

  async addCartItem(userId: string, productId: string, quantity: number): Promise<CartSummary> {
    const product = this.products.get(productId);
    if (!product) throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');

    const userCart = this.carts.get(userId) ?? new Map<string, number>();
    const nextQty = (userCart.get(productId) ?? 0) + quantity;
    if (nextQty > product.stock) {
      throw new AppError(400, 'Insufficient stock', 'INSUFFICIENT_STOCK');
    }
    userCart.set(productId, nextQty);
    this.carts.set(userId, userCart);
    return this.getCart(userId);
  }

  async setCartItemQuantity(
    userId: string,
    productId: string,
    quantity: number,
  ): Promise<CartSummary> {
    if (quantity === 0) return this.removeCartItem(userId, productId);
    const product = this.products.get(productId);
    if (!product) throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
    if (quantity > product.stock) {
      throw new AppError(400, 'Insufficient stock', 'INSUFFICIENT_STOCK');
    }
    const userCart = this.carts.get(userId);
    if (!userCart || !userCart.has(productId)) {
      throw new AppError(404, 'Product is not in your cart', 'CART_ITEM_NOT_FOUND');
    }
    userCart.set(productId, quantity);
    return this.getCart(userId);
  }

  async removeCartItem(userId: string, productId: string): Promise<CartSummary> {
    const userCart = this.carts.get(userId);
    if (!userCart || !userCart.delete(productId)) {
      throw new AppError(404, 'Product is not in your cart', 'CART_ITEM_NOT_FOUND');
    }
    return this.getCart(userId);
  }

  async clearCart(userId: string): Promise<CartSummary> {
    this.carts.delete(userId);
    return this.getCart(userId);
  }

  async placeOrderFromCart(customerId: string): Promise<OrderRecord> {
    const userCart = this.carts.get(customerId);
    if (!userCart || userCart.size === 0) {
      throw new AppError(400, 'Your shopping cart is empty', 'EMPTY_CART');
    }

    const orderId = randomUUID();
    const orderItems: OrderItemRecord[] = [];
    for (const [productId, quantity] of userCart.entries()) {
      const product = this.products.get(productId);
      if (!product) throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
      if (product.stock < quantity) {
        throw new AppError(400, `Insufficient stock for ${product.name}`, 'INSUFFICIENT_STOCK');
      }
      orderItems.push({
        id: randomUUID(),
        orderId,
        productId,
        productName: product.name,
        unitPrice: product.price,
        quantity,
        subtotal: roundCurrency(product.price * quantity),
      });
    }

    for (const item of orderItems) {
      const product = this.products.get(item.productId!)!;
      product.stock -= item.quantity;
    }

    const now = new Date().toISOString();
    const order: OrderRecord = {
      id: orderId,
      customerId,
      totalAmount: roundCurrency(orderItems.reduce((s, i) => s + i.subtotal, 0)),
      status: 'Pending',
      items: orderItems,
      createdAt: now,
      updatedAt: now,
    };
    this.orders.set(orderId, order);
    this.carts.delete(customerId);
    return order;
  }

  async listOrdersByCustomer(customerId: string): Promise<OrderRecord[]> {
    return Array.from(this.orders.values())
      .filter((o) => o.customerId === customerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listAllOrders(filter: {
    status?: OrderStatus;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<OrderRecord>> {
    let items = Array.from(this.orders.values());
    if (filter.status) items = items.filter((o) => o.status === filter.status);
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const total = items.length;
    const start = (filter.page - 1) * filter.limit;
    return {
      items: items.slice(start, start + filter.limit),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async findOrderById(orderId: string): Promise<OrderRecord | null> {
    return this.orders.get(orderId) ?? null;
  }

  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<OrderRecord | null> {
    const order = this.orders.get(orderId);
    if (!order) return null;
    if (order.status === 'Cancelled' && status !== 'Cancelled') {
      throw new AppError(400, 'Cancelled order cannot be reopened', 'INVALID_STATUS_TRANSITION');
    }
    if (status === 'Cancelled' && order.status !== 'Cancelled') {
      for (const item of order.items) {
        if (item.productId) {
          const p = this.products.get(item.productId);
          if (p) p.stock += item.quantity;
        }
      }
    }
    order.status = status;
    order.updatedAt = new Date().toISOString();
    return order;
  }
}

describe('E-Commerce Backend API', () => {
  process.env.JWT_SECRET = 'test-secret-key-at-least-32-chars-long';
  process.env.ADMIN_REGISTER_SECRET = 'test-admin-secret';

  const db = new InMemoryDatabase();
  const app = createApp(db);
  let baseUrl = '';
  let server: ReturnType<typeof app.listen>;

  let adminToken = '';
  let customerToken = '';
  let secondCustomerToken = '';
  let earbudsId = '';
  let hubId = '';
  let orderId = '';

  async function api(path: string, init: RequestInit = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    });
    const data = (await res.json()) as Record<string, any>;
    return { status: res.status, data };
  }

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('health endpoint returns ok', async () => {
    const res = await api('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
    assert.equal(res.data.database, 'connected');
  });

  it('registers users securely with bcrypt and blocks unauthenticated admin signup', async () => {
    const forbiddenAdmin = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Bad Actor',
        email: 'bad@example.com',
        password: 'password123',
        role: 'admin',
      }),
    });
    assert.equal(forbiddenAdmin.status, 403);

    const adminRes = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Shashwat Admin',
        email: 'admin@example.com',
        password: 'AdminPassword1!',
        role: 'admin',
        adminSecret: 'test-admin-secret',
      }),
    });
    assert.equal(adminRes.status, 201);
    assert.equal(adminRes.data.user.role, 'admin');
    assert.ok(adminRes.data.token);
    assert.equal(adminRes.data.user.passwordHash, undefined);

    const storedAdmin = await db.findUserByEmail('admin@example.com');
    assert.ok(storedAdmin);
    assert.notEqual(storedAdmin.passwordHash, 'AdminPassword1!');
    assert.equal(await bcrypt.compare('AdminPassword1!', storedAdmin.passwordHash), true);
    adminToken = adminRes.data.token;

    const custRes = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Priya Sharma',
        email: 'priya@example.com',
        password: 'CustomerPassword1!',
      }),
    });
    assert.equal(custRes.status, 201);
    assert.equal(custRes.data.user.role, 'customer');
    customerToken = custRes.data.token;

    const cust2Res = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Rahul Verma',
        email: 'rahul@example.com',
        password: 'CustomerPassword2!',
      }),
    });
    assert.equal(cust2Res.status, 201);
    secondCustomerToken = cust2Res.data.token;

    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'priya@example.com',
        password: 'CustomerPassword1!',
      }),
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.data.token);

    const badLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'priya@example.com',
        password: 'wrong-password',
      }),
    });
    assert.equal(badLogin.status, 401);
  });

  it('enforces admin RBAC for product creation, editing, and deletion', async () => {
    const custCreate = await api('/api/products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        name: 'Forbidden Product',
        description: 'Should fail',
        price: 100,
        category: 'Audio',
        stock: 5,
        imageUrl: 'https://example.com/p.jpg',
      }),
    });
    assert.equal(custCreate.status, 403);

    const earbuds = await api('/api/products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Wireless Earbuds',
        description: 'Noise-cancelling Bluetooth earbuds',
        price: 1299,
        category: 'Audio',
        stock: 5,
        imageUrl: 'https://example.com/earbuds.jpg',
      }),
    });
    assert.equal(earbuds.status, 201);
    earbudsId = earbuds.data.product.id;

    const hub = await api('/api/products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'USB-C Hub 7-in-1',
        description: 'Multiport adapter with HDMI',
        price: 899,
        category: 'Accessories',
        stock: 10,
        imageUrl: 'https://example.com/hub.jpg',
      }),
    });
    assert.equal(hub.status, 201);
    hubId = hub.data.product.id;

    const tempProd = await api('/api/products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Temp Cable',
        description: 'Will be updated and deleted',
        price: 199,
        category: 'Cables',
        stock: 20,
      }),
    });
    assert.equal(tempProd.status, 201);

    const updated = await api(`/api/products/${tempProd.data.product.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ price: 249 }),
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.product.price, 249);

    const deleted = await api(`/api/products/${tempProd.data.product.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(deleted.status, 200);
  });

  it('supports viewing, searching, and filtering products by category and price range', async () => {
    const searchRes = await api('/api/products?search=earbuds');
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.data.products.length, 1);
    assert.equal(searchRes.data.products[0].id, earbudsId);

    const filterRes = await api('/api/products?category=Accessories&minPrice=500&maxPrice=1000');
    assert.equal(filterRes.status, 200);
    assert.equal(filterRes.data.products.length, 1);
    assert.equal(filterRes.data.products[0].id, hubId);

    const detailRes = await api(`/api/products/${earbudsId}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.data.product.name, 'Wireless Earbuds');
  });

  it('manages shopping cart and calculates totals on the server', async () => {
    const add1 = await api('/api/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: earbudsId, quantity: 2 }),
    });
    assert.equal(add1.status, 201);
    assert.equal(add1.data.cart.totalAmount, 2598);

    const add2 = await api('/api/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: hubId, quantity: 1 }),
    });
    assert.equal(add2.status, 201);
    assert.equal(add2.data.cart.totalItems, 3);
    assert.equal(add2.data.cart.totalAmount, 3497);

    // Exceeding stock fails
    const overStock = await api(`/api/cart/${earbudsId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ quantity: 10 }),
    });
    assert.equal(overStock.status, 400);

    // Update quantity to 3
    const updatedQty = await api(`/api/cart/${earbudsId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ quantity: 3 }),
    });
    assert.equal(updatedQty.status, 200);
    assert.equal(updatedQty.data.cart.totalAmount, 1299 * 3 + 899);

    // Remove hub item
    const removed = await api(`/api/cart/${hubId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(removed.status, 200);
    assert.equal(removed.data.cart.items.length, 1);
    assert.equal(removed.data.cart.totalAmount, 1299 * 3);

    const viewCart = await api('/api/cart', {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(viewCart.status, 200);
    assert.equal(viewCart.data.cart.totalAmount, 3897);
  });

  it('places an order, verifies stock, reduces inventory, and restricts order access', async () => {
    // Second customer puts 4 earbuds in cart (stock is currently 5)
    await api('/api/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secondCustomerToken}` },
      body: JSON.stringify({ productId: earbudsId, quantity: 4 }),
    });

    // First customer places order for 3 earbuds -> succeeds, stock drops from 5 to 2
    const placeRes = await api('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(placeRes.status, 201);
    assert.equal(placeRes.data.order.totalAmount, 3897);
    assert.equal(placeRes.data.order.status, 'Pending');
    assert.equal(placeRes.data.order.items.length, 1);
    orderId = placeRes.data.order.id;

    // Cart was cleared
    const cartAfter = await api('/api/cart', {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(cartAfter.data.cart.items.length, 0);

    // Product stock was reduced to 2
    const prodAfter = await api(`/api/products/${earbudsId}`);
    assert.equal(prodAfter.data.product.stock, 2);

    // Second customer trying to order 4 when only 2 remain fails with 400
    const overOrder = await api('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secondCustomerToken}` },
    });
    assert.equal(overOrder.status, 400);

    // Customer views own orders
    const myOrders = await api('/api/orders/my-orders', {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(myOrders.status, 200);
    assert.equal(myOrders.data.orders.length, 1);
    assert.equal(myOrders.data.orders[0].id, orderId);

    // Second customer cannot view first customer's order
    const forbiddenOrder = await api(`/api/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${secondCustomerToken}` },
    });
    assert.equal(forbiddenOrder.status, 403);

    // Customer cannot update order status
    const custStatus = await api(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ status: 'Shipped' }),
    });
    assert.equal(custStatus.status, 403);

    // Admin updates order status through Processing -> Shipped -> Delivered
    for (const status of ['Processing', 'Shipped', 'Delivered']) {
      const statusRes = await api(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status }),
      });
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.data.order.status, status);
    }
  });
});
