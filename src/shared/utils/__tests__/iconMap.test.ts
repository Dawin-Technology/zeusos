import { describe, expect, it } from 'vitest';
import { NAV_MANIFEST_PARENT, resolveNav } from '@/core/navigation/manifest';
import {
  ADMIN_NAVIGATION,
  AGENCY_NAVIGATION,
  COMMERCIAL_NAVIGATION,
  CORPORATE_NAVIGATION,
  UTILITY_NAVIGATION,
  type NavItem,
} from '@/config/navigation.unified';
import { getIconByName } from '../iconMap';

const flatten = (items: NavItem[]): NavItem[] => items.flatMap((i) => [i, ...flatten(i.children ?? [])]);

describe('navigation icons', () => {
  it('every icon a sidebar entry names is in the icon map (a missing one renders a blank circle)', () => {
    const manifest = [
      ...NAV_MANIFEST_PARENT,
      ...resolveNav('SUBSIDIARY', 'zeus-digital'),
      ...resolveNav('SUBSIDIARY_SELLING', 'labyrinth'),
      ...resolveNav('SUBSIDIARY', 'odd-gorilla'),
    ];
    const missing = [...new Set(manifest.map((i) => i.icon).filter((n): n is string => !!n))].filter((n) => !getIconByName(n));
    expect(missing).toEqual([]);
  });

  it('every icon the Group menu, the command palette and the admin lists name is in the icon map', () => {
    const all = flatten([
      ...CORPORATE_NAVIGATION,
      ...UTILITY_NAVIGATION,
      ...ADMIN_NAVIGATION,
      ...AGENCY_NAVIGATION,
      ...COMMERCIAL_NAVIGATION,
    ]);
    const missing = [...new Set(all.map((i) => i.icon).filter(Boolean))].filter((n) => !getIconByName(n as string));
    expect(missing).toEqual([]);
  });
});
