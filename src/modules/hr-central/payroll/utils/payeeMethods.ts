/**
 * Payee payment methods: the client's vocabulary and labels.
 *
 * `payeePaymentMethods/{id}` is one registered bank account or mobile-money
 * wallet a staff member may be paid to. Added by one person, verified by a
 * different one, retired with a reason. Every write goes through the
 * `payeePaymentMethodAction` callable; the rules give no client a write.
 * Mirrors functions/src/hr-central/lib/payeeMethodPolicy.js (lockstep-tested).
 */

export const METHOD_CHANNELS = ['bank', 'mobile_money'] as const;
export const METHOD_STATUSES = ['pending', 'verified', 'retired'] as const;
export const VERIFICATION_METHODS = ['document', 'callback'] as const;
export const MOMO_NETWORKS = ['MTN', 'Airtel'] as const;
export const MIN_RETIRE_REASON = 5;

export type PaymentMethodChannel = (typeof METHOD_CHANNELS)[number];
export type PaymentMethodStatus = (typeof METHOD_STATUSES)[number];
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];
export type MomoNetwork = (typeof MOMO_NETWORKS)[number];

export interface PayeePaymentMethod {
  id: string;
  employeeId: string;
  payeeName?: string | null;
  channel: PaymentMethodChannel;
  bank?: { bankName: string; bankCode?: string | null; accountNumber: string; accountName?: string | null };
  momo?: { msisdn: string; msisdnKey: string; network: MomoNetwork; registeredName?: string | null };
  label: string;
  status: PaymentMethodStatus;
  isDefault: boolean;
  addedBy?: string;
  addedByName?: string | null;
  reopenedBy?: string;
  verifiedBy?: string;
  verifiedByName?: string | null;
  verification?: { method: VerificationMethod; evidence: string };
  retiredReason?: string;
}

export const CHANNEL_LABELS: Record<PaymentMethodChannel, string> = {
  bank: 'Bank account',
  mobile_money: 'Mobile money',
};

export const METHOD_STATUS_LABELS: Record<PaymentMethodStatus, string> = {
  pending: 'Awaiting verification',
  verified: 'Verified',
  retired: 'Retired',
};

export const VERIFICATION_METHOD_LABELS: Record<VerificationMethod, string> = {
  document: 'Bank letter or document seen',
  callback: 'Confirmed with the person by call',
};

/** The destination with all but the last four characters hidden. */
export function maskedCoordinates(method: Pick<PayeePaymentMethod, 'channel' | 'bank' | 'momo'>): string {
  if (method.channel === 'bank' && method.bank) {
    return `${method.bank.bankName} ••${method.bank.accountNumber.slice(-4)}`;
  }
  if (method.channel === 'mobile_money' && method.momo) {
    return `${method.momo.network} ••${method.momo.msisdn.slice(-4)}`;
  }
  return '';
}

const STATUS_ORDER: Record<PaymentMethodStatus, number> = { verified: 0, pending: 1, retired: 2 };

/** Default first, then verified, awaiting, retired; by label within each. */
export function sortMethods<T extends Pick<PayeePaymentMethod, 'status' | 'isDefault' | 'label'>>(methods: T[]): T[] {
  return [...methods].sort((a, b) =>
    Number(b.isDefault) - Number(a.isDefault)
    || STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    || a.label.localeCompare(b.label));
}

/** Whoever added (or last reopened) a method cannot be the one to verify it. */
export function canVerify(method: Pick<PayeePaymentMethod, 'status' | 'addedBy' | 'reopenedBy'>, uid: string | null | undefined): boolean {
  if (method.status !== 'pending' || !uid) return false;
  return (method.reopenedBy || method.addedBy) !== uid;
}
