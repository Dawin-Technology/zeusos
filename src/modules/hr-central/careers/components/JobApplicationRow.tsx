/**
 * One application, on the Applications screen and under its position. Its CV is
 * reached only through a short-lived link from the server.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/core/components/ui/button';
import { getJobApplicationCvUrl, type JobApplication } from '../services/jobApplicationService';
import { linkJobApplication, type JobPosition } from '../services/jobPositionService';

const day = (ms?: number) => (ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export function JobApplicationRow({ application: a, positions }: { application: JobApplication; positions: JobPosition[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };

  // A draft cannot take applications. The current link stays offered even if its position has closed.
  const options = positions.filter((p) => p.status !== 'draft');

  return (
    <li className="space-y-2 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-medium">{a.name}</span>
          <span className="text-muted-foreground"> · {a.reference} · {a.roleTitle}</span>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void act(async () => window.location.assign(await getJobApplicationCvUrl(a.id)))}>Download CV</Button>
      </div>
      <p className="text-muted-foreground">
        <a className="hover:underline" href={`mailto:${a.email}`}>{a.email}</a>
        {a.phone && ` · ${a.phone}`}
        {a.location && ` · ${a.location}`}
        {a.years && ` · ${a.years} years`}
      </p>
      {a.note && <p className="whitespace-pre-wrap">{a.note}</p>}
      {a.link && <a className="break-all font-medium hover:underline" href={a.link} target="_blank" rel="noreferrer noopener">{a.link}</a>}
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>
          Received {day(a.createdAt?.toMillis())}, deleted {day(a.deleteAfterMs)}
          {a.heardFrom && ` · heard from ${a.heardFrom}`}
          {a.receivedAfterClose && ' · arrived after the position closed'}
        </span>
        <label className="flex items-center gap-1.5">
          <span>{a.positionId ? <Link className="hover:underline" to={`/hr/positions/${a.positionId}`}>Position</Link> : 'Not linked'}</span>
          <select
            aria-label={`Position for ${a.reference}`}
            className="rounded-md border bg-background px-1.5 py-1"
            disabled={busy}
            value={a.positionId ?? ''}
            onChange={(e) => void act(() => linkJobApplication(a.id, e.target.value || null))}
          >
            <option value="">Not linked</option>
            {options.map((p) => <option key={p.id} value={p.id}>{p.number} {p.title}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </li>
  );
}
