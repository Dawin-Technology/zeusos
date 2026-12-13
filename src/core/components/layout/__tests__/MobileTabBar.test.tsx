import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MobileTabBar, type MobileTabBarProps } from '../MobileTabBar';

function setup(over: Partial<MobileTabBarProps> = {}, path = '/media') {
  const props: MobileTabBarProps = {
    actions: 0,
    unread: 0,
    modulesOpen: false,
    onApprove: vi.fn(),
    onAsk: vi.fn(),
    onInbox: vi.fn(),
    onModules: vi.fn(),
    ...over,
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <MobileTabBar {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe('MobileTabBar', () => {
  it('has the five tabs, Home a link to the dashboard', () => {
    setup();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
    for (const name of ['Approve', 'Ask', 'Inbox', 'Modules']) {
      expect(screen.getByRole('button', { name: new RegExp(name) })).toBeTruthy();
    }
  });

  it('hands Approve, Ask, Inbox and Modules to the shell (the rail and the sheet)', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    fireEvent.click(screen.getByRole('button', { name: /Ask/ }));
    fireEvent.click(screen.getByRole('button', { name: /Inbox/ }));
    fireEvent.click(screen.getByRole('button', { name: /Modules/ }));
    expect(props.onApprove).toHaveBeenCalledTimes(1);
    expect(props.onAsk).toHaveBeenCalledTimes(1);
    expect(props.onInbox).toHaveBeenCalledTimes(1);
    expect(props.onModules).toHaveBeenCalledTimes(1);
  });

  it('badges the real counts, capped, red when something is blocking', () => {
    setup({ actions: 3, blocking: true, unread: 120 });
    const approve = screen.getByRole('button', { name: /Approve/ });
    expect(approve.querySelector('em')?.textContent).toBe('3');
    expect(approve.querySelector('em')?.className).toContain('hot');
    expect(screen.getByRole('button', { name: /Inbox/ }).querySelector('em')?.textContent).toBe('99+');
  });

  it('shows no badge at zero', () => {
    setup();
    expect(document.querySelector('.mtab em')).toBeNull();
  });

  it('lights the tab for the rail segment that is open, and Home only on the dashboard with nothing open', () => {
    setup({ railSeg: 'ask' }, '/');
    expect(screen.getByRole('button', { name: /Ask/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBeNull();
  });

  it('lights Home on the dashboard', () => {
    setup({}, '/');
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
  });
});
