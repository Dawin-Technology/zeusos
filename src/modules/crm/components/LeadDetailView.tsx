/**
 * The deal workbench, drawn from a lead and its timeline. No Firestore here:
 * the page hands in the data and the acts, so this renders in a test (and in
 * a fixture) exactly as it does live.
 *
 * Frame, after DawinOS's deal workbench: a record header with the outcomes
 * (Won · Lost), the pipeline as a stage bar with Lost drawn as an off-ramp,
 * one focused section at a time, and a rail whose top panel is always what
 * moves the deal forward.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Circle,
  UserCheck,
  Mail,
  Pencil,
  Phone,
  RotateCcw,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { EnumChip } from '@/shared/components/data-display/EnumChip';
import { RagBadge } from '@/shared/components/data-display/RagBadge';
import { PersonName } from '@/shared/people';
import { RecordRef } from '@/shared/navigation';
import { WriteMemoButton } from '@/modules/memos/components/WriteMemoButton';
import {
  NextActionsPanel,
  RecordColumns,
  RecordFacts,
  RecordHeader,
  RecordKv,
  RecordKvList,
  RecordLifecycle,
  RecordPage,
  RecordPanel,
  RecordTabPanel,
  RecordTabs,
  formatRecordDate,
  formatRelativeDays,
  useRecordTab,
  type RecordTab,
} from '@/shared/components/record-shell';
import type { Lead, LeadActivity, LeadStage } from '../types/lead.types';
import type { LeadPatch } from '../services/lead.service';
import {
  LEAD_PIPELINE,
  LEAD_SOURCE_LABELS,
  LEAD_STAGE_HINTS,
  LEAD_STAGE_LABELS,
  LEAD_STAGE_TONES,
} from '../constants/lead.constants';
import { leadMoney, leadSignals, type LeadAction } from '../utils/leadSignals';
import { ActivityLogPanel, type LogActivityValues } from './ActivityLogPanel';
import { LeadEditDialog } from './LeadEditDialog';
import { LeadLostDialog } from './LeadLostDialog';

type TabId = 'overview' | 'activity' | 'handover';

export interface LeadDetailViewProps {
  lead: Lead;
  activities: LeadActivity[];
  activitiesError?: string | null;
  /** Stages the service allows from the current one. */
  nextStages: LeadStage[];
  /** Each act resolves when done and rejects with a sentence to show. */
  onChangeStage: (next: LeadStage, options?: { lostReason?: string }) => Promise<void>;
  onSave: (patch: LeadPatch) => Promise<void>;
  onLogActivity: (values: LogActivityValues) => Promise<void>;
  /** Today, for the signals. Injected so a test is not at the mercy of the clock. */
  now?: Date;
}

const btn = 'inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-xs font-medium disabled:opacity-60';
const btnPrimary =
  'inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60';

export function LeadDetailView({
  lead,
  activities,
  activitiesError,
  nextStages,
  onChangeStage,
  onSave,
  onLogActivity,
  now,
}: LeadDetailViewProps) {
  const signals = useMemo(() => leadSignals(lead, now), [lead, now]);
  const isWon = lead.stage === 'WON';
  const isLost = lead.stage === 'LOST';

  const tabs = useMemo<RecordTab<TabId>[]>(
    () => [
      { id: 'overview', label: 'Overview', icon: Briefcase },
      { id: 'activity', label: 'Activity', icon: Activity, count: activities.length },
      { id: 'handover', label: 'Handover', icon: UserCheck },
    ],
    [activities.length],
  );
  const [tab, setTab] = useRecordTab(tabs);

  const [busyStage, setBusyStage] = useState<LeadStage | null>(null);
  const [stageError, setStageError] = useState<string | null>(null);
  const [showLost, setShowLost] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [editingNext, setEditingNext] = useState(false);
  const [nextLabel, setNextLabel] = useState(lead.nextActionLabel ?? '');
  const [nextDate, setNextDate] = useState(lead.nextActionDate ?? '');
  const [savingNext, setSavingNext] = useState(false);
  const [nextError, setNextError] = useState<string | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);

  async function moveTo(next: LeadStage) {
    if (next === 'LOST') {
      setShowLost(true);
      return;
    }
    setBusyStage(next);
    setStageError(null);
    try {
      await onChangeStage(next);
    } catch (err) {
      setStageError(String((err as Error).message));
    } finally {
      setBusyStage(null);
    }
  }

  function openNextStepEditor() {
    setNextLabel(lead.nextActionLabel ?? '');
    setNextDate(lead.nextActionDate ?? '');
    setNextError(null);
    setEditingNext(true);
    setTab('overview');
  }

  async function saveNextStep(e: React.FormEvent) {
    e.preventDefault();
    setSavingNext(true);
    setNextError(null);
    try {
      await onSave({ nextActionLabel: nextLabel.trim() || undefined, nextActionDate: nextDate || undefined });
      setEditingNext(false);
    } catch (err) {
      setNextError(String((err as Error).message));
    } finally {
      setSavingNext(false);
    }
  }

  function runAction(action: LeadAction) {
    switch (action.kind) {
      case 'edit':
        setShowEdit(true);
        break;
      case 'next-step':
        openNextStepEditor();
        break;
      case 'log':
        setTab('activity');
        setFocusSignal((n) => n + 1);
        break;
      case 'advance':
      case 'reopen':
        if (action.stage) void moveTo(action.stage);
        break;
      case 'lost':
        setShowLost(true);
        break;
      case 'convert':
        setTab('handover');
        break;
    }
  }

  // The forward step the service allows, when there is one (Prospect → Qualified → Pitching).
  // A closed deal has no forward step: a lost one is reopened, a won one is handed over.
  const forward = signals.isOpen
    ? nextStages.find((s) => s !== 'LOST' && s !== 'WON' && LEAD_PIPELINE.indexOf(s) > LEAD_PIPELINE.indexOf(lead.stage))
    : undefined;
  const back = signals.isOpen ? nextStages.find((s) => s !== 'LOST' && s !== 'WON' && s !== forward) : undefined;
  const canWin = nextStages.includes('WON');
  const canLose = nextStages.includes('LOST');
  const canReopen = isLost && nextStages.includes('PROSPECT');

  const lastStageBeforeLost = isLost
    ? activities.find((a) => a.kind === 'STAGE_CHANGE' && a.stageTo === 'LOST')?.stageFrom
    : undefined;
  const reachedIndex = lastStageBeforeLost ? Math.max(0, LEAD_PIPELINE.indexOf(lastStageBeforeLost)) : 0;

  const overdue = signals.isOpen && typeof signals.overdueDays === 'number' && signals.overdueDays > 0 && Boolean(lead.nextActionLabel);
  const createClientHref = `/clients/new?fromLead=${encodeURIComponent(lead.id)}`;

  const actions = (
    <>
      {forward && (
        <button type="button" className={btnPrimary} onClick={() => moveTo(forward)} disabled={busyStage !== null} data-stage={forward}>
          <ArrowRight className="h-3.5 w-3.5" />
          {busyStage === forward ? 'Moving…' : `Move to ${LEAD_STAGE_LABELS[forward]}`}
        </button>
      )}
      {canWin && (
        <button
          type="button"
          className={forward ? btn : btnPrimary}
          onClick={() => moveTo('WON')}
          disabled={busyStage !== null}
          data-stage="WON"
          data-testid="lead-mark-won"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {busyStage === 'WON' ? 'Saving…' : 'Mark won'}
        </button>
      )}
      {canLose && (
        <button type="button" className={btn} onClick={() => setShowLost(true)} disabled={busyStage !== null} data-stage="LOST" data-testid="lead-mark-lost">
          <XCircle className="h-3.5 w-3.5" /> Mark lost
        </button>
      )}
      {canReopen && (
        <button type="button" className={btnPrimary} onClick={() => moveTo('PROSPECT')} disabled={busyStage !== null} data-stage="PROSPECT">
          <RotateCcw className="h-3.5 w-3.5" /> {busyStage === 'PROSPECT' ? 'Reopening…' : 'Reopen'}
        </button>
      )}
      {isWon && !lead.convertedClientId && (
        <Link to={createClientHref} className={btnPrimary} data-testid="convert-to-client">
          <UserPlus className="h-3.5 w-3.5" /> Create client
        </Link>
      )}
      {lead.convertedClientId && (
        <Link to={`/clients/${encodeURIComponent(lead.convertedClientId)}`} className={btn}>
          Open client
        </Link>
      )}
      <button type="button" className={btn} onClick={() => setShowEdit(true)} data-testid="lead-edit">
        <Pencil className="h-3.5 w-3.5" /> Edit
      </button>
      <WriteMemoButton type="lead" id={lead.id} label={lead.name} />
    </>
  );

  return (
    <RecordPage>
      <RecordHeader
        back={{ to: '/crm', label: 'Deals' }}
        title={lead.name}
        titleTestId="lead-name"
        badges={
          <>
            <EnumChip value={lead.stage} labels={LEAD_STAGE_LABELS} tones={LEAD_STAGE_TONES} />
            {signals.isOpen && <RagBadge tone={signals.health.tone}>{signals.health.label}</RagBadge>}
          </>
        }
        meta={[
          lead.contactName,
          LEAD_SOURCE_LABELS[lead.source] ?? lead.source,
          lead.ownerUserId ? (
            <span>
              Owner <PersonName id={lead.ownerUserId} fallback="a former user" className="font-medium text-foreground" />
            </span>
          ) : (
            'No owner'
          ),
        ]}
        actions={<div className="flex flex-wrap items-center gap-2" data-testid="stage-actions">{actions}</div>}
      />

      {stageError && (
        <p className="rounded-md border px-3 py-2 text-sm text-destructive" role="alert">
          {stageError}
        </p>
      )}

      <RecordLifecycle
        label="Pipeline stage"
        steps={LEAD_PIPELINE.map((s) => ({ id: s, label: LEAD_STAGE_LABELS[s], hint: LEAD_STAGE_HINTS[s] }))}
        currentIndex={isWon ? LEAD_PIPELINE.length : LEAD_PIPELINE.indexOf(lead.stage)}
        offRamp={isLost ? { label: 'Lost', hint: lead.lostReason, reachedIndex } : null}
      />

      <RecordFacts
        facts={[
          { label: 'Value', value: leadMoney(lead.estimatedValueMinor, lead.currency) },
          {
            label: 'Weighted',
            value: leadMoney(signals.weightedMinor, lead.currency),
            hint: `${Math.round(signals.probability * 100)}% ${typeof lead.probability === 'number' ? 'likely' : 'by stage'}`,
          },
          {
            label: 'Next step',
            value: lead.nextActionDate ? formatRecordDate(lead.nextActionDate) : signals.isOpen ? 'Not set' : '—',
            hint: lead.nextActionLabel || undefined,
            tone: overdue ? 'red' : undefined,
          },
          {
            label: 'Last activity',
            value: formatRelativeDays(lead.lastActivityAt, now, 'None logged'),
            tone: signals.isOpen && (signals.quietDays ?? 0) >= 14 ? 'amber' : undefined,
          },
          isWon || isLost
            ? { label: 'Closed', value: formatRecordDate(lead.closedAt) }
            : { label: 'Opened', value: formatRecordDate(lead.createdAt) },
        ]}
      />

      <RecordColumns
        railFirst
        main={
          <>
            <RecordTabs tabs={tabs} current={tab} onChange={setTab} label="Deal sections" idPrefix="deal" />

            <RecordTabPanel id="overview" current={tab} idPrefix="deal">
              {isLost && (
                <RecordPanel title="Why it was lost" tone="red" testId="lead-lost-reason">
                  <p className="text-sm">{lead.lostReason || 'No reason was recorded.'}</p>
                </RecordPanel>
              )}

              <RecordPanel
                title="Next step"
                description="The one thing that happens next, and when."
                tone={overdue ? 'red' : undefined}
                action={
                  !editingNext && (
                    <button type="button" className="text-muted-foreground hover:text-foreground" onClick={openNextStepEditor} data-testid="edit-next-action">
                      {lead.nextActionLabel ? 'Change' : 'Set'}
                    </button>
                  )
                }
              >
                {!editingNext ? (
                  lead.nextActionLabel ? (
                    <p className="flex flex-wrap items-center gap-x-2 text-sm">
                      <CalendarClock className="h-4 w-4 text-muted-foreground" />
                      <span className="font-medium">{lead.nextActionLabel}</span>
                      {lead.nextActionDate && (
                        <span className={overdue ? 'text-[var(--rag-red)]' : 'text-muted-foreground'}>
                          {formatRecordDate(lead.nextActionDate)} ({formatRelativeDays(lead.nextActionDate, now)})
                        </span>
                      )}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {signals.isOpen ? 'No next step set.' : 'Nothing further: the deal is closed.'}
                    </p>
                  )
                ) : (
                  <form onSubmit={saveNextStep} className="flex flex-wrap items-center gap-2">
                    <input
                      value={nextLabel}
                      onChange={(e) => setNextLabel(e.target.value)}
                      placeholder="Send the revised proposal"
                      aria-label="Next step"
                      autoFocus
                      className="min-w-[12rem] flex-1 rounded-md border bg-background px-3 py-1.5 text-sm"
                      data-testid="next-action-input"
                    />
                    <input
                      type="date"
                      value={nextDate}
                      onChange={(e) => setNextDate(e.target.value)}
                      aria-label="Next step date"
                      className="rounded-md border bg-background px-3 py-1.5 text-sm"
                    />
                    <button type="submit" disabled={savingNext} className={btnPrimary}>
                      {savingNext ? 'Saving…' : 'Save'}
                    </button>
                    <button type="button" className={btn} onClick={() => setEditingNext(false)}>
                      Cancel
                    </button>
                    {nextError && <p className="w-full text-sm text-destructive" role="alert">{nextError}</p>}
                  </form>
                )}
              </RecordPanel>

              <RecordPanel
                title="Ready to close"
                description="What a deal should carry before it is pitched and closed. Advice, not a lock."
                testId="lead-gates"
              >
                <ul className="space-y-1.5">
                  {signals.gates.map((gate) => (
                    <li key={gate.id} className="flex items-center gap-2 text-sm" data-gate={gate.id} data-met={gate.met}>
                      {gate.met ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--rag-green)' }} />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className={gate.met ? 'text-muted-foreground' : 'font-medium'}>{gate.label}</span>
                    </li>
                  ))}
                </ul>
              </RecordPanel>

              <RecordPanel
                title="Notes"
                action={
                  <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setShowEdit(true)}>
                    Edit
                  </button>
                }
              >
                {lead.notes ? (
                  <p className="whitespace-pre-line text-sm">{lead.notes}</p>
                ) : (
                  <p className="text-sm text-muted-foreground">No notes yet.</p>
                )}
              </RecordPanel>

              {activities.length > 0 && (
                <RecordPanel
                  title="Latest activity"
                  action={
                    <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setTab('activity')}>
                      See all {activities.length}
                    </button>
                  }
                >
                  <ul className="divide-y">
                    {activities.slice(0, 3).map((a) => (
                      <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 text-sm">
                        <span className="min-w-0 break-words">{a.summary}</span>
                        <span className="text-xs text-muted-foreground">{formatRelativeDays(a.performedAt, now, '')}</span>
                      </li>
                    ))}
                  </ul>
                </RecordPanel>
              )}
            </RecordTabPanel>

            <RecordTabPanel id="activity" current={tab} idPrefix="deal">
              <ActivityLogPanel
                activities={activities}
                onLog={onLogActivity}
                loadError={activitiesError}
                focusSignal={focusSignal}
              />
            </RecordTabPanel>

            <RecordTabPanel id="handover" current={tab} idPrefix="deal">
              <RecordPanel
                title="Client"
                description="A won deal becomes a client. Contracts, jobs and invoices hang off that record."
                tone={isWon && !lead.convertedClientId ? 'amber' : undefined}
                testId="lead-handover"
              >
                {lead.convertedClientId ? (
                  <p className="text-sm">
                    This deal became <RecordRef type="client" id={lead.convertedClientId} className="font-medium underline" />.
                  </p>
                ) : isWon ? (
                  <div className="space-y-3">
                    <p className="text-sm">No client record yet. Create one from this deal: its name and currency carry over, and the two stay linked.</p>
                    <Link to={createClientHref} className={btnPrimary}>
                      <UserPlus className="h-3.5 w-3.5" /> Create client
                    </Link>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {isLost ? 'A lost deal is not handed over.' : 'Available once the deal is won.'}
                  </p>
                )}
              </RecordPanel>
            </RecordTabPanel>
          </>
        }
        rail={
          <>
            <NextActionsPanel
              kicker={signals.health.label}
              actions={signals.actions}
              onRun={runAction}
              busyId={busyStage ? signals.actions.find((a) => a.stage === busyStage)?.id : null}
              ratio={
                signals.isOpen
                  ? { done: signals.gates.length - signals.openGates.length, total: signals.gates.length, label: 'ready' }
                  : null
              }
              clearNote={
                isWon ? 'Won and handed over to a client record.' : isLost ? 'Closed as lost. It can be reopened.' : 'Keep the next step current.'
              }
            />

            <RecordPanel
              title="Contact"
              action={
                <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setShowEdit(true)}>
                  Edit
                </button>
              }
            >
              {lead.contactName || lead.contactEmail || lead.contactPhone ? (
                <div className="space-y-1.5 text-sm">
                  {lead.contactName && <p className="font-medium">{lead.contactName}</p>}
                  {lead.contactEmail && (
                    <a href={`mailto:${lead.contactEmail}`} className="flex items-center gap-2 break-all text-muted-foreground hover:text-foreground">
                      <Mail className="h-3.5 w-3.5 shrink-0" /> {lead.contactEmail}
                    </a>
                  )}
                  {lead.contactPhone && (
                    <a href={`tel:${lead.contactPhone.replace(/\s+/g, '')}`} className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
                      <Phone className="h-3.5 w-3.5 shrink-0" /> {lead.contactPhone}
                    </a>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Nobody named yet.</p>
              )}
            </RecordPanel>

            <RecordPanel title="Key facts">
              <RecordKvList>
                <RecordKv k="Owner">{lead.ownerUserId ? <PersonName id={lead.ownerUserId} fallback="A former user" /> : null}</RecordKv>
                <RecordKv k="Source">{LEAD_SOURCE_LABELS[lead.source] ?? lead.source}</RecordKv>
                <RecordKv k="Probability">
                  {Math.round(signals.probability * 100)}%{typeof lead.probability === 'number' ? '' : ' (by stage)'}
                </RecordKv>
                <RecordKv k="Opened">{formatRecordDate(lead.createdAt)}</RecordKv>
                {lead.closedAt && <RecordKv k="Closed">{formatRecordDate(lead.closedAt)}</RecordKv>}
                <RecordKv k="Added by">
                  <PersonName id={lead.createdBy} fallback="A former user" />
                </RecordKv>
                {(lead.tags?.length ?? 0) > 0 && (
                  <RecordKv k="Tags">
                    <span className="flex flex-wrap justify-end gap-1">
                      {lead.tags!.map((t) => (
                        <span key={t} className="rounded-full px-2 py-0.5 text-[11px]" style={{ backgroundColor: 'var(--bg-sunken)' }}>
                          {t}
                        </span>
                      ))}
                    </span>
                  </RecordKv>
                )}
              </RecordKvList>
            </RecordPanel>

            <RecordPanel title="Linked records">
              <RecordKvList>
                <RecordKv k="Client">
                  {lead.convertedClientId ? <RecordRef type="client" id={lead.convertedClientId} className="underline" /> : null}
                </RecordKv>
              </RecordKvList>
            </RecordPanel>
          </>
        }
      />

      {showLost && (
        <LeadLostDialog
          open
          leadName={lead.name}
          onClose={() => setShowLost(false)}
          onConfirm={(reason) => onChangeStage('LOST', { lostReason: reason })}
        />
      )}
      {showEdit && <LeadEditDialog open lead={lead} onClose={() => setShowEdit(false)} onSave={onSave} />}
      {back && signals.isOpen && (
        <p className="text-xs text-muted-foreground">
          Moved on too early?{' '}
          <button type="button" className="underline" onClick={() => moveTo(back)} disabled={busyStage !== null} data-stage={back}>
            Move back to {LEAD_STAGE_LABELS[back]}
          </button>
        </p>
      )}
    </RecordPage>
  );
}

export default LeadDetailView;
