/**
 * Where the website's forms send what they receive. Every enquiry becomes a CRM
 * lead tagged with the brand chosen on the form; the triage owner owns those leads.
 */

import { useState } from 'react';
import { Banner } from '@/shared/components/data-display';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { EmployeePicker } from '@/shared/people';
import { publishWebsiteNow } from '../services/websiteContentService';
import { saveWebsiteFormSettings, subscribeToWebsiteFormSettings, type WebsiteFormSettings } from '../services/websiteFormsService';

export function WebsiteFormsPanel() {
  const [settings, setSettings] = useState<WebsiteFormSettings | null>(null);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useResilientSubscription((health) => {
    let failed = false;
    return subscribeToWebsiteFormSettings(
      (next) => {
        if (!failed) health.ok();
        setLoadError(null);
        setSettings(next);
      },
      (err) => {
        failed = true;
        setLoadError(err);
        health.fail();
      },
    );
  }, []);

  const save = async (patch: WebsiteFormSettings) => {
    setSaveError(null);
    try {
      await saveWebsiteFormSettings(patch);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save.');
    }
  };

  const saveRetention = async (months: number) => {
    setSaveError(null);
    try {
      await saveWebsiteFormSettings({ applicationRetentionMonths: months });
      await publishWebsiteNow();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save.');
    }
  };

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-base font-semibold">Enquiries and applications</h2>
        <p className="text-sm text-muted-foreground">
          Every enquiry becomes a CRM lead tagged with the brand chosen on the form, and the triage owner is told. With no triage owner, everyone at Zeus Group is told. Only an admin can change these settings.
        </p>
      </div>
      {loadError && <Banner tone="danger" title="Could not load the form settings" message={loadError.message} />}
      {saveError && <Banner tone="danger" title="Could not save" message={saveError} />}
      <div className="max-w-sm">
        <EmployeePicker
          label="Triage owner for website enquiries"
          placeholder="Choose a person"
          disabled={settings === null}
          value={settings?.triageOwner?.uid}
          onChange={(person) => {
            if (!person) void save({ triageOwner: null });
            else if (!person.uid) setSaveError(`${person.name} has no ZeusOS account, so cannot be notified.`);
            else void save({ triageOwner: { uid: person.uid, name: person.name } });
          }}
        />
      </div>
      <div className="max-w-sm">
        <EmployeePicker
          label="Approver who may approve their own website changes"
          placeholder="Choose a person"
          disabled={settings === null}
          value={settings?.advertApproverUid ?? undefined}
          onChange={(person) => {
            if (!person) void save({ advertApproverUid: null, advertApproverName: null });
            else if (!person.uid) setSaveError(`${person.name} has no ZeusOS account, so cannot approve.`);
            else void save({ advertApproverUid: person.uid, advertApproverName: person.name });
          }}
        />
        <p className="mt-1 text-xs text-muted-foreground">This person may approve job adverts, staff profiles and page layouts, even ones they worked on. Everything else always needs a second person.</p>
      </div>
      <label className="block text-sm">
        <span className="font-medium">Keep job applications and CVs for</span>
        <select
          className="ml-2 rounded-md border bg-background px-2 py-1.5"
          disabled={settings === null}
          value={settings?.applicationRetentionMonths ?? 6}
          onChange={(e) => void saveRetention(Number(e.target.value))}
        >
          {[3, 6, 12, 24].map((m) => <option key={m} value={m}>{m} months</option>)}
        </select>
        <span className="mt-1 block text-muted-foreground">
          The careers form states this period, so saving republishes the site. Applications already received keep the period they agreed to.
        </span>
      </label>
    </section>
  );
}
