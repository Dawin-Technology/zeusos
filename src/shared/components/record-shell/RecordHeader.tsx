/**
 * The head of a record page: where you came from, who or what this is, its
 * status, one line of the facts a person scans for, and the actions. The
 * actions wrap under the title on a narrow screen; nothing is fixed.
 *
 * The name is an `<h2>`: on desktop the top bar's crumb is the page's `<h1>`
 * (docs/NAVIGATION.md).
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { recordInitials } from './recordDates';

export interface RecordHeaderProps {
  back?: { to: string; label: string };
  title: string;
  /** Shown beside the title: status chips. */
  badges?: ReactNode;
  /** One line under the title; items are separated by a middle dot. */
  meta?: ReactNode[];
  /** Square avatar: a photo, or the initials of `avatarName ?? title`. */
  photoUrl?: string | null;
  avatarName?: string;
  /** No avatar tile at all (a record that is not a person or a company). */
  hideAvatar?: boolean;
  actions?: ReactNode;
  titleTestId?: string;
}

export function RecordHeader({
  back,
  title,
  badges,
  meta = [],
  photoUrl,
  avatarName,
  hideAvatar,
  actions,
  titleTestId,
}: RecordHeaderProps) {
  const shown = meta.filter((m) => m !== null && m !== undefined && m !== false && m !== '');
  return (
    <header className="space-y-3" data-testid="record-header">
      {back && (
        <Link
          to={back.to}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3 w-3" /> {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {!hideAvatar && (
            <div
              className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl text-sm font-semibold"
              style={{ backgroundColor: 'var(--bg-sunken)', color: 'var(--fg-secondary)' }}
              aria-hidden
            >
              {photoUrl ? (
                <img src={photoUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                recordInitials(avatarName ?? title)
              )}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words text-xl font-semibold leading-tight tracking-tight" data-testid={titleTestId}>
                {title}
              </h2>
              {badges}
            </div>
            {shown.length > 0 && (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground">
                {shown.map((item, i) => (
                  <span key={i} className="inline-flex items-center gap-2">
                    {i > 0 && <span aria-hidden>·</span>}
                    {item}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end" data-testid="record-actions">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}

export default RecordHeader;
