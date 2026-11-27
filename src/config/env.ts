import 'dotenv/config';

export interface AppConfig {
  port: number;
  jwtSecret: string;
  jwtExpiresIn: string;
  adminRegisterSecret: string;
  databaseUrl: string;
}

export function getConfig(): AppConfig {
  const jwtSecret = process.env.JWT_SECRET?.trim() || '';
  if (!jwtSecret && process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be configured in production');
  }

  const databaseUrl =
    process.env.DATABASE_URL_POOLED?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    '';

  return {
    port: Number(process.env.PORT) || 3000,
    jwtSecret: jwtSecret || 'dev-insecure-jwt-secret-change-me-32chars',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || '7d',
    adminRegisterSecret: process.env.ADMIN_REGISTER_SECRET?.trim() || '',
    databaseUrl,
  };
}
