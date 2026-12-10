/**
 * /hr/applications: applications from the public website, by position. Each one and
 * its CV are deleted on the date shown, which is what the applicant agreed to.
 */

import { useEffect, useMemo, useState } from 'react';
import { Banner, EmptyStateV2 as EmptyState } from '@/shared/components/data-display';
import { useListenerRecovery } from '@/shared/hooks/useResilientSubscription';
import { JobApplicationRow } from '../components/JobApplicationRow';
import { subscribeToJobApplications, type JobApplication } from '../services/jobApplicationService';
import { subscribeToJobPositions, type JobPosition } from '../services/jobPositionService';

const UNLINKED = '__unlinked';

export default function JobApplicationsPage() {
  const [rows, setRows] = useState<JobApplication[] | null>(null);
  const [positions, setPositions] = useState<JobPosition[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [filter, setFilter] = useState('');
  const { epoch, report } = useListenerRecovery([]);

  useEffect(() => {
    let failed = false;
    return subscribeToJobApplications(
      (next) => {
        if (!failed) report('applications', true);
        setError(null);
        setRows(next);
      },
      (err) => {
        failed = true;
        setError(err);
        report('applications', false);
      },
    );
  }, [epoch, report]);

  useEffect(() => {
    let failed = false;
    return subscribeToJobPositions(
      (next) => {
        if (!failed) report('positions', true);
        setPositions(next);
      },
      (err) => {
        failed = true;
        setError(err);
        report('positions', false);
      },
    );
  }, [epoch, report]);

  const shown = useMemo(
    () => (rows ?? []).filter((r) => !filter || (filter === UNLINKED ? !r.positionId : r.positionId === filter)),
    [rows, filter],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Job applications</h1>
          <p className="text-sm text-muted-foreground">From the careers page of the Zeus Group website. Each one and its CV are deleted on the date shown.</p>
        </div>
        <label className="text-sm">
          <span className="mr-2 text-muted-foreground">Position</span>
          <select className="rounded-md border bg-background px-2 py-1.5" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All applications</option>
            <option value={UNLINKED}>Not linked</option>
            {positions.map((p) => <option key={p.id} value={p.id}>{p.number} {p.title}</option>)}
          </select>
        </label>
      </div>
      {error && <Banner tone="danger" title="Could not load applications" message={error.message} />}
      {rows === null && !error ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : shown.length === 0 && !error ? (
        <EmptyState title="No applications here" message="Applications sent from the website's careers pages appear here." />
      ) : (
        <ul className="divide-y rounded-md border">
          {shown.map((a) => <JobApplicationRow key={a.id} application={a} positions={positions} />)}
        </ul>
      )}
    </div>
  );
}
