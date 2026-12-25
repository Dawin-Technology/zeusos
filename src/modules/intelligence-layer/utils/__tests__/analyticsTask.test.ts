import { describe, expect, it } from 'vitest';
import {
  OPEN_TASK_STATUSES,
  analyticsStatus,
  countByStatus,
  isOverdue,
  toAnalyticsTask,
} from '../analyticsTask';

describe('analyticsTask', () => {
  it('folds the engine statuses onto the five the analytics count', () => {
    expect(analyticsStatus('pending_assignment')).toBe('pending');
    expect(analyticsStatus('assigned')).toBe('pending');
    expect(analyticsStatus('escalated')).toBe('pending');
    expect(analyticsStatus('pending_review')).toBe('in_progress');
    expect(analyticsStatus('blocked')).toBe('blocked');
    expect(analyticsStatus('completed')).toBe('completed');
    expect(analyticsStatus('cancelled')).toBe('cancelled');
    expect(analyticsStatus(undefined)).toBe('pending');
  });

  it('lists every open engine word and no terminal one', () => {
    expect(OPEN_TASK_STATUSES).toContain('pending_assignment');
    expect(OPEN_TASK_STATUSES).toContain('pending_review');
    expect(OPEN_TASK_STATUSES).not.toContain('completed');
    expect(OPEN_TASK_STATUSES).not.toContain('cancelled');
  });

  it('reads a generated_tasks doc: uid assignee, ISO due date, P-priority', () => {
    const t = toAnalyticsTask('t1', {
      title: 'Chase PO',
      status: 'in_progress',
      priority: 'high',
      assignedToUserId: 'uid-1',
      assignedTo: 'emp-9',
      dueAt: '2026-12-01T09:00:00.000Z',
      checklistItems: [{ completed: true }, { completed: false }],
    });
    expect(t.status).toBe('in_progress');
    expect(t.priority).toBe('P1');
    expect(t.assignedTo).toBe('uid-1');
    expect(t.dueDate?.toISOString()).toBe('2026-12-01T09:00:00.000Z');
    expect(t.checklistProgress).toBe(50);
  });

  it('does not count an agent or the system as an assignee', () => {
    expect(toAnalyticsTask('a', { assignedToUserId: 'agent:ZA-002' }).assignedTo).toBeNull();
    expect(toAnalyticsTask('b', { assignedTo: 'system' }).assignedTo).toBeNull();
  });

  it('accepts a legacy Timestamp-like due date', () => {
    const t = toAnalyticsTask('c', { dueDate: { toMillis: () => Date.UTC(2026, 0, 2) } });
    expect(t.dueDate?.getTime()).toBe(Date.UTC(2026, 0, 2));
  });

  it('is overdue only while open and past due', () => {
    const now = new Date('2026-12-21T00:00:00Z');
    const past = '2026-12-01T00:00:00Z';
    expect(isOverdue(toAnalyticsTask('o', { status: 'assigned', dueAt: past }), now)).toBe(true);
    expect(isOverdue(toAnalyticsTask('d', { status: 'completed', dueAt: past }), now)).toBe(false);
    expect(isOverdue(toAnalyticsTask('n', { status: 'assigned' }), now)).toBe(false);
  });

  it('counts by analytics status', () => {
    const counts = countByStatus([
      toAnalyticsTask('1', { status: 'assigned' }),
      toAnalyticsTask('2', { status: 'pending_assignment' }),
      toAnalyticsTask('3', { status: 'blocked' }),
    ]);
    expect(counts).toEqual({ pending: 2, in_progress: 0, completed: 0, cancelled: 0, blocked: 1 });
  });
});
