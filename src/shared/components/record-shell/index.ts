/**
 * Record shell: the pieces a record page shares whatever the record is. A
 * head (who or what, status, actions), a facts strip, the stage bar, tabs
 * whose choice lives in the URL, a rail of small panels topped by what moves
 * the record forward, and the loading / missing / failed states.
 *
 * The frame is DawinOS's deal and sales-order workbench, drawn with ZeusOS's
 * own tokens and Tailwind instead of its `.po2-*` / `.lp2-*` stylesheets.
 * Consumers: the staff profile, the talent profile and the CRM deal page.
 */
export { RecordHeader, type RecordHeaderProps } from './RecordHeader';
export { RecordFacts, type RecordFact } from './RecordFacts';
export { RecordTabs, RecordTabPanel, useRecordTab, resolveRecordTab, type RecordTab } from './RecordTabs';
export { RecordPanel, RecordKv, RecordKvList } from './RecordPanel';
export { RecordLifecycle, type LifecycleStep, type RecordLifecycleProps } from './RecordLifecycle';
export { NextActionsPanel, type NextAction, type NextActionSeverity } from './NextActionsPanel';
export { RecordLoading, RecordUnavailable } from './RecordState';
export { RecordPage, RecordColumns } from './RecordLayout';
export {
  toRecordDate,
  formatRecordDate,
  formatRecordDateTime,
  formatRelativeDays,
  formatTenure,
  daysSince,
  recordInitials,
  type RecordDateLike,
} from './recordDates';
