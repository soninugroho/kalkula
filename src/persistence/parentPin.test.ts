import { describe, expect, it } from 'vitest';
import { MemoryStore } from './repository';
import { hasPin, isValidPin, lockRemainingMs, LOCKOUT_MS, MAX_FAILURES, PIN_KEY, registerFailure, setPin, verifyPin } from './parentPin';

describe('parent PIN', () => {
  it('validates format', () => {
    expect(isValidPin('2212')).toBe(true);
    expect(isValidPin('123456')).toBe(true);
    for (const bad of ['', '123', '1234567', '12a4', ' 1234', '12.4']) expect(isValidPin(bad)).toBe(false);
  });

  it('sets and verifies without storing the PIN in plain text', async () => {
    const store = new MemoryStore();
    expect(hasPin(store)).toBe(false);
    await setPin(store, '4821');
    expect(hasPin(store)).toBe(true);
    expect(store.getItem(PIN_KEY)).not.toContain('4821');
    expect(await verifyPin(store, '4821')).toBe(true);
    expect(await verifyPin(store, '4822')).toBe(false);
    expect(await verifyPin(store, '')).toBe(false);
  });

  it('salts hashes so the same PIN stores differently', async () => {
    const a = new MemoryStore();
    const b = new MemoryStore();
    await setPin(a, '1111');
    await setPin(b, '1111');
    expect(a.getItem(PIN_KEY)).not.toBe(b.getItem(PIN_KEY));
  });

  it('rejects invalid PINs and treats corrupt storage as no PIN', async () => {
    const store = new MemoryStore();
    await expect(setPin(store, '12')).rejects.toThrow();
    store.setItem(PIN_KEY, '{not json');
    expect(hasPin(store)).toBe(false);
    expect(await verifyPin(store, '1234')).toBe(false);
  });

  it('locks out after repeated failures', () => {
    let l = { failures: 0, lockedUntil: 0 };
    for (let i = 0; i < MAX_FAILURES - 1; i++) l = registerFailure(l, 1000);
    expect(lockRemainingMs(l, 1000)).toBe(0);
    l = registerFailure(l, 1000);
    expect(lockRemainingMs(l, 1000)).toBe(LOCKOUT_MS);
    expect(lockRemainingMs(l, 1000 + LOCKOUT_MS)).toBe(0);
    expect(l.failures).toBe(0);
  });
});
