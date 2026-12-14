import { EnumChip } from '@/shared/components/data-display/EnumChip';
import type { LeadStage } from '../types/lead.types';
import { LEAD_STAGE_LABELS, LEAD_STAGE_TONES } from '../constants/lead.constants';

const STAGE_STYLES: Record<LeadStage, string> = {
  PROSPECT:  'bg-[var(--bg-sunken)] text-muted-foreground',
  QUALIFIED: 'bg-[var(--rag-amber-soft)] text-[var(--rag-amber)]',
  PITCH:     'bg-[var(--rag-blue-soft)] text-[var(--rag-blue)]',
  WON:       'bg-[var(--rag-green-soft)] text-[var(--rag-green)]',
  LOST:      'bg-[var(--rag-red-soft)] text-[var(--rag-red)]',
};

const STAGE_LABEL = LEAD_STAGE_LABELS;

export function LeadStageBadge({ stage }: { stage: LeadStage }) {
  return <EnumChip value={stage} labels={LEAD_STAGE_LABELS} tones={LEAD_STAGE_TONES} />;
}

export { STAGE_LABEL, STAGE_STYLES };
