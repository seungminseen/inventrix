// Builds the Express app over a test Db and returns a supertest agent.
import request from 'supertest';
import { createApp, type AppOverrides } from '../../src/app.js';
import type { Db } from '../../src/db/pool.js';
import type { AppConfig } from '../../src/config.js';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: 'test',
    port: 3000,
    jwtSecret: 'test-secret',
    database: { host: 'localhost', port: 5432, name: 'test', user: 'test', password: 'test' },
    s3: {},
    bedrockRegion: 'us-east-1',
    allowedOrigins: ['http://localhost:5173'],
    ...overrides,
  };
}

export function makeAgent(db: Db, overrides?: AppOverrides) {
  return request(createApp(db, testConfig(), overrides));
}

/** Log in with a known dev-seed account and return the bearer token. */
export async function login(db: Db, email: string, password: string): Promise<string> {
  const res = await makeAgent(db).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`login failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  return res.body.token as string;
}

export const ADMIN = { email: 'admin@inventrix.com', password: 'admin123' };
export const CUSTOMER = { email: 'customer@inventrix.com', password: 'customer123' };
