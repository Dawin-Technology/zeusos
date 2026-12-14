/**
 * /talent/:profileId — a roster entry: the profile, its contracts and its
 * invoices. Reads the three independently, so a list that cannot be read
 * does not take the profile down with it, and a failed read is never
 * reported as "not found".
 */

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/core/hooks/useAuth';
import { pushToast } from '@/shared/components/feedback';
import { RecordLoading, RecordPage, RecordUnavailable } from '@/shared/components/record-shell';
import {
  createFreelancerContract,
  getTalentProfile,
  listContractsForProfile,
  updateTalentProfile,
} from '../services/talent-profile.service';
import { listTalentInvoices, submitTalentInvoice } from '../services/talent-invoice.service';
import type { TalentProfile } from '../types/talent-profile.types';
import type { FreelancerContract } from '../types/freelancer-contract.types';
import type { TalentInvoice } from '../types/talent-invoice.types';
import { TalentProfileView } from '../components/TalentProfileView';

const BACK = { to: '/talent', label: 'Talent roster' };

export default function TalentProfilePage() {
  const { profileId } = useParams<{ profileId: string }>();
  const { user } = useAuth();
  const orgId = (user as { organizationId?: string } | null)?.organizationId || 'default';
  const userId = user?.uid ?? '';

  // undefined = not read yet; null = no such profile.
  const [profile, setProfile] = useState<TalentProfile | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [contracts, setContracts] = useState<FreelancerContract[]>([]);
  const [contractsError, setContractsError] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<TalentInvoice[]>([]);
  const [invoicesError, setInvoicesError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    if (!profileId) return;
    try {
      setProfile(await getTalentProfile(profileId));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [profileId]);

  const loadContracts = useCallback(async () => {
    if (!profileId) return;
    try {
      setContracts(await listContractsForProfile(profileId));
      setContractsError(null);
    } catch (err) {
      setContractsError((err as Error).message);
    }
  }, [profileId]);

  const loadInvoices = useCallback(async () => {
    if (!profileId) return;
    try {
      setInvoices(await listTalentInvoices({ talentProfileId: profileId }));
      setInvoicesError(null);
    } catch (err) {
      setInvoicesError((err as Error).message);
    }
  }, [profileId]);

  useEffect(() => {
    setProfile(undefined);
    setError(null);
    void loadProfile();
    void loadContracts();
    void loadInvoices();
  }, [loadProfile, loadContracts, loadInvoices]);

  if (error && !profile) {
    return (
      <RecordPage>
        <RecordUnavailable
          kind="error"
          noun="talent profile"
          detail={error}
          back={BACK}
          onRetry={() => {
            setError(null);
            void loadProfile();
          }}
        />
      </RecordPage>
    );
  }
  if (profile === undefined) {
    return (
      <RecordPage>
        <RecordLoading label="Loading talent profile" />
      </RecordPage>
    );
  }
  if (profile === null) {
    return (
      <RecordPage>
        <RecordUnavailable kind="missing" noun="talent profile" back={BACK} />
      </RecordPage>
    );
  }

  return (
    <TalentProfileView
      profile={profile}
      contracts={contracts}
      invoices={invoices}
      contractsError={contractsError}
      invoicesError={invoicesError}
      orgId={orgId}
      userId={userId}
      onSaveProfile={async (patch) => {
        await updateTalentProfile(profile.id, patch);
        await loadProfile();
        pushToast('Profile saved', { tone: 'success' });
      }}
      onCreateContract={async (values) => {
        await createFreelancerContract(values);
        await loadContracts();
        pushToast('Contract added', { tone: 'success' });
      }}
      onSubmitInvoice={async (values) => {
        await submitTalentInvoice(values);
        await loadInvoices();
        pushToast('Invoice submitted', { tone: 'success' });
      }}
      onInvoicesChanged={() => void loadInvoices()}
    />
  );
}
