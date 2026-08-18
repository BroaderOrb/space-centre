import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createPool } from '../dist/pool.js';

describe('createPool', () => {
  it('recycles released objects', () => {
    let created = 0;
    const pool = createPool(() => ({ n: ++created }));
    const a = pool.acquire();
    const b = pool.acquire();
    assert.equal(pool.created, 2);
    assert.notEqual(a, b);

    pool.release(a);
    assert.equal(pool.available, 1);

    const c = pool.acquire();
    assert.equal(c, a);
    assert.equal(pool.created, 2);
    assert.equal(pool.available, 0);
    assert.equal(b.n, 2);
  });

  it('resets on release', () => {
    const pool = createPool(
      () => ({ dirty: true }),
      (item) => {
        item.dirty = false;
      },
    );
    const item = pool.acquire();
    assert.equal(item.dirty, true);
    pool.release(item);
    const again = pool.acquire();
    assert.equal(again, item);
    assert.equal(again.dirty, false);
  });
});
