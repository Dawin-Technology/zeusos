# Record pages

How a page about one record (a person, a deal, a roster entry) is put together.
Three pages use this today: the staff profile, the talent profile and the CRM
deal page.

## The frame

`src/shared/components/record-shell/` holds the pieces every record page
shares. The frame comes from DawinOS's deal and sales-order workbench, drawn
with ZeusOS tokens and Tailwind (ZeusOS has none of DawinOS's `.po2-*` /
`.lp2-*` stylesheets).

| Piece | What it is |
|---|---|
| `RecordPage`, `RecordColumns` | The page and its two columns: the work on the left, a 320px rail on the right. Below 1024px the rail drops under the work (`railFirst` lifts it above). |
| `RecordHeader` | Back link, avatar or initials, the name as an `<h2>` (the top bar's crumb is the `<h1>`), status chips, one line of facts, and the actions. Actions wrap under the name on a phone. |
| `RecordFacts` | The four to six figures a person reads first. Two across on a phone. |
| `RecordLifecycle` | A stage bar. `offRamp` draws an exit (a lost deal) beside the stages. |
| `RecordTabs`, `RecordTabPanel`, `useRecordTab` | Sections whose choice lives in the URL as `?tab=`, so a link opens the section it was copied from. The strip scrolls sideways on a phone. An unknown or hidden tab name falls back to the first tab. |
| `RecordPanel`, `RecordKv`, `RecordKvList` | A titled card and its key/value rows. An empty value reads as a dash. |
| `NextActionsPanel` | The top of the rail: what moves the record forward, most urgent first, each with one button. |
| `RecordLoading`, `RecordUnavailable` | The loading skeleton, and the two ways a record can be absent: `missing` (no such record) and `error` (the read failed, with the reason and Try again). Never show a failed read as "not found". |
| `recordDates.ts` | `toRecordDate`, `formatRecordDate`, `formatRelativeDays`, `formatTenure`. A missing date is `null`, never today. |

## Container and view

Each page is two files:

- **The container** (the routed page) reads Firestore, owns dialogs that call
  services or callables, and turns failures into toasts.
- **The view** takes the data and a set of acts as props and draws. It imports
  no Firestore. Each act returns a promise that rejects with a sentence the
  view can show.

A page that needs a signed-in session cannot be opened with data under the dev
auth bypass, so the view's render tests are how these pages are checked. A view
that reads for itself cannot be tested that way.

A section that reads or writes for itself (the payroll panels on a staff
profile) is handed to the view as a slot.

## The three pages

### Staff profile: `/hr/employees/:employeeId`

`src/pages/hr/EmployeeDetailPage.tsx` (container) and
`src/modules/hr-central/components/employees/profile/` (view and helpers).

`/admin/users/:userId` is the same person's platform account (role and module
access), not their staff record. Each links to the other.

What is drawn follows `resolveProfileAccess`:

| Viewer | Sees |
|---|---|
| Anyone signed in | The directory view: role, contact, reporting line, employment, leave balance, skills. |
| Parent-org staff | Also personal details, emergency contact, company split, website profile, the Payroll, History and System access sections, Edit and Request leave. |
| Admin, owner, super-user | Also the standing actions (confirm, change status, promote or transfer, end employment, final settlement, reinstate), pay revisions and the user-account card. |

This only decides what the page draws. The rules and the HR callables decide
what a person may read or change, and standing still moves only through
`employeeLifecycleAction`.

The History section reads `employees/{id}/audit`. It prints a before and after
value only for standing and position fields (`PRINTABLE_FIELDS` in
`employeeProfile.ts`); for any other field it says that the field changed and
who changed it.

### Talent profile: `/talent/:profileId`

`TalentProfilePage` (container), `TalentProfileView`, `talentSummary`.

Contracts and invoices are tabs of the profile; `/talent/:profileId/contracts`
redirects to `?tab=contracts`. A blocked person shows a banner and cannot be
given a new contract from the page. Bank details are not shown. A stored file
reference is a link only when it is an `https` address.

### Deal: `/crm/:leadId`

`LeadDetailPage` (container), `LeadDetailView`, `leadSignals`.

ZeusOS has no separate deals collection: the deal is the lead (`crm_leads`).
The page is DawinOS's deal workbench re-pointed at it: the pipeline as a stage
bar, the outcomes in the header, and a rail topped by next actions.

`leadSignals(lead, now)` returns the checklist (a contact, a value, an owner, a
dated next step, a pitch), the health label derived from it, and the ordered
next actions. The badge and the panel read the same result. The checklist is
advice: the service's transition table is the only rule about which stage
follows which.

A won deal offers **Create client**, which opens `/clients/new?fromLead=<id>`
with the name and currency filled in; saving the client records it on the lead
(`linkLeadToClient`). Marking a deal lost asks for a reason first.

Not ported from DawinOS, because ZeusOS has no such records: design projects,
sales orders, site visits, the WhatsApp thread and quote lines on the deal.

## Money on leads and talent

`crm_leads.estimatedValueMinor` and the talent `*Minor` fields are stored as
the major amount times 100 for every currency, shillings included. That is not
the currency's own minor unit, so `formatMinor` misreads them. Use `leadMoney`
and `talentMoney`, which read the value back the way the forms wrote it.
