/**
 * Payroll Calculator Service
 * ZeusOS HR Central - Payroll Module
 * 
 * Comprehensive payroll calculation engine with Uganda-specific
 * tax computations, proration, overtime, and deduction handling.
 */

import { 
  collection, 
  doc, 
  getDoc, 
  getDocs,
  query, 
  where, 
  orderBy,
  Timestamp,
  limit as firestoreLimit
} from 'firebase/firestore';
import { db } from '../../../../shared/services/firebase/firestore';
import { payOf } from '../../services/employeePay';
import { getEmployeePayRecord } from '../../services/employeePay.service';

import {
  EmployeePayroll,
  PayrollFinalSettlement,
  EarningsItem,
  DeductionItem,
  ProrationDetails,
  YearToDateTotals,
  CalculatePayrollInput,
  LoanRecovery,
  OvertimeRecord,
  PAYEBreakdown,
  NSSFBreakdown,
  LSTBreakdown,
  EmployeePayrollSummary,
  PayrollSummary
} from '../types/payroll.types';

import {
  calculatePAYE,
  calculateNSSF,
  calculateLST,
  calculateTaxableIncome,
  calculateNSSFApplicableIncome,
  calculateOvertime,
  calculateProrationFactor,
  getAllowanceTaxTreatment,
  roundCurrency,
  getTaxYear,
  getFiscalYearDates,
  getDaysInMonth,
  getPeriodString
} from '../utils/tax-calculator';

import {
  AllowanceType
} from '../constants/uganda-tax-constants';

import { Employee } from '../../types/employee.types';
import { Contract } from '../../types/contract.types';
import { getMonthlyWorkingHours } from '../../utils/work-schedule.utils';

import { advanceService, otherDeductionsService } from './payroll-records.service';
import { getActiveTaxConfig, toRuntimeBands } from './tax-config.service';
import { setDoc, updateDoc } from '@/shared/services/firebase/firestore-writes';
import { withTimeout } from '@/shared/utils/withTimeout';
import { toDateOrNull } from '../utils/firestoreDate';
import { computeMonthEmploymentDays } from '../utils/monthProration';
import { oneTimeDeductionPeriod } from '../utils/oneTimeDeductionPeriod';
import { isPayableForPeriod, isTerminalWithoutRecordedExit } from '../constants/payable-statuses';
import {
  getEmploymentPeriodForMonth,
  wasEmployedDuringMonth,
} from '../../utils/employmentPeriods';
import {
  computeLeaveEncashment,
  computeExitRecoveries,
  summariseFinalSettlement,
  type RecoverableBalance,
} from '../utils/finalSettlement';
import { getScheduledWorkingDaysInMonth } from '../../utils/work-schedule.utils';
import { getPayrollHistory } from './payroll-queries';
import { getRevisionsForPeriod, markRevisionApplied } from './salary-revision.service';

// ============================================================================
// Collection Constants
// ============================================================================

const PAYROLL_COLLECTION = 'payroll';
// const PAYROLL_PERIODS_COLLECTION = 'payroll_periods';
const EMPLOYEE_COLLECTION = 'employees';
const CONTRACT_COLLECTION = 'contracts';
const LOAN_COLLECTION = 'loan_recoveries';
// Match the collection name used by the OvertimeTab / overtimeService —
// previously this read 'overtime_records' (the original schema) and so
// silently ignored every entry submitted through the UI.
const OVERTIME_COLLECTION = 'overtime';
const YTD_COLLECTION = 'payroll_ytd';
const ATTENDANCE_COLLECTION = 'attendance';
const SALARY_ADVANCES_COLLECTION = 'salaryAdvances';
const OTHER_DEDUCTIONS_COLLECTION = 'employeeDeductions';

// ============================================================================
// Helper Functions
// ============================================================================

function generateId(): string {
  return doc(collection(db, '_')).id;
}

// ============================================================================
// Main Payroll Calculation
// ============================================================================

/**
 * Calculate payroll for a single employee
 */
export async function calculateEmployeePayroll(
  input: CalculatePayrollInput,
  performedBy: string
): Promise<EmployeePayroll> {
  const { employeeId, year, month, overrides, recalculate } = input;

  // Check for existing payroll
  const existingPayroll = await getEmployeePayrollForPeriod(employeeId, year, month);
  if (existingPayroll && !recalculate) {
    throw new Error(`Payroll already calculated for ${year}-${month}. Use recalculate option to override.`);
  }

  // Fetch employee data
  const employee = await getEmployee(employeeId);
  if (!employee) {
    throw new Error(`Employee not found: ${employeeId}`);
  }

  // Is this employee payable FOR THIS PERIOD?
  //
  // Two ways to qualify:
  //   1. Their current status is payable — active, on_leave (paid leave
  //      categories like maternity / study), or probation (probationers
  //      draw a full salary; probation is a trial, not a no-pay state).
  //   2. They were employed during the period, whatever their status is
  //      now. A leaver's final part-month, and every past month of
  //      someone since terminated, stay payable — that is what makes a
  //      historic batch reproducible.
  //
  // Reading only today's status was the old behaviour, and it deleted
  // people from their own history: termination flips the status the
  // moment it is recorded, so the final month could never be run and
  // regenerating an old batch silently dropped the leaver's payslip.
  if (!isPayableForPeriod(employee, year, month)) {
    const label = `${year}-${String(month).padStart(2, '0')}`;
    if (isTerminalWithoutRecordedExit(employee)) {
      // The batch resolver never enumerates these, so this is only
      // reachable by a direct per-employee call. Say what to fix.
      throw new Error(
        `Employee is ${employee.employmentStatus} but has no recorded exit date; record the last working day before running payroll`,
      );
    }
    throw new Error(
      wasEmployedDuringMonth(employee, year, month)
        ? `Cannot calculate payroll for employee with status: ${employee.employmentStatus}`
        : `Employee was not employed during ${label} (status: ${employee.employmentStatus})`,
    );
  }

  // Fetch active contract
  const contract = await getActiveContract(employeeId);
  if (!contract) {
    throw new Error(`No active contract found for employee: ${employeeId}`);
  }

  // NOTE: the stored YTD doc is deliberately NOT read here any more. It was
  // the running total this function then added to, which is precisely what
  // made recalculation inflate the year. YTD is now derived from the saved
  // payslips (recomputeYearToDate, below) and the doc is a write-only cache.

  // Calculate proration. If the caller didn't pass an explicit
  // unpaidLeaveDays override, derive it from the attendance collection
  // for this period — so editing the matrix actually moves the gross.
  const unpaidLeaveDays = overrides?.unpaidLeaveDays
    ?? await getUnpaidAttendanceDaysForPeriod(employeeId, year, month);
  const proration = calculateProration(employee, year, month, unpaidLeaveDays);

  // Build earnings
  const earnings = await buildEarnings(
    employee,
    contract,
    proration,
    overrides,
    year,
    month
  );

  // Settle any outstanding salary arrears on this payslip.
  //
  // A raise effective earlier than it was awarded does NOT rewrite the
  // periods in between — those were paid at the old rate and PAYE was
  // remitted on that figure. The shortfall is paid forward here instead,
  // one line per period covered, taxable on receipt in this month.
  //
  // Amounts come from the revision record, frozen when it was created, so
  // the figure cannot drift if historical payslips are later touched.
  const applicableRevisions = await getRevisionsForPeriod(employeeId, year, month);
  for (const revision of applicableRevisions) {
    for (const arrear of revision.arrearsPeriods ?? []) {
      if (!(arrear.amount > 0)) continue;
      earnings.push({
        id: generateId(),
        type: 'arrears',
        category: 'basic',
        description: `Salary arrears — ${arrear.period}`,
        amount: arrear.amount,
        taxable: true,
        taxableAmount: arrear.amount,
        nssfApplicable: true,
        nssfApplicableAmount: arrear.amount,
        metadata: { period: arrear.period, reference: revision.id },
      });
    }
  }

  // Is this the employee's LAST payslip for this engagement?
  //
  // True when the stint covering this month ends inside it. Read from the
  // employment period rather than from `employmentStatus`, so it stays
  // correct for a leaver whose exit was recorded weeks later, and for a
  // rehired employee whose FIRST exit month must still settle as a final
  // payslip even though they are active again today.
  const settlementPeriod = getEmploymentPeriodForMonth(employee, year, month);
  const periodEndsThisMonth =
    !!settlementPeriod?.end &&
    settlementPeriod.end >= new Date(year, month - 1, 1) &&
    settlementPeriod.end <= new Date(year, month, 0, 23, 59, 59, 999);

  // Days the employee was scheduled to work this month — the divisor for
  // the leave day rate, taken from their own schedule so office (≈22) and
  // six-day (≈26, Saturday half-days) staff are valued on their own terms.
  const scheduledWorkingDays = getScheduledWorkingDaysInMonth(
    employee.workSchedule,
    year,
    month,
  );

  const settlementInput = settlementPeriod?.source?.finalSettlement;
  const leaveEncashment = periodEndsThisMonth
    ? computeLeaveEncashment({
        days: settlementInput?.leaveDaysToEncash,
        basicSalary: overrides?.basicSalary ?? contract.compensation.baseSalary,
        scheduledWorkingDays,
        source: 'manual',
      })
    : null;

  if (leaveEncashment && leaveEncashment.amount > 0) {
    earnings.push({
      id: generateId(),
      type: 'leave_encashment',
      category: 'basic',
      description: `Leave encashment — ${leaveEncashment.basis}`,
      amount: roundCurrency(leaveEncashment.amount),
      // Encashed leave is employment income: PAYE applies, and it sits in
      // the NSSF base like ordinary pay. Changing that treatment is a
      // one-line change HERE and nowhere else.
      taxable: true,
      taxableAmount: roundCurrency(leaveEncashment.amount),
      nssfApplicable: true,
      nssfApplicableAmount: roundCurrency(leaveEncashment.amount),
      metadata: { rate: leaveEncashment.dailyRate },
    });
  }

  // Calculate totals
  const totalEarnings = earnings.reduce((sum, e) => sum + e.amount, 0);
  const grossPay = roundCurrency(totalEarnings);
  const taxableIncome = calculateTaxableIncome(earnings);
  const nssfApplicableIncome = calculateNSSFApplicableIncome(earnings);

  // Active PAYE / LST schedule — the Finance-edited tables if present,
  // otherwise the statutory constants (cached, so this is cheap per employee).
  const { payeBands, lstBands, lstInstallmentsPerYear } = toRuntimeBands(await getActiveTaxConfig());

  // Calculate statutory deductions
  const payeBreakdown = calculatePAYE(taxableIncome, payeBands);
  const nssfBreakdown = calculateNSSF(nssfApplicableIncome, {
    employeeAge: calculateAge(employee.dateOfBirth),
    employmentCategory: employee.employmentType
  });
  // LST bands off the employee's STABLE recurring gross (basic + recurring
  // allowances) so a one-off overtime/bonus/commission month doesn't bump
  // the band. The amount is then a flat annualLST / 12 each payslip.
  // `leave_encashment` joins the one-off exclusions: a lump of encashed
  // leave is not recurring gross, and letting it set the LST band would
  // overcharge a leaver on their last payslip.
  const lstRecurringGross = earnings
    .filter(e => e.type !== 'overtime' && e.type !== 'bonus' && e.type !== 'commission'
      && e.type !== 'leave_encashment')
    .reduce((sum, e) => sum + e.amount, 0);
  const lstBreakdown = calculateLST(lstRecurringGross, { bands: lstBands, installmentsPerYear: lstInstallmentsPerYear });

  // Build deductions
  const recoverBalancesInFull =
    periodEndsThisMonth && (settlementInput?.recoverBalancesInFull ?? true);

  const deductions = await buildDeductions(
    employeeId,
    payeBreakdown,
    nssfBreakdown,
    lstBreakdown,
    contract,
    overrides,
    year,
    month,
    recoverBalancesInFull
  );

  // Cap accelerated recoveries at what the final pay can actually bear.
  //
  // buildDeductions has already put the FULL outstanding balance on each
  // recovery line for a final payslip. Left alone that can exceed gross and
  // drive net pay negative — a payslip that says the employee owes money for
  // having been paid. So recoveries are settled against what remains after
  // statutory and voluntary deductions, in list order, and whatever does not
  // fit is recorded as residual debt rather than quietly written off.
  let finalSettlementRecord: PayrollFinalSettlement | undefined;

  if (periodEndsThisMonth) {
    const nonRecovery = deductions.filter(d => d.category !== 'recovery');
    const recoveryLines = deductions.filter(d => d.category === 'recovery');
    const availableForRecovery =
      grossPay - nonRecovery.reduce((sum, d) => sum + d.amount, 0);

    const balances: RecoverableBalance[] = recoveryLines.map(d => ({
      id: d.reference || d.id,
      type: (d.type === 'advance' || d.type === 'loan' ? d.type : 'other'),
      description: d.description,
      balanceRemaining: recoverBalancesInFull
        ? Number(d.metadata?.balanceRemaining ?? d.amount) || d.amount
        : d.amount,
      instalment: d.amount,
    }));

    const recoveries = computeExitRecoveries(balances, availableForRecovery);

    // Rewrite each recovery line to what was actually taken, and drop the
    // ones that got nothing — a zero-amount deduction on a payslip reads
    // as "settled".
    recoveryLines.forEach((line, i) => {
      const settled = recoveries.lines[i];
      line.amount = roundCurrency(settled.recovered);
      line.metadata = {
        ...line.metadata,
        balanceRemaining: settled.residual,
      };
    });
    for (let i = deductions.length - 1; i >= 0; i--) {
      if (deductions[i].category === 'recovery' && deductions[i].amount <= 0) {
        deductions.splice(i, 1);
      }
    }

    const summary = summariseFinalSettlement(leaveEncashment!, recoveries);
    finalSettlementRecord = {
      lastWorkingDate: settlementPeriod?.end?.toISOString().slice(0, 10),
      leaveEncashment: {
        days: summary.leaveEncashment.days,
        dailyRate: summary.leaveEncashment.dailyRate,
        amount: summary.leaveEncashment.amount,
        scheduledWorkingDays: summary.leaveEncashment.scheduledWorkingDays,
        source: summary.leaveEncashment.source,
        basis: summary.leaveEncashment.basis,
      },
      recoveries: {
        lines: recoveries.lines.map(l => ({
          id: l.id,
          type: l.type,
          description: l.description,
          balanceRemaining: l.balanceRemaining,
          instalment: l.instalment,
          recovered: l.recovered,
          residual: l.residual,
        })),
        totalOutstanding: recoveries.totalOutstanding,
        totalRecovered: recoveries.totalRecovered,
        totalResidual: recoveries.totalResidual,
        capped: recoveries.capped,
      },
      warnings: summary.warnings,
    };
  }

  // Calculate deduction totals
  const totalStatutoryDeductions = deductions
    .filter(d => d.category === 'statutory')
    .reduce((sum, d) => sum + d.amount, 0);
  const totalVoluntaryDeductions = deductions
    .filter(d => d.category !== 'statutory')
    .reduce((sum, d) => sum + d.amount, 0);
  const totalDeductions = roundCurrency(totalStatutoryDeductions + totalVoluntaryDeductions);

  // Calculate net pay
  const netPay = roundCurrency(grossPay - totalDeductions);

  // Get payment details from employee
  const paymentDetails = getPaymentDetails(employee);

  // Build payroll record
  const payrollId = existingPayroll?.id || generateId();
  const periodStart = new Date(year, month - 1, 1);
  const periodEnd = new Date(year, month, 0);
  const basicSalaryAmount = overrides?.basicSalary ?? contract.compensation.baseSalary;

  // Snapshot the employee's subsidiary allocation at calc time so
  // batch-scoped cost shares don't silently change if the employee's
  // split is edited later. Stored alongside hostSubsidiaryId
  // (= employee.subsidiaryId) for Model A intercompany recharge.
  const allocationSnapshot = Array.isArray(employee.subsidiaryAllocations) && employee.subsidiaryAllocations.length > 0
    ? employee.subsidiaryAllocations.map(a => ({
        subsidiaryId: a.subsidiaryId,
        allocationPercent: Math.max(0, Math.min(100, Number(a.allocationPercent) || 0)),
      }))
    : undefined;

  // Recomputed from stored payslips rather than accumulated, so a
  // recalculation cannot inflate the year. Must be awaited before the record
  // is assembled.
  const ytdTotals = await recomputeYearToDate(employeeId, year, month, {
    grossEarnings: grossPay,
    basicSalary: basicSalaryAmount * proration.prorationFactor,
    allowances: earnings.filter(e => e.type === 'allowance').reduce((s, e) => s + e.amount, 0),
    overtime: earnings.filter(e => e.type === 'overtime').reduce((s, e) => s + e.amount, 0),
    bonuses: earnings.filter(e => e.type === 'bonus').reduce((s, e) => s + e.amount, 0),
    commissions: earnings.filter(e => e.type === 'commission').reduce((s, e) => s + e.amount, 0),
    otherEarnings: earnings
      .filter(e => e.type === 'arrears' || e.type === 'other')
      .reduce((s, e) => s + e.amount, 0),
    taxableEarnings: taxableIncome,
    nssfApplicableEarnings: nssfApplicableIncome,
    paye: payeBreakdown.netPAYE,
    nssfEmployee: nssfBreakdown.employeeContribution,
    nssfEmployer: nssfBreakdown.employerContribution,
    lst: lstBreakdown.monthlyLST,
    voluntaryDeductions: totalVoluntaryDeductions,
    loanRecoveries: deductions
      .filter(d => RECOVERY_DEDUCTION_TYPES.includes(d.type))
      .reduce((s, d) => s + (d.amount || 0), 0),
    netPay,
  });

  const payroll: EmployeePayroll = {
    id: payrollId,
    payrollPeriodId: '', // Will be set when added to batch
    subsidiaryId: employee.subsidiaryId,
    subsidiaryAllocations: allocationSnapshot,
    employeeId: employee.id,
    employeeNumber: employee.employeeNumber,
    employeeName: `${employee.firstName} ${employee.lastName}`,
    departmentId: employee.position.departmentId,
    departmentName: '', // Will be resolved from department lookup
    position: employee.position.title,
    contractId: contract.id,

    year,
    month,
    periodStart,
    periodEnd,
    paymentDate: new Date(year, month - 1, 28), // Default to 28th
    paymentFrequency: (contract.compensation.paymentFrequency as EmployeePayroll['paymentFrequency']) || 'monthly',

    paymentMethod: paymentDetails.method,
    bankDetails: paymentDetails.bankDetails,
    mobileMoneyDetails: paymentDetails.mobileMoneyDetails,

    proration,
    basicSalary: roundCurrency(basicSalaryAmount * proration.prorationFactor),
    earnings,
    totalEarnings: roundCurrency(totalEarnings),
    grossPay,

    taxableIncome,
    payeBreakdown,
    nssfBreakdown,
    lstBreakdown,

    deductions,
    totalStatutoryDeductions: roundCurrency(totalStatutoryDeductions),
    totalVoluntaryDeductions: roundCurrency(totalVoluntaryDeductions),
    totalDeductions,

    netPay,

    ytd: ytdTotals,

    // Only present on a last payslip. Carries the leave settled, the
    // balances accelerated, and — the part that matters — anything that
    // could NOT be settled.
    ...(finalSettlementRecord ? { finalSettlement: finalSettlementRecord } : {}),

    status: 'calculated',

    calculatedBy: performedBy,
    calculatedAt: new Date(),
    createdAt: existingPayroll?.createdAt || new Date(),
    updatedAt: new Date(),
    version: existingPayroll ? existingPayroll.version + 1 : 1
  };

  // Save payroll record
  await savePayroll(payroll);

  // Mark arrears settled — only AFTER the payslip carrying them is stored,
  // so a failure mid-calculation cannot leave a revision marked paid by a
  // payslip that does not exist. markRevisionApplied is idempotent on
  // (revision, period), so recalculating this period is a no-op rather than
  // a double-settlement.
  for (const revision of applicableRevisions) {
    await markRevisionApplied(revision.id, getPeriodString(year, month), payroll.id);
  }

  // Update YTD totals
  await saveYearToDateTotals(payroll.ytd, employeeId, year, month);

  return payroll;
}

// ============================================================================
// Earnings Building
// ============================================================================

/**
 * Build earnings array from contract and overrides
 */
async function buildEarnings(
  employee: Employee,
  contract: Contract,
  proration: ProrationDetails,
  overrides: CalculatePayrollInput['overrides'],
  year: number,
  month: number
): Promise<EarningsItem[]> {
  const earnings: EarningsItem[] = [];
  const compensation = contract.compensation;

  // Basic salary (prorated)
  const basicAmount = overrides?.basicSalary ?? compensation.baseSalary;
  const proratedBasic = roundCurrency(basicAmount * proration.prorationFactor);
  
  earnings.push({
    id: generateId(),
    type: 'basic_salary',
    category: 'basic',
    description: 'Basic Salary',
    amount: proratedBasic,
    taxable: true,
    taxableAmount: proratedBasic,
    nssfApplicable: true,
    nssfApplicableAmount: proratedBasic
  });

  // Contract allowances (prorated)
  if (compensation.allowances && Array.isArray(compensation.allowances)) {
    for (const allowance of compensation.allowances) {
      const treatment = getAllowanceTaxTreatment(allowance.type as AllowanceType);
      const proratedAmount = roundCurrency(allowance.amount * proration.prorationFactor);
      const isTaxable = allowance.taxable ?? treatment.taxable;
      
      earnings.push({
        id: generateId(),
        type: 'allowance',
        category: allowance.type as AllowanceType,
        description: formatAllowanceName(allowance.type),
        amount: proratedAmount,
        taxable: isTaxable,
        taxableAmount: isTaxable ? roundCurrency(proratedAmount * treatment.taxRate) : 0,
        nssfApplicable: treatment.nssfApplicable,
        nssfApplicableAmount: treatment.nssfApplicable ? proratedAmount : 0
      });
    }
  }

  // Overtime records — trust the stored amount (computed by the
  // overtimeService at create time using the employee's actual hourly
  // rate and the configured multiplier). Falling back to a recompute
  // from baseSalary leads to a UI/payslip mismatch when the salary
  // changes between approval and payroll run.
  const overtimeRecords = await getApprovedOvertimeForPeriod(employee.id, year, month);
  for (const overtime of overtimeRecords) {
    const storedAmount = Number((overtime as { amount?: number }).amount) || 0;
    const fallback = calculateOvertime(
      compensation.baseSalary,
      overtime.hours,
      overtime.type,
      getMonthlyWorkingHours(employee.workSchedule),
    );
    const amount = storedAmount > 0 ? storedAmount : fallback.amount;

    earnings.push({
      id: generateId(),
      type: 'overtime',
      category: 'overtime',
      description: `${formatOvertimeType(overtime.type)} Overtime - ${overtime.hours} hours`,
      amount,
      taxable: true,
      taxableAmount: amount,
      nssfApplicable: true,
      nssfApplicableAmount: amount,
      metadata: {
        hours: overtime.hours,
        rate: (overtime as { multiplier?: number }).multiplier ?? fallback.multiplier,
      },
    });
  }

  // Additional earnings from overrides
  if (overrides?.additionalEarnings) {
    for (const additional of overrides.additionalEarnings) {
      const treatment = getAllowanceTaxTreatment(additional.type as AllowanceType);
      const isTaxable = additional.taxable ?? treatment.taxable;
      
      earnings.push({
        id: generateId(),
        type: 'other',
        category: additional.type as AllowanceType,
        description: additional.description,
        amount: roundCurrency(additional.amount),
        taxable: isTaxable,
        taxableAmount: isTaxable ? roundCurrency(additional.amount * treatment.taxRate) : 0,
        nssfApplicable: treatment.nssfApplicable,
        nssfApplicableAmount: treatment.nssfApplicable ? roundCurrency(additional.amount) : 0
      });
    }
  }

  return earnings;
}

// ============================================================================
// Deductions Building
// ============================================================================

/**
 * Build deductions array
 */
async function buildDeductions(
  employeeId: string,
  payeBreakdown: PAYEBreakdown,
  nssfBreakdown: NSSFBreakdown,
  lstBreakdown: LSTBreakdown,
  contract: Contract,
  overrides: CalculatePayrollInput['overrides'],
  year: number,
  month: number,
  /**
   * Final payslip: put the WHOLE outstanding balance on each recovery
   * line instead of one more instalment. There is no next payslip to take
   * the rest from. The caller caps these against available pay — see
   * computeExitRecoveries — so nothing here can drive net pay negative.
   */
  recoverBalancesInFull = false
): Promise<DeductionItem[]> {
  const deductions: DeductionItem[] = [];

  // PAYE
  if (payeBreakdown.netPAYE > 0) {
    deductions.push({
      id: generateId(),
      type: 'paye',
      category: 'statutory',
      description: `PAYE - ${(payeBreakdown.effectiveRate * 100).toFixed(2)}% effective rate`,
      amount: payeBreakdown.netPAYE,
      mandatory: true
    });
  }

  // NSSF Employee Contribution
  if (nssfBreakdown.employeeContribution > 0) {
    deductions.push({
      id: generateId(),
      type: 'nssf_employee',
      category: 'statutory',
      description: 'NSSF Employee Contribution (5%)',
      amount: nssfBreakdown.employeeContribution,
      mandatory: true
    });
  }

  // LST
  if (lstBreakdown.monthlyLST > 0) {
    deductions.push({
      id: generateId(),
      type: 'lst',
      category: 'statutory',
      description: `Local Service Tax - ${lstBreakdown.bandLabel}`,
      amount: lstBreakdown.monthlyLST,
      mandatory: true
    });
  }

  // Contract-based deductions
  if (contract.compensation.deductions && Array.isArray(contract.compensation.deductions)) {
    for (const deduction of contract.compensation.deductions) {
      // Skip statutory deductions already handled
      if (['nssf', 'paye', 'lst'].includes(deduction.type)) continue;
      
      deductions.push({
        id: generateId(),
        type: deduction.type as DeductionItem['type'],
        category: deduction.mandatory ? 'statutory' : 'voluntary',
        description: `${formatDeductionType(deduction.type)} Deduction`,
        amount: roundCurrency(deduction.amount || 0),
        mandatory: deduction.mandatory ?? false
      });
    }
  }

  // Loan recoveries. Clamp the installment to the remaining balance so
  // the final period doesn't over-deduct the employee.
  const loanRecoveries = await getActiveLoanRecoveries(employeeId);
  for (const loan of loanRecoveries) {
    const balance = Number(loan.balanceRemaining);
    const installment = Number(loan.monthlyDeduction) || 0;
    const thisMonth = recoverBalancesInFull && Number.isFinite(balance) && balance > 0
      ? balance
      : Number.isFinite(balance) && balance > 0
        ? Math.min(installment, balance)
        : installment;
    if (thisMonth <= 0) continue;
    deductions.push({
      id: generateId(),
      type: 'loan',
      category: 'recovery',
      description: `${formatLoanType(loan.loanType)} Recovery`,
      amount: roundCurrency(thisMonth),
      mandatory: true,
      reference: loan.id,
      metadata: {
        installmentNumber: loan.paidInstallments + 1,
        totalInstallments: loan.installments,
        balanceRemaining: loan.balanceRemaining,
        loanId: loan.id
      }
    });
  }

  // Salary advance recoveries — one line per active advance so we can
  // record recovery against the right advanceId when the payroll is
  // marked paid (see markPayrollPaid).
  const advances = await getActiveSalaryAdvancesForPeriod(employeeId, year, month, recoverBalancesInFull);
  for (const adv of advances) {
    deductions.push({
      id: generateId(),
      type: 'advance',
      category: 'recovery',
      description: 'Salary Advance Recovery',
      amount: roundCurrency(adv.amount),
      mandatory: true,
      reference: adv.id,
      metadata: {
        advanceId: adv.id,
        installmentNumber: adv.installmentNumber,
        totalInstallments: adv.totalInstallments,
        balanceRemaining: adv.balanceRemaining,
      },
    });
  }

  // Other deductions: food contributions, savings, disciplinary
  // recoveries (damaged/lost property), one-time fines, etc. Each
  // deduction record's schedule is evaluated against the period.
  // Carry scheduleKind + deductionId so markPayrollPaid knows which
  // ones to amortise.
  const otherItems = await getOtherDeductionsForPeriod(employeeId, year, month);
  for (const item of otherItems) {
    // Categorize: statutory-style payroll deductions (savings, union)
    // belong to 'voluntary'; recoveries (property damage, overpayment)
    // belong to 'recovery'. Defaults to voluntary.
    const recoveryTypes = new Set(['property_damage', 'lost_property', 'overpayment']);
    const category: DeductionItem['category'] = recoveryTypes.has(item.type)
      ? 'recovery'
      : 'voluntary';
    deductions.push({
      id: generateId(),
      type: 'other' as DeductionItem['type'],
      category,
      description: item.description,
      amount: roundCurrency(item.amount),
      mandatory: false,
      reference: item.reference,
      metadata: {
        deductionId: item.reference,
        scheduleKind: item.scheduleKind,
        balanceRemaining: item.balanceRemaining,
      },
    });
  }

  // Additional deductions from overrides
  if (overrides?.additionalDeductions) {
    for (const additional of overrides.additionalDeductions) {
      deductions.push({
        id: generateId(),
        type: additional.type as DeductionItem['type'],
        category: 'voluntary',
        description: additional.description,
        amount: roundCurrency(additional.amount),
        mandatory: false
      });
    }
  }

  return deductions;
}

// ============================================================================
// Proration Calculation
// ============================================================================

/**
 * Calculate proration for partial month
 */
function calculateProration(
  employee: Employee,
  year: number,
  month: number,
  unpaidLeaveDays?: number
): ProrationDetails {
  const daysInMonth = getDaysInMonth(year, month);

  // Proration reads the employment PERIOD covering this month, not the
  // employee's top-level dates. For anyone who has never left, that
  // period is synthesised from exactly those dates, so nothing changes.
  // For a reinstated employee it is the difference between prorating
  // their return month from the day they came back and paying them a
  // full month — and between keeping their exit month prorated and
  // silently restating it once the exit date has moved on.
  //
  // Both fields are commonly stored as a plain {seconds, nanoseconds} map
  // rather than a Timestamp. The previous coercion produced an Invalid Date
  // for that shape, and since every comparison against an Invalid Date is
  // false, BOTH branches below were skipped — a mid-month joiner was paid a
  // full month and a leaver's final part-month was never prorated, with
  // `isProrated: false` written to the payslip as though that were correct.
  //
  // EVERY stint touching the month counts, not just the latest one: an
  // employee terminated on the 14th and reinstated on the 17th worked 29
  // days, and reading only the return stint paid 15 (Shafiq Nsubuga,
  // August 2026).
  const days = computeMonthEmploymentDays(employee, year, month);

  let workedDays = days.workedDays;
  let reason: ProrationDetails['reason'] = 'none';
  let isProrated = false;
  const effectiveFrom = days.effectiveFrom;
  const effectiveTo = days.effectiveTo;
  let notes: string | undefined;

  if (workedDays < daysInMonth) {
    isProrated = true;
    if (days.stintCount > 1) {
      reason = 'partial_month';
      notes = `${days.stintCount} employment periods in the month`;
    } else if (effectiveFrom && effectiveTo) {
      reason = 'partial_month';
    } else if (effectiveFrom) {
      reason = 'joining';
    } else {
      reason = 'exit';
    }
  }

  // Deduct unpaid leave days
  if (unpaidLeaveDays && unpaidLeaveDays > 0) {
    workedDays = Math.max(0, workedDays - unpaidLeaveDays);
    reason = 'unpaid_leave';
    isProrated = true;
  }

  const prorationFactor = calculateProrationFactor(workedDays, daysInMonth);

  return {
    isProrated,
    reason,
    totalDays: daysInMonth,
    workedDays,
    prorationFactor,
    effectiveFrom,
    effectiveTo,
    unpaidDays: unpaidLeaveDays,
    ...(notes ? { notes } : {}),
  };
}

// ============================================================================
// Payment Details
// ============================================================================

/**
 * Get payment details from employee
 */
function getPaymentDetails(employee: Employee): {
  method: EmployeePayroll['paymentMethod'];
  bankDetails?: EmployeePayroll['bankDetails'];
  mobileMoneyDetails?: EmployeePayroll['mobileMoneyDetails'];
} {
  // Check preferred payment method and available accounts
  const primaryBank = employee.bankAccounts?.find(b => b.isPrimary) || employee.bankAccounts?.[0];
  const primaryMobile = employee.mobileMoneyAccounts?.find(m => m.isPrimary) || employee.mobileMoneyAccounts?.[0];

  // Check for bank details
  if (employee.preferredPaymentMethod === 'bank' && primaryBank?.accountNumber) {
    return {
      method: 'bank_transfer',
      bankDetails: {
        bankName: primaryBank.bankName || '',
        // Carry the routing codes through — a downstream bank disbursement
        // needs these, and the human-readable bankName alone won't route.
        bankCode: primaryBank.bankCode,
        branchName: primaryBank.branchName,
        branchCode: primaryBank.branchCode,
        accountNumber: primaryBank.accountNumber,
        accountName: primaryBank.accountName || `${employee.firstName} ${employee.lastName}`,
        swiftCode: primaryBank.swiftCode
      }
    };
  }

  // Check for mobile money
  if (employee.preferredPaymentMethod === 'mobile_money' && primaryMobile?.phoneNumber) {
    return {
      method: 'mobile_money',
      mobileMoneyDetails: {
        provider: primaryMobile.provider as 'mtn' | 'airtel',
        phoneNumber: primaryMobile.phoneNumber,
        registeredName: primaryMobile.accountName || `${employee.firstName} ${employee.lastName}`
      }
    };
  }

  // Fallback to bank if available
  if (primaryBank?.accountNumber) {
    return {
      method: 'bank_transfer',
      bankDetails: {
        bankName: primaryBank.bankName || '',
        bankCode: primaryBank.bankCode,
        branchName: primaryBank.branchName,
        branchCode: primaryBank.branchCode,
        accountNumber: primaryBank.accountNumber,
        accountName: primaryBank.accountName || `${employee.firstName} ${employee.lastName}`,
        swiftCode: primaryBank.swiftCode
      }
    };
  }

  // Fallback to mobile money if available
  if (primaryMobile?.phoneNumber) {
    return {
      method: 'mobile_money',
      mobileMoneyDetails: {
        provider: primaryMobile.provider as 'mtn' | 'airtel',
        phoneNumber: primaryMobile.phoneNumber,
        registeredName: primaryMobile.accountName || `${employee.firstName} ${employee.lastName}`
      }
    };
  }

  return { method: 'cash' };
}

// ============================================================================
// YTD Calculations
// ============================================================================

/**
 * Per-period figures that roll up into a year-to-date total.
 */
type PeriodContribution = Pick<
  YearToDateTotals,
  | 'grossEarnings'
  | 'basicSalary'
  | 'allowances'
  | 'overtime'
  | 'bonuses'
  | 'commissions'
  | 'otherEarnings'
  | 'taxableEarnings'
  | 'nssfApplicableEarnings'
  | 'paye'
  | 'nssfEmployee'
  | 'nssfEmployer'
  | 'lst'
  | 'voluntaryDeductions'
  | 'loanRecoveries'
  | 'netPay'
>;

const EMPTY_CONTRIBUTION: PeriodContribution = {
  grossEarnings: 0,
  basicSalary: 0,
  allowances: 0,
  overtime: 0,
  bonuses: 0,
  commissions: 0,
  otherEarnings: 0,
  taxableEarnings: 0,
  nssfApplicableEarnings: 0,
  paye: 0,
  nssfEmployee: 0,
  nssfEmployer: 0,
  lst: 0,
  voluntaryDeductions: 0,
  loanRecoveries: 0,
  netPay: 0,
};

const RECOVERY_DEDUCTION_TYPES = ['loan', 'advance', 'overpayment'];

/**
 * Derive a period's YTD contribution from a saved payslip.
 *
 * Reads the snapshot's own stored figures so a historical period always
 * contributes what it actually paid, never what it would pay if recomputed
 * today.
 */
function contributionFromPayroll(p: EmployeePayroll): PeriodContribution {
  const sumEarnings = (types: string[]) =>
    (p.earnings || [])
      .filter((e) => types.includes(e.type))
      .reduce((s, e) => s + (e.amount || 0), 0);

  return {
    grossEarnings: p.grossPay || 0,
    basicSalary: p.basicSalary || 0,
    allowances: sumEarnings(['allowance']),
    overtime: sumEarnings(['overtime']),
    bonuses: sumEarnings(['bonus']),
    commissions: sumEarnings(['commission']),
    otherEarnings: sumEarnings(['arrears', 'other']),
    taxableEarnings: p.taxableIncome || 0,
    nssfApplicableEarnings: p.nssfBreakdown?.nssfApplicableGross || 0,
    paye: p.payeBreakdown?.netPAYE || 0,
    nssfEmployee: p.nssfBreakdown?.employeeContribution || 0,
    nssfEmployer: p.nssfBreakdown?.employerContribution || 0,
    lst: p.lstBreakdown?.monthlyLST || 0,
    voluntaryDeductions: p.totalVoluntaryDeductions || 0,
    loanRecoveries: (p.deductions || [])
      .filter((d) => RECOVERY_DEDUCTION_TYPES.includes(d.type))
      .reduce((s, d) => s + (d.amount || 0), 0),
    netPay: p.netPay || 0,
  };
}

function addContributions(a: PeriodContribution, b: PeriodContribution): PeriodContribution {
  const out = { ...EMPTY_CONTRIBUTION };
  (Object.keys(EMPTY_CONTRIBUTION) as Array<keyof PeriodContribution>).forEach((k) => {
    out[k] = (a[k] || 0) + (b[k] || 0);
  });
  return out;
}

/**
 * Recompute year-to-date totals from the payslips that exist.
 *
 * Previously this ACCUMULATED — `ytd.x + current.x`, `periodsProcessed + 1`
 * — with nothing reversing a period's prior contribution when that period
 * was recalculated. Every regeneration therefore added the same month
 * again. Live data showed one employee at periodsProcessed 30/36/37/43/41/49
 * across Jan–Jun, not even monotonic, with YTD basic of 59.3M against a
 * 1.16M monthly salary: roughly 51 months inside a 12-month year.
 *
 * Deriving the total from the stored payslips instead makes it idempotent —
 * recalculating a period can no longer inflate the year. The current period
 * is excluded from the stored scan and its freshly computed figures added
 * explicitly, because its own record is either absent (first calculation) or
 * still holds the previous version (a recalculation).
 *
 * Note this is a REPORTING correction, not a payslip one: nothing in the
 * calculator consumes YTD to compute PAYE, NSSF or LST. It feeds P9s and
 * year-to-date reporting.
 */
async function recomputeYearToDate(
  employeeId: string,
  year: number,
  month: number,
  current: PeriodContribution
): Promise<YearToDateTotals> {
  const anchor = new Date(year, month - 1, 1);
  const taxYear = getTaxYear(anchor);
  const { start, end } = getFiscalYearDates(anchor);

  // 24 covers two tax years, so a fiscal year is always fully in range.
  const history = await getPayrollHistory(employeeId, { limitCount: 24 });

  const priorPeriods = history.filter((p) => {
    if (p.year === year && p.month === month) return false; // superseded by `current`
    return getTaxYear(new Date(p.year, p.month - 1, 1)) === taxYear;
  });

  const totals = priorPeriods.reduce(
    (acc, p) => addContributions(acc, contributionFromPayroll(p)),
    { ...EMPTY_CONTRIBUTION }
  );

  const combined = addContributions(totals, current);

  return {
    taxYear,
    fiscalYearStart: start,
    fiscalYearEnd: end,
    ...combined,
    totalDeductions:
      combined.paye + combined.nssfEmployee + combined.lst + combined.voluntaryDeductions,
    otherDeductions: 0,
    periodsProcessed: priorPeriods.length + 1,
    lastProcessedPeriod: getPeriodString(year, month),
  };
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Calculate age from date of birth.
 *
 * Accepts any of the date shapes Firestore round-trips can produce:
 *   - real Date instance
 *   - ISO string / millis number
 *   - Firestore Timestamp (has .toDate())
 *   - de-serialized Timestamp ({ seconds, nanoseconds }) — common when a
 *     doc is read through a path that strips the SDK's prototype.
 *
 * Returns 30 (a neutral default for NSSF age-band selection) when the
 * value is missing or can't be parsed, so the calculator never crashes
 * for one employee with a malformed DOB.
 */
function calculateAge(dateOfBirth?: unknown): number {
  // Shares toDateSafe with proration — this function already handled the
  // plain-map shape correctly while calculateProration did not, which is
  // exactly the kind of divergence a second copy invites.
  const birthDate = toDateOrNull(dateOfBirth as Parameters<typeof toDateOrNull>[0]);
  if (!birthDate) return 30;

  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

/**
 * Format allowance name for display
 */
function formatAllowanceName(type: string): string {
  return type
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ') + ' Allowance';
}

/**
 * Format overtime type for display
 */
function formatOvertimeType(type: string): string {
  return type
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Format deduction type for display
 */
function formatDeductionType(type: string): string {
  return type
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Format loan type for display
 */
function formatLoanType(type: string): string {
  return type
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

// ============================================================================
// Data Access Functions
// ============================================================================

/**
 * Get employee by ID
 */
async function getEmployee(employeeId: string): Promise<Employee | null> {
  const docRef = doc(db, EMPLOYEE_COLLECTION, employeeId);
  const docSnap = await withTimeout(getDoc(docRef), 'Load');
  
  if (!docSnap.exists()) return null;
  
  return { id: docSnap.id, ...docSnap.data() } as Employee;
}

/**
 * Get active contract for employee
 */
async function getActiveContract(employeeId: string): Promise<Contract | null> {
  const q = query(
    collection(db, CONTRACT_COLLECTION),
    where('employeeId', '==', employeeId),
    where('status', '==', 'active'),
    firestoreLimit(1)
  );

  const snapshot = await withTimeout(getDocs(q), 'Load');
  if (!snapshot.empty) {
    return { id: snapshot.docs[0].id, ...snapshot.docs[0].data() } as Contract;
  }

  // Fallback: derive a minimal contract from the person's pay record
  // (`employee_pay`, services/employeePay.ts; the legacy customFields until
  // the copy has run). PayrollPage's "live" view reads the same figures, so
  // before formal contracts are uploaded the calculator can run off them
  // instead of throwing "No active contract found".
  const empRef = doc(db, EMPLOYEE_COLLECTION, employeeId);
  const empSnap = await withTimeout(getDoc(empRef), 'Load');
  if (!empSnap.exists()) return null;
  const data = empSnap.data() as { customFields?: Record<string, unknown> };
  const cf = payOf(await getEmployeePayRecord(employeeId), data);
  const baseSalary = cf.basicSalary;
  if (baseSalary <= 0) return null;

  const allowanceFields: Array<{
    key: string;
    type: 'housing' | 'transport' | 'lunch' | 'other';
    name: string;
  }> = [
    { key: 'housingAllowance', type: 'housing', name: 'Housing Allowance' },
    { key: 'transportAllowance', type: 'transport', name: 'Transport Allowance' },
    { key: 'lunchAllowance', type: 'lunch', name: 'Lunch Allowance' },
    { key: 'otherAllowances', type: 'other', name: 'Other Allowances' },
  ];

  const allowances = allowanceFields
    .map(({ key, type, name }) => ({
      type,
      name,
      amount: cf[key as keyof typeof cf] as number,
      frequency: 'monthly' as const,
      taxable: type !== 'lunch', // Conservative default: non-cash perks vary
    }))
    .filter((a) => a.amount > 0);

  // Synthetic contract — only populates the fields the calculator
  // actually reads (compensation.* and id). Cast through unknown
  // because this is a stand-in for the formal record, not a forged
  // signed agreement.
  return {
    id: `synthetic-${employeeId}`,
    employeeId,
    compensation: {
      baseSalary,
      currency: 'UGX',
      paymentFrequency: 'monthly',
      paymentMethod: 'bank_transfer',
      allowances,
      deductions: [],
    },
  } as unknown as Contract;
}

/**
 * Sum of unpaid absence days from the attendance collection for the
 * employee's selected period. Counts:
 *   - status 'absent'                     → 1.0 day
 *   - status 'half_day'                   → 0.5 day
 *   - status 'leave' with leaveType 'unpaid' → 1.0 day
 * Everything else (present / late / paid leave / sick / holiday /
 * weekend) is paid time and contributes 0.
 *
 * Returns 0 on read failure rather than throwing — proration without
 * attendance data is still valid (defaults to a full month).
 */
async function getUnpaidAttendanceDaysForPeriod(
  employeeId: string,
  year: number,
  month: number,
): Promise<number> {
  try {
    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const endDate = `${year}-${String(month).padStart(2, '0')}-31`;
    const q = query(
      collection(db, ATTENDANCE_COLLECTION),
      where('employeeId', '==', employeeId),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
    );
    const snap = await withTimeout(getDocs(q), 'Load');
    let unpaid = 0;
    for (const d of snap.docs) {
      const r = d.data() as { status?: string; leaveType?: string };
      if (r.status === 'absent') unpaid += 1;
      else if (r.status === 'half_day') unpaid += 0.5;
      else if (r.status === 'leave' && r.leaveType === 'unpaid') unpaid += 1;
    }
    return unpaid;
  } catch {
    return 0;
  }
}

/**
 * Resolve all "other deductions" (food contributions, savings,
 * disciplinary recoveries, etc.) that should apply for the given
 * employee + period. Returns ready-made deduction line items.
 *
 * Schedule semantics:
 *   - one_time     → applies only when effectivePeriod === period
 *   - recurring    → applies when startMonth ≤ period ≤ endMonth
 *                    (open-ended if endMonth missing)
 *   - installments → applies when startMonth ≤ period AND
 *                    balanceRemaining > 0; deduction = min(installmentAmount, balance)
 */
async function getOtherDeductionsForPeriod(
  employeeId: string,
  year: number,
  month: number,
): Promise<Array<{
  description: string;
  amount: number;
  type: string;
  reference?: string;
  scheduleKind: 'one_time' | 'recurring' | 'installments';
  balanceRemaining?: number;
}>> {
  try {
    const period = `${year}-${String(month).padStart(2, '0')}`;
    const q = query(
      collection(db, OTHER_DEDUCTIONS_COLLECTION),
      where('employeeId', '==', employeeId),
      where('status', '==', 'active'),
    );
    const snap = await withTimeout(getDocs(q), 'Load');
    const out: Array<{ description: string; amount: number; type: string; reference?: string; scheduleKind: 'one_time' | 'recurring' | 'installments'; balanceRemaining?: number }> = [];

    for (const d of snap.docs) {
      const r = d.data() as {
        type: string;
        description: string;
        schedule: 'one_time' | 'recurring' | 'installments';
        effectivePeriod?: string;
        startMonth?: string;
        endMonth?: string;
        installmentAmount?: number;
        balanceRemaining?: number;
      };

      let amount = 0;
      let balanceForLine: number | undefined;

      if (r.schedule === 'one_time') {
        // The form stored August 2026's penalties with a `startMonth` and
        // no `effectivePeriod`, and nothing ever picked them up. Read the
        // period through one helper so a record saved either way applies.
        if (oneTimeDeductionPeriod(r) === period) {
          amount = Number(r.installmentAmount) || 0;
        }
      } else if (r.schedule === 'recurring') {
        const startOk = !r.startMonth || r.startMonth <= period;
        const endOk = !r.endMonth || period <= r.endMonth;
        if (startOk && endOk) {
          amount = Number(r.installmentAmount) || 0;
        }
      } else if (r.schedule === 'installments') {
        const startOk = !r.startMonth || r.startMonth <= period;
        const balance = Number(r.balanceRemaining || 0);
        if (startOk && balance > 0) {
          amount = Math.min(Number(r.installmentAmount) || 0, balance);
          balanceForLine = balance;
        }
      }

      if (amount > 0) {
        out.push({
          description: r.description,
          amount,
          type: r.type,
          reference: d.id,
          scheduleKind: r.schedule,
          balanceRemaining: balanceForLine,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Sum of monthly recovery installments for active salary advances on
 * this employee that are due for the *given* batch period.
 *
 * Period-aware so back-dated advances (e.g. an advance entered in May
 * for a March disbursement with recoveryStartMonth = "2026-03") are
 * picked up by re-runs of the right month and skipped by months
 * before the recoveryStartMonth.
 *
 * PayrollPage's "live current month" view aggregates these the same
 * way — both code paths now match.
 */
async function getActiveSalaryAdvancesForPeriod(
  employeeId: string,
  year: number,
  month: number,
  /** Final payslip — settle the whole balance, not one instalment. */
  recoverBalancesInFull = false,
): Promise<Array<{
  id: string;
  amount: number;
  balanceRemaining: number;
  installmentNumber: number;
  totalInstallments: number;
}>> {
  try {
    const period = `${year}-${String(month).padStart(2, '0')}`; // YYYY-MM
    const q = query(
      collection(db, SALARY_ADVANCES_COLLECTION),
      where('employeeId', '==', employeeId),
      where('status', 'in', ['disbursed', 'partially_recovered']),
    );
    const snap = await withTimeout(getDocs(q), 'Load');
    const out: Array<{ id: string; amount: number; balanceRemaining: number; installmentNumber: number; totalInstallments: number }> = [];
    for (const d of snap.docs) {
      const a = d.data() as {
        monthlyDeduction?: number;
        balanceRemaining?: number;
        recoveryStartMonth?: string;
        repaymentMonths?: number;
        recoveryHistory?: Array<{ payrollId?: string }>;
      };
      // Skip advances whose recovery hasn't started yet for this batch
      // period. recoveryStartMonth is "YYYY-MM" so string compare works.
      // A not-yet-started advance is still money owed, and on a final
      // payslip there is no later month for it to start in.
      const startMonth = a.recoveryStartMonth || '';
      if (!recoverBalancesInFull && startMonth && startMonth > period) continue;

      const installment = Number(a.monthlyDeduction) || 0;
      // Don't deduct more than what's still owed (last installment may
      // be smaller than the standard monthly amount).
      const balance = Number(a.balanceRemaining) || 0;
      const thisMonth = recoverBalancesInFull && balance > 0
        ? balance
        : balance > 0
          ? Math.min(installment, balance)
          : installment;
      if (thisMonth <= 0) continue;

      const totalInstallments = Number(a.repaymentMonths) || 0;
      const installmentNumber = (a.recoveryHistory?.length || 0) + 1;
      out.push({
        id: d.id,
        amount: thisMonth,
        balanceRemaining: balance,
        installmentNumber,
        totalInstallments,
      });
    }
    return out;
  } catch (err) {
    // Never silently drop advances — a swallowed query/permission/index
    // error here is exactly how amortisation goes missing with no trace.
    console.error(
      `[payroll] failed to load salary advances for ${employeeId} ${year}-${month}; advances NOT deducted this run`,
      err,
    );
    return [];
  }
}

/**
 * Get existing payroll for employee/period
 */
async function getEmployeePayrollForPeriod(
  employeeId: string,
  year: number,
  month: number
): Promise<EmployeePayroll | null> {
  const q = query(
    collection(db, PAYROLL_COLLECTION),
    where('employeeId', '==', employeeId),
    where('year', '==', year),
    where('month', '==', month),
    firestoreLimit(1)
  );
  
  const snapshot = await withTimeout(getDocs(q), 'Load');
  if (snapshot.empty) return null;

  // Match getPayroll / getPayrollHistory: coerce Timestamp fields back
  // to Date so callers can hand the record straight to savePayroll's
  // Timestamp.fromDate without crashing. (savePayroll's toDateSafe
  // already absorbs raw Timestamps, but normalising at read time keeps
  // the in-memory shape consistent with the other fetchers.)
  const data = snapshot.docs[0].data();
  return {
    id: snapshot.docs[0].id,
    ...data,
    periodStart: data.periodStart?.toDate?.() || data.periodStart,
    periodEnd: data.periodEnd?.toDate?.() || data.periodEnd,
    paymentDate: data.paymentDate?.toDate?.() || data.paymentDate,
    calculatedAt: data.calculatedAt?.toDate?.() || data.calculatedAt,
    createdAt: data.createdAt?.toDate?.() || data.createdAt,
    updatedAt: data.updatedAt?.toDate?.() || data.updatedAt,
  } as EmployeePayroll;
}

/**
 * Save year-to-date totals
 */
async function saveYearToDateTotals(
  ytd: YearToDateTotals,
  employeeId: string,
  year: number,
  month: number
): Promise<void> {
  const taxYear = getTaxYear(new Date(year, month - 1, 1));
  const docId = `${employeeId}_${taxYear}`;
  const docRef = doc(db, YTD_COLLECTION, docId);
  
  await setDoc(docRef, {
    ...ytd,
    lastProcessedPeriod: getPeriodString(year, month),
    updatedAt: Timestamp.now()
  }, { merge: true });
}

/**
 * Get approved overtime records for period
 */
async function getApprovedOvertimeForPeriod(
  employeeId: string,
  year: number,
  month: number
): Promise<OvertimeRecord[]> {
  // OvertimeTab stores `date` as a YYYY-MM-DD string, so the period
  // bounds are also strings (Firestore compares lexically — works
  // because the format is sortable).
  const mm = String(month).padStart(2, '0');
  const startDate = `${year}-${mm}-01`;
  const endDate = `${year}-${mm}-31`;

  // Explicit orderBy so this query lines up with the declared composite
  // index (employeeId ASC + status ASC + date DESC). Without it Firestore
  // implicitly orders ASCENDING on the inequality field and rejects the
  // query as needing a separate ASC index.
  const q = query(
    collection(db, OVERTIME_COLLECTION),
    where('employeeId', '==', employeeId),
    where('status', '==', 'approved'),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    orderBy('date', 'desc'),
  );

  const snapshot = await withTimeout(getDocs(q), 'Load');
  return snapshot.docs.map(d => {
    const data = d.data() as Record<string, unknown> & { date?: string | { toDate?: () => Date } };
    return {
      id: d.id,
      ...data,
      date: typeof data.date === 'string'
        ? data.date
        : data.date?.toDate?.() || data.date,
    };
  }) as unknown as OvertimeRecord[];
}

/**
 * Get active loan recoveries for employee
 */
async function getActiveLoanRecoveries(employeeId: string): Promise<LoanRecovery[]> {
  const q = query(
    collection(db, LOAN_COLLECTION),
    where('employeeId', '==', employeeId),
    where('status', '==', 'active')
  );

  const snapshot = await withTimeout(getDocs(q), 'Load');
  return snapshot.docs.map(d => ({
    id: d.id,
    ...d.data()
  })) as LoanRecovery[];
}

/**
 * Coerce any date-ish value (real Date, ISO string, ms number,
 * Firestore Timestamp, or de-serialised { seconds, nanoseconds })
 * to a real Date. Falls back to `now` if the value can't be parsed —
 * better to have a stamped row than to crash the whole calculation.
 */
function toDateSafe(value: unknown): Date {
  // Delegates to the shared coercion. `now` is a safe default when STAMPING
  // a row, which is all this is used for — but it would be actively wrong
  // for proration, where an unparseable joining date defaulting to today
  // would prorate an existing employee as though they started this month.
  // That is why proration uses toDateOrNull directly and handles null.
  return toDateOrNull(value as Parameters<typeof toDateOrNull>[0]) ?? new Date();
}

/**
 * Save payroll record. Coerces every date field through toDateSafe so
 * recalculation (where existingPayroll.createdAt comes back as a raw
 * Firestore Timestamp instead of a real Date) doesn't crash on
 * Timestamp.fromDate's getTime() call.
 */
async function savePayroll(payroll: EmployeePayroll): Promise<void> {
  const docRef = doc(db, PAYROLL_COLLECTION, payroll.id);
  await setDoc(docRef, {
    ...payroll,
    periodStart: Timestamp.fromDate(toDateSafe(payroll.periodStart)),
    periodEnd: Timestamp.fromDate(toDateSafe(payroll.periodEnd)),
    paymentDate: Timestamp.fromDate(toDateSafe(payroll.paymentDate)),
    calculatedAt: Timestamp.fromDate(toDateSafe(payroll.calculatedAt)),
    createdAt: Timestamp.fromDate(toDateSafe(payroll.createdAt)),
    updatedAt: Timestamp.now()
  });
}

// ============================================================================
// Public Query Functions
// ============================================================================

/**
 * Get payroll by ID
 */
export async function getPayroll(payrollId: string): Promise<EmployeePayroll | null> {
  const docRef = doc(db, PAYROLL_COLLECTION, payrollId);
  const docSnap = await withTimeout(getDoc(docRef), 'Load');
  
  if (!docSnap.exists()) return null;
  
  const data = docSnap.data();
  return {
    id: docSnap.id,
    ...data,
    periodStart: data.periodStart?.toDate?.() || data.periodStart,
    periodEnd: data.periodEnd?.toDate?.() || data.periodEnd,
    paymentDate: data.paymentDate?.toDate?.() || data.paymentDate,
    calculatedAt: data.calculatedAt?.toDate?.() || data.calculatedAt,
    createdAt: data.createdAt?.toDate?.() || data.createdAt,
    updatedAt: data.updatedAt?.toDate?.() || data.updatedAt
  } as EmployeePayroll;
}

// getPayrollHistory now lives in payroll-queries so the revision service can
// use it without an import cycle (the calculator imports revisions to settle
// arrears). Re-exported here so existing importers are unaffected.
export { getPayrollHistory };

/**
 * Get payroll records for a period
 */
export async function getPayrollsForPeriod(
  subsidiaryId: string,
  year: number,
  month: number
): Promise<EmployeePayrollSummary[]> {
  const q = query(
    collection(db, PAYROLL_COLLECTION),
    where('subsidiaryId', '==', subsidiaryId),
    where('year', '==', year),
    where('month', '==', month),
    orderBy('employeeName', 'asc')
  );

  const snapshot = await withTimeout(getDocs(q), 'Load');
  return snapshot.docs.map(d => {
    const data = d.data();
    return {
      id: d.id,
      employeeId: data.employeeId,
      employeeNumber: data.employeeNumber,
      employeeName: data.employeeName,
      departmentName: data.departmentName,
      position: data.position,
      grossPay: data.grossPay,
      totalDeductions: data.totalDeductions,
      netPay: data.netPay,
      status: data.status,
      paymentMethod: data.paymentMethod
    };
  }) as EmployeePayrollSummary[];
}

/**
 * Get payroll summary for a period
 */
export async function getPayrollSummary(
  subsidiaryId: string,
  year: number,
  month: number
): Promise<PayrollSummary> {
  const payrolls = await getPayrollsForPeriod(subsidiaryId, year, month);
  
  // Initialize department breakdown map
  const departmentMap = new Map<string, PayrollSummary['departmentBreakdown'][0]>();
  const paymentMethodMap = new Map<string, { count: number; amount: number }>();
  const bankMap = new Map<string, { count: number; amount: number }>();
  
  // Initialize totals
  const totals = {
    employeeCount: 0,
    totalGross: 0,
    totalTaxableIncome: 0,
    totalPAYE: 0,
    totalNSSFEmployee: 0,
    totalNSSFEmployer: 0,
    totalLST: 0,
    totalVoluntaryDeductions: 0,
    totalNet: 0
  };

  // Process each payroll
  for (const payroll of payrolls) {
    const fullPayroll = await getPayroll(payroll.id);
    if (!fullPayroll) continue;

    // Update totals
    totals.employeeCount++;
    totals.totalGross += fullPayroll.grossPay;
    totals.totalTaxableIncome += fullPayroll.taxableIncome;
    totals.totalPAYE += fullPayroll.payeBreakdown.netPAYE;
    totals.totalNSSFEmployee += fullPayroll.nssfBreakdown.employeeContribution;
    totals.totalNSSFEmployer += fullPayroll.nssfBreakdown.employerContribution;
    totals.totalLST += fullPayroll.lstBreakdown.monthlyLST;
    totals.totalVoluntaryDeductions += fullPayroll.totalVoluntaryDeductions;
    totals.totalNet += fullPayroll.netPay;

    // Update department breakdown
    const deptKey = fullPayroll.departmentId;
    if (!departmentMap.has(deptKey)) {
      departmentMap.set(deptKey, {
        departmentId: fullPayroll.departmentId,
        departmentName: fullPayroll.departmentName,
        employeeCount: 0,
        totalGross: 0,
        totalNet: 0,
        totalPAYE: 0,
        totalNSSF: 0,
        totalLST: 0
      });
    }
    const dept = departmentMap.get(deptKey)!;
    dept.employeeCount++;
    dept.totalGross += fullPayroll.grossPay;
    dept.totalNet += fullPayroll.netPay;
    dept.totalPAYE += fullPayroll.payeBreakdown.netPAYE;
    dept.totalNSSF += fullPayroll.nssfBreakdown.employeeContribution;
    dept.totalLST += fullPayroll.lstBreakdown.monthlyLST;

    // Update payment method breakdown
    const methodKey = fullPayroll.paymentMethod;
    if (!paymentMethodMap.has(methodKey)) {
      paymentMethodMap.set(methodKey, { count: 0, amount: 0 });
    }
    const method = paymentMethodMap.get(methodKey)!;
    method.count++;
    method.amount += fullPayroll.netPay;

    // Update bank breakdown
    if (fullPayroll.bankDetails?.bankName) {
      const bankKey = fullPayroll.bankDetails.bankName;
      if (!bankMap.has(bankKey)) {
        bankMap.set(bankKey, { count: 0, amount: 0 });
      }
      const bank = bankMap.get(bankKey)!;
      bank.count++;
      bank.amount += fullPayroll.netPay;
    }
  }

  return {
    period: getPeriodString(year, month),
    subsidiaryId,
    departmentBreakdown: Array.from(departmentMap.values()),
    totals,
    paymentMethodBreakdown: Array.from(paymentMethodMap.entries()).map(([method, data]) => ({
      method,
      count: data.count,
      amount: data.amount
    })),
    bankBreakdown: Array.from(bankMap.entries()).map(([bankName, data]) => ({
      bankName,
      count: data.count,
      amount: data.amount
    }))
  };
}

/**
 * Approve payroll record
 */
export async function approvePayroll(
  payrollId: string,
  approvedBy: string,
  notes?: string
): Promise<EmployeePayroll> {
  const payroll = await getPayroll(payrollId);
  if (!payroll) throw new Error('Payroll not found');
  
  if (payroll.status !== 'calculated' && payroll.status !== 'reviewed') {
    throw new Error(`Cannot approve payroll in status: ${payroll.status}`);
  }

  const docRef = doc(db, PAYROLL_COLLECTION, payrollId);
  await updateDoc(docRef, {
    status: 'approved',
    approvedBy,
    approvedAt: Timestamp.now(),
    notes: notes || payroll.notes,
    updatedAt: Timestamp.now(),
    version: payroll.version + 1
  });

  return { ...payroll, status: 'approved', approvedBy, approvedAt: new Date() };
}

/**
 * Mark payroll as paid and apply all amortising recoveries (loans,
 * salary advances, installment-schedule other-deductions). Each
 * recovery handler is idempotent on payrollId so re-marking a
 * regenerated payroll paid won't double-decrement balances.
 */
export async function markPayrollPaid(
  payrollId: string,
  _paidBy: string
): Promise<EmployeePayroll> {
  const payroll = await getPayroll(payrollId);
  if (!payroll) throw new Error('Payroll not found');

  if (payroll.status !== 'approved') {
    throw new Error(`Cannot mark as paid - payroll must be approved first`);
  }

  const docRef = doc(db, PAYROLL_COLLECTION, payrollId);
  await updateDoc(docRef, {
    status: 'paid',
    updatedAt: Timestamp.now(),
    version: payroll.version + 1
  });

  await applyRecoveriesForPayroll(payroll);

  return { ...payroll, status: 'paid' };
}

/**
 * Apply amortising recoveries for a payroll. Exported so the batch
 * payment path can fire the same recoveries when it flips multiple
 * payrolls to paid at once.
 */
export async function applyRecoveriesForPayroll(payroll: EmployeePayroll): Promise<void> {
  const period = `${payroll.year}-${String(payroll.month).padStart(2, '0')}`;
  for (const deduction of payroll.deductions) {
    const meta = deduction.metadata;
    if (deduction.type === 'loan' && meta?.loanId) {
      await updateLoanRecoveryAfterPayment(meta.loanId, deduction.amount, period, payroll.id);
    } else if (deduction.type === 'advance' && meta?.advanceId) {
      await advanceService.recordRecovery(meta.advanceId, deduction.amount, period, payroll.id);
    } else if (deduction.type === 'other' && meta?.scheduleKind === 'installments' && meta?.deductionId) {
      await otherDeductionsService.recordRecovery(meta.deductionId, deduction.amount, period, payroll.id);
    }
  }
}

/**
 * Reverse amortising recoveries for a payroll — symmetric to
 * applyRecoveriesForPayroll. Used by the batch reversal path so a
 * paid batch that gets reversed restores every affected loan / advance
 * / installment balance. Each reversal handler is idempotent on
 * payrollId (it only acts if the matching history entry is present),
 * so partial-retry is safe.
 */
export async function reverseRecoveriesForPayroll(payroll: EmployeePayroll): Promise<void> {
  for (const deduction of payroll.deductions) {
    const meta = deduction.metadata;
    if (deduction.type === 'loan' && meta?.loanId) {
      await reverseLoanRecovery(meta.loanId, payroll.id);
    } else if (deduction.type === 'advance' && meta?.advanceId) {
      await advanceService.reverseRecovery(meta.advanceId, payroll.id);
    } else if (deduction.type === 'other' && meta?.scheduleKind === 'installments' && meta?.deductionId) {
      await otherDeductionsService.reverseRecovery(meta.deductionId, payroll.id);
    }
  }
}

/**
 * Update loan recovery after payment. Idempotent on payrollId — re-marking
 * the same payroll paid (e.g. after regenerate) is a no-op.
 */
async function updateLoanRecoveryAfterPayment(
  loanId: string,
  amountPaid: number,
  period: string,
  payrollId: string,
): Promise<void> {
  const docRef = doc(db, LOAN_COLLECTION, loanId);
  const docSnap = await withTimeout(getDoc(docRef), 'Load');

  if (!docSnap.exists()) return;

  const loan = docSnap.data() as LoanRecovery;
  const history = loan.recoveryHistory || [];

  if (history.some(h => h.payrollId === payrollId)) {
    return;
  }

  const newPaidInstallments = loan.paidInstallments + 1;
  const newBalance = Math.max(0, loan.balanceRemaining - amountPaid);
  const newStatus = newBalance <= 0 ? 'completed' : 'active';

  await updateDoc(docRef, {
    paidInstallments: newPaidInstallments,
    balanceRemaining: newBalance,
    status: newStatus,
    recoveryHistory: [...history, {
      month: period,
      amount: amountPaid,
      payrollId,
      date: Timestamp.now(),
    }],
    updatedAt: Timestamp.now()
  });
}

/**
 * Reverse a previously-applied loan recovery. Symmetric to
 * updateLoanRecoveryAfterPayment: finds the recoveryHistory entry by
 * payrollId, removes it, adds the amount back to balanceRemaining,
 * decrements paidInstallments, and flips status back to 'active' if
 * the loan had been auto-completed by the final installment.
 * Idempotent — no-op if the matching entry isn't present.
 */
async function reverseLoanRecovery(loanId: string, payrollId: string): Promise<void> {
  const docRef = doc(db, LOAN_COLLECTION, loanId);
  const docSnap = await withTimeout(getDoc(docRef), 'Load');
  if (!docSnap.exists()) return;

  const loan = docSnap.data() as LoanRecovery;
  const history = loan.recoveryHistory || [];
  const entry = history.find(h => h.payrollId === payrollId);
  if (!entry) return;

  const remainingHistory = history.filter(h => h.payrollId !== payrollId);
  const newPaidInstallments = Math.max(0, loan.paidInstallments - 1);
  const newBalance = Math.min(loan.totalAmount, loan.balanceRemaining + entry.amount);

  await updateDoc(docRef, {
    paidInstallments: newPaidInstallments,
    balanceRemaining: newBalance,
    status: loan.status === 'completed' && newBalance > 0 ? 'active' : loan.status,
    recoveryHistory: remainingHistory,
    updatedAt: Timestamp.now(),
  });
}
