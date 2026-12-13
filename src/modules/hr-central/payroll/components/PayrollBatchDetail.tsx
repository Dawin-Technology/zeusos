/**
 * Payroll Batch Detail Component
 * ZeusOS HR Central - Payroll Module
 * 
 * Displays detailed view of a payroll batch with summary, employee list,
 * approval history, and action buttons.
 */

import React, { useState } from 'react';
import {
  Play,
  Send,
  CheckCircle,
  XCircle,
  RotateCcw,
  CreditCard,
  FileText,
  Download,
  Clock,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  X,
  Lock,
  Unlock,
  RefreshCw
} from 'lucide-react';

import {
  PayrollBatch,
  BatchCalculationProgress
} from '../types/payroll-batch.types';
import { formatCurrency } from '../utils/tax-calculator';
import { KPIGrid, KPICard } from '@/shared/components/data-display';
import { PersonName } from '@/shared/people';

// ============================================================================
// Types
// ============================================================================

interface PayrollBatchDetailProps {
  batch: PayrollBatch;
  isCalculating: boolean;
  calculationProgress?: BatchCalculationProgress;
  onCalculate: () => void;
  onRecalculate: () => void;
  onSubmitForReview: () => void;
  onApprove: (comments?: string) => void;
  onReject: (comments: string) => void;
  onReturn: (comments: string) => void;
  onProcessPayment: () => void;
  /** Optional — fan an approved batch out into the finance disbursement queue
   *  (one expenditure item per employee). When provided, a "Send to Finance"
   *  action replaces the manual payment path. */
  onQueueDisbursements?: () => void;
  /** Optional — re-check settlement of a fanned-out batch and finalise it. */
  onReconcileDisbursements?: () => void;
  onDownloadPayslips: () => void;
  onDownloadReport: () => void;
  /** Export the whole batch as a branded PDF (summary + employee table).
   *  Available once the batch is calculated, not just after payment. */
  onExportPdf?: () => void;
  /** Optional — when provided, a Reverse button appears for paid batches.
   *  Confirmed with a reason prompt before firing. */
  onReverse?: (reason: string) => void;
  /** Optional — lock the period once its figures are reconciled against what
   *  was actually paid. Hides every path that would rewrite its payslips. */
  onLockPeriod?: (reason?: string) => void;
  /** Optional — release the lock. Reason is mandatory. */
  onUnlockPeriod?: (reason: string) => void;
}

// ============================================================================
// Tab Panel Component
// ============================================================================

interface TabPanelProps {
  children: React.ReactNode;
  value: number;
  index: number;
}

const TabPanel: React.FC<TabPanelProps> = ({ children, value, index }) => (
  <div className={value !== index ? 'hidden' : ''}>
    {value === index && children}
  </div>
);

// ============================================================================
// Approval Dialog Component
// ============================================================================

interface ApprovalDialogProps {
  isOpen: boolean;
  action: 'approve' | 'reject' | 'return';
  onClose: () => void;
  onConfirm: (comments: string) => void;
}

const ApprovalDialog: React.FC<ApprovalDialogProps> = ({
  isOpen,
  action,
  onClose,
  onConfirm
}) => {
  const [comments, setComments] = useState('');

  if (!isOpen) return null;

  const titles = {
    approve: 'Approve Payroll Batch',
    reject: 'Reject Payroll Batch',
    return: 'Return Payroll Batch'
  };

  const buttonColors = {
    approve: 'bg-[var(--rag-green)] hover:bg-[var(--rag-green)]',
    reject: 'bg-[var(--rag-red)] hover:bg-[var(--rag-red)]',
    return: 'bg-[var(--rag-amber)] hover:bg-[var(--rag-amber)]'
  };

  const handleConfirm = () => {
    onConfirm(comments);
    setComments('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-card rounded-lg shadow-xl w-full max-w-md mx-4">
        <div className="flex items-center justify-between p-4 border-b">
          <h3 className="text-lg font-semibold text-foreground">{titles[action]}</h3>
          <button onClick={onClose} className="p-1 hover:bg-[var(--bg-sunken)] rounded">
            <X className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>
        <div className="p-4">
          <label className="block text-sm font-medium text-muted-foreground mb-2">
            Comments {action !== 'approve' && <span className="text-[var(--rag-red)]">*</span>}
          </label>
          <textarea
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            placeholder={action === 'approve' ? 'Optional comments...' : 'Please provide a reason...'}
            rows={3}
            className="w-full px-3 py-2 border border-[var(--border-default)] rounded-md focus:ring-2 focus:ring-[var(--rag-blue)] focus:border-[var(--rag-blue)]"
          />
        </div>
        <div className="flex justify-end gap-3 p-4 border-t">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-muted-foreground bg-card border border-[var(--border-default)] rounded-md hover:bg-[var(--bg-sunken)]"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={action !== 'approve' && !comments.trim()}
            className={`px-4 py-2 text-sm font-medium text-white rounded-md disabled:opacity-50 disabled:cursor-not-allowed ${buttonColors[action]}`}
          >
            Confirm {action.charAt(0).toUpperCase() + action.slice(1)}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Progress Bar Component
// ============================================================================

interface ProgressBarProps {
  progress: BatchCalculationProgress;
}

const ProgressBar: React.FC<ProgressBarProps> = ({ progress }) => {
  const percentage = progress.total > 0 
    ? Math.round((progress.completed / progress.total) * 100) 
    : 0;

  return (
    <div className="mt-4 p-4 bg-[var(--rag-blue-soft)] rounded-lg">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-[var(--rag-blue)]">
          Calculating: {progress.currentEmployee || 'Starting...'}
        </span>
        <span className="text-sm text-[var(--rag-blue)]">{percentage}%</span>
      </div>
      <div className="w-full bg-[var(--rag-blue)] rounded-full h-2">
        <div
          className="bg-[var(--rag-blue)] h-2 rounded-full transition-all duration-300"
          style={{ width: `${percentage}%` }}
        />
      </div>
      <div className="mt-2 text-xs text-[var(--rag-blue)]">
        {progress.completed} of {progress.total} completed
        {progress.failed > 0 && (
          <span className="text-[var(--rag-red)] ml-2">• {progress.failed} failed</span>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// Main Component
// ============================================================================

export const PayrollBatchDetail: React.FC<PayrollBatchDetailProps> = ({
  batch,
  isCalculating,
  calculationProgress,
  onCalculate,
  onRecalculate,
  onSubmitForReview,
  onApprove,
  onReject,
  onReturn,
  onProcessPayment,
  onQueueDisbursements,
  onReconcileDisbursements,
  onDownloadPayslips,
  onDownloadReport,
  onExportPdf,
  onReverse,
  onLockPeriod,
  onUnlockPeriod
}) => {
  const [activeTab, setActiveTab] = useState(0);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  const [approvalAction, setApprovalAction] = useState<'approve' | 'reject' | 'return'>('approve');
  const [showPaymentDetails, setShowPaymentDetails] = useState(true);
  const [confirmReverseOpen, setConfirmReverseOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState('');

  const handleApprovalClick = (action: 'approve' | 'reject' | 'return') => {
    setApprovalAction(action);
    setApprovalDialogOpen(true);
  };

  const handleApprovalConfirm = (comments: string) => {
    if (approvalAction === 'approve') {
      onApprove(comments);
    } else if (approvalAction === 'reject') {
      onReject(comments);
    } else {
      onReturn(comments);
    }
    setApprovalDialogOpen(false);
  };

  // Action permissions
  // A locked period is reconciled and final: recalculating it would restate
  // its payslips using today's salary figures, so every path that writes
  // payroll docs is hidden rather than merely erroring on click.
  const isPeriodLocked = !!batch.periodLocked;
  const canCalculate = batch.status === 'draft' && !isPeriodLocked;
  const canSubmit = batch.status === 'calculated' && batch.errorCount === 0;
  const canApprove = ['hr_review', 'finance_review', 'ceo_review'].includes(batch.status);
  const canProcessPayment = batch.status === 'approved';
  // Fan-out to finance: offered on an approved batch not yet queued. Once
  // queued, the batch moves to processing_payment and carries queue-item ids.
  const alreadyQueued = !!batch.expenditureQueueIds?.length;
  const canQueueDisbursements = !!onQueueDisbursements && batch.status === 'approved' && !alreadyQueued;
  const canReconcileDisbursements =
    !!onReconcileDisbursements && batch.status === 'processing_payment' && alreadyQueued;
  const canDownload = batch.status === 'paid';
  const canReverse = batch.status === 'paid' && !!onReverse;
  // The branded PDF export is useful the moment numbers exist — through
  // review, approval and payment — not only after the batch is paid.
  const canExportPdf = !!onExportPdf && [
    'calculated', 'hr_review', 'finance_review', 'ceo_review',
    'approved', 'processing_payment', 'paid',
  ].includes(batch.status);
  // A batch is "stalled" if it is parked in `calculating` but this session
  // isn't the one running it — i.e. a previous calculation was interrupted
  // (page closed, lost connection, crash) and left the status hanging.
  // Such a batch shows neither Calculate (needs draft) nor the normal
  // Regenerate (needs calculated), so without this it can't be recovered.
  const isStalled = batch.status === 'calculating' && !isCalculating;
  // Regenerate is offered for any pre-approval state, plus a stalled
  // calculating batch (to reset and recover it). Once approved or paid,
  // the batch must be cancelled / reversed first.
  const canRecalculate =
    (['calculated', 'hr_review', 'finance_review', 'ceo_review'].includes(batch.status) ||
      isStalled) &&
    !isPeriodLocked;
  const [confirmRegenOpen, setConfirmRegenOpen] = useState(false);
  // Locking is offered once there are numbers to freeze. Draft batches have
  // nothing reconciled yet, and there is no point locking a cancelled one.
  const canLockPeriod =
    !isPeriodLocked &&
    !!onLockPeriod &&
    !['draft', 'calculating', 'cancelled'].includes(batch.status);
  const [lockDialogOpen, setLockDialogOpen] = useState(false);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [lockReason, setLockReason] = useState('');
  const [unlockReason, setUnlockReason] = useState('');

  // Format period
  const periodLabel = new Date(batch.year, batch.month - 1).toLocaleDateString('en-US', { 
    month: 'long', 
    year: 'numeric' 
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-card rounded-lg border border-[var(--border-subtle)] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">{batch.batchNumber}</h1>
            <p className="text-muted-foreground mt-1">
              {batch.subsidiaryName} • {periodLabel}
            </p>
          </div>
          
          <div className="flex flex-wrap gap-2">
            {canCalculate && (
              <button
                onClick={onCalculate}
                disabled={isCalculating}
                className="flex items-center gap-2 px-4 py-2 bg-[var(--rag-blue)] text-white rounded-md hover:bg-[var(--rag-blue)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <Play className="h-4 w-4" />
                {isCalculating ? 'Calculating...' : 'Calculate'}
              </button>
            )}

            {canRecalculate && (
              <button
                onClick={() => setConfirmRegenOpen(true)}
                disabled={isCalculating}
                className="flex items-center gap-2 px-4 py-2 border border-[var(--rag-amber)] bg-[var(--rag-amber-soft)] text-[var(--rag-amber)] rounded-md hover:bg-[var(--rag-amber-soft)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                title="Recalculate all payslips with the latest salary, attendance, and overtime data. Resets approval state."
              >
                <RotateCcw className="h-4 w-4" />
                {isCalculating ? 'Regenerating...' : isStalled ? 'Reset & recalculate' : 'Regenerate'}
              </button>
            )}

            {canLockPeriod && (
              <button
                onClick={() => { setLockReason(''); setLockDialogOpen(true); }}
                className="flex items-center gap-2 px-4 py-2 border border-gray-300 bg-white text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
                title="Freeze this period once its figures match what was actually paid. Prevents recalculation restating them at today's salaries."
              >
                <Lock className="h-4 w-4" />
                Lock Period
              </button>
            )}

            {isPeriodLocked && onUnlockPeriod && (
              <button
                onClick={() => { setUnlockReason(''); setUnlockDialogOpen(true); }}
                className="flex items-center gap-2 px-4 py-2 border border-gray-300 bg-white text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
                title="Release the lock in order to restate this period"
              >
                <Unlock className="h-4 w-4" />
                Unlock Period
              </button>
            )}

            {canSubmit && (
              <button
                onClick={onSubmitForReview}
                className="flex items-center gap-2 px-4 py-2 bg-[var(--rag-blue)] text-white rounded-md hover:bg-[var(--rag-blue)] transition-colors"
              >
                <Send className="h-4 w-4" />
                Submit for Review
              </button>
            )}
            
            {canApprove && (
              <>
                <button
                  onClick={() => handleApprovalClick('approve')}
                  className="flex items-center gap-2 px-4 py-2 bg-[var(--rag-green)] text-white rounded-md hover:bg-[var(--rag-green)] transition-colors"
                >
                  <CheckCircle className="h-4 w-4" />
                  Approve
                </button>
                <button
                  onClick={() => handleApprovalClick('return')}
                  className="flex items-center gap-2 px-4 py-2 bg-[var(--rag-amber)] text-white rounded-md hover:bg-[var(--rag-amber)] transition-colors"
                >
                  <RotateCcw className="h-4 w-4" />
                  Return
                </button>
                <button
                  onClick={() => handleApprovalClick('reject')}
                  className="flex items-center gap-2 px-4 py-2 bg-[var(--rag-red)] text-white rounded-md hover:bg-[var(--rag-red)] transition-colors"
                >
                  <XCircle className="h-4 w-4" />
                  Reject
                </button>
              </>
            )}
            
            {canProcessPayment && (
              <button
                onClick={onProcessPayment}
                className="flex items-center gap-2 px-4 py-2 border border-[var(--border-subtle)] rounded-md hover:bg-[var(--bg-sunken)] transition-colors"
                title="Manual path: record payments made outside the system"
              >
                <CreditCard className="h-4 w-4" />
                Process Payment
              </button>
            )}

            {canQueueDisbursements && (
              <button
                onClick={onQueueDisbursements}
                className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
                title="Send each employee's net pay to the finance disbursement queue, where it is authorized and paid via the payout provider."
              >
                <Send className="h-4 w-4" />
                Send {batch.employeeCount} to Finance
              </button>
            )}

            {canReconcileDisbursements && (
              <button
                onClick={onReconcileDisbursements}
                className="flex items-center gap-2 px-4 py-2 border border-blue-300 bg-blue-50 text-blue-700 rounded-md hover:bg-blue-100 transition-colors"
                title="Re-check whether the fanned-out payments have settled, and finalise the batch when they all have."
              >
                <RefreshCw className="h-4 w-4" />
                Refresh disbursement status
              </button>
            )}

            {canDownload && (
              <>
                <button
                  onClick={onDownloadPayslips}
                  className="flex items-center gap-2 px-4 py-2 border border-[var(--border-default)] text-muted-foreground rounded-md hover:bg-[var(--bg-sunken)] transition-colors"
                >
                  <FileText className="h-4 w-4" />
                  Download Payslips
                </button>
                <button
                  onClick={onDownloadReport}
                  className="flex items-center gap-2 px-4 py-2 border border-[var(--border-default)] text-muted-foreground rounded-md hover:bg-[var(--bg-sunken)] transition-colors"
                >
                  <Download className="h-4 w-4" />
                  Download Report
                </button>
              </>
            )}

            {canExportPdf && (
              <button
                onClick={onExportPdf}
                className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
                title="Export this batch as a branded PDF (summary + employee details)"
              >
                <Download className="h-4 w-4" />
                Export PDF
              </button>
            )}

            {canReverse && (
              <button
                onClick={() => { setReverseReason(''); setConfirmReverseOpen(true); }}
                className="flex items-center gap-2 px-4 py-2 border border-[var(--rag-red)] bg-[var(--rag-red-soft)] text-[var(--rag-red)] rounded-md hover:bg-[var(--rag-red-soft)] transition-colors"
                title="Unwind this paid batch — restores loan / advance / installment balances. PAYE / NSSF already filed must be corrected separately."
              >
                <RotateCcw className="h-4 w-4" />
                Reverse
              </button>
            )}
          </div>
        </div>

        {/* Calculation Progress */}
        {isCalculating && calculationProgress && (
          <ProgressBar progress={calculationProgress} />
        )}

        {/* Period lock notice */}
        {isPeriodLocked && (
          <div className="mt-4 p-4 bg-gray-50 border border-gray-200 rounded-lg flex items-start gap-3">
            <Lock className="h-5 w-5 text-gray-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="font-medium text-gray-800">Period locked</p>
              <p className="text-sm text-gray-600 mt-1">
                These figures have been reconciled and are final. Recalculating would rewrite
                every payslip in this batch using today&apos;s salary figures, so calculation is
                disabled.
                {batch.periodLockedByName ? ` Locked by ${batch.periodLockedByName}.` : ''}
                {batch.periodLockReason ? ` ${batch.periodLockReason}` : ''}
              </p>
            </div>
          </div>
        )}

        {/* Disbursement fan-out notice */}
        {alreadyQueued && (
          <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg flex items-start gap-3">
            <Send className="h-5 w-5 text-blue-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="font-medium text-blue-800">
                Sent to finance — {batch.expenditureQueueIds?.length ?? 0} payment(s) queued
              </p>
              <p className="text-sm text-blue-700 mt-1">
                Each employee&apos;s net pay is now an item in the finance disbursement queue, to be
                authorized and paid via the payout provider. This batch finalises as paid once every
                payment settles — use <span className="font-medium">Refresh disbursement status</span>{' '}
                to re-check.
                {batch.disbursementQueuedByName ? ` Queued by ${batch.disbursementQueuedByName}.` : ''}
              </p>
            </div>
          </div>
        )}

        {/* Stalled-calculation recovery notice */}
        {isStalled && (
          <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-amber-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="font-medium text-amber-800">This batch stalled while calculating</p>
              <p className="text-sm text-amber-700 mt-1">
                A previous calculation didn't finish — usually because the page was closed or lost
                connection mid-run. Click <span className="font-medium">Reset &amp; recalculate</span> to
                reset it and run the calculation again.
              </p>
            </div>
          </div>
        )}

        {/* Errors Alert */}
        {batch.errorCount > 0 && (
          <div className="mt-4 p-4 bg-[var(--rag-red-soft)] border border-[var(--rag-red)] rounded-lg flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-[var(--rag-red)] flex-shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="font-medium text-[var(--rag-red)]">
                {batch.errorCount} employee(s) could not be processed
              </p>
              <p className="text-sm text-[var(--rag-red)] mt-1">
                Please review and fix the errors before submitting.
              </p>
              {batch.errors && batch.errors.length > 0 && (
                <ul className="mt-3 space-y-1 max-h-60 overflow-y-auto text-xs text-[var(--rag-red)] font-mono">
                  {batch.errors.map((e, i) => (
                    <li key={`${e.employeeId}-${i}`} className="border-l-2 border-[var(--rag-red)] pl-2">
                      <span className="font-sans font-medium">{e.employeeName || <PersonName id={e.employeeId} />}</span>
                      {' — '}{e.error}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Summary Cards */}
      <KPIGrid cols={4}>
        <KPICard label="Employees" value={batch.employeeCount} />
        <KPICard label="Total Gross" value={formatCurrency(batch.totalGross)} />
        <KPICard label="Total Deductions" value={formatCurrency(batch.totalDeductions)} />
        <KPICard label="Total Net Pay" value={formatCurrency(batch.totalNetPay)} />
      </KPIGrid>

      {/* Tabs */}
      <div className="bg-card rounded-lg border border-[var(--border-subtle)]">
        <div className="border-b border-[var(--border-subtle)]">
          <nav className="flex -mb-px">
            {['Summary', 'Employees', 'Approval History'].map((tab, index) => (
              <button
                key={tab}
                onClick={() => setActiveTab(index)}
                className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === index
                    ? 'border-[var(--rag-blue)] text-[var(--rag-blue)]'
                    : 'border-transparent text-muted-foreground hover:text-muted-foreground hover:border-[var(--border-default)]'
                }`}
              >
                {tab}
              </button>
            ))}
          </nav>
        </div>

        <div className="p-6">
          {/* Summary Tab */}
          <TabPanel value={activeTab} index={0}>
            <div className="grid md:grid-cols-2 gap-6">
              {/* Statutory Deductions */}
              <div>
                <h3 className="font-semibold text-foreground mb-4">Statutory Deductions</h3>
                <div className="space-y-3">
                  <div className="flex justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-muted-foreground">PAYE</span>
                    <span className="font-medium">{formatCurrency(batch.totalPAYE)}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-muted-foreground">NSSF (Employee)</span>
                    <span className="font-medium">{formatCurrency(batch.totalNSSFEmployee)}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-muted-foreground">NSSF (Employer)</span>
                    <span className="font-medium">{formatCurrency(batch.totalNSSFEmployer)}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-muted-foreground">LST</span>
                    <span className="font-medium">{formatCurrency(batch.totalLST)}</span>
                  </div>
                </div>
              </div>

              {/* Payment Status */}
              <div>
                <div 
                  className="flex items-center justify-between cursor-pointer"
                  onClick={() => setShowPaymentDetails(!showPaymentDetails)}
                >
                  <h3 className="font-semibold text-foreground">Payment Status</h3>
                  {showPaymentDetails ? (
                    <ChevronUp className="h-5 w-5 text-[var(--fg-tertiary)]" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-[var(--fg-tertiary)]" />
                  )}
                </div>
                
                {showPaymentDetails && (
                  <div className="mt-4 space-y-3">
                    {batch.paymentBatches.length === 0 ? (
                      <p className="text-muted-foreground text-sm">No payment batches created yet.</p>
                    ) : (
                      batch.paymentBatches.map((pb) => (
                        <div 
                          key={pb.id} 
                          className="p-3 bg-[var(--bg-sunken)] rounded-lg border border-[var(--border-subtle)]"
                        >
                          <div className="flex justify-between items-start">
                            <div>
                              <p className="font-medium text-foreground">
                                {pb.paymentMethod.replace('_', ' ').toUpperCase()}
                                {pb.bankName && ` - ${pb.bankName}`}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                {pb.employeeCount} employees
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="font-medium text-foreground">
                                {formatCurrency(pb.totalAmount)}
                              </p>
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                                pb.status === 'completed' 
                                  ? 'bg-[var(--rag-green-soft)] text-[var(--rag-green)]'
                                  : pb.status === 'failed'
                                  ? 'bg-[var(--rag-red-soft)] text-[var(--rag-red)]'
                                  : 'bg-[var(--bg-sunken)] text-foreground'
                              }`}>
                                {pb.status}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </TabPanel>

          {/* Employees Tab */}
          <TabPanel value={activeTab} index={1}>
            <p className="text-muted-foreground">
              Employee list will be loaded here with payroll details for each employee.
            </p>
          </TabPanel>

          {/* Approval History Tab */}
          <TabPanel value={activeTab} index={2}>
            {batch.approvalRecords.length === 0 ? (
              <div className="text-center py-8">
                <Clock className="h-12 w-12 text-[var(--fg-tertiary)] mx-auto mb-3" />
                <p className="text-muted-foreground">No approval history yet</p>
                <p className="text-sm text-[var(--fg-tertiary)] mt-1">
                  Approval records will appear here once the batch is submitted for review.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {batch.approvalRecords.map((record) => (
                  <div 
                    key={record.id}
                    className="flex items-start gap-4 p-4 bg-[var(--bg-sunken)] rounded-lg"
                  >
                    <div className={`p-2 rounded-full ${
                      record.action === 'approved' 
                        ? 'bg-[var(--rag-green-soft)]' 
                        : record.action === 'rejected'
                        ? 'bg-[var(--rag-red-soft)]'
                        : 'bg-[var(--rag-amber-soft)]'
                    }`}>
                      {record.action === 'approved' ? (
                        <CheckCircle className="h-5 w-5 text-[var(--rag-green)]" />
                      ) : record.action === 'rejected' ? (
                        <XCircle className="h-5 w-5 text-[var(--rag-red)]" />
                      ) : (
                        <RotateCcw className="h-5 w-5 text-[var(--rag-amber)]" />
                      )}
                    </div>
                    <div className="flex-1">
                      <p className="font-medium text-foreground">
                        {record.level.toUpperCase()} {record.action}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {record.approverName} ({record.approverRole})
                      </p>
                      <p className="text-sm text-[var(--fg-tertiary)]">
                        {new Date(record.timestamp).toLocaleString()}
                      </p>
                      {record.comments && (
                        <p className="mt-2 text-sm text-muted-foreground italic">
                          "{record.comments}"
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabPanel>
        </div>
      </div>

      {/* Approval Dialog */}
      <ApprovalDialog
        isOpen={approvalDialogOpen}
        action={approvalAction}
        onClose={() => setApprovalDialogOpen(false)}
        onConfirm={handleApprovalConfirm}
      />

      {/* Regenerate confirmation */}
      {confirmRegenOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-card rounded-lg shadow-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-full bg-[var(--rag-amber-soft)] flex-shrink-0">
                <RotateCcw className="h-5 w-5 text-[var(--rag-amber)]" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">Regenerate this payroll?</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Recalculation will pull the <em>latest</em> data from these sources.
                  If anything's missing, fix it first, then come back and confirm.
                </p>
              </div>
            </div>

            <div className="border border-[var(--border-subtle)] rounded-md divide-y divide-[var(--border-subtle)] text-sm">
              <a
                href={`/hr/payroll?period=${batch.year}-${String(batch.month).padStart(2, '0')}&tab=attendance`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between px-3 py-2 hover:bg-[var(--bg-sunken)]"
              >
                <div>
                  <div className="font-medium text-foreground">Attendance</div>
                  <div className="text-xs text-muted-foreground">Absences and unpaid leave reduce gross pay this period.</div>
                </div>
                <span className="text-xs text-[var(--rag-blue)] font-medium">Edit →</span>
              </a>
              <a
                href="/hr/payroll?tab=advances"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between px-3 py-2 hover:bg-[var(--bg-sunken)]"
              >
                <div>
                  <div className="font-medium text-foreground">Salary advances</div>
                  <div className="text-xs text-muted-foreground">Active advances auto-deduct their monthly installment.</div>
                </div>
                <span className="text-xs text-[var(--rag-blue)] font-medium">Manage →</span>
              </a>
              <a
                href="/hr/employees"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between px-3 py-2 hover:bg-[var(--bg-sunken)]"
              >
                <div>
                  <div className="font-medium text-foreground">Allowances &amp; salary</div>
                  <div className="text-xs text-muted-foreground">Open an employee → Compensation to add/update allowances.</div>
                </div>
                <span className="text-xs text-[var(--rag-blue)] font-medium">Open →</span>
              </a>
              <a
                href={`/hr/payroll?period=${batch.year}-${String(batch.month).padStart(2, '0')}&tab=overtime`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between px-3 py-2 hover:bg-[var(--bg-sunken)]"
              >
                <div>
                  <div className="font-medium text-foreground">Overtime</div>
                  <div className="text-xs text-muted-foreground">Only approved overtime entries are picked up.</div>
                </div>
                <span className="text-xs text-[var(--rag-blue)] font-medium">Review →</span>
              </a>
            </div>

            <div className="text-xs text-muted-foreground space-y-1">
              <p>
                Status will reset to <span className="font-medium">Calculated</span>
                {batch.status !== 'calculated' && (
                  <> (currently <span className="font-medium">{batch.status.replace(/_/g, ' ')}</span> — any approvals so far must be re-issued)</>
                )}.
              </p>
              <p>
                Payslips update in place — no duplicates. Prior approval records stay as audit trail.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmRegenOpen(false)}
                className="px-4 py-2 text-sm border border-[var(--border-default)] rounded-md hover:bg-[var(--bg-sunken)]"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setConfirmRegenOpen(false);
                  onRecalculate();
                }}
                className="px-4 py-2 text-sm bg-[var(--rag-amber)] text-white rounded-md hover:bg-[var(--rag-amber)]"
              >
                Yes, regenerate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reverse confirmation */}
      {confirmReverseOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-card rounded-lg shadow-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-full bg-[var(--rag-red-soft)] flex-shrink-0">
                <RotateCcw className="h-5 w-5 text-[var(--rag-red)]" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">Reverse this paid batch?</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  This unwinds the batch and restores every loan, advance and installment-deduction
                  balance it touched. After reversal you can regenerate the batch to produce
                  corrected payslips.
                </p>
              </div>
            </div>

            <div className="rounded-md bg-[var(--rag-amber-soft)] border border-[var(--rag-amber)] p-3 text-xs text-[var(--rag-amber)]">
              <p className="font-medium mb-1">Statutory remittances are NOT reversed.</p>
              <p>
                PAYE / NSSF / LST already filed with URA and NSSF must be corrected through their
                amendment channels. This action only restores the internal balances and payslip
                state — not external filings.
              </p>
            </div>

            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Reason (required, kept in status history)
              </label>
              <textarea
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                className="mt-1 block w-full text-sm border border-[var(--border-default)] rounded-md p-2 focus:outline-none focus:ring-1 focus:ring-[var(--rag-red)] focus:border-[var(--rag-red)]"
                rows={3}
                placeholder="e.g. Overtime entries for John D. were missing; need a corrected batch."
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmReverseOpen(false)}
                className="px-4 py-2 text-sm border border-[var(--border-default)] rounded-md hover:bg-[var(--bg-sunken)]"
              >
                Cancel
              </button>
              <button
                disabled={!reverseReason.trim() || !onReverse}
                onClick={() => {
                  const reason = reverseReason.trim();
                  if (!reason || !onReverse) return;
                  setConfirmReverseOpen(false);
                  onReverse(reason);
                }}
                className="px-4 py-2 text-sm bg-[var(--rag-red)] text-white rounded-md hover:bg-[var(--rag-red)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Yes, reverse
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lock-period confirmation */}
      {lockDialogOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-full bg-gray-100 flex-shrink-0">
                <Lock className="h-5 w-5 text-gray-700" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">
                  Lock {periodLabel} for {batch.subsidiaryName}?
                </h3>
                <p className="text-sm text-gray-600 mt-1">
                  Lock a period once its figures match what was actually paid. Calculate and
                  Regenerate are then disabled for this batch.
                </p>
              </div>
            </div>

            <div className="rounded-md bg-gray-50 border border-gray-200 p-3 text-xs text-gray-700 space-y-2">
              <p>
                Recalculation is not a replay — it re-reads salary as it stands today and
                overwrites each payslip in place. For a reconciled period that silently restates
                history and moves any accounting entries derived from it.
              </p>
              <p className="font-medium">
                Do not lock a period you are still backfilling or adjusting. You can unlock later,
                but it is recorded.
              </p>
            </div>

            <div>
              <label className="text-xs font-medium text-gray-700">
                Note (optional, shown on the batch)
              </label>
              <textarea
                value={lockReason}
                onChange={(e) => setLockReason(e.target.value)}
                className="mt-1 block w-full text-sm border border-gray-300 rounded-md p-2 focus:outline-none focus:ring-1 focus:ring-gray-500 focus:border-gray-500"
                rows={2}
                placeholder="e.g. Reconciled against June bank statements."
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setLockDialogOpen(false)}
                className="px-4 py-2 text-sm border border-gray-300 rounded-md hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                disabled={!onLockPeriod}
                onClick={() => {
                  if (!onLockPeriod) return;
                  setLockDialogOpen(false);
                  onLockPeriod(lockReason.trim() || undefined);
                }}
                className="px-4 py-2 text-sm bg-gray-800 text-white rounded-md hover:bg-gray-900 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Lock period
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unlock-period confirmation */}
      {unlockDialogOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-full bg-amber-100 flex-shrink-0">
                <Unlock className="h-5 w-5 text-amber-700" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">
                  Unlock {periodLabel} for {batch.subsidiaryName}?
                </h3>
                <p className="text-sm text-gray-600 mt-1">
                  This re-enables recalculation for a period whose figures were signed off as
                  final. Anyone regenerating afterwards will restate its payslips at today&apos;s
                  salary figures.
                </p>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-gray-700">
                Reason (required, kept in status history)
              </label>
              <textarea
                value={unlockReason}
                onChange={(e) => setUnlockReason(e.target.value)}
                className="mt-1 block w-full text-sm border border-gray-300 rounded-md p-2 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                rows={3}
                placeholder="e.g. Overtime for two staff was omitted; period must be restated."
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setUnlockDialogOpen(false)}
                className="px-4 py-2 text-sm border border-gray-300 rounded-md hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                disabled={!unlockReason.trim() || !onUnlockPeriod}
                onClick={() => {
                  const reason = unlockReason.trim();
                  if (!reason || !onUnlockPeriod) return;
                  setUnlockDialogOpen(false);
                  onUnlockPeriod(reason);
                }}
                className="px-4 py-2 text-sm bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Unlock period
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PayrollBatchDetail;
