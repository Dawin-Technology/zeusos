/**
 * NotificationBell — the top bar's bell: the count of unread notices and the
 * door to NotificationCenter. The count is the list's own count (own · not
 * archived · not expired · not a muted module), so the number on the bell is
 * the number of unread rows the sheet shows.
 *
 * DawinOS carries this in its top bar; in ZeusOS the list existed but only the
 * retired MainLayout shell mounted it, so the live shell had no bell.
 */
import { useMemo, useState } from 'react';
import { Bell } from 'lucide-react';
import { useNotifications, usePreferences } from '@/integration/store';
import { bellNotices } from '@/core/services/inAppNotice';
import { NotificationCenter } from './NotificationCenter';

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const { items } = useNotifications();
  const { preferences } = usePreferences();
  const muted = preferences?.notificationSettings?.mutedModules;
  const unread = useMemo(
    () => bellNotices(items, Date.now(), muted ?? []).filter((n) => !n.isRead).length,
    [items, muted],
  );
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';

  return (
    <>
      <button
        type="button"
        className="topbar-bell"
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
        data-testid="notification-bell"
      >
        <Bell size={16} aria-hidden="true" />
        {unread > 0 && <em data-testid="notification-bell-count">{unread > 99 ? '99+' : unread}</em>}
      </button>
      <NotificationCenter open={open} onOpenChange={setOpen} />
    </>
  );
}

export default NotificationBell;
