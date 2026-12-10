/**
 * Whether the signed-in person is the approver an admin named in Website settings,
 * who may approve their own job adverts, staff profiles and page layouts. Only
 * decides what to show: isCeoException in
 * functions/src/website/lib/websiteContentPlan.js decides what is allowed.
 */
import { useEffect, useState } from 'react';
import { subscribeToWebsiteFormSettings } from '../services/websiteFormsService';

interface ItemHead {
  type?: string;
  source?: { positionId?: string; employeeId?: string } | null;
}

export function useNamedApproverMayApproveOwn(uid: string | undefined, head: ItemHead | null | undefined): boolean {
  const [approverUid, setApproverUid] = useState<string | null>(null);
  useEffect(() => subscribeToWebsiteFormSettings((s) => setApproverUid(s.advertApproverUid ?? null), () => setApproverUid(null)), []);
  if (!uid || uid !== approverUid || !head) return false;
  return head.type === 'template' || (head.type === 'role' && Boolean(head.source?.positionId)) || (head.type === 'person' && Boolean(head.source?.employeeId));
}
