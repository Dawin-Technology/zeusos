/**
 * /hr/positions/new and /hr/positions/:positionId: a job's details and advert text,
 * its status, whether it is on the careers page, and who has applied.
 * The server decides every step (functions/src/hr-central/lib/jobPositionPlan.js).
 *
 * Ported from DawinOS without the role library, the AI advert writer and the
 * internal job description: a position may name a role profile, nothing more.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { Textarea } from '@/core/components/ui/textarea';
import { Banner, EmptyStateV2 as EmptyState } from '@/shared/components/data-display';
import { useAuth } from '@/shared/hooks';
import { useListenerRecovery } from '@/shared/hooks/useResilientSubscription';
import { EmployeePicker } from '@/shared/people';
import { subscribeRoleProfiles } from '../../role-profiles/services/role-profile.service';
import type { RoleProfile } from '../../role-profiles/types';
import { JobApplicationRow } from '../components/JobApplicationRow';
import { ADVERT_LABELS, JOB_COMPANY_LABELS, STATUS_LABELS } from '../constants/jobPositions';
import { subscribeToJobApplications, type JobApplication } from '../services/jobApplicationService';
import {
  decideJobAdvert,
  saveJobPosition,
  setJobPositionPosted,
  setJobPositionStatus,
  subscribeToAdvertApprover,
  subscribeToJobPosition,
  type JobPosition,
  type JobPositionInput,
  type JobPositionStatus,
} from '../services/jobPositionService';

const EMPTY: JobPositionInput = { title: '', roleProfileId: '', companyId: 'zeus-group', department: '', place: '', employmentType: '', openings: 1, hiringManager: null, closes: null, summary: '', do: [], qualifications: [], bring: [], linkLabel: '', prompt: '' };
const NEXT: Record<JobPositionStatus, { status: JobPositionStatus; label: string }[]> = {
  draft: [{ status: 'open', label: 'Open position' }, { status: 'closed', label: 'Close' }],
  open: [{ status: 'filled', label: 'Mark filled' }, { status: 'closed', label: 'Close' }],
  closed: [{ status: 'open', label: 'Reopen' }],
  filled: [],
};

const fromPosition = (p: JobPosition): JobPositionInput => ({
  title: p.title, roleProfileId: p.roleProfileId ?? '', companyId: p.companyId, department: p.department ?? '', place: p.place ?? '', employmentType: p.employmentType ?? '', openings: p.openings ?? 1,
  hiringManager: p.hiringManager ?? null, closes: p.closes ?? null, summary: p.summary ?? '', do: p.do ?? [], qualifications: p.qualifications ?? [], bring: p.bring ?? [], linkLabel: p.linkLabel ?? '', prompt: p.prompt ?? '',
});

export default function JobPositionDetailPage() {
  const { positionId } = useParams<{ positionId: string }>();
  const navigate = useNavigate();
  const [position, setPosition] = useState<JobPosition | null | undefined>(positionId ? undefined : null);
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [form, setForm] = useState<JobPositionInput>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [roles, setRoles] = useState<RoleProfile[]>([]);
  const [approverUid, setApproverUid] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const seeded = useRef<string | null>(null);
  const { user } = useAuth();
  const { epoch, report } = useListenerRecovery([positionId]);

  useEffect(() => {
    if (!positionId) return undefined;
    let failed = false;
    return subscribeToJobPosition(
      positionId,
      (next) => {
        if (!failed) report('position', true);
        setLoadError(null);
        setPosition(next);
      },
      (err) => {
        failed = true;
        setLoadError(err);
        report('position', false);
      },
    );
  }, [positionId, epoch, report]);

  useEffect(() => {
    if (!positionId) return undefined;
    let failed = false;
    return subscribeToJobApplications(
      (next) => {
        if (!failed) report('applications', true);
        setApplications(next.filter((a) => a.positionId === positionId));
      },
      (err) => {
        failed = true;
        setLoadError(err);
        report('applications', false);
      },
    );
  }, [positionId, epoch, report]);

  useEffect(() => {
    let failed = false;
    return subscribeRoleProfiles(
      (next) => {
        if (!failed) report('roles', true);
        setRoles(next);
      },
      () => {
        failed = true;
        report('roles', false);
      },
    );
  }, [epoch, report]);

  useEffect(() => {
    let failed = false;
    return subscribeToAdvertApprover(
      (uid) => {
        if (!failed) report('approver', true);
        setApproverUid(uid);
      },
      () => {
        failed = true;
        report('approver', false);
      },
    );
  }, [epoch, report]);

  useEffect(() => {
    if (!position || dirty || seeded.current === position.id) return;
    seeded.current = position.id;
    setForm(fromPosition(position));
  }, [position, dirty]);

  const positions = useMemo(() => (position ? [position] : []), [position]);

  if (loadError) return <Banner tone="danger" title="Could not load this position" message={loadError.message} />;
  if (position === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (positionId && position === null) return <Banner tone="warning" title="There is no such position" message="It may have been removed." />;

  const set = (patch: Partial<JobPositionInput>) => {
    setDirty(true);
    setForm((f) => ({ ...f, ...patch }));
  };
  const frozen = position?.status === 'filled';

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await work();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function persist(input: JobPositionInput): Promise<string> {
    const saved = await saveJobPosition({ ...input, positionId: positionId ?? undefined });
    setDirty(false);
    if (!positionId) navigate(`/hr/positions/${saved.positionId}`, { replace: true });
    return saved.positionId;
  }

  const save = () => act(() => persist(form));

  const text = (key: keyof JobPositionInput, label: string, help?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`job-${key}`}>{label}</Label>
      <Input id={`job-${key}`} value={(form[key] as string) ?? ''} disabled={frozen} onChange={(e) => set({ [key]: e.target.value })} />
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
  const list = (key: 'do' | 'qualifications' | 'bring', label: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`job-${key}`}>{label}</Label>
      <Textarea id={`job-${key}`} rows={4} value={(form[key] ?? []).join('\n')} disabled={frozen} onChange={(e) => set({ [key]: e.target.value.split('\n') })} />
      <p className="text-xs text-muted-foreground">One per line.</p>
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div>
          <Link className="text-sm text-muted-foreground hover:underline" to="/hr/positions">All positions</Link>
          <h1 className="text-xl font-semibold">{position ? position.title : 'New position'}</h1>
          {position && <p className="text-sm text-muted-foreground">{position.number}</p>}
        </div>
        {actionError && <Banner tone="danger" title="That did not go through" message={actionError} />}
        {frozen && <Banner tone="info" title="This position is filled" message="It is kept as a record and can no longer be changed." />}

        {text('title', 'Title *')}
        <div className="space-y-1.5">
          <Label htmlFor="job-role">Role profile</Label>
          <select id="job-role" className="w-full rounded-md border bg-background px-2 py-2 text-sm" value={form.roleProfileId ?? ''} disabled={frozen} onChange={(e) => set({ roleProfileId: e.target.value })}>
            <option value="">No role chosen</option>
            {roles.filter((r) => r.status !== 'archived' || r.id === form.roleProfileId).map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">Optional. The role profile the hire will be assigned to. <Link className="underline" to="/hr/role-profiles">Role profiles</Link>.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="job-company">Brand *</Label>
            <select id="job-company" className="w-full rounded-md border bg-background px-2 py-2 text-sm" value={form.companyId} disabled={Boolean(position)} onChange={(e) => set({ companyId: e.target.value })}>
              {Object.entries(JOB_COMPANY_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </div>
          {text('department', 'Department')}
          {text('place', 'Location', 'Needed before opening.')}
          {text('employmentType', 'Type', 'For example Full-time or Contract. Needed before opening.')}
          <div className="space-y-1.5">
            <Label htmlFor="job-openings">Openings</Label>
            <Input id="job-openings" type="number" min={1} value={form.openings ?? 1} disabled={frozen} onChange={(e) => set({ openings: Number(e.target.value) })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="job-closes">Closing date</Label>
            <Input id="job-closes" type="date" value={form.closes ?? ''} disabled={frozen} onChange={(e) => set({ closes: e.target.value || null })} />
          </div>
        </div>
        <EmployeePicker
          label="Hiring manager"
          placeholder="Choose a person"
          disabled={frozen}
          value={form.hiringManager?.id}
          onChange={(person) => set({ hiringManager: person ? { id: person.id, name: person.name } : null })}
        />

        <h2 className="border-t pt-4 text-base font-semibold">Advert</h2>
        <div className="space-y-1.5">
          <Label htmlFor="job-summary">Summary</Label>
          <Textarea id="job-summary" rows={4} value={form.summary ?? ''} disabled={frozen} onChange={(e) => set({ summary: e.target.value })} />
          <p className="text-xs text-muted-foreground">Needed before opening.</p>
        </div>
        {list('do', 'What you will do')}
        {list('qualifications', 'Qualifications')}
        {list('bring', 'What you will bring')}
        <div className="grid gap-4 sm:grid-cols-2">
          {text('linkLabel', 'Link field label')}
          {text('prompt', 'Short note prompt')}
        </div>
        {!frozen && <Button type="submit" variant="outline" disabled={busy || !form.title.trim()}>Save</Button>}
      </form>

      {position && (
        <aside className="space-y-4">
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="text-sm font-semibold">Status: {STATUS_LABELS[position.status]}</h2>
            <div className="flex flex-wrap gap-2">
              {NEXT[position.status].map((n) => (
                <Button key={n.status} type="button" variant="outline" size="sm" disabled={busy || dirty} onClick={() => void act(() => setJobPositionStatus(position.id, n.status))}>{n.label}</Button>
              ))}
            </div>
            {dirty && <p className="text-xs text-muted-foreground">Save your changes first.</p>}
          </section>

          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="text-sm font-semibold">Careers page: {ADVERT_LABELS[position.advertState ?? 'none']}</h2>
            <p className="text-xs text-muted-foreground">
              A second person approves the advert in Website before it goes live, and whoever saved this position cannot approve it, except the approver named in Website settings. Closing or filling the position takes it down at once.
            </p>
            {position.advertPendingVersionId && user?.uid && user.uid === approverUid && (
              <div className="space-y-2 rounded-md border p-3">
                <p className="text-sm font-medium">This advert is waiting for your approval.</p>
                {rejecting ? (
                  <>
                    <Label htmlFor="job-reject-reason">Reason for sending it back</Label>
                    <Input id="job-reject-reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" size="sm" disabled={busy || !rejectReason.trim()} onClick={() => void act(async () => { await decideJobAdvert(position.id, position.advertPendingVersionId as string, 'reject', rejectReason); setRejecting(false); setRejectReason(''); })}>Send back</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setRejecting(false)}>Cancel</Button>
                    </div>
                  </>
                ) : (
                  <div className="flex gap-2">
                    <Button type="button" size="sm" disabled={busy || dirty} onClick={() => void act(() => decideJobAdvert(position.id, position.advertPendingVersionId as string, 'approve'))}>Approve advert</Button>
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setRejecting(true)}>Send back</Button>
                  </div>
                )}
              </div>
            )}
            {position.postOnWebsite ? (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void act(() => setJobPositionPosted(position.id, false))}>Take off the website</Button>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled={busy || dirty || position.status !== 'open'} onClick={() => void act(() => setJobPositionPosted(position.id, true))}>Post on the website</Button>
            )}
          </section>
        </aside>
      )}

      {position && (
        <section className="space-y-3 lg:col-span-2">
          <h2 className="text-base font-semibold">Applications ({applications.length})</h2>
          {applications.length === 0 ? (
            <EmptyState title="No applications yet" message="Applications to this position appear here." />
          ) : (
            <ul className="divide-y rounded-md border">
              {applications.map((a) => <JobApplicationRow key={a.id} application={a} positions={positions} />)}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
