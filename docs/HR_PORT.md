# HR port from DawinOS

ZeusOS forked DawinOS at `80364790`; DawinOS HR kept moving. This page records
what was brought across, how it was reshaped for Zeus Group, and what was left.
The port is a stack of three PRs: PR 1 people and leave, PR 2 the payroll
engine, PR 3 payroll to finance (planned below).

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
under those rules, as in DawinOS; it was not rebuilt as callables. Salary
itself still lives in `employees.customFields` and is set through the
employee form or the transfer action, which only parent-org staff can use,
but which any signed-in user can still read on the employee record. Moving
pay off the readable record and the engine behind callables is the main
follow-up.

**Not in PR 2:** payroll PDF report formats (ZeusOS has no report-format
settings; the built-in look applies), QuickBooks payroll journals.

## Planned

**PR 3, payroll to finance:** disbursement of net pay to the finance
expenditure queue, statutory remittances, consultant fees with withholding,
batch PDF. Needs the finance payee payment methods, ported with it.

## Decisions (confirmed by the owner, 2026-12-12)

1. **Payroll countries:** Uganda only for now; tax tables are keyed by
   country so Kenya can be added as data.
2. **Role coverage:** deferred; to be designed on ZeusOS role profiles.
3. **Payee payment methods:** ported with PR 3.
4. **Brand HR:** HR stays with the parent org.
