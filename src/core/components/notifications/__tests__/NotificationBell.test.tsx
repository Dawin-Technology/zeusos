/**
 * NotificationBell — the count is the list's own unread count, and the bell
 * opens the list.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { GlobalNotification } from '@/integration/types';

let items: GlobalNotification[] = [];
let muted: string[] = [];

vi.mock('@/integration/store', () => ({
  useNotifications: () => ({ items, unreadCount: items.length, markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn() }),
  usePreferences: () => ({ preferences: { notificationSettings: { mutedModules: muted } }, updatePreferences: vi.fn() }),
}));

import { NotificationBell } from '../NotificationBell';

const notice = (over: Partial<GlobalNotification> & { id: string }): GlobalNotification => ({
  type: 'task.assigned', title: over.id, message: '', module: 'intelligence', priority: 'medium', severity: 'info',
  isRead: false, isArchived: false, createdAt: null, ...over,
});

const mount = () => render(<MemoryRouter><NotificationBell /></MemoryRouter>);

describe('NotificationBell', () => {
  it('counts what the list would show as unread, not every unread document', () => {
    items = [
      notice({ id: 'one' }),
      notice({ id: 'two', module: 'memos' }),
      notice({ id: 'read', isRead: true }),
      notice({ id: 'archived', isArchived: true }),
      notice({ id: 'a message', type: 'message' }),
      notice({ id: 'muted', module: 'finance' }),
    ];
    muted = ['finance'];
    mount();
    expect(screen.getByTestId('notification-bell-count').textContent).toBe('2');
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeTruthy();
  });

  it('shows no count when nothing is unread', () => {
    items = [notice({ id: 'read', isRead: true })];
    muted = [];
    mount();
    expect(screen.queryByTestId('notification-bell-count')).toBeNull();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
  });

  it('opens the list', () => {
    items = [notice({ id: 'open-me' })];
    muted = [];
    mount();
    expect(screen.queryByTestId('notice-row')).toBeNull();
    fireEvent.click(screen.getByTestId('notification-bell'));
    expect(screen.getAllByTestId('notice-row')).toHaveLength(1);
  });
});
