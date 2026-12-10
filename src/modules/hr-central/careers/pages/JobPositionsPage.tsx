/**
 * /hr/positions: the jobs HR is hiring for, with how many have applied and whether
 * each is live on the careers page.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Banner, EmptyStateV2 as EmptyState } from '@/shared/components/data-display';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { JOB_COMPANY_LABELS, ADVERT_LABELS, STATUS_LABELS } from '../constants/jobPositions';
import { subscribeToJobPositions, type JobPosition, type JobPositionStatus } from '../services/jobPositionService';

export default function JobPositionsPage() {
  const [rows, setRows] = useState<JobPosition[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [status, setStatus] = useState<'' | JobPositionStatus>('');

  useResilientSubscription((health) => {
    let failed = false;
    return subscribeToJobPositions(
      (next) => {
        if (!failed) health.ok();
        setError(null);
        setRows(next);
      },
      (err) => {
        failed = true;
        setError(err);
        health.fail();
      },
    );
  }, []);

  const shown = (rows ?? []).filter((r) => !status || r.status === status);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Job positions</h1>
          <p className="text-sm text-muted-foreground">Jobs you are hiring for. Applications from the careers page are linked to them.</p>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Status" className="rounded-md border bg-background px-2 py-2 text-sm" value={status} onChange={(e) => setStatus(e.target.value as '' | JobPositionStatus)}>
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <Button asChild><Link to="/hr/positions/new"><Plus className="mr-1.5 h-4 w-4" />New position</Link></Button>
        </div>
      </div>
      {error && <Banner tone="danger" title="Could not load positions" message={error.message} />}
      {rows === null && !error ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : shown.length === 0 && !error ? (
        <EmptyState title="No positions here" message="Create a position to start hiring." />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Position</th>
                <th className="px-3 py-2 font-medium">Brand</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Website</th>
                <th className="px-3 py-2 text-right font-medium">Applications</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="px-3 py-2"><Link className="font-medium hover:underline" to={`/hr/positions/${p.id}`}>{p.title}</Link><span className="block text-xs text-muted-foreground">{p.number}</span></td>
                  <td className="px-3 py-2">{JOB_COMPANY_LABELS[p.companyId] ?? p.companyId}</td>
                  <td className="px-3 py-2">{STATUS_LABELS[p.status]}</td>
                  <td className="px-3 py-2">{ADVERT_LABELS[p.advertState ?? 'none']}</td>
                  <td className="px-3 py-2 text-right">{p.applicationCount ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
