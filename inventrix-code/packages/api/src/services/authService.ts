// Authentication domain logic. Password hashing/verification is async so it does
// not block the event loop (NFR-PERF-2).
import bcrypt from 'bcryptjs';
import type { Db } from '../db/pool.js';
import type { TokenService } from '../auth/token.js';
import * as userRepository from '../repositories/userRepository.js';
import { badRequest, unauthorized } from '../errors.js';

const BCRYPT_ROUNDS = 10;

export interface AuthResult {
  token: string;
  user: { id: number; email: string; name: string; role: string };
}

export async function login(
  db: Db,
  tokens: TokenService,
  email: string,
  password: string,
): Promise<AuthResult> {
  const user = await userRepository.findByEmail(db, email);
  if (!user || !(await bcrypt.compare(password, user.password))) {
    throw unauthorized('Invalid credentials');
  }
  const token = tokens.sign({ id: user.id, email: user.email, role: user.role });
  return { token, user: { id: user.id, email: user.email, name: user.name, role: user.role } };
}

export async function register(
  db: Db,
  tokens: TokenService,
  input: { email: string; password: string; name: string },
): Promise<AuthResult> {
  if (await userRepository.existsByEmail(db, input.email)) {
    throw badRequest('Email already registered');
  }
  const hashed = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const { id } = await userRepository.createUser(db, {
    email: input.email,
    password: hashed,
    name: input.name,
    role: 'customer',
  });
  const token = tokens.sign({ id, email: input.email, role: 'customer' });
  return { token, user: { id, email: input.email, name: input.name, role: 'customer' } };
}
