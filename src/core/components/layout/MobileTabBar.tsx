/**
 * The phone's primary navigation: a fixed five-slot bar (Home · Approve · Ask
 * · Inbox · Modules) in place of the hamburger drawer. Hand-ported from
 * DawinOS.
 *
 * Approve, Ask and Inbox open the context rail at its Actions, Ask and
 * Messages segments, which ARE the approval queue, the assistant and the
 * inbox, with their real counts as badges: the tab bar adds no surface of its
 * own. Modules opens the All-modules sheet (ModulesSheet).
 *
 * Styled by nav.css (`.mtabbar`, `.mtab`); AppShell renders it under 641px.
 */
import { Link, useLocation } from 'react-router-dom';
import { Home, CheckCircle2, Sparkles, MessageCircle, LayoutGrid } from 'lucide-react';
import { cn } from '@/shared/lib/utils';

export interface MobileTabBarProps {
  /** Actions that need the person (the rail's Actions count). */
  actions: number;
  /** One of them is blocking: the badge turns red. */
  blocking?: boolean;
  /** Unread conversations. */
  unread: number;
  /** The rail's open segment, if open: lights Approve / Ask / Inbox. */
  railSeg?: string | null;
  modulesOpen: boolean;
  onHome?: () => void;
  onApprove: () => void;
  onAsk: () => void;
  onInbox: () => void;
  onModules: () => void;
}

function Badge({ n, hot }: { n: number; hot?: boolean }) {
  if (n <= 0) return null;
  return <em className={cn(hot && 'hot')}>{n > 99 ? '99+' : n}</em>;
}

export function MobileTabBar({
  actions,
  blocking,
  unread,
  railSeg,
  modulesOpen,
  onHome,
  onApprove,
  onAsk,
  onInbox,
  onModules,
}: MobileTabBarProps) {
  const { pathname } = useLocation();
  const home = pathname === '/' && !modulesOpen && !railSeg;
  const approve = railSeg === 'actions' && !modulesOpen;
  const ask = railSeg === 'ask' && !modulesOpen;
  const inbox = railSeg === 'messages' && !modulesOpen;

  return (
    <nav className="mtabbar" aria-label="Primary" data-testid="mobile-tab-bar">
      <Link to="/" className={cn('mtab', home && 'on')} aria-current={home ? 'page' : undefined} onClick={onHome}>
        <i>
          <Home size={18} aria-hidden="true" />
        </i>
        <span>Home</span>
      </Link>
      <button type="button" className={cn('mtab', approve && 'on')} onClick={onApprove} aria-pressed={approve}>
        <i>
          <CheckCircle2 size={18} aria-hidden="true" />
          <Badge n={actions} hot={blocking} />
        </i>
        <span>Approve</span>
      </button>
      <button type="button" className={cn('mtab fab', ask && 'on')} onClick={onAsk} aria-pressed={ask}>
        <i>
          <Sparkles size={20} aria-hidden="true" />
        </i>
        <span>Ask</span>
      </button>
      <button type="button" className={cn('mtab', inbox && 'on')} onClick={onInbox} aria-pressed={inbox}>
        <i>
          <MessageCircle size={18} aria-hidden="true" />
          <Badge n={unread} />
        </i>
        <span>Inbox</span>
      </button>
      <button type="button" className={cn('mtab', modulesOpen && 'on')} onClick={onModules} aria-pressed={modulesOpen}>
        <i>
          <LayoutGrid size={18} aria-hidden="true" />
        </i>
        <span>Modules</span>
      </button>
    </nav>
  );
}

export default MobileTabBar;
