/**
 * Department registry: the one list every picker AND every label reads.
 *
 * Shaped for a marketing group: the agency disciplines first, then the shared
 * services. Lives in src/shared so pages and other modules can label a
 * department without importing hr-central. Add a department HERE so pickers
 * and labels move together. Ids from before this list (production, design,
 * sales, quality, logistics) keep a label so existing records still read well.
 */
export const DEPARTMENT_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'executive', label: 'Executive' },
  { id: 'client-service', label: 'Client Service' },
  { id: 'strategy', label: 'Strategy & Planning' },
  { id: 'creative', label: 'Creative' },
  { id: 'design', label: 'Design' },
  { id: 'production', label: 'Production' },
  { id: 'media', label: 'Media' },
  { id: 'digital', label: 'Digital' },
  { id: 'pr', label: 'PR & Communications' },
  { id: 'experiential', label: 'Experiential & Events' },
  { id: 'traffic', label: 'Traffic' },
  { id: 'business-development', label: 'Business Development' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'finance', label: 'Finance' },
  { id: 'hr', label: 'Human Resources' },
  { id: 'it', label: 'IT' },
  { id: 'operations', label: 'Operations' },
  { id: 'administration', label: 'Administration' },
  { id: 'procurement', label: 'Procurement' },
];

/** Labels for ids that are no longer offered but still sit on records. */
const LEGACY_LABELS: ReadonlyArray<[string, string]> = [
  ['sales', 'Sales'],
  ['quality', 'Quality'],
  ['logistics', 'Logistics'],
];

const LABEL_BY_ID: ReadonlyMap<string, string> = new Map([
  ...DEPARTMENT_OPTIONS.map((d) => [d.id, d.label] as [string, string]),
  ...LEGACY_LABELS,
]);

/**
 * The name a person should read for a department id. A registered id gives its
 * label; an unregistered one is humanised ("r-and-d" reads "R And D") so the
 * raw slug never reaches the screen; empty gives `fallback`.
 */
export function departmentLabel(id: string | null | undefined, fallback = '—'): string {
  if (typeof id !== 'string') return fallback;
  const key = id.trim();
  if (!key) return fallback;
  const hit = LABEL_BY_ID.get(key) ?? LABEL_BY_ID.get(key.toLowerCase());
  if (hit) return hit;
  return key
    .replace(/[-_]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}
