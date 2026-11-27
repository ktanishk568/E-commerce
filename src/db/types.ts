export type UserRole = 'customer' | 'admin';

export type OrderStatus = 'Pending' | 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled';

export const ORDER_STATUSES: readonly OrderStatus[] = [
  'Pending',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
] as const;

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface ProductRecord {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  stock: number;
  imageUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface CartItemView {
  productId: string;
  name: string;
  description: string;
  category: string;
  imageUrl: string;
  unitPrice: number;
  availableStock: number;
  quantity: number;
  subtotal: number;
}

export interface CartSummary {
  items: CartItemView[];
  itemCount: number;
  totalItems: number;
  totalAmount: number;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  productId: string | null;
  productName: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
}

export interface OrderRecord {
  id: string;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  totalAmount: number;
  status: OrderStatus;
  items: OrderItemRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductQueryFilter {
  search?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'name_asc';
  page: number;
  limit: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface Database {
  ensureSchema(): Promise<void>;
  healthCheck(): Promise<boolean>;
  // Users
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<UserRecord>;
  // Products
  listProducts(filter: ProductQueryFilter): Promise<PaginatedResult<ProductRecord>>;
  findProductById(id: string): Promise<ProductRecord | null>;
  createProduct(input: {
    name: string;
    description: string;
    price: number;
    category: string;
    stock: number;
    imageUrl: string;
  }): Promise<ProductRecord>;
  updateProduct(
    id: string,
    input: Partial<{
      name: string;
      description: string;
      price: number;
      category: string;
      stock: number;
      imageUrl: string;
    }>,
  ): Promise<ProductRecord | null>;
  deleteProduct(id: string): Promise<boolean>;
  // Cart
  getCart(userId: string): Promise<CartSummary>;
  addCartItem(userId: string, productId: string, quantity: number): Promise<CartSummary>;
  setCartItemQuantity(userId: string, productId: string, quantity: number): Promise<CartSummary>;
  removeCartItem(userId: string, productId: string): Promise<CartSummary>;
  clearCart(userId: string): Promise<CartSummary>;
  // Orders
  placeOrderFromCart(customerId: string): Promise<OrderRecord>;
  listOrdersByCustomer(customerId: string): Promise<OrderRecord[]>;
  listAllOrders(filter: {
    status?: OrderStatus;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<OrderRecord>>;
  findOrderById(orderId: string): Promise<OrderRecord | null>;
  updateOrderStatus(orderId: string, status: OrderStatus): Promise<OrderRecord | null>;
}
