# Website CMS — content for the public Zeus Group website (DawinOS port)

Ported 2026-12-10 from DawinOS's Website module and reshaped for ZeusOS. It manages what the public Zeus Group website says: its pages, the brands, work, figures, people, open roles, downloads and site details. The CMS ships first; **the website is not public yet**: its Hosting site `zeusgroup-web` exists and is empty. The Cloud Build triggers were set up on 31 December 2026, and publishing is switched off (see Publish pipeline).

## The model

`website_content/{id}` is the item. It carries a frozen `published` copy (what the site builds from), `pendingVersionId`, `status`, and for HR-sourced items `source.{positionId | employeeId}`. Its `versions` subcollection holds every draft: `draft → submitted → published`, or `rejected` / `withdrawn` / `superseded`.

| Type | What it is | Where it comes from |
|---|---|---|
| `template` | one page's layout: `page--<pageKey>`, `data.sections[]` | Website → Pages |
| `company` | a brand (or the group) | Website → Content |
| `project` | a piece of work / case study. `challenge`, `idea` and `work` are optional and tell its story on the project's own page; a blank line starts a new paragraph | Website → Content |
| `package` | a priced package: the only source of prices on the site | Website → Content |
| `figure` | a number, with its source and as-of date | Website → Content |
| `download` | a file to offer | Website → Content |
| `settings` | a site detail (address, phone, social link) | Website → Settings |
| `person` | a staff profile | **HR**: the employee's Website profile card |
| `role` | a job advert | **HR**: a position posted on the website |

**Packages.** The public price is typed per currency as a whole number, and `costingRef` must say which costing it rests on. `costingRef` is staff-only: the site's build picks public fields by name, so it is never copied. A second person always approves a package; the named-approver exception does not apply. Nothing here checks the price against a rate card or a minimum margin yet: the approver does.

Pages: `home`, `about`, `approach`, the five brand pages, `work`, `careers`, `contact`, `privacy`, `terms`, and `global` (header band, footer). Which section types a page may carry, their fields, and which are locked in place is one JSON registry, byte-identical on both sides and lockstep-tested: `functions/src/website/lib/websiteSections.json` ↔ `src/modules/website/constants/websiteSections.json`.

## One write path

Rules give parent-org staff read access and **no client any write**. Every change is a callable in `functions/src/website/` (europe-west1), decided by the pure `lib/websiteContentPlan.js`:

| Callable | What it does |
|---|---|
| `saveWebsiteDraft` | creates the item or its working draft; records everyone who edits it in `editorUids` |
| `discardWebsiteDraft` | drops an unsubmitted draft |
| `submitWebsiteContent` | checks the required fields and section references, then asks for approval |
| `decideWebsiteContent` | approve (the version becomes `published`) or send back with a reason |
| `unpublishWebsiteContent` | takes an item off the site at once |

**Nobody approves a version they worked on** — creator, any editor, or submitter. One exception: the approver an admin names in Website → Settings (`systemSettings/websiteForms.advertApproverUid`) may approve their own page layout, HR-sourced role or HR-sourced person; the version is stamped `selfApprovedAs: 'named_approver'`. Coming off the site never waits for a reviewer.

Access is parent-org: `websiteEditor()` in `websiteAccess.js` is `assertStaffCaller` + `assertParentOrgPrincipal`; the routes sit behind `ParentOrgGuard`; the manifest entry is in the PARENT list only.

## Publish pipeline

**Nothing goes public until an admin turns it on** in Website → Settings (`systemSettings/websiteLaunch.publicSite`, exactly `true`). While it is off, no build is started, whatever asked for it. The website's own live build reads the same switch and stops when it is off or missing, so a build started from Google Cloud or a Mac is held too. Previews are not affected. Turning it off stops updates; it does not take down a site that is already public.

`onWebsiteContentPublishedChange` (a `published` copy changed), `publishWebsiteNow` (the button) and `scheduledWebsiteRebuild` (00:05 Africa/Kampala, so closing dates take effect) ask Cloud Build to run the `zeus-website-publish` trigger; one build at a time, a request during a build is queued once. `onWebsiteBuildEvent` (Pub/Sub `cloud-builds`) writes the outcome to `website_publish/status`, which Website → Settings shows. `previewWebsiteDraft` runs `zeus-website-preview` for one unapproved version onto a Hosting preview channel.

One-time setup, once the website repository exists: `WEBSITE_REPO_OWNER=… WEBSITE_REPO_NAME=… bash scripts/website-publish/setup.sh` (service account, GitHub connection, both triggers). The site's build reads `website_content` where `published` is set.

## Public forms

Two HTTPS functions the website posts to. Both check the origin against `WEBSITE_ORIGINS` (`lib/websiteFormPlan.js`), carry a honeypot, and are rate-limited per address (`website_form_rate_limits`; 10 enquiries / 5 applications an hour).

- **`websiteEnquiry`** — stores `website_enquiries/{key}` (the key dedupes a double submit), creates a CRM lead `crm_leads/lead_web_<key>` (source `INBOUND`, stage `PROSPECT`, `interestedBrandId` from the form) with the message as its first activity, and sends a bell notice to the triage owner named in Website → Settings, or to parent-org staff when nobody is named.
  The two-step form also sends `enquiryId` (made once per page, repeated on every retry), services, country, budget, the chosen package and both consents. They are kept as `brief` on the enquiry and `website` on the lead, and written out in the lead's notes. With an `enquiryId`, consent to reply is required and the dedupe key covers the whole answer, so a retry is one lead and a changed answer is a new one. An email **or** a phone number is enough. The package is compared with the one published now: `package.matches: false` means the visitor saw a different price, and the notes say to check before quoting. Leads are tagged `country:<UG|KE|TZ|RW>`; routing by country is not built, so every enquiry goes to the triage owner.
  `scheduledWebsiteEnquiryRetention` (01:45 Africa/Kampala) deletes an enquiry with its lead, activities and bell notices once the period after the last contact has passed. **It is off until an admin chooses the period** in Website → Settings (`enquiryRetentionMonths`: 6 / 12 / 24 / 36), which must match the website's privacy notice. Contact is the enquiry itself or a logged call, email or meeting; notes, tasks and stage changes do not count. An enquiry that ever moved past `PROSPECT` became a deal and is kept, even if lost or moved back since; one lost straight from `PROSPECT` is not. Someone who asked for marketing emails is reduced to their address, the brand and the proof of consent, in `website_enquiries`; nothing sends those emails or records an unsubscribe yet. Not covered: leads added by hand, and memos written about a deal.
- **`websiteApplication`** — takes the careers form and a CV (≤ 5 MB; PDF, Word or an image, checked by content, not by extension), stores the CV at `job-applications/{id}/cv.<ext>` (closed to every client) and the row in `job_applications` with reference `ZG-0001…`, links it to its position, and notifies parent-org staff. `getJobApplicationCvUrl` hands a 5-minute signed link. `scheduledJobApplicationRetention` deletes each application and its CV on its `deleteAfterMs` (3 / 6 / 12 / 24 months, default 6 — the careers form states it), and clears expired rate-limit records.

No email is sent: ZeusOS has no email outbox yet (port stream N). Notices go to the bell.

## Careers (HR Central)

`job_positions/{id}` — `/hr/positions`, `/hr/positions/:id`, `/hr/applications`. Callables in `functions/src/hr-central/job-positions.js`, policy in `lib/jobPositionPlan.js`: `saveJobPosition` (numbers `JOB-<ZG|ZTA|ZD|LAB|OG|HOZ>-<YYYY>-<NNN>` from the closed `careers_counters`), `setJobPositionStatus` (`draft → open → closed | filled`), `setJobPositionPosted`, `linkJobApplication`.

HR owns the position; the advert is a copy. `onJobPositionAdvertSync` submits `role--<positionId>` for approval when an open position is posted or its wording changes, and removes it **at once** when the position closes, fills or is taken off. `onJobAdvertChanged` copies the advert's state back onto the position; `scheduledJobPositionClosing` (00:15) closes positions past their closing date.

## Staff profiles

The **Website profile** card on an employee (`employees/{id}.websiteProfile`): consent, show on the website, name / role / bio overrides, tier (leadership · team), order, profile link, portrait address. `websitePersonSync` turns it into `person--<employeeId>` and submits it for approval; it publishes nothing unless consent **and** the switch are both true and the person is still employed (active, probation, on leave, notice period), and it removes the person at once when any of those stops holding. `employees.websiteState` shows where it stands. The rules let only parent-org staff change `websiteProfile` / `websiteState`.

## Rules

`website_content/{document=**}`, `website_publish`, `job_positions`, `job_applications`: read `isParentOrgPrincipal()`, no write. `website_enquiries`, `website_form_rate_limits`, `careers_counters`: no match block (closed). Storage `job-applications/**`: closed. Tests: `src/testing/rules/website-cms.test.ts`.

## Not ported

The in-app visual preview (a CSS twin of the Dawin site — the Zeus site has no design yet; the preview build covers it once the site exists), the media picker (an image field takes an https address), the case-study-from-project snapshot, per-module access grants, the role library and AI advert writer, the internal job description and its PDF, the Shopify team-member sync, and the inbox emails.

## To confirm before go-live

These were chosen without a Zeus website to read them from; each is one constant:

- Form origins — `WEBSITE_ORIGINS` in `functions/src/website/lib/websiteFormPlan.js`: `zeusgroup-web.web.app` / `.firebaseapp.com`, `zeusgroup.co.ug`, `www.zeusgroup.co.ug`, `zeusgroup.org`, `www.zeusgroup.org`. The approved architecture uses `zeusgroup.org`; drop the others if they are not the group's.
- Labyrinth is shown on the site as Zeus Studio: `BRANDS` in the website's `scripts/content.mjs` and `src/lib/intake.js`.
- Hosting site `zeusgroup-web` — `HOSTING_SITE` in `websitePublish.js` and `SITE` in the setup script.
- Trigger names `zeus-website-publish` / `zeus-website-preview` — `lib/websitePublishPlan.js` and the setup script.
- Page list and section types — the registry JSON (both copies). `approach` ("Our approach") stands where DawinOS had its own philosophy page; `work` is new.
- Application reference prefix `ZG-` — `lib/websiteApplicationPlan.js`.

## Follow-ups

1. Land the website in its GitHub repository, with its `cloudbuild.yaml` and `cloudbuild.preview.yaml`. The build reads published `package`, `project` and `person` items, and its form posts to `websiteEnquiry`. Still to connect: page layouts, brands, figures, roles, downloads and settings, and a careers form posting to `websiteApplication`.
2. Done 31 December 2026: `scripts/website-publish/setup.sh`. The setup gave Google's Cloud Build agent `secretmanager.admin` on the whole project; narrow it to the GitHub connection's secret.
3. Seed the page templates (each page opens in the editor with its locked sections when it has none, so this is a convenience).
4. A media picker over the Asset Library for image fields and portraits.
5. Email to the applicant and the triage owner once stream N lands.
