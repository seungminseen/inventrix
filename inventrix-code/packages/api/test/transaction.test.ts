// Verifies the production transaction orchestration (createDbFromPool) issues
// BEGIN/COMMIT on success and BEGIN/ROLLBACK on failure, and always releases the
// client (FR-13). The pg-mem harness bypasses this path, so it is tested here
// against a fake pool.
import { describe, it, expect, vi } from 'vitest';
import type pg from 'pg';
import { createDbFromPool } from '../src/db/pool.js';

function fakePool() {
  const calls: string[] = [];
  const release = vi.fn();
  const client = {
    query: vi.fn(async (text: string) => {
      calls.push(text);
      return { rows: [], rowCount: 0 };
    }),
    release,
  };
  const pool = { connect: vi.fn(async () => client) } as unknown as pg.Pool;
  return { pool, client, calls, release };
}

describe('createDbFromPool.withTransaction', () => {
  it('wraps work in BEGIN ... COMMIT and releases the client', async () => {
    const { pool, calls, release } = fakePool();
    const db = createDbFromPool(pool);

    const result = await db.withTransaction(async (tx) => {
      await tx.query('INSERT INTO t VALUES (1)');
      return 'done';
    });

    expect(result).toBe('done');
    expect(calls).toEqual(['BEGIN', 'INSERT INTO t VALUES (1)', 'COMMIT']);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('issues ROLLBACK (not COMMIT) and rethrows when the callback fails', async () => {
    const { pool, calls, release } = fakePool();
    const db = createDbFromPool(pool);

    await expect(
      db.withTransaction(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(calls).toEqual(['BEGIN', 'ROLLBACK']);
    expect(calls).not.toContain('COMMIT');
    expect(release).toHaveBeenCalledTimes(1);
  });
});
