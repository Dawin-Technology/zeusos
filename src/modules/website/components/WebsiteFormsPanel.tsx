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
  /** A period chosen but not confirmed: saving one deletes records for good. */
  const [chosenMonths, setChosenMonths] = useState<number | null>(null);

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

  const chooseEnquiryRetention = (value: string) => {
    if (value) {
      const months = Number(value);
      setChosenMonths(months === settings?.enquiryRetentionMonths ? null : months);
      return;
    }
    setChosenMonths(null);
    if (settings?.enquiryRetentionMonths) void save({ enquiryRetentionMonths: null });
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
      <div className="text-sm">
        <label>
          <span className="font-medium">Delete website enquiries after</span>
          <select
            className="ml-2 rounded-md border bg-background px-2 py-1.5"
            disabled={settings === null}
            value={chosenMonths ?? settings?.enquiryRetentionMonths ?? ''}
            onChange={(e) => chooseEnquiryRetention(e.target.value)}
          >
            <option value="">Never</option>
            {[6, 12, 24, 36].map((m) => <option key={m} value={m}>{m} months without contact</option>)}
          </select>
        </label>
        <p className="mt-1 text-muted-foreground">
          Counted from the enquiry, or the last call, email or meeting logged on it. Notes do not count. An enquiry that moved past Prospect is a deal and is kept, even if it was lost. The period must match the website&apos;s privacy notice.
        </p>
        {chosenMonths !== null && (
          <div className="mt-2 space-y-2 rounded-md border p-3" role="group" aria-label="Confirm deletion period">
            <p>
              Every night, website enquiries that never became a deal, with no contact for {chosenMonths} months, will be deleted for good with their history. This includes enquiries already received. If someone asked for marketing emails, their address is kept.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-md bg-destructive px-3 py-1.5 font-medium text-destructive-foreground"
                onClick={() => {
                  void save({ enquiryRetentionMonths: chosenMonths });
                  setChosenMonths(null);
                }}
              >
                Delete after {chosenMonths} months
              </button>
              <button type="button" className="rounded-md border px-3 py-1.5" onClick={() => setChosenMonths(null)}>Cancel</button>
            </div>
          </div>
        )}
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
