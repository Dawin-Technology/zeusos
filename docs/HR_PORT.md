# HR port from DawinOS

ZeusOS forked DawinOS at `80364790`; DawinOS HR kept moving. This page records
what was brought across, how it was reshaped for Zeus Group, and what was left.
The port is a stack of three PRs: PR 1 people and leave, PR 2 the payroll
engine, PR 3 payroll to finance.

## The model after PR 1

HR is a **parent-org shared service**. Parent-org staff (and admins) create
and edit employee records and run leave for all six companies; everyone signed
in reads the roster. A brand lead does not edit HR records.

### Employees (`employees/{id}`)

| Field | Meaning |
|---|---|
| `subsidiaryId` | The company the person works for: one of the six canonical ids (`zeus-group` for shared roles, or a brand). The form offers exactly these (`EMPLOYEE_COMPANY_OPTIONS`); an older value is shown as "(earlier record)" until changed. |
| `position.departmentId` | An id from `src/shared/constants/departments.ts` (agency departments). Display through `departmentLabel()`. |
| `employmentStatus` | Standing. `terminated`, `resigned` and `retired` are terminal. |
| `employmentPeriods[]` | Service history: one entry per stint (`startDate`, `endDate`, `exitReason`, `exitNotes`, `continuity`, `settlement`). Leaving closes the open stint; reinstating opens a new one. |
| `employmentDates.joiningDate` | Required on create (no default to today) and editable. Validated by `utils/joiningDate.ts`. |
| `workSchedule.overtimeEligible`, `halfDays` | Whether overtime is paid, and half working days. |

Records may be partial (imports): the list, cards, statistics and summaries
tolerate a missing joining date, name or position.

### Standing changes go through one callable

`employeeLifecycleAction` (`functions/src/hr-central/employee-lifecycle.js`,
`europe-west1`, staff + parent-org) is the only writer of `employmentStatus`,
`employmentPeriods`, `terminationReason` and `terminationNotes`. The rules
refuse a client write to those four keys from anyone
(`PROTECTED_EMPLOYEE_FIELDS`, lockstep-tested against the rules).

| `action` | Does | Event |
|---|---|---|
| `changeStatus` | Moves along `VALID_STATUS_TRANSITIONS` (lockstep with the client table). A terminal status closes the open stint with the effective date and reason. | `EmployeeStatusChanged` |
| `reinstate` | Opens a new stint for someone who left, as `continuous` or `new_service`, back to `active` or `probation`. | `EmployeeReinstated` |
| `transfer` | Promotion or transfer: company, department, title, manager, and optionally pay. Keeps both managers' direct-report counts right in the same transaction. | `EmployeeTransferred` |
| `recordFinalSettlement` | Stores the settlement **inputs** on the closed stint (notice pay, leave days to encash, whether balances are recovered in full). Figures are computed when shown (`payroll/utils/finalSettlement.ts`). | `EmployeeFinalSettlementRecorded` |

Each action is one transaction: the employee update, an entry in
`employees/{id}/audit`, and the outbox event (aggregate `Employee`). Event
payloads never carry pay. The planners are pure
(`lib/employeeLifecyclePlan.js`).

### Surfaces

- `/hr/employees`: the whole roster is loaded (the old page stopped at one
  page), filtered in memory by standing (current, former, all, or one status)
  and by search. Former staff are muted.
- `/hr/employees/:id`: Change Status, Promote or Transfer, End Employment,
  Final Settlement, Reinstate (admins), and a Service History card.
- `/hr/employees/new`, `/:id/edit`: parent-org only. Company and department
  pickers, required joining date, overtime flag, manager list of current staff.
- `/hr/org-structure`: current staff from the whole roster; department names.
- `/hr/leave`: live data (it was mock data): calendar, pending approvals, all
  requests, company filter. `/hr/leave/new`: request form. Parent-org only.
- HR tab "Performance" now opens `/performance/reviews` (it pointed at a
  route that does not exist).

### Leave collections

`leave_requests`, `leave_balances`, `leave_balance_history`,
`leave_approvals`, `leave_delegation`, `team_calendar`: parent-org staff only.
`leave_policies`, `public_holidays`: read by anyone signed in, written by
parent-org staff. Balance history is append-only. These had **no rules block**
before this PR, so the leave services could not work; staff self-service
(a person raising their own request) is a follow-up and needs a link from a
sign-in to an employee record first.

Leave writes are still client-side under those rules, as in DawinOS. Eligibility
no longer crashes on a record without a joining date: a type with a minimum
service period is refused with a reason naming the missing field.

### Rules

- `employees`: read signed-in; create and update parent-org; the four standing
  keys callable-only; `audit` parent-org, append-only.
- The inert `match /hr/<name>/{id}` blocks (three segments, can never match)
  were deleted, which is what made room under the complexity baseline.
- Tests: `src/testing/rules/hr-people-leave.test.ts` (emulator).

## Deploy

Nothing here is deployed. **Rules and functions must ship together**: once
the rules are live the client can no longer write standing, and
`employeeLifecycleAction` is the only way to change it. Deploy the function
first (new callables in this project also need the Cloud Run invoker grant),
then the rules and index, then hosting.

## Not ported, and why

| DawinOS | Decision |
|---|---|
| Workshop schedule, staff categories, role catalogue | Manufacturing-shaped; no Zeus equivalent. |
| QuickBooks payroll journals | QuickBooks is an open decision in ZeusOS and disabled. |
| Google Calendar leave trigger | Google integrations are disabled. |
| Interviews page, role library, AI advert writer, job-description PDF | Careers was ported with the Website CMS without them (see `WEBSITE_CMS.md`). |
| Role coverage | ZeusOS has its own role profiles and assignments; coverage should be designed on those, not copied. |
| Safe position codes | `job_positions` numbering already uses `careers_counters`. |

## PR 2: payroll engine

The DawinOS payroll engine changes since the fork, merged onto the ZeusOS
files (three-way, keeping ZeusOS styling) and audited for names.

| Area | What it does |
|---|---|
| Tax tables | `payrollTaxConfig/{countryCode}`, edited on the Payroll page's Tax schedules tab (PAYE bands, LST bands, LST instalments). Uganda (`UG`) has a compiled-in statutory default; any other country must have its own stored tables and is never taxed on Uganda's (`getActiveTaxConfig(force, countryCode)` refuses). A stored table that fails validation is ignored in favour of the default. |
| LST | The annual band amount divided over the configured instalments. |
| Salary revisions and arrears | `salaryRevisions/{id}`: a dated pay change. Payslips already paid are not rewritten; the shortfall per period is computed (`utils/arrears.ts`) and settled forward as an arrears line on the next payslip. Panel on the employee's Payroll tab (admins). |
| Pay movement | Month-on-month explanation of why net pay changed (`utils/payMovement.ts`), on the employee's Payroll tab. |
| Who is paid | `constants/payable-statuses.ts` and `utils/monthProration.ts`: a leaver is paid for the days of the month they served, across more than one stint if reinstated; consultants are on the register but off payroll. |
| Final settlement | The inputs recorded in PR 1 appear on the leaver's last payslip, with warnings on the batch when something is missing. |
| Year to date | Read from the payslips themselves (`services/payroll-queries.ts`). |
| Period lock | A reconciled batch can be locked; recalculation is refused while locked. |
| Advances | Recovery schedules and manual recovery (`services/advance-schedule.ts`). |
| One-time deductions | Land in the period they are dated for (`utils/oneTimeDeductionPeriod.ts`). |
| Attendance | Off days follow each person's work schedule. |

Routes added: `/hr/payroll/batches`, `/hr/payroll/batches/:batchId`,
`/hr/payroll/monthly-runs/:runId` (the pages existed, unrouted).

**Rules.** Every payroll collection (`attendance`, `salaryAdvances`,
`overtime`, `employeeDeductions`, `payrollBatches`, `monthlyPayrollRuns`,
`payroll`, `payroll_ytd`, `loan_recoveries`, `payrollTaxConfig`,
`salaryRevisions`) is read and written only by `canRunPayroll()`: parent-org
staff or a holder of an HR or finance role. Batches, runs, payslips and
revisions are never deleted from a client.

**Still client-written.** The engine computes and writes from the browser
under those rules, as in DawinOS; it was not rebuilt as callables. Moving
the engine behind callables is the main follow-up.

**Pay is off the employee record (2026-12-25, TECH-DEL-2026-0045 part 1).**
Everyone signed in reads `employees/{id}`, so pay no longer lives there. It
is in `employee_pay/{employeeId}` (basic, the four allowances, gross,
currency; `functions/src/hr-central/lib/employeePay.js` ↔
`src/modules/hr-central/services/employeePay.ts`, lockstep-tested), read by
`canRunPayroll()` and set by parent-org staff through the employee form;
`employeeLifecycleAction` writes it on a promotion or reinstatement. The rules
refuse any write that puts a pay key into an employee's `customFields`. Every
reader (the form, the Payroll page, overtime rates, the calculator's
no-contract fallback, labour rates, consultant fees, the settlement,
reinstatement and transfer dialogs) goes through `payOf`, which falls back to
the legacy `customFields` until the one-off move has run:
`node scripts/backfill-employee-pay.cjs` (dry run; `--apply` copies and
strips in one batch per person, never overwrites a pay record, prints no
amounts). Deploy rules, functions and hosting of the same commit, then run
it. Bank accounts, national IDs, TIN and NSSF numbers are still on the
readable record: the next thing to move.

**Not in PR 2:** payroll PDF report formats (ZeusOS has no report-format
settings; the built-in look applies), QuickBooks payroll journals.

## PR 3: payroll to finance

What leaves payroll for finance. ZeusOS has no payout provider and no
pay-gate, so this was written for ZeusOS around the same model rather than
merged from DawinOS: the server writes, finance approves and pays.

**Payee payment methods.** `payeePaymentMethods/{id}` is one bank account or
mobile-money wallet a staff member may be paid to. It is added by one person,
verified by a different one (who notes what was checked: a document seen, or
a call), and retired with a reason; never deleted. One default per person.
The document id is a digest, so an account or wallet number never appears in
an id, a link or an event. Panel on the employee's Payroll tab, which shows
only the last four characters.

**Sending a batch to finance.** "Send to Finance" on an approved batch
creates one `pending` payable per payslip in
`companies/{companyId}/expenditure_queue` (id `salary-<payslipId>`), for the
net pay, pointing at the person's default verified method when it is on the
payslip's channel and otherwise carrying the payslip's own details marked
`destinationVerified: false`. The payslip gets `expenditureQueueId`; the batch
moves to `processing_payment`. Sending twice creates nothing twice. A person
split across companies is paid once, by their own company's batch; a zero net
pay raises nothing. "Refresh payment status" reads what finance has marked
paid and, once every payable is, marks the batch and payslips paid and fires
the loan and advance recoveries. The manual "Process Payment" path remains.

**Consultant fees.** A consultant is on the register but off payroll. "Raise
fees" on the Payroll page creates one payable per consultant per month (id
`consultant-fee-<employeeId>-<YYYY-MM>`), gross fee with 6% withholding and
the net payable recorded. Safe to repeat. A fee in another currency is
skipped with a reason.

**Remittances.** `payrollRemittances/{company__period__tax}`: PAYE, NSSF or
LST paid over, with amount, date and reference. One per company, month and
tax; it cannot be edited from the app.

**Batch PDF.** "Export PDF" on a batch: summary, statutory breakdown and the
per-employee table.

| Callable (europe-west1, parent-org) | Actions | Outbox event |
|---|---|---|
| `payeePaymentMethodAction` | `add` / `verify` / `retire` / `setDefault` | `PayeePaymentMethodChanged` (aggregate `Employee`) |
| `payrollFinanceAction` | `queueDisbursements` | `PayrollDisbursementQueued` (aggregate `PayrollBatch`) |
| | `generateConsultantFees` | `ConsultantFeeRaised` (aggregate `Employee`) |
| | `recordRemittance` | `PayrollRemittanceRecorded` (aggregate `PayrollRemittance`) |

No event carries an amount, an account number or a wallet number. Pure
planners are in `functions/src/hr-central/lib/payeeMethodPolicy.js` and
`lib/payrollFinancePlan.js`; the client vocabulary
(`payroll/utils/payeeMethods.ts`) is lockstep-tested against them.

**Rules.** `payeePaymentMethods` and `payrollRemittances` are read by
`canRunPayroll()` and written by nobody: the callables are the only writers.

**Limits and follow-ups.**
- Supplier payment methods are not ported: staff only.
- No name enquiry with the network: verification is a person's check.
- The finance queue itself is unchanged: its rules still let any signed-in
  person create or edit an item, and it has no approval step that refuses the
  person who prepared the batch. Tightening the queue is finance work.
- The reconcile step is a client write under the payroll rules.
- Not ported: QuickBooks journals for payroll and remittances.

## Decisions (confirmed by the owner, 2026-12-12)

1. **Payroll countries:** Uganda only for now; tax tables are keyed by
   country so Kenya can be added as data.
2. **Role coverage:** deferred; to be designed on ZeusOS role profiles.
3. **Payee payment methods:** ported with PR 3.
4. **Brand HR:** HR stays with the parent org.
