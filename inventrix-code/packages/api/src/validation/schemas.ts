// Request validation schemas (FR-16, FR-17). Applied at the route boundary so
// invalid input yields HTTP 400 with field-level detail rather than a database
// error or an unhandled exception.
import { z } from 'zod';

const nullableString = z.string().nullish().transform((v) => v ?? null);

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1, 'password is required'),
});

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1, 'password is required'),
  name: z.string().min(1, 'name is required'),
});

export const productSchema = z.object({
  name: z.string().min(1, 'name is required'),
  description: nullableString,
  price: z.number().nonnegative('price must be >= 0'),
  stock: z.number().int('stock must be an integer').nonnegative('stock must be >= 0').default(0),
  image_url: nullableString,
});

export const generateImageSchema = z.object({
  productName: z.string().min(1, 'productName is required'),
  description: z.string().default(''),
});

export const orderCreateSchema = z.object({
  items: z
    .array(
      z.object({
        product_id: z.number().int().positive('product_id must be a positive integer'),
        quantity: z.number().int().positive('quantity must be a positive integer'),
      }),
    )
    .min(1, 'items must be a non-empty array'),
});

export const ORDER_STATUSES = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'] as const;

export const orderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
});

export const idParamSchema = z.object({
  id: z.coerce.number().int().positive('id must be a positive integer'),
});

export type ProductInputParsed = z.infer<typeof productSchema>;
export type OrderCreateParsed = z.infer<typeof orderCreateSchema>;
