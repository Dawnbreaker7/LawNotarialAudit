import type { SessionRole } from "@/types/database";

export const TAB_CACHE_STALE_MS = 15_000;
export const TAB_CACHE_DEFAULT_TTL_MS = 45_000;

export const TAB_CACHE_KEYS = {
  dashboard: "owner:dashboard",
  auditPrefix: "owner:audit:",
  auditDefault: "owner:audit:page=1&page_size=25",
  books: "owner:books",
  devices: "owner:devices",
  staff: "owner:staff",
} as const;

interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

const cacheStore = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();
let backgroundPrewarmScheduled = false;

export function getCached<T>(key: string): T | null {
  const entry = cacheStore.get(key);
  return entry ? (entry.data as T) : null;
}

export function getCacheTimestamp(key: string): number | null {
  return cacheStore.get(key)?.updatedAt ?? null;
}

export function isCacheStale(
  key: string,
  staleAfterMs = TAB_CACHE_STALE_MS
): boolean {
  const entry = cacheStore.get(key);
  if (!entry) return true;
  return Date.now() - entry.updatedAt >= staleAfterMs;
}

export function setCached<T>(key: string, data: T): T {
  cacheStore.set(key, {
    data,
    updatedAt: Date.now(),
  });
  return data;
}

export interface FetchWithCacheOptions {
  ttlMs?: number;
  force?: boolean;
}

export async function fetchWithCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: FetchWithCacheOptions
): Promise<T> {
  const ttlMs = options?.ttlMs ?? TAB_CACHE_DEFAULT_TTL_MS;
  const force = options?.force ?? false;

  if (!force) {
    const cached = cacheStore.get(key);
    if (cached && Date.now() - cached.updatedAt < ttlMs) {
      return cached.data as T;
    }
  }

  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) {
    return existingPromise as Promise<T>;
  }

  const requestPromise = (async () => {
    const data = await fetcher();
    setCached(key, data);
    return data;
  })().finally(() => {
    if (inFlightRequests.get(key) === requestPromise) {
      inFlightRequests.delete(key);
    }
  });

  inFlightRequests.set(key, requestPromise);
  return requestPromise;
}

export function invalidateCache(prefixOrKey?: string): void {
  backgroundPrewarmScheduled = false;
  if (!prefixOrKey) {
    cacheStore.clear();
    inFlightRequests.clear();
    return;
  }

  for (const key of Array.from(cacheStore.keys())) {
    if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
      cacheStore.delete(key);
    }
  }
  for (const key of Array.from(inFlightRequests.keys())) {
    if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
      inFlightRequests.delete(key);
    }
  }
}

export function buildAuditCacheKey(params: URLSearchParams): string {
  const entries = Array.from(params.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const normalized = new URLSearchParams(entries);
  return `${TAB_CACHE_KEYS.auditPrefix}${normalized.toString()}`;
}

export async function fetchApiJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const payload = (await res.json().catch(() => ({}))) as T & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(
      typeof payload?.error === "string" && payload.error
        ? payload.error
        : `Request failed (${res.status})`
    );
  }
  return payload;
}

const PREFETCH_ROUTES: Record<
  string,
  { key: string; url: string; ownerOnly: boolean }
> = {
  "/owner/dashboard": {
    key: TAB_CACHE_KEYS.dashboard,
    url: "/api/owner/dashboard",
    ownerOnly: false,
  },
  "/owner/audit": {
    key: TAB_CACHE_KEYS.auditDefault,
    url: "/api/owner/audit?page=1&page_size=25",
    ownerOnly: false,
  },
  "/owner/books": {
    key: TAB_CACHE_KEYS.books,
    url: "/api/owner/books",
    ownerOnly: true,
  },
  "/owner/devices": {
    key: TAB_CACHE_KEYS.devices,
    url: "/api/owner/devices",
    ownerOnly: true,
  },
  "/owner/settings": {
    key: TAB_CACHE_KEYS.staff,
    url: "/api/owner/staff",
    ownerOnly: true,
  },
};

export function prefetchOwnerTab(
  href: string,
  role: SessionRole
): Promise<void> {
  const cleanHref = href.split("?")[0];
  const target = PREFETCH_ROUTES[cleanHref];
  if (!target) return Promise.resolve();
  if (target.ownerOnly && role !== "owner") return Promise.resolve();

  // If fresh enough (< 15s), return cleanly without extra network work.
  if (!isCacheStale(target.key, TAB_CACHE_STALE_MS)) {
    return Promise.resolve();
  }

  return fetchWithCache(
    target.key,
    () => fetchApiJson<unknown>(target.url),
    { ttlMs: TAB_CACHE_DEFAULT_TTL_MS }
  )
    .then(() => undefined)
    .catch(() => undefined);
}

export function scheduleOwnerTabsPrewarm(role: SessionRole): void {
  if (typeof window === "undefined") return;
  if (role !== "owner" && role !== "branch_manager") return;
  if (backgroundPrewarmScheduled) return;
  backgroundPrewarmScheduled = true;

  const runPrewarm = () => {
    if (role === "branch_manager") {
      void prefetchOwnerTab("/owner/audit", role);
      return;
    }

    const targets = [
      "/owner/audit",
      "/owner/books",
      "/owner/devices",
      "/owner/settings",
    ];
    for (const href of targets) {
      void prefetchOwnerTab(href, role);
    }
  };

  window.setTimeout(() => {
    if (
      typeof window !== "undefined" &&
      "requestIdleCallback" in window &&
      typeof window.requestIdleCallback === "function"
    ) {
      window.requestIdleCallback(() => runPrewarm(), { timeout: 1200 });
    } else {
      runPrewarm();
    }
  }, 400);
}
