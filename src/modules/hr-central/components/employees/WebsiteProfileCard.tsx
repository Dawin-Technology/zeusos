/**
 * WebsiteProfileCard
 *
 * Opt-in public profile for the Zeus Group website. Saving writes
 * `websiteProfile` on the employee; the `websitePersonSync` trigger then sends
 * a `person` item to Website for a second person's approval, and stamps
 * `websiteState` back here.
 *
 * Nothing goes public without both "Show on the website" and recorded consent,
 * and only people still employed are published: the server enforces both.
 * Turning it off, or withdrawing consent, removes the person at once.
 *
 * Ported from DawinOS. The Shopify team-member sync and the portrait upload
 * stayed behind: the portrait is an https image address.
 */

import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Globe, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/core/components/ui/card';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Textarea } from '@/core/components/ui/textarea';
import { Label } from '@/core/components/ui/label';
import { Switch } from '@/core/components/ui/switch';
import { Badge } from '@/core/components/ui/badge';
import { useActorRef } from '@/shared/hooks/useActorRef';
import { setEmployeeWebsiteProfile } from '@/modules/hr-central/services/employeeWebsiteProfile.service';
import type { Employee, EmployeeWebsiteProfile, WebsiteTier } from '@/modules/hr-central/types/employee.types';

interface Props {
  employee: Employee;
  onSaved?: () => void;
}

const STATE_LABELS: Record<NonNullable<Employee['websiteState']>, string> = {
  none: 'Not on the website',
  pending: 'Awaiting approval',
  live: 'Live on the website',
  live_change_pending: 'Live, change awaiting approval',
};

function defaultName(e: Employee): string {
  return `${e.preferredName || e.firstName} ${e.lastName}`;
}

function initialProfile(e: Employee): EmployeeWebsiteProfile {
  return e.websiteProfile ?? {
    showOnWebsite: false,
    consentGiven: false,
    tier: e.position?.isManagement ? 'leadership' : 'team',
  };
}

export function WebsiteProfileCard({ employee, onSaved }: Props) {
  const actor = useActorRef();
  const initial = useMemo(() => initialProfile(employee), [employee]);
  const [form, setForm] = useState<EmployeeWebsiteProfile>(initial);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(initial);
  }, [initial]);

  const patch = (p: Partial<EmployeeWebsiteProfile>) => setForm((f) => ({ ...f, ...p }));
  const state = employee.websiteState ?? 'none';
  const shownName = form.displayName || defaultName(employee);
  const shownRole = form.role || employee.position?.title || '—';
  const hrPhoto = employee.photoUrl && /^https:\/\//i.test(employee.photoUrl) ? employee.photoUrl : null;

  const handleCancel = () => {
    setForm(initial);
    setError(null);
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (!actor) {
      setError('Not signed in.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await setEmployeeWebsiteProfile(employee.id, form, employee.websiteProfile, { id: actor.uid, name: actor.name });
      setIsEditing(false);
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the website profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="text-lg flex items-center gap-2">
            <Globe className="h-5 w-5" /> Website profile
            {(form.showOnWebsite || state !== 'none') && <Badge variant="outline">{STATE_LABELS[state]}</Badge>}
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Shows this person on the Zeus Group website. Off until they agree, and live only after a second person approves it in Website.
          </p>
        </div>
        {!isEditing && (
          <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
            Edit
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {!isEditing ? (
          <div className="flex items-start gap-4">
            {form.portraitUrl ? (
              <img src={form.portraitUrl} alt="" className="h-16 w-16 rounded object-cover flex-shrink-0" />
            ) : (
              <div className="h-16 w-16 rounded bg-muted flex-shrink-0" />
            )}
            <div className="text-sm space-y-1 min-w-0">
              {form.showOnWebsite ? (
                <>
                  <div className="font-medium">{shownName}</div>
                  <div className="text-muted-foreground">
                    {shownRole} · {form.tier === 'leadership' ? 'Leadership' : 'Team'}
                    {form.sortOrder ? ` · #${form.sortOrder}` : ''}
                  </div>
                  {form.bio && <p className="text-muted-foreground line-clamp-2">{form.bio}</p>}
                </>
              ) : (
                <p className="text-muted-foreground italic">Not shown on the website.</p>
              )}
              {form.consentGiven && form.consentRecordedAt && (
                <p className="text-xs text-muted-foreground">
                  Consent recorded {form.consentRecordedAt.toDate().toLocaleDateString()}
                  {form.consentRecordedByName ? ` by ${form.consentRecordedByName}` : ''}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={form.consentGiven}
                onChange={(e) => patch({ consentGiven: e.target.checked, ...(e.target.checked ? {} : { showOnWebsite: false }) })}
              />
              <span>
                {employee.firstName} has agreed to their name, role, bio and portrait appearing on the public website.
              </span>
            </label>

            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="show-on-website">Show on the website</Label>
                <p className="text-xs text-muted-foreground">Goes live after a second person approves it. Turning this off, or withdrawing consent, removes them at once.</p>
              </div>
              <Switch
                id="show-on-website"
                checked={form.showOnWebsite}
                disabled={!form.consentGiven}
                onCheckedChange={(v) => patch({ showOnWebsite: v })}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="website-name">Name on website</Label>
                <Input id="website-name" value={form.displayName ?? ''} placeholder={defaultName(employee)} onChange={(e) => patch({ displayName: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="website-role">Role on website</Label>
                <Input id="website-role" value={form.role ?? ''} placeholder={employee.position?.title} onChange={(e) => patch({ role: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="website-tier">Section</Label>
                <select
                  id="website-tier"
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={form.tier}
                  onChange={(e) => patch({ tier: e.target.value as WebsiteTier })}
                >
                  <option value="leadership">Leadership</option>
                  <option value="team">Team</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="website-order">Order (1–30, optional)</Label>
                <Input
                  id="website-order"
                  type="number"
                  min={1}
                  max={30}
                  value={form.sortOrder ?? ''}
                  onChange={(e) => patch({ sortOrder: e.target.value ? parseInt(e.target.value, 10) : undefined })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="website-bio">Bio</Label>
              <Textarea id="website-bio" rows={3} value={form.bio ?? ''} onChange={(e) => patch({ bio: e.target.value })} />
            </div>

            <div className="space-y-1">
              <Label htmlFor="website-link">Profile link (optional)</Label>
              <Input id="website-link" type="url" value={form.profileUrl ?? ''} placeholder="https://www.linkedin.com/in/…" onChange={(e) => patch({ profileUrl: e.target.value })} />
            </div>

            <div className="space-y-1">
              <Label htmlFor="website-portrait">Portrait image address (optional)</Label>
              <div className="flex items-center gap-3">
                {form.portraitUrl ? (
                  <img src={form.portraitUrl} alt="" className="h-12 w-12 rounded object-cover flex-shrink-0" />
                ) : (
                  <div className="h-12 w-12 rounded bg-muted flex-shrink-0" />
                )}
                <Input id="website-portrait" type="url" value={form.portraitUrl ?? ''} placeholder="https://…" onChange={(e) => patch({ portraitUrl: e.target.value })} />
                {hrPhoto && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => patch({ portraitUrl: hrPhoto })}>
                    Use HR photo
                  </Button>
                )}
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-1.5 text-xs text-destructive" role="alert">
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={handleCancel} disabled={saving}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => void handleSave()} disabled={saving}>
                {saving && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
                Save website profile
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default WebsiteProfileCard;
