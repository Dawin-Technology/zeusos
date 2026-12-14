import { EnumChip } from '@/shared/components/data-display/EnumChip';
import type { ContractStatus } from '../types/freelancer-contract.types';
import { CONTRACT_STATUS_LABELS, CONTRACT_STATUS_TONES } from '../constants/talent.constants';

interface Props {
  status: ContractStatus;
}

export function ContractStatusBadge({ status }: Props) {
  return <EnumChip value={status} labels={CONTRACT_STATUS_LABELS} tones={CONTRACT_STATUS_TONES} />;
}
