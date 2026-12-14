/**
 * A roster entry, drawn from the profile, its contracts and its invoices. No
 * Firestore here: the page hands in the data and the acts.
 *
 * Head: who they are, what kind of talent, whether they can be booked. Facts:
 * the day rate, live contracts, what is waiting on us. Tabs: the profile, the
 * contracts, the invoices. Rail: how to reach them and the paperwork.
 *
 * Bank details are deliberately not shown: only an admin may write them and
 * no one needs them on a profile page.
 */
import { useMemo, useState } from 'react';
import { ExternalLink, FileSignature, FileText, Mail, Pencil, Phone, Plus, Receipt, ShieldAlert, User } from 'lucide-react';
import { EnumChip } from '@/shared/components/data-display/EnumChip';
import { EmptyState } from '@/shared/components/data-display/EmptyState';
import { PersonName } from '@/shared/people';
import { RecordRef } from '@/shared/navigation';
import { WriteMemoButton } from '@/modules/memos/components/WriteMemoButton';
import {
  RecordColumns,
  RecordFacts,
  RecordHeader,
  RecordKv,
  RecordKvList,
  RecordPage,
  RecordPanel,
  RecordTabPanel,
  RecordTabs,
  formatRecordDate,
  formatRelativeDays,
  useRecordTab,
  type RecordTab,
} from '@/shared/components/record-shell';
import type { FreelancerContract } from '../types/freelancer-contract.types';
import type { TalentInvoice } from '../types/talent-invoice.types';
import type { TalentProfile } from '../types/talent-profile.types';
import {
  TALENT_STATUS_LABELS,
  TALENT_STATUS_TONES,
  TALENT_TYPE_LABELS,
  talentBrandLabel,
} from '../constants/talent.constants';
import { describeTotals, talentMoney, talentSummary } from '../utils/talentSummary';
import { ContractStatusBadge } from './ContractStatusBadge';
import { FreelancerContractForm } from './FreelancerContractForm';
import { InfluencerPanel } from './InfluencerPanel';
import { InvoiceApprovalPanel } from './InvoiceApprovalPanel';
import { ModelPanel } from './ModelPanel';
import { TalentEditDialog, type TalentPatch } from './TalentEditDialog';
import { TalentInvoiceForm } from './TalentInvoiceForm';

type TabId = 'overview' | 'contracts' | 'invoices';

export interface TalentProfileViewProps {
  profile: TalentProfile;
  contracts: FreelancerContract[];
  invoices: TalentInvoice[];
  /** A list that could not be read; the rest of the page still works. */
  contractsError?: string | null;
  invoicesError?: string | null;
  orgId: string;
  userId: string;
  onSaveProfile: (patch: TalentPatch) => Promise<void>;
  onCreateContract: (values: Omit<FreelancerContract, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onSubmitInvoice: (values: Parameters<React.ComponentProps<typeof TalentInvoiceForm>['onSave']>[0]) => Promise<void>;
  /** An invoice was approved or rejected from its panel. */
  onInvoicesChanged: () => void;
  now?: Date;
}

const btn = 'inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-xs font-medium disabled:opacity-60';
const btnPrimary =
  'inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60';

/** Only an https link is ever rendered as a link: a stored reference is data. */
function safeHref(value: string | null | undefined): string | null {
  return value && /^https:\/\//i.test(value.trim()) ? value.trim() : null;
}

export function TalentProfileView({
  profile,
  contracts,
  invoices,
  contractsError,
  invoicesError,
  orgId,
  userId,
  onSaveProfile,
  onCreateContract,
  onSubmitInvoice,
  onInvoicesChanged,
  now,
}: TalentProfileViewProps) {
  const summary = useMemo(() => talentSummary(contracts, invoices, now), [contracts, invoices, now]);

  const tabs = useMemo<RecordTab<TabId>[]>(
    () => [
      { id: 'overview', label: 'Profile', icon: User },
      { id: 'contracts', label: 'Contracts', icon: FileSignature, count: contracts.length },
      { id: 'invoices', label: 'Invoices', icon: Receipt, count: invoices.length },
    ],
    [contracts.length, invoices.length],
  );
  const [tab, setTab] = useRecordTab(tabs);

  const [showEdit, setShowEdit] = useState(false);
  const [showContractForm, setShowContractForm] = useState(false);
  const [showInvoiceForm, setShowInvoiceForm] = useState(false);

  const blocked = profile.status === 'BLACKLISTED';
  const brand = talentBrandLabel(profile.subsidiaryOrgId);
  const ndaHref = safeHref(profile.ndaStorageRef);
  const portfolioHref = safeHref(profile.modelProfile?.portfolioStorageRef);
  const manager = profile.influencerProfile?.managerContact;
  const agency = profile.modelProfile?.agency;
  const activeValue = describeTotals(summary.activeValue);
  const owed = describeTotals(summary.owed, 'Nothing');
  const paid = describeTotals(summary.paid, 'Nothing yet');

  function newContract() {
    setTab('contracts');
    setShowContractForm(true);
  }
  function newInvoice() {
    setTab('invoices');
    setShowInvoiceForm(true);
  }

  return (
    <RecordPage>
      <RecordHeader
        back={{ to: '/talent', label: 'Talent roster' }}
        title={profile.name}
        titleTestId="talent-name"
        badges={
          <>
            <EnumChip value={profile.type} labels={TALENT_TYPE_LABELS} tones={{ STAFF: 'blue', FREELANCER: 'amber', INFLUENCER: 'blue', MODEL: 'blue' }} hideDot />
            <EnumChip value={profile.status} labels={TALENT_STATUS_LABELS} tones={TALENT_STATUS_TONES} />
          </>
        }
        meta={[(profile.roles ?? []).slice(0, 3).join(', ') || null, brand, profile.email]}
        actions={
          <>
            <button type="button" className={btnPrimary} onClick={newContract} disabled={blocked} data-testid="contract-new">
              <Plus className="h-3.5 w-3.5" /> New contract
            </button>
            <button type="button" className={btn} onClick={newInvoice} data-testid="invoice-new">
              <Receipt className="h-3.5 w-3.5" /> Submit invoice
            </button>
            <button type="button" className={btn} onClick={() => setShowEdit(true)} data-testid="talent-edit">
              <Pencil className="h-3.5 w-3.5" /> Edit
            </button>
            <WriteMemoButton type="talentProfile" id={profile.id} label={profile.name} />
          </>
        }
      />

      {blocked && (
        <div
          className="flex items-start gap-2 rounded-xl border px-4 py-3 text-sm"
          style={{ backgroundColor: 'var(--rag-red-soft)', color: 'var(--rag-red)', borderColor: 'var(--rag-red)' }}
          role="alert"
          data-testid="talent-blocked"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <b>Do not book.</b> This person is on the blocked list, so new contracts are turned off here.
            {profile.notes ? ' The notes say why.' : ''}
          </span>
        </div>
      )}

      <RecordFacts
        facts={[
          {
            label: 'Daily rate',
            value: talentMoney(profile.dailyRateMinor, profile.currency),
            hint: profile.type === 'INFLUENCER' || profile.type === 'MODEL' ? 'See the rate card' : undefined,
          },
          {
            label: 'Live contracts',
            value: String(summary.activeContracts.length),
            hint: summary.nextContractEnd ? `Next ends ${formatRelativeDays(summary.nextContractEnd, now)}` : undefined,
          },
          { label: 'Under contract', value: activeValue.value, hint: activeValue.hint },
          {
            label: 'Awaiting approval',
            value: String(summary.awaitingApproval.length),
            hint: summary.awaitingApproval.length === 1 ? 'invoice' : 'invoices',
            tone: summary.awaitingApproval.length > 0 ? 'amber' : undefined,
          },
          { label: 'Approved, unpaid', value: owed.value, hint: owed.hint, tone: summary.owed.length > 0 ? 'amber' : undefined },
        ]}
      />

      <RecordColumns
        main={
          <>
            <RecordTabs tabs={tabs} current={tab} onChange={setTab} label="Profile sections" idPrefix="talent" />

            <RecordTabPanel id="overview" current={tab} idPrefix="talent">
              <RecordPanel
                title="About"
                action={
                  <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setShowEdit(true)}>
                    Edit
                  </button>
                }
              >
                <RecordKvList>
                  <RecordKv k="Kind">{TALENT_TYPE_LABELS[profile.type] ?? profile.type}</RecordKv>
                  <RecordKv k="Roles">{(profile.roles ?? []).join(', ')}</RecordKv>
                  <RecordKv k="Brand">{brand}</RecordKv>
                  <RecordKv k="Daily rate">
                    {typeof profile.dailyRateMinor === 'number' ? talentMoney(profile.dailyRateMinor, profile.currency) : null}
                  </RecordKv>
                </RecordKvList>
                {profile.notes && (
                  <div className="mt-3 border-t pt-3">
                    <p className="text-xs font-medium text-muted-foreground">Notes</p>
                    <p className="mt-1 whitespace-pre-line text-sm">{profile.notes}</p>
                  </div>
                )}
              </RecordPanel>

              {/* Kind-specific panels: each hides its own empty sub-sections. */}
              {profile.type === 'INFLUENCER' && <InfluencerPanel profile={profile} />}
              {profile.type === 'MODEL' && <ModelPanel profile={profile} />}

              {summary.lapsedContracts.length > 0 && (
                <RecordPanel title="Contracts past their end date" tone="amber" testId="talent-lapsed">
                  <p className="text-sm">
                    {summary.lapsedContracts.length === 1 ? 'One signed contract has' : `${summary.lapsedContracts.length} signed contracts have`} passed
                    the end date and still read as signed.{' '}
                    <button type="button" className="underline" onClick={() => setTab('contracts')}>
                      Review contracts
                    </button>
                  </p>
                </RecordPanel>
              )}
            </RecordTabPanel>

            <RecordTabPanel id="contracts" current={tab} idPrefix="talent">
              {showContractForm ? (
                <FreelancerContractForm
                  talentProfileId={profile.id}
                  createdBy={userId}
                  onSave={async (values) => {
                    await onCreateContract(values);
                    setShowContractForm(false);
                  }}
                  onCancel={() => setShowContractForm(false)}
                />
              ) : (
                !blocked && (
                  <div className="flex justify-end">
                    <button type="button" className={btn} onClick={() => setShowContractForm(true)}>
                      <Plus className="h-3.5 w-3.5" /> New contract
                    </button>
                  </div>
                )
              )}

              {contractsError && (
                <p className="rounded-md border px-3 py-2 text-sm text-destructive" role="alert">
                  Contracts could not be loaded: {contractsError}
                </p>
              )}

              {!contractsError && contracts.length === 0 && !showContractForm && (
                <div className="rounded-xl border bg-card">
                  <EmptyState
                    size="compact"
                    icon={<FileSignature className="h-5 w-5" />}
                    title="No contracts on file"
                    message={blocked ? 'This person is blocked from new work.' : 'A contract records the job, the dates and the fee agreed.'}
                  />
                </div>
              )}

              {contracts.length > 0 && (
                <ul className="divide-y rounded-xl border bg-card" data-testid="talent-contracts">
                  {contracts.map((contract) => {
                    const signedHref = safeHref(contract.signedContractStorageRef);
                    const lapsed = summary.lapsedContracts.includes(contract);
                    return (
                      <li key={contract.id} className="space-y-1 p-4" data-contract-id={contract.id}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="min-w-0 break-words text-sm font-medium">{contract.projectTitle}</span>
                          <span className="flex items-center gap-2">
                            {lapsed && <span className="text-xs" style={{ color: 'var(--rag-amber)' }}>Past end date</span>}
                            <ContractStatusBadge status={contract.status} />
                          </span>
                        </div>
                        <p className="flex flex-wrap items-center gap-x-3 text-sm">
                          <span className="font-semibold">{talentMoney(contract.totalFeeMinor, contract.currency)}</span>
                          <span className="text-muted-foreground">
                            {formatRecordDate(contract.startDate)} to {formatRecordDate(contract.endDate)}
                          </span>
                        </p>
                        {contract.masterJobId && (
                          <p className="text-xs text-muted-foreground">
                            Job <RecordRef type="masterJob" id={contract.masterJobId} className="underline" />
                          </p>
                        )}
                        {contract.notes && <p className="text-xs text-muted-foreground">{contract.notes}</p>}
                        {signedHref && (
                          <a href={signedHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs underline">
                            <ExternalLink className="h-3 w-3" /> Signed contract
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </RecordTabPanel>

            <RecordTabPanel id="invoices" current={tab} idPrefix="talent">
              {showInvoiceForm ? (
                <TalentInvoiceForm
                  talentProfileId={profile.id}
                  orgId={orgId}
                  onSave={async (values) => {
                    await onSubmitInvoice(values);
                    setShowInvoiceForm(false);
                  }}
                  onCancel={() => setShowInvoiceForm(false)}
                />
              ) : (
                <div className="flex justify-end">
                  <button type="button" className={btn} onClick={() => setShowInvoiceForm(true)}>
                    <Receipt className="h-3.5 w-3.5" /> Submit invoice
                  </button>
                </div>
              )}

              {invoicesError && (
                <p className="rounded-md border px-3 py-2 text-sm text-destructive" role="alert">
                  Invoices could not be loaded: {invoicesError}
                </p>
              )}

              {!invoicesError && invoices.length === 0 && !showInvoiceForm && (
                <div className="rounded-xl border bg-card">
                  <EmptyState
                    size="compact"
                    icon={<Receipt className="h-5 w-5" />}
                    title="No invoices submitted"
                    message="Invoices from this person appear here for approval and payment."
                  />
                </div>
              )}

              {invoices.map((inv) => (
                <InvoiceApprovalPanel key={inv.id} invoice={inv} onUpdated={onInvoicesChanged} />
              ))}
            </RecordTabPanel>
          </>
        }
        rail={
          <>
            <RecordPanel title="Contact">
              <div className="space-y-1.5 text-sm">
                {profile.email ? (
                  <a href={`mailto:${profile.email}`} className="flex items-center gap-2 break-all text-muted-foreground hover:text-foreground">
                    <Mail className="h-3.5 w-3.5 shrink-0" /> {profile.email}
                  </a>
                ) : (
                  <p className="text-muted-foreground">No email on file.</p>
                )}
              </div>
              {(manager?.name || manager?.email || manager?.phone || agency?.name) && (
                <div className="mt-3 space-y-1.5 border-t pt-3 text-sm" data-testid="talent-representation">
                  <p className="text-xs font-medium text-muted-foreground">Booked through</p>
                  <p className="font-medium">
                    {[manager?.name ?? agency?.contactName, manager?.agency ?? agency?.name].filter(Boolean).join(', ')}
                  </p>
                  {(manager?.email ?? agency?.contactEmail) && (
                    <a
                      href={`mailto:${manager?.email ?? agency?.contactEmail}`}
                      className="flex items-center gap-2 break-all text-muted-foreground hover:text-foreground"
                    >
                      <Mail className="h-3.5 w-3.5 shrink-0" /> {manager?.email ?? agency?.contactEmail}
                    </a>
                  )}
                  {(manager?.phone ?? agency?.contactPhone) && (
                    <a
                      href={`tel:${(manager?.phone ?? agency?.contactPhone)!.replace(/\s+/g, '')}`}
                      className="flex items-center gap-2 text-muted-foreground hover:text-foreground"
                    >
                      <Phone className="h-3.5 w-3.5 shrink-0" /> {manager?.phone ?? agency?.contactPhone}
                    </a>
                  )}
                </div>
              )}
            </RecordPanel>

            <RecordPanel title="Paperwork">
              <RecordKvList>
                <RecordKv k="NDA" tone={profile.ndaStorageRef ? undefined : 'amber'}>
                  {ndaHref ? (
                    <a href={ndaHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
                      <FileText className="h-3.5 w-3.5" /> Signed
                    </a>
                  ) : profile.ndaStorageRef ? (
                    'On file'
                  ) : (
                    'Not on file'
                  )}
                </RecordKv>
                {profile.type === 'MODEL' && (
                  <RecordKv k="Portfolio">
                    {portfolioHref ? (
                      <a href={portfolioHref} target="_blank" rel="noopener noreferrer" className="underline">
                        Open
                      </a>
                    ) : profile.modelProfile?.portfolioStorageRef ? (
                      'On file'
                    ) : null}
                  </RecordKv>
                )}
                <RecordKv k="Contracts">{String(contracts.length)}</RecordKv>
              </RecordKvList>
            </RecordPanel>

            <RecordPanel title="Money">
              <RecordKvList>
                <RecordKv k="Under contract">{activeValue.value}</RecordKv>
                <RecordKv k="Approved, unpaid" tone={summary.owed.length > 0 ? 'amber' : undefined}>{owed.value}</RecordKv>
                <RecordKv k="Paid to date">{paid.value}</RecordKv>
              </RecordKvList>
            </RecordPanel>

            <RecordPanel title="Record">
              <RecordKvList>
                <RecordKv k="Added">{formatRecordDate(profile.createdAt)}</RecordKv>
                <RecordKv k="Added by">
                  <PersonName id={profile.createdBy} fallback="A former user" />
                </RecordKv>
                <RecordKv k="Last changed">{formatRecordDate(profile.updatedAt)}</RecordKv>
              </RecordKvList>
            </RecordPanel>
          </>
        }
      />

      {showEdit && <TalentEditDialog open profile={profile} onClose={() => setShowEdit(false)} onSave={onSaveProfile} />}
    </RecordPage>
  );
}

export default TalentProfileView;
