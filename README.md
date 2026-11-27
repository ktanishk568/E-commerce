# Copper E-Commerce Backend API

A production-ready REST API for an e-commerce platform built with **Node.js**, **Express 5**, **TypeScript**, **PostgreSQL**, **bcrypt**, and **JWT**, ready for deployment on **Vercel**.

## Features

- **Authentication & Role-Based Access Control (RBAC)**
  - Secure user registration and login using `bcrypt` password hashing and signed `JWT` bearer tokens
  - Distinct `customer` and `admin` roles
- **Product Management**
  - Stores `name`, `description`, `price`, `category`, `stock`, and `imageUrl`
  - Admin CRUD (`POST`, `PUT`/`PATCH`, `DELETE`)
  - Customer browsing with case-insensitive `search`, `category` filter, `minPrice` / `maxPrice` range, `inStock`, sorting, and pagination
- **Shopping Cart**
  - Persistent per-user cart with stock validation
  - Add items, update quantities (`0` removes item), remove items, or clear cart
  - Cart item subtotals and total amount are always computed on the server
- **Order Management**
  - Transactional order placement (`BEGIN` / `SELECT ... FOR UPDATE` / `COMMIT`)
  - Verifies stock availability before confirming orders and decrements product inventory atomically
  - Customers can view their own orders; admins can inspect all orders and update order status (`Pending`, `Processing`, `Shipped`, `Delivered`, `Cancelled`, restoring stock on cancellation)

## API Endpoints

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | API documentation & endpoint reference |
| `GET` | `/api/health` | Public | Health & PostgreSQL connectivity check |
| `POST` | `/api/auth/register` | Public | Register a new customer (or admin with `adminSecret`) |
| `POST` | `/api/auth/login` | Public | Log in with email & password, returns JWT |
| `GET` | `/api/auth/me` | Authenticated | Get current authenticated user profile |
| `GET` | `/api/products` | Public | List, search (`search` / `q`), filter (`category`, `minPrice`, `maxPrice`, `inStock`), sort & paginate |
| `GET` | `/api/products/:id` | Public | Get product details |
| `POST` | `/api/products` | Admin | Create a product |
| `PATCH` / `PUT` | `/api/products/:id` | Admin | Update a product |
| `DELETE` | `/api/products/:id` | Admin | Delete a product |
| `GET` | `/api/cart` | Authenticated | View cart with server-calculated totals |
| `POST` | `/api/cart` | Authenticated | Add item to cart (`{ productId, quantity }`) |
| `PATCH` / `PUT` | `/api/cart/:productId` | Authenticated | Update quantity (`{ quantity }`) |
| `DELETE` | `/api/cart/:productId` | Authenticated | Remove item from cart |
| `DELETE` | `/api/cart` | Authenticated | Clear entire cart |
| `POST` | `/api/orders` | Authenticated | Place order from cart |
| `GET` | `/api/orders/my-orders` | Authenticated | View own order history |
| `GET` | `/api/orders` | Admin | List all orders (supports `status`, `page`, `limit`) |
| `GET` | `/api/orders/:id` | Owner / Admin | View single order |
| `PATCH` | `/api/orders/:id/status` | Admin | Update order status (`Pending`, `Processing`, `Shipped`, `Delivered`, `Cancelled`) |

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables in `.env.local` (see `.env.example`):
   - `DATABASE_URL` (PostgreSQL connection string, e.g., Neon Postgres via Vercel Marketplace)
   - `JWT_SECRET`
   - `ADMIN_REGISTER_SECRET` (optional secret required when registering with `"role": "admin"`)
3. Push database schema and seed sample Copper products & demo accounts:
   ```bash
   npm run db:push
   npm run db:seed
   ```
4. Run tests or start the development server:
   ```bash
   npm test
   npm run typecheck
   npm run dev
   ```
