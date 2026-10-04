import type { ChildProfile } from '../domain/types';
import { migrateProfile } from '../engine/profile';

// Persistence boundary. The app only talks to `ProfileRepository`, so a
// Supabase implementation (profiles table keyed by id, JSON column for
// skills/facts, sessions table) can replace LocalStorageRepository later
// without touching engines or UI.

export interface ProfileRepository {
  loadAll(): Promise<ChildProfile[]>;
  save(profile: ChildProfile): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const INDEX_KEY = 'kalkula:v1:profiles';
const profileKey = (id: string) => `kalkula:v1:profile:${id}`;

export class LocalStorageRepository implements ProfileRepository {
  constructor(private store: KeyValueStore) {}

  private index(): string[] {
    try {
      const raw = this.store.getItem(INDEX_KEY);
      const ids = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  async loadAll(): Promise<ChildProfile[]> {
    const out: ChildProfile[] = [];
    for (const id of this.index()) {
      try {
        const raw = this.store.getItem(profileKey(id));
        if (raw) out.push(migrateProfile(JSON.parse(raw) as ChildProfile));
      } catch {
        // Corrupt entry: skip rather than break the app.
      }
    }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  }

  async save(profile: ChildProfile): Promise<void> {
    this.store.setItem(profileKey(profile.id), JSON.stringify(profile));
    const ids = this.index();
    if (!ids.includes(profile.id)) this.store.setItem(INDEX_KEY, JSON.stringify([...ids, profile.id]));
  }

  async remove(id: string): Promise<void> {
    this.store.removeItem(profileKey(id));
    this.store.setItem(INDEX_KEY, JSON.stringify(this.index().filter((x) => x !== id)));
  }
}

export class MemoryStore implements KeyValueStore {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

let defaultStore: KeyValueStore | null = null;

/** localStorage when usable (private mode can block it), otherwise in-memory. */
export function getDefaultStore(): KeyValueStore {
  if (defaultStore) return defaultStore;
  try {
    const ls = globalThis.localStorage;
    const probe = '__kalkula_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    defaultStore = ls;
  } catch {
    defaultStore = new MemoryStore();
  }
  return defaultStore;
}

export function createDefaultRepository(): ProfileRepository {
  return new LocalStorageRepository(getDefaultStore());
}
