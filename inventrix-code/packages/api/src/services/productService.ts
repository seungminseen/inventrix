// Product domain logic. Thin orchestration over the product repository.
import type { Db } from '../db/pool.js';
import * as productRepository from '../repositories/productRepository.js';
import type { Product } from '../repositories/productRepository.js';
import { notFound } from '../errors.js';

export interface ProductInput {
  name: string;
  description: string | null;
  price: number;
  stock: number;
  image_url: string | null;
}

export function list(db: Db): Promise<Product[]> {
  return productRepository.listActive(db);
}

export async function get(db: Db, id: number): Promise<Product> {
  const product = await productRepository.findActiveById(db, id);
  if (!product) {
    throw notFound('Product not found');
  }
  return product;
}

export function create(db: Db, input: ProductInput): Promise<Product> {
  return productRepository.createProduct(db, input);
}

export async function update(db: Db, id: number, input: ProductInput): Promise<Product> {
  const product = await productRepository.updateProduct(db, id, input);
  if (!product) {
    throw notFound('Product not found');
  }
  return product;
}

export async function remove(db: Db, id: number): Promise<void> {
  const deleted = await productRepository.softDeleteProduct(db, id);
  if (!deleted) {
    throw notFound('Product not found');
  }
}
