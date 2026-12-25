import { describe, expect, it } from 'vitest';
import { clientsInScope } from '../ClientsPage';
import type { Client } from '@/modules/contracts/types/client.types';

const c = (id: string, primaryBrandId: string) => ({ id, name: id, primaryBrandId }) as unknown as Client;

describe('clientsInScope', () => {
  const all = [c('a', 'labyrinth'), c('b', 'zeus-digital'), c('c', 'zeus-group')];

  it('lists every client for the group', () => {
    expect(clientsInScope(all, null).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it("lists only the brand's own clients for a brand AD", () => {
    expect(clientsInScope(all, 'labyrinth').map((x) => x.id)).toEqual(['a']);
  });
});
