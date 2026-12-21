/**
 * The analytics readers' view of a `generated_tasks` doc (Phase 6.E).
 *
 * The admin overview, workload panel, predictions, anomalies, suggestions,
 * cross-module insights, NL query and the strategy assistant were written for
 * the DawinOS `generatedTasks` collection: five statuses, `assignedTo` an
 * employee id, `dueDate` a Timestamp. Nothing writes that collection any more,
 * so they read `generated_tasks` through this one mapping instead
 * (vocabulary: functions/src/event-task-engine/lib/taskModel.js).
 *
 * PURE: no Firebase imports.
 */
import { toMs } from '../daily-plan/format';

export const ANALYTICS_TASKS_COLLECTION = 'generated_tasks';

/** Every engine word for open work, for a `where('status', 'in', …)`. */
export const OPEN_TASK_STATUSES = [
  'pending_assignment',
  'assigned',
  'pending',
  'in_progress',
  'pending_review',
  'blocked',
  'escalated',
] as const;

export type AnalyticsTaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'blocked';

export interface AnalyticsTask {
  id: string;
  title: string;
  description: string;
  /** The engine status folded onto the five words the analytics count. */
  status: AnalyticsTaskStatus;
  /** The status as the engine wrote it. */
  rawStatus: string;
  /** P0 … P3. */
  priority: string;
  /** The sign-in uid the task is on, or null. */
  assignedTo: string | null;
  assignedToName: string | null;
  dueDate: Date | null;
  completedAt: Date | null;
  createdAt: Date | null;
  startedAt: Date | null;
  sourceAgentId: string | null;
  sourceModule: string | null;
  /** 0–100: the stored figure, else the share of checklist items done. */
  checklistProgress: number;
}

const LEGACY_PRIORITY: Record<string, string> = {
  critical: 'P0',
  urgent: 'P0',
  high: 'P1',
  medium: 'P2',
  low: 'P3',
};

const NOT_A_PERSON = new Set(['', 'system', 'mcp', 'agent', 'unassigned']);

export function analyticsStatus(raw: unknown): AnalyticsTaskStatus {
  switch (raw) {
    case 'in_progress':
    case 'pending_review':
      return 'in_progress';
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'blocked':
      return 'blocked';
    default:
      return 'pending'; // pending_assignment | assigned | pending | escalated
  }
}

function priorityOf(raw: unknown): string {
  if (typeof raw !== 'string') return 'P2';
  const v = raw.trim();
  if (/^P[0-3]$/.test(v)) return v;
  return LEGACY_PRIORITY[v.toLowerCase()] || 'P2';
}

function assigneeOf(d: Record<string, unknown>): string | null {
  const pick = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const raw = pick(d.assignedToUserId) || pick(d.assignedTo);
  if (!raw || NOT_A_PERSON.has(raw) || raw.startsWith('agent:') || raw.startsWith('system:')) return null;
  return raw;
}

function dateOf(value: unknown): Date | null {
  const ms = toMs(value);
  return ms == null ? null : new Date(ms);
}

function checklistProgressOf(d: Record<string, unknown>): number {
  if (typeof d.checklistProgress === 'number' && Number.isFinite(d.checklistProgress)) return d.checklistProgress;
  const items = Array.isArray(d.checklistItems) && d.checklistItems.length > 0 ? d.checklistItems : [];
  if (items.length === 0) return 0;
  const done = items.filter((i) => Boolean((i as { completed?: unknown })?.completed)).length;
  return Math.round((done / items.length) * 100);
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

export function toAnalyticsTask(id: string, data: Record<string, unknown>): AnalyticsTask {
  return {
    id,
    title: str(data.title) ?? '',
    description: str(data.description) ?? '',
    status: analyticsStatus(data.status),
    rawStatus: str(data.status) ?? 'assigned',
    priority: priorityOf(data.priority),
    assignedTo: assigneeOf(data),
    assignedToName: str(data.assignedToName),
    dueDate: dateOf(data.dueAt ?? data.dueDate),
    completedAt: dateOf(data.completedAt),
    createdAt: dateOf(data.createdAt),
    startedAt: dateOf(data.startedAt),
    sourceAgentId: str(data.sourceAgentId),
    sourceModule: str(data.sourceModule) ?? str(data.module),
    checklistProgress: checklistProgressOf(data),
  };
}

export function isOverdue(task: AnalyticsTask, now: Date = new Date()): boolean {
  if (task.status === 'completed' || task.status === 'cancelled') return false;
  return task.dueDate != null && task.dueDate.getTime() < now.getTime();
}

/** Counts per analytics status. */
export function countByStatus(tasks: AnalyticsTask[]): Record<AnalyticsTaskStatus, number> {
  const counts: Record<AnalyticsTaskStatus, number> = {
    pending: 0,
    in_progress: 0,
    completed: 0,
    cancelled: 0,
    blocked: 0,
  };
  for (const t of tasks) counts[t.status] += 1;
  return counts;
}
