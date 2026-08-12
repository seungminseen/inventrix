// Application configuration (FR-30) with fail-fast startup validation (FR-32).
// Secrets have no code defaults (NFR-SEC-1): a missing JWT_SECRET aborts startup.
import { z } from 'zod';

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  jwtSecret: string;
  database: {
    host: string;
    port: number;
    name: string;
    user: string;
    password: string;
  };
  s3: {
    bucketName?: string;
    region?: string;
    cloudfrontUrl?: string;
  };
  bedrockRegion: string;
  allowedOrigins: string[];
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  // Required secret — no default, must be provided (FR-32, NFR-SEC-1, C-2).
  JWT_SECRET: z.string().min(1, 'JWT_SECRET is required and has no default'),
  DATABASE_HOST: z.string().min(1, 'DATABASE_HOST is required'),
  DATABASE_PORT: z.coerce.number().int().positive().default(5432),
  DATABASE_NAME: z.string().min(1, 'DATABASE_NAME is required'),
  DATABASE_USER: z.string().min(1, 'DATABASE_USER is required'),
  DATABASE_PASSWORD: z.string().min(1, 'DATABASE_PASSWORD is required'),
  S3_BUCKET_NAME: z.string().optional(),
  S3_REGION: z.string().optional(),
  CLOUDFRONT_URL: z.string().optional(),
  AWS_REGION: z.string().default('ap-northeast-2'),
  ALLOWED_ORIGINS: z.string().optional(),
});

/**
 * Parse and validate configuration from an environment map.
 * Throws an aggregated error listing every missing/invalid variable.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid configuration. Fix the following environment variables:\n${issues}`);
  }
  const e = parsed.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    jwtSecret: e.JWT_SECRET,
    database: {
      host: e.DATABASE_HOST,
      port: e.DATABASE_PORT,
      name: e.DATABASE_NAME,
      user: e.DATABASE_USER,
      password: e.DATABASE_PASSWORD,
    },
    s3: {
      bucketName: e.S3_BUCKET_NAME,
      region: e.S3_REGION,
      cloudfrontUrl: e.CLOUDFRONT_URL || undefined,
    },
    bedrockRegion: e.AWS_REGION,
    allowedOrigins: e.ALLOWED_ORIGINS
      ? e.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
      : ['http://localhost:5173'],
  };
}
