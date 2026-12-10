/**
 * One page of the site as its sections, in three rails: the page's sections on
 * the left (reorder, hide, add), the page drawn as the site draws it in the
 * middle (click a section to pick it), and the picked section's settings with
 * save, submit and approve on the right. The server decides every step and
 * a second person approves; what is greyed out here is only a prediction.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Eye, EyeOff, GripVertical, Lock, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Label } from '@/core/components/ui/label';
import { Textarea } from '@/core/components/ui/textarea';
import { Banner } from '@/shared/components/data-display';
import { useAuth } from '@/shared/hooks';
import { useNamedApproverMayApproveOwn } from '../hooks/useNamedApprover';
import { useListenerRecovery } from '@/shared/hooks/useResilientSubscription';
import { SECTION_TYPES, SITE_PAGES, templateIdFor, type PageSection } from '../constants/websiteSections';
import { SectionForm } from '../components/SectionForm';
import type { RefOption } from '../components/ContentFieldInput';
import { WebsitePreviewControl } from '../components/WebsitePreviewControl';
import { WebsiteStatusBadge } from '../components/WebsiteStatusBadge';
import {
  decideWebsiteContent,
  discardWebsiteDraft,
  saveWebsiteDraft,
  submitWebsiteContent,
  subscribeToWebsiteContent,
  subscribeToWebsiteVersions,
} from '../services/websiteContentService';
import type { WebsiteContent, WebsiteContentVersion } from '../types';
import { addableTypes, missingInSections, moveSection, newSection, startingSections } from '../utils/pageSections';
import { latestWithStatus, workedOnVersion } from '../utils/websiteContentView';

function SectionRow({ section, selected, frozen, onSelect, onToggle, onRemove }: { section: PageSection; selected: boolean; frozen: boolean; onSelect: () => void; onToggle: () => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: section.id, disabled: frozen });
  const type = SECTION_TYPES[section.type];
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-1 rounded-md border bg-background px-1 py-1 ${selected ? 'border-foreground' : ''}`}
    >
      {!frozen && (
        <button type="button" className="cursor-grab p-1 text-muted-foreground" aria-label={`Move ${type?.label ?? section.type}`} {...attributes} {...listeners}>
          <GripVertical className="h-4 w-4" />
        </button>
      )}
      <button type="button" className={`min-w-0 flex-1 truncate px-1 py-1 text-left text-sm ${section.hidden ? 'text-muted-foreground line-through' : ''}`} onClick={onSelect}>
        {type?.label ?? section.type}
      </button>
      {type?.locked ? (
        <Lock className="mx-2 h-3.5 w-3.5 text-muted-foreground" aria-label="This section stays on the page" />
      ) : !frozen && (
        <>
          <Button type="button" variant="ghost" size="icon" aria-label={`${section.hidden ? 'Show' : 'Hide'} ${type?.label}`} onClick={onToggle}>
            {section.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${type?.label}`} onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
        </>
      )}
    </li>
  );
}

export default function WebsitePageEditorPage() {
  const { pageKey = '' } = useParams<{ pageKey: string }>();
  const page = SITE_PAGES[pageKey];
  const contentId = templateIdFor(pageKey);
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const [allItems, setAllItems] = useState<WebsiteContent[] | null>(null);
  const [versions, setVersions] = useState<WebsiteContentVersion[]>([]);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const { epoch, report } = useListenerRecovery([pageKey]);

  useEffect(() => {
    let failed = false;
    return subscribeToWebsiteContent(
      (next) => {
        if (!failed) report('items', true);
        setLoadError(null);
        setAllItems(next);
      },
      (err) => {
        failed = true;
        setLoadError(err);
        report('items', false);
      },
    );
  }, [epoch, report]);

  useEffect(() => {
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

  const item = useMemo(() => allItems?.find((i) => i.id === contentId) ?? null, [allItems, contentId]);
  const ceoMayApproveOwn = useNamedApproverMayApproveOwn(uid, item);
  const draft = useMemo(() => latestWithStatus(versions, 'draft'), [versions]);
  const pending = useMemo(() => versions.find((v) => v.id === item?.pendingVersionId) ?? null, [versions, item?.pendingVersionId]);
  const refOptions = useMemo(() => {
    const options: Record<string, RefOption[]> = {};
    for (const i of allItems ?? []) {
      if (i.published && i.type !== 'template') (options[i.type] ??= []).push({ id: i.id, label: i.published.title });
    }
    return options;
  }, [allItems]);

  const [sections, setSections] = useState<PageSection[]>(() => startingSections(pageKey));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const seededFrom = useRef<string | null>(null);

  // What is pending, else the draft, else what is live; typing is never overwritten by a listener.
  useEffect(() => {
    const source = pending ?? draft ?? (item?.published ? { id: item.published.versionId, data: item.published.data } : null);
    if (!source || dirty || seededFrom.current === source.id) return;
    seededFrom.current = source.id;
    setSections(((source.data as { sections?: PageSection[] }).sections ?? []));
  }, [pending, draft, item?.published, dirty]);

  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  if (!page) return <Banner tone="warning" title="There is no such page" message="Choose a page from the list." />;
  if (loadError) return <Banner tone="danger" title="Could not load this page" message={loadError.message} />;
  if (allItems === null) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const frozen = Boolean(item?.pendingVersionId);
  const missing = missingInSections(sections);
  const selected = sections.find((s) => s.id === selectedId) ?? sections[0] ?? null;
  const iWorkedOnPending = pending && !ceoMayApproveOwn ? workedOnVersion(pending, uid) : false;

  const change = (next: PageSection[]) => {
    setDirty(true);
    setSections(next);
  };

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

  const persist = async () => {
    const saved = await saveWebsiteDraft({
      ...(item ? { contentId } : { type: 'template', companyId: 'zeus-group' }),
      versionId: draft?.id,
      basedOnVersionId: draft ? undefined : item?.published?.versionId ?? null,
      title: page.label,
      data: { pageKey, sections },
    });
    seededFrom.current = saved.versionId;
    setDirty(false);
    return saved;
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) change(moveSection(sections, String(active.id), String(over.id)));
  };

  const adding = addableTypes(pageKey, sections);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link className="text-sm text-muted-foreground hover:underline" to="/website">All pages</Link>
          <h1 className="text-xl font-semibold">{page.label}</h1>
        </div>
        {item ? <WebsiteStatusBadge item={item} /> : <span className="text-xs text-muted-foreground">Default wording is live</span>}
      </div>

      {actionError && <Banner tone="danger" title="That did not go through" message={actionError} />}
      {frozen && <Banner tone="info" title="Awaiting approval" message="This version is frozen. Editing resumes once it is approved or sent back." />}

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="space-y-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto" aria-label="Sections">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Sections</p>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <ul className="space-y-1.5" aria-label="Sections, in page order">
                {sections.map((s) => (
                  <SectionRow
                    key={s.id}
                    section={s}
                    selected={selected?.id === s.id}
                    frozen={frozen}
                    onSelect={() => setSelectedId(s.id)}
                    onToggle={() => change(sections.map((x) => (x.id === s.id ? { ...x, hidden: !x.hidden } : x)))}
                    onRemove={() => change(sections.filter((x) => x.id !== s.id))}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          {!frozen && adding.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Add a section</p>
              {adding.map((key) => (
                <Button
                  key={key}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => {
                    const section = newSection(key, sections);
                    change([...sections, section]);
                    setSelectedId(section.id);
                  }}
                >
                  <Plus className="mr-1.5 h-4 w-4" />{SECTION_TYPES[key].label}
                </Button>
              ))}
            </div>
          )}
        </aside>

        <div className="max-w-2xl space-y-4" aria-label="Section settings">
          {selected ? (
            <SectionForm
              section={selected}
              disabled={frozen}
              refOptions={refOptions}
              onChange={(next) => change(sections.map((s) => (s.id === next.id ? next : s)))}
            />
          ) : (
            <p className="text-sm text-muted-foreground">This page has no sections yet.</p>
          )}

          {!frozen && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-4">
              <Button type="button" variant="outline" disabled={busy} onClick={() => void act(persist)}>Save draft</Button>
              <Button
                type="button"
                disabled={busy || missing.length > 0}
                onClick={() => void act(async () => {
                  const saved = await persist();
                  await submitWebsiteContent(saved.contentId, saved.versionId);
                })}
              >
                Submit for approval
              </Button>
              {draft && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void act(async () => {
                    await discardWebsiteDraft(contentId, draft.id);
                    seededFrom.current = null;
                    setDirty(false);
                    if (!item?.published) setSections(startingSections(pageKey));
                  })}
                >
                  Discard draft
                </Button>
              )}
              {missing.length > 0 && <span className="basis-full text-xs text-muted-foreground">Still needed: {missing.join('; ')}</span>}
            </div>
          )}
          {item && (pending ?? draft) && <WebsitePreviewControl contentId={contentId} versionId={(pending ?? draft)!.id} unsaved={dirty} />}

          {pending && (
            <section className="space-y-3 rounded-lg border p-4">
              <Label htmlFor="page-reason">Reason</Label>
              <Textarea id="page-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Needed to send back" />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={busy || iWorkedOnPending}
                  onClick={() => void act(async () => {
                    await decideWebsiteContent(contentId, pending.id, 'approve', reason);
                    setReason('');
                  })}
                >
                  Approve and publish
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !reason.trim()}
                  onClick={() => void act(async () => {
                    await decideWebsiteContent(contentId, pending.id, 'reject', reason);
                    setReason('');
                    seededFrom.current = null;
                  })}
                >
                  Send back
                </Button>
              </div>
              {iWorkedOnPending && <p className="text-xs text-muted-foreground">You worked on this version, so someone else must approve it.</p>}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
