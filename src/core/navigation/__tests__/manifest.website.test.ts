/**
 * Website CMS: parent-org only, like its route guard, callables and rules.
 */
import { describe, expect, it } from 'vitest';
import { resolveNav } from '../manifest';

describe('manifest — Website', () => {
  it('parent org gets Website, routed to /website', () => {
    expect(resolveNav('PARENT', 'zeus-group').find((i) => i.moduleId === 'website')?.routePath).toBe('/website');
  });

  it.each(['SUBSIDIARY', 'SUBSIDIARY_SELLING'] as const)('%s does not', (kind) => {
    expect(resolveNav(kind, 'labyrinth').some((i) => i.moduleId === 'website')).toBe(false);
  });
});
