import type { Timestamp } from 'firebase/firestore';
import type { WebsiteContentType } from './constants/contentFields';

export type WebsiteVersionStatus = 'draft' | 'submitted' | 'published' | 'rejected' | 'superseded' | 'withdrawn';

export interface WebsiteContent {
  id: string;
  type: WebsiteContentType;
  companyId: string;
  title: string;
  status: 'draft' | 'published' | 'unpublished';
  pendingVersionId?: string | null;
  /** An advert that comes from a job position in HR, which is where it changes. */
  source?: { positionId?: string; employeeId?: string };
  latestVersion?: number;
  published?: { versionId: string; versionNumber: number; title: string; data: Record<string, unknown>; approvedByName?: string | null; approvedAt?: Timestamp } | null;
  unpublished?: { reason: string; byName?: string | null; at?: Timestamp };
  updatedAt?: Timestamp;
}

export interface WebsiteContentVersion {
  id: string;
  status: WebsiteVersionStatus;
  title: string;
  data: Record<string, unknown>;
  note?: string | null;
  versionNumber?: number;
  createdBy: string;
  updatedBy: string;
  submittedBy?: string;
  submittedByName?: string | null;
  editorUids?: string[];
  decidedByName?: string | null;
  decisionReason?: string;
  updatedAt?: Timestamp;
}
