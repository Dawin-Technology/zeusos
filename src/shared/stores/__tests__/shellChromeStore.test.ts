import { beforeEach, describe, expect, it } from 'vitest';
import { orderChrome, resolveChrome, useShellChromeStore } from '../shellChromeStore';

function nodes() {
  const outer = document.createElement('div');
  const inner = document.createElement('div');
  document.body.append(outer, inner);
  return { outer, inner };
}

describe('resolveChrome', () => {
  it('is null with no module header mounted', () => {
    expect(resolveChrome([])).toBeNull();
  });

  it('shows the one header there is', () => {
    const { outer } = nodes();
    expect(resolveChrome([{ id: 'a', title: 'Finance', subtitle: 'Reporting', node: outer }])).toMatchObject({
      title: 'Finance',
      subtitle: 'Reporting',
    });
  });

  it('shows the innermost header, with the outer one as its parent, whatever order they published in', () => {
    const { outer, inner } = nodes();
    // Child effects run first, so the inner header publishes before the outer.
    const resolved = resolveChrome([
      { id: 'kpi', title: 'KPIs', node: inner },
      { id: 'strategy', title: 'CEO Strategy', node: outer },
    ]);
    expect(resolved?.title).toBe('KPIs');
    expect(resolved?.parentTitle).toBe('CEO Strategy');
  });

  it('orders by document position', () => {
    const { outer, inner } = nodes();
    expect(orderChrome([{ node: inner }, { node: outer }]).map((e) => e.node)).toEqual([outer, inner]);
  });
});

describe('the store', () => {
  beforeEach(() => {
    useShellChromeStore.setState({ entries: [] });
  });

  it('replaces a header that publishes again and forgets one that withdraws', () => {
    const { outer } = nodes();
    const { publish, withdraw } = useShellChromeStore.getState();
    publish('a', { title: 'Billing' }, outer);
    publish('a', { title: 'Billing & Inter-Co' }, outer);
    expect(useShellChromeStore.getState().entries).toHaveLength(1);
    expect(resolveChrome(useShellChromeStore.getState().entries)?.title).toBe('Billing & Inter-Co');
    withdraw('a');
    expect(resolveChrome(useShellChromeStore.getState().entries)).toBeNull();
  });
});
