import { describe, expect, it } from 'vitest';
import { uid } from './ObjectManager';

describe('uid', () => {
  it('creates collision-resistant, string IDs', () => {
    const ids = new Set(Array.from({ length: 100 }, () => uid()));
    expect(ids.size).toBe(100);
  });
});
