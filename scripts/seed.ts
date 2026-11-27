import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import bcrypt from 'bcrypt';
import { closePool, getPool, PostgresDatabase } from '../src/db/pool.js';

const SAMPLE_PRODUCTS = [
  {
    name: 'Wireless Earbuds',
    description: 'Active noise-cancelling Bluetooth 5.3 earbuds with 30-hour charging case.',
    price: 1299.0,
    category: 'Audio',
    stock: 25,
    imageUrl: 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=800',
  },
  {
    name: 'USB-C Hub 7-in-1',
    description: 'Aluminum multiport adapter with 4K HDMI, 100W PD pass-through, and SD card reader.',
    price: 899.0,
    category: 'Accessories',
    stock: 18,
    imageUrl: 'https://images.unsplash.com/photo-1625723044792-44de16ccb4e9?w=800',
  },
  {
    name: 'Laptop Stand',
    description: 'Ergonomic foldable aluminum laptop riser compatible with 10 to 17 inch laptops.',
    price: 699.0,
    category: 'Workspace',
    stock: 14,
    imageUrl: 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=800',
  },
  {
    name: 'HDMI Cable 2m',
    description: 'Braided ultra-high-speed HDMI 2.1 cable supporting 4K 120Hz and 8K 60Hz.',
    price: 299.0,
    category: 'Cables',
    stock: 40,
    imageUrl: 'https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=800',
  },
  {
    name: 'Phone Stand',
    description: 'Weighted desk phone dock with adjustable viewing angle and silicone pads.',
    price: 349.0,
    category: 'Accessories',
    stock: 30,
    imageUrl: 'https://images.unsplash.com/photo-1586953208448-b95a79798f07?w=800',
  },
  {
    name: 'Laptop Sleeve',
    description: 'Water-resistant neoprene 14-inch laptop sleeve with plush fleece lining.',
    price: 599.0,
    category: 'Workspace',
    stock: 22,
    imageUrl: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=800',
  },
  {
    name: 'Mouse Pad XL',
    description: 'Extended stitched-edge desk mat with low-friction micro-weave surface.',
    price: 249.0,
    category: 'Accessories',
    stock: 35,
    imageUrl: 'https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7?w=800',
  },
];

async function main() {
  const db = new PostgresDatabase();
  await db.ensureSchema();

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim() || 'admin@copperstore.com';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD?.trim() || 'Admin@123456';
  const customerEmail = process.env.SEED_CUSTOMER_EMAIL?.trim() || 'customer@copperstore.com';
  const customerPassword = process.env.SEED_CUSTOMER_PASSWORD?.trim() || 'Customer@123456';

  if (!(await db.findUserByEmail(adminEmail))) {
    await db.createUser({
      name: 'Shashwat Admin',
      email: adminEmail,
      passwordHash: await bcrypt.hash(adminPassword, 10),
      role: 'admin',
    });
    console.log(`Seeded admin user: ${adminEmail}`);
  }

  if (!(await db.findUserByEmail(customerEmail))) {
    await db.createUser({
      name: 'Priya Sharma',
      email: customerEmail,
      passwordHash: await bcrypt.hash(customerPassword, 10),
      role: 'customer',
    });
    console.log(`Seeded customer user: ${customerEmail}`);
  }

  const pool = getPool();
  const { rows } = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM products');
  const existingCount = Number(rows[0]?.count ?? 0);

  if (existingCount === 0) {
    for (const product of SAMPLE_PRODUCTS) {
      await db.createProduct(product);
    }
    console.log(`Seeded ${SAMPLE_PRODUCTS.length} sample products.`);
  } else {
    console.log(`Products table already has ${existingCount} items; skipping product seed.`);
  }

  await closePool();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exitCode = 1;
});
