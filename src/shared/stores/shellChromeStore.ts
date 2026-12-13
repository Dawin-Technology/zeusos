/**
 * What the module header hands to the shell's top bar.
 *
 * The module title used to be a 56px row of its own under the top bar. It is
 * now a crumb IN the top bar (compact chrome), so `ModuleTabNav` publishes its
 * title here and the shell reads it — the two are siblings in the tree, not
 * parent and child, so props cannot carry it.
 *
 * Headers NEST: Strategy's layout wraps the KPI area, which has a ModuleTabNav
 * of its own. The crumb names the INNERMOST header, with the one around it as
 * its parent. Mount order cannot decide which is
 * innermost (the outer one is already mounted when you navigate into the inner
 * one; on a cold load the inner one's effect runs first), so each entry
 * carries its DOM node and document order decides.
 *
 * Nothing here persists — it is a mirror of what is mounted.
 */

import { create } from 'zustand';

export interface ModuleChrome {
  title: string;
  subtitle?: string;
  backPath?: string;
  backLabel?: string;
}

interface ChromeEntry extends ModuleChrome {
  id: string;
  node: Node | null;
}

export interface ResolvedChrome extends ModuleChrome {
  /** Title of the module header around this one, when headers nest. */
  parentTitle?: string;
}

/** Outermost first: an entry whose node FOLLOWS another's in the document is further in. */
export function orderChrome<T extends { node: Node | null }>(entries: T[]): T[] {
  return [...entries].sort((a, b) => {
    if (!a.node || !b.node || a.node === b.node) return 0;
    return a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}

export function resolveChrome(entries: ChromeEntry[]): ResolvedChrome | null {
  if (entries.length === 0) return null;
  const ordered = orderChrome(entries);
  const inner = ordered[ordered.length - 1];
  const outer = ordered.length > 1 ? ordered[ordered.length - 2] : null;
  return {
    title: inner.title,
    subtitle: inner.subtitle,
    backPath: inner.backPath,
    backLabel: inner.backLabel,
    parentTitle: outer?.title,
  };
}

interface ShellChromeState {
  entries: ChromeEntry[];
  publish: (id: string, chrome: ModuleChrome, node: Node | null) => void;
  withdraw: (id: string) => void;
}

export const useShellChromeStore = create<ShellChromeState>()((set) => ({
  entries: [],
  publish: (id, chrome, node) =>
    set((s) => ({ entries: [...s.entries.filter((e) => e.id !== id), { ...chrome, id, node }] })),
  withdraw: (id) => set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
}));

/**
 * Whether the header with this id is the innermost one mounted. Only the
 * innermost shows its module actions on desktop: two sets of actions on two
 * stacked tab strips read as one confused toolbar.
 */
export function useIsInnermostChrome(id: string): boolean {
  return useShellChromeStore((s) => {
    const ordered = orderChrome(s.entries);
    return ordered.length > 0 && ordered[ordered.length - 1].id === id;
  });
}

/** The crumb the top bar shows, or null outside any module. */
export function useModuleChrome(): ResolvedChrome | null {
  const entries = useShellChromeStore((s) => s.entries);
  return resolveChrome(entries);
}
