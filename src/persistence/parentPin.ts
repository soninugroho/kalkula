// Parent PIN: stored only as a salted SHA-256 hash. This is a "keep the kids
// out" lock for a local MVP, not strong security — anyone with browser
// devtools can clear it. Repeated wrong entries trigger a short lockout.

import type { KeyValueStore } from './repository';

export const PIN_KEY = 'kalkula:v1:parentPin';
export const MAX_FAILURES = 5;
export const LOCKOUT_MS = 30_000;

interface StoredPin {
  salt: string;
  hash: string;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  return toHex(await crypto.subtle.digest('SHA-256', data));
}

function readStored(store: KeyValueStore): StoredPin | null {
  try {
    const raw = store.getItem(PIN_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredPin>;
    return typeof v.salt === 'string' && typeof v.hash === 'string' ? { salt: v.salt, hash: v.hash } : null;
  } catch {
    return null;
  }
}

export function hasPin(store: KeyValueStore): boolean {
  return readStored(store) !== null;
}

export async function setPin(store: KeyValueStore, pin: string): Promise<void> {
  if (!isValidPin(pin)) throw new Error('PIN must be 4–6 digits');
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  store.setItem(PIN_KEY, JSON.stringify({ salt, hash: await hashPin(pin, salt) }));
}

export async function verifyPin(store: KeyValueStore, pin: string): Promise<boolean> {
  const stored = readStored(store);
  if (!stored || !isValidPin(pin)) return false;
  return (await hashPin(pin, stored.salt)) === stored.hash;
}

export interface Lockout {
  failures: number;
  lockedUntil: number;
}

/** Record a failed attempt; after MAX_FAILURES, lock for LOCKOUT_MS. */
export function registerFailure(l: Lockout, now: number): Lockout {
  const failures = l.failures + 1;
  return failures >= MAX_FAILURES ? { failures: 0, lockedUntil: now + LOCKOUT_MS } : { failures, lockedUntil: l.lockedUntil };
}

export function lockRemainingMs(l: Lockout, now: number): number {
  return Math.max(0, l.lockedUntil - now);
}
