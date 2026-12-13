/**
 * Last location: "take me back to where I was working".
 *
 * Hand-ported from DawinOS. Two memories, both per signed-in user (a shared
 * PC must not hand one person another's place):
 *
 *  - the last TAB used in each module, so clicking "Finance" reopens Cash Flow
 *    for the person who lives there rather than the module's first tab;
 *  - the last PAGE visited under each organisation (Zeus Group or a brand), so
 *    switching Zeus Digital → Labyrinth → Zeus Digital returns to the work
 *    instead of the dashboard.
 *
 * Only tab-level paths are remembered for a module, never a record page. A
 * record can be deleted or handed to someone else; a tab cannot.
 *
 * ZeusOS difference: DawinOS routes belong to one subsidiary each
 * (`/advisory/*`), so it works out the owner from the path. ZeusOS brands
 * share one set of routes (`/media` is the same page for every brand that has
 * the capability), so the organisation is the one selected in the switcher,
 * and a remembered page is honoured only while the target organisation's
 * sidebar (the navigation manifest, already filtered by access) still lists
 * it.
 *
 * The decisions are pure functions so they can be tested without a router or
 * a store; the store below only persists what they return.
 */

import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

/** The map is bounded: the oldest module falls off past this. */
export const MAX_REMEMBERED_MODULES = 40;

/** The slice of a sidebar item these decisions read. */
export interface NavOwner {
  href: string;
  children?: NavOwner[];
}

// ----------------------------------------------------------------------------
// Pure decisions
// ----------------------------------------------------------------------------

const segments = (path: string) => path.split('?')[0].split('/').filter(Boolean);

/**
 * The module a tab strip belongs to: the longest path prefix every tab shares
 * (`/finance`, `/strategy/kpi`). Null when the tabs share nothing, in which
 * case there is no module to remember.
 */
export function moduleKeyForTabs(tabs: ReadonlyArray<{ path: string }>): string | null {
  if (tabs.length === 0) return null;
  const [first, ...rest] = tabs.map((t) => segments(t.path));
  let shared = first.length;
  for (const parts of rest) {
    let i = 0;
    while (i < shared && i < parts.length && parts[i] === first[i]) i += 1;
    shared = i;
  }
  if (shared === 0) return null;
  return `/${first.slice(0, shared).join('/')}`;
}

/** A tab's address: its path plus the query string that selects it, if any. */
export function tabAddress(tab: { path: string; search?: string }): string {
  return tab.search ? `${tab.path}?${tab.search}` : tab.path;
}

/**
 * Where a module's index route should send the user. The remembered tab wins
 * only when it is a real sub-page of this module. Anything else (another
 * module's path, or the module root itself, which would redirect forever)
 * falls back to the module's work list.
 */
export function resolveModuleLanding(
  moduleKey: string,
  remembered: string | undefined,
  fallback: string,
): string {
  if (!remembered) return fallback;
  const path = remembered.split('?')[0];
  if (path === moduleKey || !path.startsWith(`${moduleKey}/`)) return fallback;
  return remembered;
}

/**
 * Where a sidebar entry should lead. Most manifest entries point at one fixed
 * page (`/finance/overview`, `/pricing/rate-cards`), so there is no index
 * route for `ModuleLanding` to catch: the link itself has to reopen the last
 * tab. Clicking the entry while already inside the module goes to its home,
 * so the link is never a no-op.
 */
export function resolveSidebarHref(
  href: string,
  tabs: Record<string, string> | undefined,
  currentPathname: string,
): string {
  if (!tabs) return href;
  const path = href.split('?')[0];
  const root = `/${segments(path)[0] ?? ''}`;
  for (const key of [path, root]) {
    if (key === '/') continue;
    const remembered = tabs[key];
    if (!remembered) continue;
    if (currentPathname === key || currentPathname.startsWith(`${key}/`)) return href;
    const resolved = resolveModuleLanding(key, remembered, href);
    if (resolved !== href) return resolved;
  }
  return href;
}

/**
 * Whether a sidebar lists the page: one of its entries (or their pages) shares
 * the path's first segment. The dashboard (`/`) is nobody's work page and
 * never counts.
 */
export function navOwnsPath(items: ReadonlyArray<NavOwner>, pathname: string): boolean {
  const path = pathname.split('?')[0];
  return items.some((item) => {
    const hrefs = [item.href, ...(item.children ?? []).map((c) => c.href)];
    return hrefs.some((href) => {
      const root = `/${segments(href)[0] ?? ''}`;
      return root !== '/' && (path === root || path.startsWith(`${root}/`));
    });
  });
}

/**
 * Where switching to an organisation should land. The remembered page is used
 * only while that organisation's sidebar still lists it: a brand without the
 * capability, or a person whose access has changed since, lands on the
 * default instead of an access-denied screen.
 */
export function resolveOrgLanding(args: {
  remembered: string | undefined;
  /** The target organisation's sidebar, already filtered by access. */
  navItems: ReadonlyArray<NavOwner>;
  defaultPath: string;
}): string {
  const { remembered, navItems, defaultPath } = args;
  if (!remembered) return defaultPath;
  return navOwnsPath(navItems, remembered) ? remembered : defaultPath;
}

// ----------------------------------------------------------------------------
// Store
// ----------------------------------------------------------------------------

interface UserLocations {
  tabs: Record<string, string>;
  orgs: Record<string, string>;
}

interface LastLocationState {
  byUser: Record<string, UserLocations>;
  rememberTab: (uid: string, moduleKey: string, address: string) => void;
  rememberOrgPath: (uid: string, orgId: string, address: string) => void;
}

const EMPTY: UserLocations = { tabs: {}, orgs: {} };

/**
 * A convenience must never break navigation: where `localStorage` is missing or
 * refuses writes (private windows, a full quota, a stubbed test environment)
 * the memory simply lasts for the session instead.
 */
function safeStorage(): StateStorage {
  const memory = new Map<string, string>();
  const local = (): Storage | null => {
    try {
      const candidate = globalThis.localStorage;
      return candidate && typeof candidate.setItem === 'function' ? candidate : null;
    } catch {
      return null;
    }
  };
  return {
    getItem: (name) => {
      try {
        return local()?.getItem(name) ?? memory.get(name) ?? null;
      } catch {
        return memory.get(name) ?? null;
      }
    },
    setItem: (name, value) => {
      memory.set(name, value);
      try {
        local()?.setItem(name, value);
      } catch {
        // Session-only from here on.
      }
    },
    removeItem: (name) => {
      memory.delete(name);
      try {
        local()?.removeItem(name);
      } catch {
        // Nothing to remove.
      }
    },
  };
}

/** Newest last; the oldest module falls off once the cap is passed. */
export function withRememberedTab(
  tabs: Record<string, string>,
  moduleKey: string,
  address: string,
): Record<string, string> {
  const next = { ...tabs };
  delete next[moduleKey];
  next[moduleKey] = address;
  const keys = Object.keys(next);
  for (const stale of keys.slice(0, Math.max(0, keys.length - MAX_REMEMBERED_MODULES))) {
    delete next[stale];
  }
  return next;
}

export const useLastLocationStore = create<LastLocationState>()(
  persist(
    (set) => ({
      byUser: {},
      rememberTab: (uid, moduleKey, address) => {
        set((state) => {
          const mine = state.byUser[uid] ?? EMPTY;
          if (mine.tabs[moduleKey] === address) return state;
          return {
            byUser: {
              ...state.byUser,
              [uid]: { ...mine, tabs: withRememberedTab(mine.tabs, moduleKey, address) },
            },
          };
        });
      },
      rememberOrgPath: (uid, orgId, address) => {
        set((state) => {
          const mine = state.byUser[uid] ?? EMPTY;
          if (mine.orgs[orgId] === address) return state;
          return {
            byUser: {
              ...state.byUser,
              [uid]: { ...mine, orgs: { ...mine.orgs, [orgId]: address } },
            },
          };
        });
      },
    }),
    { name: 'zeusos-last-location', storage: createJSONStorage(safeStorage) },
  ),
);

export function recallTab(uid: string | undefined, moduleKey: string): string | undefined {
  if (!uid) return undefined;
  return useLastLocationStore.getState().byUser[uid]?.tabs[moduleKey];
}

export function recallOrgPath(uid: string | undefined, orgId: string): string | undefined {
  if (!uid) return undefined;
  return useLastLocationStore.getState().byUser[uid]?.orgs[orgId];
}
