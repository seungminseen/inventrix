-- Development-only user seed (NEVER applied in production) (FR-9, NFR-SEC-4, C-3).
-- Passwords are pre-hashed with bcrypt (cost 10):
--   admin@inventrix.com    / admin123
--   customer@inventrix.com / customer123
-- These well-known credentials exist for local development only. Production
-- provisions its initial admin through a secure out-of-band flow (see README).
-- The seed runner (src/db/seed.ts) only applies this when NODE_ENV !== 'production'
-- and the users table is empty.

INSERT INTO users (email, password, name, role) VALUES
    ('admin@inventrix.com', '$2a$10$z.Kxg8zC1z7rIZv.RWYNQeuFnsj0wB0NxQJR6xQc9uwO/NEFCpeF6', 'Admin User', 'admin'),
    ('customer@inventrix.com', '$2a$10$HYOgXMO/yDhkpM8msUwDTOzil.O39d4vMSV.euDE6VKLtjHYnOdR6', 'Customer User', 'customer');
