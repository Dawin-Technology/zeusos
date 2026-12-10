# HR port from DawinOS

ZeusOS forked DawinOS at `80364790`; DawinOS HR kept moving. This page records
what was brought across, how it was reshaped for Zeus Group, and what was left.
The port is a stack of three PRs. **PR 1 (people and leave) is this page's
subject**; PR 2 and PR 3 are planned below.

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

## Planned

**PR 2, payroll engine:** editable tax tables keyed by country, LST by
instalment, salary revisions and arrears, pay movement, leaver and
multi-stint proration, final settlement on the payslip, year-to-date fix,
period lock, advance schedules; routes for the batch and monthly-run pages;
pay moved behind callables and off the client-writable employee record.

**PR 3, payroll to finance:** disbursement to the expenditure queue,
statutory remittances, consultant fees with withholding, batch PDF.

## Open questions

1. **Payroll countries.** DawinOS computes Uganda only (PAYE, NSSF, LST).
   Proposed: Uganda now, tax configuration keyed by country so Kenya can be
   added as data.
2. **Role coverage.** Proposed: defer.
3. **Payee payment methods.** PR 3 needs the finance payee-method services
   ZeusOS lacks. Proposed: port them with PR 3.
4. **Brand HR.** Should a brand lead edit their own people's records, or does
   HR stay with the parent org? PR 1 assumes the parent org.
