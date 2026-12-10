/**
 * One piece of website content: edit its draft, submit it, approve or send it
 * back, unpublish it, and see its history. The server decides every step; what
 * is greyed out here is only a prediction (utils/websiteContentView.ts).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { Textarea } from '@/core/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/core/components/ui/select';
import { Banner } from '@/shared/components/data-display';
import { WebsitePreviewControl } from '../components/WebsitePreviewControl';
import { useAuth } from '@/shared/hooks';
import { useNamedApproverMayApproveOwn } from '../hooks/useNamedApprover';
import { useListenerRecovery } from '@/shared/hooks/useResilientSubscription';
import { COMPANY_LABELS, CONTENT_FIELDS, CONTENT_TYPE_LABELS, NEW_CONTENT_TYPES, type WebsiteContentType } from '../constants/contentFields';
import { ContentFieldInput } from '../components/ContentFieldInput';
import { WebsiteStatusBadge } from '../components/WebsiteStatusBadge';
import {
  decideWebsiteContent,
  discardWebsiteDraft,
  saveWebsiteDraft,
  submitWebsiteContent,
  subscribeToWebsiteItem,
  subscribeToWebsiteVersions,
  unpublishWebsiteContent,
} from '../services/websiteContentService';
import type { WebsiteContent, WebsiteContentVersion } from '../types';
import { latestWithStatus, missingRequiredFields, workedOnVersion } from '../utils/websiteContentView';

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Awaiting approval',
  published: 'Live',
  rejected: 'Sent back',
  superseded: 'Replaced',
  withdrawn: 'Unpublished',
};

export default function WebsiteContentEditorPage() {
  const { contentId } = useParams<{ contentId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const [item, setItem] = useState<WebsiteContent | null | undefined>(contentId ? undefined : null);
  const ceoMayApproveOwn = useNamedApproverMayApproveOwn(user?.uid, item);
  const [versions, setVersions] = useState<WebsiteContentVersion[]>([]);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const { epoch, report } = useListenerRecovery([contentId]);

  useEffect(() => {
    if (!contentId) return undefined;
    let failed = false;
    return subscribeToWebsiteItem(
      contentId,
      (next) => {
        if (!failed) report('item', true);
        setLoadError(null);
        setItem(next);
      },
      (err) => {
        failed = true;
        setLoadError(err);
        report('item', false);
      },
    );
  }, [contentId, epoch, report]);

  useEffect(() => {
    if (!contentId) return undefined;
    let failed = false;
    return subscribeToWebsiteVersions(
      contentId,
      (next) => {
        if (!failed) report('versions', true);
        setVersions(next);
      },
      (err) => {
        failed = true;
        setLoadError(err);
        report('versions', false);
      },
    );
  }, [contentId, epoch, report]);

  const draft = useMemo(() => latestWithStatus(versions, 'draft'), [versions]);
  const pending = useMemo(() => versions.find((v) => v.id === item?.pendingVersionId) ?? null, [versions, item?.pendingVersionId]);

  const [searchParams] = useSearchParams();
  const [type, setType] = useState<WebsiteContentType>(() => {
    const requested = searchParams.get('type') as WebsiteContentType | null;
    return requested && NEW_CONTENT_TYPES.includes(requested) ? requested : 'company';
  });
  const [companyId, setCompanyId] = useState('zeus-group');
  const [title, setTitle] = useState('');
  const [data, setData] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [reason, setReason] = useState('');
  const seededFrom = useRef<string | null>(null);

  const activeType = (item?.type ?? type) as WebsiteContentType;

  // Fill the form from the draft, else from what is live, without overwriting
  // typing when the same draft comes back from a listener.
  useEffect(() => {
    const source = draft ?? (item?.published ? { id: item.published.versionId, title: item.published.title, data: item.published.data } : null);
    if (!source || dirty || seededFrom.current === `${source.id}`) return;
    seededFrom.current = `${source.id}`;
    setTitle(source.title);
    setData(source.data ?? {});
  }, [draft, item?.published, dirty]);

  if (loadError) return <Banner tone="danger" title="Could not load this content" message={loadError.message} />;
  if (item === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (contentId && item === null) {
    return <Banner tone="warning" title="This content no longer exists" message="It may have been a draft that was discarded." />;
  }

  // A page layout has its own editor; links from the content list and approvals land here.
  if (item?.type === 'template') return <Navigate to={`/website/pages/${item.id.replace(/^page--/, '')}`} replace />;

  const fromPosition = item?.source?.positionId;
  const fromProfile = item?.source?.employeeId;
  const locked = Boolean(item?.pendingVersionId) || Boolean(fromPosition) || Boolean(fromProfile);
  const missing = missingRequiredFields(activeType, title, data);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'That did not work. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    act(async () => {
      const saved = await saveWebsiteDraft({
        contentId: contentId ?? undefined,
        versionId: draft?.id,
        basedOnVersionId: draft ? undefined : item?.published?.versionId ?? null,
        type: contentId ? undefined : type,
        companyId: contentId ? undefined : companyId,
        title,
        data,
      });
      seededFrom.current = saved.versionId;
      setDirty(false);
      if (!contentId) navigate(`/website/${saved.contentId}`, { replace: true });
    });

  const submit = () =>
    act(async () => {
      const saved = await saveWebsiteDraft({ contentId, versionId: draft?.id, basedOnVersionId: draft ? undefined : item?.published?.versionId ?? null, title, data });
      setDirty(false);
      await submitWebsiteContent(contentId as string, saved.versionId);
    });

  const discard = () =>
    act(async () => {
      await discardWebsiteDraft(contentId as string, (draft as WebsiteContentVersion).id);
      seededFrom.current = null;
      setDirty(false);
      if (!item?.latestVersion) navigate('/website', { replace: true });
    });

  const decide = (decision: 'approve' | 'reject') =>
    act(async () => {
      await decideWebsiteContent(contentId as string, (pending as WebsiteContentVersion).id, decision, reason);
      setReason('');
      seededFrom.current = null;
    });

  const unpublish = () =>
    act(async () => {
      await unpublishWebsiteContent(contentId as string, reason);
      setReason('');
    });

  const edit = (key: string, value: unknown) => {
    setDirty(true);
    setData((d) => ({ ...d, [key]: value }));
  };

  const iWorkedOnPending = pending && !ceoMayApproveOwn ? workedOnVersion(pending, uid) : false;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {actionError && <Banner tone="danger" title="That did not go through" message={actionError} />}
        {fromPosition ? (
          <Banner tone="info" title="This advert comes from a job position" message="Change its wording on the position in HR. It can still be approved or sent back here." />
        ) : fromProfile ? (
          <Banner tone="info" title="This person comes from a staff profile" message="Change these details on their website profile in HR. They can still be approved or sent back here." />
        ) : locked && <Banner tone="info" title="Awaiting approval" message="This version is frozen. Editing resumes once it is approved or sent back." />}

        {!contentId && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={type} onValueChange={(v) => setType(v as WebsiteContentType)}>
                <SelectTrigger aria-label="Type"><SelectValue /></SelectTrigger>
                <SelectContent>{NEW_CONTENT_TYPES.map((t) => <SelectItem key={t} value={t}>{CONTENT_TYPE_LABELS[t]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Company</Label>
              <Select value={companyId} onValueChange={setCompanyId}>
                <SelectTrigger aria-label="Company"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(COMPANY_LABELS).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="website-title">Title *</Label>
          <Input id="website-title" value={title} disabled={locked} onChange={(e) => { setDirty(true); setTitle(e.target.value); }} />
        </div>

        {CONTENT_FIELDS[activeType].map((field) => (
          <ContentFieldInput key={field.key} field={field} value={data[field.key]} disabled={locked} onChange={(v) => edit(field.key, v)} />
        ))}

        {!locked && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <Button type="submit" variant="outline" disabled={busy || !title.trim()}>Save draft</Button>
            {contentId && <Button type="button" disabled={busy || missing.length > 0} onClick={() => void submit()}>Submit for approval</Button>}
            {draft && <Button type="button" variant="ghost" disabled={busy} onClick={() => void discard()}>Discard draft</Button>}
            {contentId && (pending ?? draft) && <WebsitePreviewControl contentId={contentId} versionId={(pending ?? draft)!.id} unsaved={dirty} />}
            {contentId && missing.length > 0 && <span className="text-xs text-muted-foreground">Still needed: {missing.join(', ')}</span>}
          </div>
        )}
      </form>

      {item && (
        <aside className="space-y-4">
          <section className="space-y-2 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Status</h2>
              <WebsiteStatusBadge item={item} />
            </div>
            <p className="text-sm text-muted-foreground">{CONTENT_TYPE_LABELS[item.type]} · {COMPANY_LABELS[item.companyId] ?? item.companyId}</p>
            {item.published && <p className="text-sm">Live: version {item.published.versionNumber}, approved by {item.published.approvedByName ?? 'unknown'}.</p>}
            {item.unpublished && !item.published && <p className="text-sm">Unpublished: {item.unpublished.reason}</p>}
          </section>

          {(pending || item.published) && (
            <section className="space-y-3 rounded-lg border p-4">
              <Label htmlFor="website-reason">Reason</Label>
              <Textarea id="website-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Needed to send back or unpublish" />
              {pending && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" disabled={busy || iWorkedOnPending} onClick={() => void decide('approve')}>Approve and publish</Button>
                  <Button type="button" variant="outline" disabled={busy || !reason.trim()} onClick={() => void decide('reject')}>Send back</Button>
                </div>
              )}
              {pending && iWorkedOnPending && <p className="text-xs text-muted-foreground">You worked on this version, so someone else must approve it.</p>}
              {item.published && <Button type="button" variant="outline" disabled={busy || !reason.trim()} onClick={() => void unpublish()}>Unpublish</Button>}
            </section>
          )}

          <section className="space-y-2 rounded-lg border p-4">
            <h2 className="text-sm font-semibold">History</h2>
            <ul className="space-y-1 text-sm">
              {versions.map((v) => (
                <li key={v.id}>
                  {v.versionNumber ? `Version ${v.versionNumber}: ` : ''}{STATUS_LABELS[v.status] ?? v.status}
                  {v.decisionReason && <span className="text-muted-foreground"> ({v.decisionReason})</span>}
                </li>
              ))}
            </ul>
            <Link to="/website" className="text-sm underline">Back to all content</Link>
          </section>
        </aside>
      )}
    </div>
  );
}
