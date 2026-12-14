/**
 * /crm/:leadId — the deal page. A ZeusOS deal is a lead (`crm_leads`); this
 * page reads it live with its timeline and hands both to the workbench view.
 */

import { useCallback, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/core/hooks/useAuth';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { pushToast } from '@/shared/components/feedback';
import { RecordLoading, RecordPage, RecordUnavailable } from '@/shared/components/record-shell';
import {
  allowedNextStages,
  changeLeadStage,
  logActivity,
  subscribeActivities,
  subscribeLead,
  updateLead,
  type LeadPatch,
} from '../services/lead.service';
import type { Lead, LeadActivity, LeadStage } from '../types/lead.types';
import { LEAD_STAGE_LABELS } from '../constants/lead.constants';
import { LeadDetailView } from '../components/LeadDetailView';
import type { LogActivityValues } from '../components/ActivityLogPanel';

const BACK = { to: '/crm', label: 'Deals' };

export default function LeadDetailPage() {
  const { leadId } = useParams<{ leadId: string }>();
  const { user } = useAuth();
  const userId = user?.uid ?? '';

  // undefined = not read yet; null = no such lead.
  const [lead, setLead] = useState<Lead | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [activities, setActivities] = useState<LeadActivity[]>([]);
  const [activitiesError, setActivitiesError] = useState<string | null>(null);

  const { resubscribe } = useResilientSubscription(
    (health) => {
      if (!leadId) return;
      setLead(undefined);
      setError(null);
      return subscribeLead(
        leadId,
        (next) => {
          setLead(next);
          setError(null);
          health.ok();
        },
        (err) => {
          setError(err.message);
          health.fail();
        },
      );
    },
    [leadId],
  );

  useResilientSubscription(
    (health) => {
      if (!leadId) return;
      return subscribeActivities(
        leadId,
        (next) => {
          setActivities(next);
          setActivitiesError(null);
          health.ok();
        },
        (err) => {
          setActivitiesError(err.message);
          health.fail();
        },
      );
    },
    [leadId],
  );

  const onChangeStage = useCallback(
    async (next: LeadStage, options?: { lostReason?: string }) => {
      if (!leadId) return;
      await changeLeadStage(leadId, next, userId, options);
      pushToast(next === 'WON' ? 'Deal won' : `Moved to ${LEAD_STAGE_LABELS[next]}`, { tone: 'success' });
    },
    [leadId, userId],
  );

  const onSave = useCallback(
    async (patch: LeadPatch) => {
      if (!leadId) return;
      await updateLead(leadId, patch);
      pushToast('Deal saved', { tone: 'success' });
    },
    [leadId],
  );

  const onLogActivity = useCallback(
    async (values: LogActivityValues) => {
      if (!leadId) return;
      await logActivity(leadId, { ...values, performedBy: userId });
    },
    [leadId, userId],
  );

  if (error && !lead) {
    return (
      <RecordPage>
        <RecordUnavailable kind="error" noun="deal" detail={error} back={BACK} onRetry={resubscribe} />
      </RecordPage>
    );
  }
  if (lead === undefined) {
    return (
      <RecordPage>
        <RecordLoading label="Loading deal" />
      </RecordPage>
    );
  }
  if (lead === null) {
    return (
      <RecordPage>
        <RecordUnavailable kind="missing" noun="deal" back={BACK} />
      </RecordPage>
    );
  }

  return (
    <LeadDetailView
      lead={lead}
      activities={activities}
      activitiesError={activitiesError}
      nextStages={allowedNextStages(lead.stage)}
      onChangeStage={onChangeStage}
      onSave={onSave}
      onLogActivity={onLogActivity}
    />
  );
}
