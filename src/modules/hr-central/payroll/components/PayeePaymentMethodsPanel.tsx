/**
 * One person's payment methods: the bank accounts and mobile-money wallets
 * they may be paid to. Added by one person, verified by another, retired
 * with a reason. Payroll's hand-off to finance pays to the default verified
 * method. Every change goes through the `payeePaymentMethodAction` callable.
 */

import { useState } from 'react';
import { Landmark, Loader2, Plus, Smartphone } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/core/components/ui/card';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/core/components/ui/select';
import { RagBadge } from '@/shared/components/data-display';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { describeCallableError } from '@/shared/utils/callableError';
import { PersonName } from '@/shared/people';
import {
  addPaymentMethod,
  retirePaymentMethod,
  setDefaultPaymentMethod,
  subscribeToPaymentMethods,
  verifyPaymentMethod,
} from '../services/payroll-finance.service';
import {
  canVerify,
  CHANNEL_LABELS,
  maskedCoordinates,
  METHOD_STATUS_LABELS,
  MIN_RETIRE_REASON,
  MOMO_NETWORKS,
  sortMethods,
  VERIFICATION_METHOD_LABELS,
  VERIFICATION_METHODS,
  type PayeePaymentMethod,
  type PaymentMethodChannel,
  type PaymentMethodStatus,
  type VerificationMethod,
} from '../utils/payeeMethods';

interface Props {
  employeeId: string;
  /** The signed-in person, to hide Verify from whoever added the method. */
  currentUserId: string | null | undefined;
  /** Parent-org staff manage methods; everyone else who can see the page reads. */
  canManage: boolean;
}

const STATUS_TONE: Record<PaymentMethodStatus, 'green' | 'amber' | 'na'> = {
  verified: 'green',
  pending: 'amber',
  retired: 'na',
};

type Open = { kind: 'add' } | { kind: 'verify' | 'retire'; method: PayeePaymentMethod } | null;

export function PayeePaymentMethodsPanel({ employeeId, currentUserId, canManage }: Props) {
  const [methods, setMethods] = useState<PayeePaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // add form
  const [channel, setChannel] = useState<PaymentMethodChannel>('mobile_money');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [msisdn, setMsisdn] = useState('');
  const [network, setNetwork] = useState<string>(MOMO_NETWORKS[0]);
  // verify / retire form
  const [how, setHow] = useState<VerificationMethod>('document');
  const [note, setNote] = useState('');
  const [makeDefault, setMakeDefault] = useState(true);

  useResilientSubscription((health) => subscribeToPaymentMethods(
    employeeId,
    (rows) => { setMethods(sortMethods(rows)); setLoading(false); setLoadError(null); health.ok(); },
    (err) => { setLoading(false); setLoadError(err.message); health.fail(); },
  ), [employeeId]);

  const close = () => { setOpen(null); setError(null); setNote(''); };

  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      close();
      setBankName(''); setAccountNumber(''); setAccountName(''); setMsisdn('');
    } catch (e) {
      setError(describeCallableError(e, what));
    } finally {
      setBusy(false);
    }
  };

  const submitAdd = () => run('add the payment method', () => addPaymentMethod(
    channel === 'bank'
      ? { employeeId, channel, bank: { bankName, accountNumber, accountName } }
      : { employeeId, channel, momo: { msisdn, network } },
  ));

  return (
    <Card data-testid="payee-payment-methods">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg">Payment methods</CardTitle>
            <CardDescription>
              Where this person may be paid. A method is added by one person and verified by another before
              payroll pays to it.
            </CardDescription>
          </div>
          {canManage && open?.kind !== 'add' && (
            <Button size="sm" variant="outline" onClick={() => { setError(null); setOpen({ kind: 'add' }); }}>
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              Add method
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-0 space-y-3">
        {loading && <p className="text-[13px]" style={{ color: 'var(--fg-tertiary)' }}><Loader2 className="inline h-3.5 w-3.5 mr-1.5 animate-spin" />Loading</p>}
        {loadError && <p className="text-[13px]" style={{ color: 'var(--rag-red)' }}>Could not load payment methods.</p>}
        {!loading && !loadError && methods.length === 0 && open?.kind !== 'add' && (
          <p className="text-[13px]" style={{ color: 'var(--fg-tertiary)' }}>
            No payment method yet. Until one is verified, payroll uses the details on the payslip and finance checks them by hand.
          </p>
        )}

        {methods.length > 0 && (
          <ul className="m-0 list-none p-0">
            {methods.map((m) => {
              const Icon = m.channel === 'bank' ? Landmark : Smartphone;
              return (
                <li key={m.id} className="border-t py-2.5 first:border-t-0" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <Icon className="h-4 w-4" style={{ color: 'var(--fg-tertiary)' }} aria-hidden />
                    <span className="text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>{maskedCoordinates(m) || m.label}</span>
                    <span className="text-[12px]" style={{ color: 'var(--fg-tertiary)' }}>{CHANNEL_LABELS[m.channel]}</span>
                    <RagBadge tone={STATUS_TONE[m.status]}>{METHOD_STATUS_LABELS[m.status]}</RagBadge>
                    {m.isDefault && <RagBadge tone="blue">Default</RagBadge>}
                    {canManage && (
                      <span className="ml-auto flex gap-1.5">
                        {canVerify(m, currentUserId) && (
                          <Button size="sm" variant="outline" onClick={() => { setError(null); setHow('document'); setMakeDefault(!methods.some((x) => x.isDefault)); setOpen({ kind: 'verify', method: m }); }}>Verify</Button>
                        )}
                        {m.status === 'verified' && !m.isDefault && (
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => run('set the default method', () => setDefaultPaymentMethod(m.id))}>Make default</Button>
                        )}
                        {m.status !== 'retired' && (
                          <Button size="sm" variant="ghost" onClick={() => { setError(null); setOpen({ kind: 'retire', method: m }); }}>Retire</Button>
                        )}
                      </span>
                    )}
                  </div>
                  <p className="m-0 mt-1 pl-7 text-[11.5px]" style={{ color: 'var(--fg-tertiary)' }}>
                    {m.status === 'pending' && m.addedBy && <>Added by <PersonName id={m.reopenedBy || m.addedBy} />; someone else verifies it.</>}
                    {m.status === 'verified' && m.verifiedBy && <>Verified by <PersonName id={m.verifiedBy} />{m.verification ? `: ${VERIFICATION_METHOD_LABELS[m.verification.method].toLowerCase()}` : ''}.</>}
                    {m.status === 'retired' && <>Retired{m.retiredReason ? `: ${m.retiredReason}` : ''}.</>}
                  </p>

                  {open && open.kind !== 'add' && open.method.id === m.id && (
                    <div className="mt-2 ml-7 space-y-2 rounded-md border p-3" style={{ borderColor: 'var(--border-default)' }}>
                      {open.kind === 'verify' && (
                        <>
                          <label className="block text-[12.5px] font-medium" htmlFor={`how-${m.id}`}>How was it checked?</label>
                          <Select value={how} onValueChange={(v) => setHow(v as VerificationMethod)}>
                            <SelectTrigger id={`how-${m.id}`}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {VERIFICATION_METHODS.map((v) => <SelectItem key={v} value={v}>{VERIFICATION_METHOD_LABELS[v]}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <label className="block text-[12.5px] font-medium" htmlFor={`note-${m.id}`}>What was checked</label>
                          <Input id={`note-${m.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The letter seen, or who confirmed by call" />
                          <label className="flex items-center gap-2 text-[12.5px]">
                            <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} />
                            Make this the default
                          </label>
                        </>
                      )}
                      {open.kind === 'retire' && (
                        <>
                          <label className="block text-[12.5px] font-medium" htmlFor={`note-${m.id}`}>Reason for retiring</label>
                          <Input id={`note-${m.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Account closed, number changed" />
                        </>
                      )}
                      {error && <p className="m-0 text-[12.5px]" style={{ color: 'var(--rag-red)' }}>{error}</p>}
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={close}>Cancel</Button>
                        {open.kind === 'verify' ? (
                          <Button size="sm" disabled={busy || note.trim().length < 5} onClick={() => run('verify the payment method', () => verifyPaymentMethod({ methodId: m.id, method: how, evidence: note.trim(), makeDefault }))}>Verify</Button>
                        ) : (
                          <Button size="sm" disabled={busy || note.trim().length < MIN_RETIRE_REASON} onClick={() => run('retire the payment method', () => retirePaymentMethod(m.id, note.trim()))}>Retire</Button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {open?.kind === 'add' && (
          <div className="space-y-3 rounded-md border p-3" style={{ borderColor: 'var(--border-default)' }}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="block text-[12.5px] font-medium" htmlFor="pm-channel">Paid by</label>
                <Select value={channel} onValueChange={(v) => setChannel(v as PaymentMethodChannel)}>
                  <SelectTrigger id="pm-channel" className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mobile_money">{CHANNEL_LABELS.mobile_money}</SelectItem>
                    <SelectItem value="bank">{CHANNEL_LABELS.bank}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {channel === 'mobile_money' ? (
                <>
                  <div>
                    <label className="block text-[12.5px] font-medium" htmlFor="pm-network">Network</label>
                    <Select value={network} onValueChange={setNetwork}>
                      <SelectTrigger id="pm-network" className="mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>{MOMO_NETWORKS.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-medium" htmlFor="pm-msisdn">Mobile-money number</label>
                    <Input id="pm-msisdn" className="mt-1" inputMode="tel" value={msisdn} onChange={(e) => setMsisdn(e.target.value)} placeholder="0772 123 456" />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-[12.5px] font-medium" htmlFor="pm-bank">Bank</label>
                    <Input id="pm-bank" className="mt-1" value={bankName} onChange={(e) => setBankName(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-medium" htmlFor="pm-account">Account number</label>
                    <Input id="pm-account" className="mt-1" inputMode="numeric" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-medium" htmlFor="pm-account-name">Account name</label>
                    <Input id="pm-account-name" className="mt-1" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
                  </div>
                </>
              )}
            </div>
            {error && <p className="m-0 text-[12.5px]" style={{ color: 'var(--rag-red)' }}>{error}</p>}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={close}>Cancel</Button>
              <Button size="sm" disabled={busy} onClick={submitAdd}>
                {busy && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                Add method
              </Button>
            </div>
          </div>
        )}
        {error && !open && <p className="m-0 text-[12.5px]" style={{ color: 'var(--rag-red)' }}>{error}</p>}
      </CardContent>
    </Card>
  );
}

export default PayeePaymentMethodsPanel;
