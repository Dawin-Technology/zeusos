/**
 * What each kind of website content holds, for the editor. The `required` flags
 * mirror REQUIRED_FIELDS in functions/src/website/lib/websiteContentPlan.js, which
 * decides; website-content-lockstep.test.ts fails when they differ.
 */

export type WebsiteContentType = 'template' | 'company' | 'project' | 'package' | 'figure' | 'person' | 'role' | 'download' | 'settings';

export type FieldDef =
  | { key: string; label: string; kind: 'text' | 'textarea' | 'date' | 'lines' | 'image'; required?: boolean; help?: string }
  | { key: string; label: string; kind: 'ref'; refType: string; required?: boolean; help?: string }
  | { key: string; label: string; kind: 'rows'; columns: { key: string; label: string }[]; required?: boolean; help?: string };

export const CONTENT_TYPE_LABELS: Record<WebsiteContentType, string> = {
  template: 'Page layout',
  company: 'Brand',
  project: 'Work',
  package: 'Package',
  figure: 'Figure',
  person: 'Person',
  role: 'Job role',
  download: 'Download',
  settings: 'Site details',
};

export const CONTENT_TYPES = Object.keys(CONTENT_TYPE_LABELS) as WebsiteContentType[];

/** A page layout has its own editor and exists once per page, so it is never started from New content. */
export const NEW_CONTENT_TYPES: WebsiteContentType[] = CONTENT_TYPES.filter((t) => t !== 'template');

export const COMPANY_LABELS: Record<string, string> = {
  'zeus-group': 'Zeus Group',
  'zeus-the-agency': 'Zeus The Agency',
  'zeus-digital': 'Zeus Digital',
  labyrinth: 'Labyrinth',
  'odd-gorilla': 'Odd Gorilla',
  'house-of-zeus': 'House of Zeus',
};

export const CONTENT_FIELDS: Record<WebsiteContentType, FieldDef[]> = {
  template: [{ key: 'pageKey', label: 'Page', kind: 'text', required: true }],
  company: [
    { key: 'headline', label: 'Headline', kind: 'text', required: true },
    { key: 'intro', label: 'Introduction', kind: 'textarea', required: true },
    { key: 'field', label: 'Field of work', kind: 'text' },
    { key: 'cta', label: 'Button text', kind: 'text' },
    { key: 'image', label: 'Image', kind: 'image' },
    { key: 'facts', label: 'Quick facts', kind: 'rows', columns: [{ key: 'k', label: 'Label' }, { key: 'v', label: 'Value' }] },
    { key: 'services', label: 'Services', kind: 'rows', columns: [{ key: 'title', label: 'Title' }, { key: 'body', label: 'Description' }] },
    { key: 'steps', label: 'How we work', kind: 'rows', columns: [{ key: 'title', label: 'Step' }, { key: 'body', label: 'Description' }] },
  ],
  project: [
    { key: 'meta', label: 'Short description', kind: 'text', required: true, help: 'One line under the title, for example "Brand campaign · Kampala".' },
    { key: 'summary', label: 'Summary', kind: 'textarea' },
    { key: 'image', label: 'Image', kind: 'image', help: 'Work without an image is left off the site.' },
    { key: 'country', label: 'Country', kind: 'text', help: 'Uganda, Kenya, Tanzania or Rwanda.' },
    { key: 'services', label: 'Services', kind: 'lines', help: 'One per line: Creative and strategy, Digital, Media, PR and influence, Production and events.' },
    { key: 'sector', label: 'Sector', kind: 'text', help: 'FMCG and food, Financial services, Health and non-profit, Automotive and industry, or Hospitality.' },
    { key: 'goal', label: 'Goal', kind: 'text', help: 'Launch, Awareness, Sales or Reputation.' },
    { key: 'award', label: 'Award', kind: 'text' },
    { key: 'result', label: 'Headline result', kind: 'text', help: 'Only a result the client has agreed to share.' },
    { key: 'challenge', label: 'The challenge', kind: 'textarea', help: 'What the client needed and why. Only what the client has agreed to share. Leave a blank line between paragraphs.' },
    { key: 'idea', label: 'The idea', kind: 'textarea', help: 'The thinking behind the work. Leave a blank line between paragraphs.' },
    { key: 'work', label: 'The work', kind: 'textarea', help: 'What was made and where it ran. A part left empty is not shown on the site.' },
    { key: 'background', label: 'Card colour', kind: 'text', help: 'A colour code such as #062b33.' },
    { key: 'textColour', label: 'Card text colour', kind: 'text', help: 'A colour code that reads clearly on the card colour.' },
    { key: 'order', label: 'Order on the page', kind: 'text', help: 'A number. Lower comes first.' },
  ],
  package: [
    { key: 'family', label: 'Type of package', kind: 'text', required: true, help: 'The group it is listed under, for example "Marketing" or "Design and video".' },
    { key: 'summary', label: 'Who it is for', kind: 'textarea', required: true, help: 'One line under the name.' },
    { key: 'items', label: 'What is included', kind: 'lines', help: 'One per line. At least one is needed.' },
    { key: 'priceUsd', label: 'Price in US dollars', kind: 'text', required: true, help: 'A whole number with no commas, for example 450.' },
    { key: 'priceUgx', label: 'Price in Uganda shillings', kind: 'text', help: 'The site offers a currency only when every published package has a price in it.' },
    { key: 'priceKes', label: 'Price in Kenya shillings', kind: 'text' },
    { key: 'unit', label: 'Billed', kind: 'text', required: true, help: 'Shown after the price, for example "a month".' },
    { key: 'costingRef', label: 'Costing this price rests on', kind: 'text', required: true, help: 'The rate card and version, or the costing sheet. Kept in ZeusOS and never shown on the site.' },
    { key: 'highlight', label: 'Highlight', kind: 'text', help: 'Write "yes" to make this the featured package.' },
    { key: 'order', label: 'Order on the page', kind: 'text', help: 'A number. Lower comes first.' },
  ],
  figure: [
    { key: 'value', label: 'Value', kind: 'text', required: true },
    { key: 'label', label: 'Label', kind: 'text', required: true },
    { key: 'source', label: 'Where the number comes from', kind: 'text', required: true },
    { key: 'asOf', label: 'Correct as of', kind: 'date', required: true },
    { key: 'order', label: 'Order on the page', kind: 'text', help: 'A number. Lower comes first.' },
  ],
  person: [
    { key: 'role', label: 'Public title', kind: 'text', required: true },
    { key: 'consentRecordedBy', label: 'Consent recorded by', kind: 'text', required: true, help: 'Who confirmed this person agreed to appear on the website.' },
    { key: 'consentDate', label: 'Consent date', kind: 'date', required: true },
    { key: 'image', label: 'Portrait', kind: 'image' },
    { key: 'order', label: 'Order on the page', kind: 'text', help: 'A number. Lower comes first.' },
  ],
  role: [
    { key: 'place', label: 'Location', kind: 'text', required: true },
    { key: 'employmentType', label: 'Type', kind: 'text', required: true, help: 'For example Full-time or Contract.' },
    { key: 'summary', label: 'Summary', kind: 'textarea', required: true },
    { key: 'closes', label: 'Closing date', kind: 'date', help: 'The role drops off the site after this date.' },
    { key: 'do', label: 'What you will do', kind: 'lines', help: 'One per line.' },
    { key: 'qualifications', label: 'Qualifications', kind: 'lines', help: 'One per line.' },
    { key: 'bring', label: 'What you will bring', kind: 'lines', help: 'One per line.' },
    { key: 'linkLabel', label: 'Link field label', kind: 'text' },
    { key: 'prompt', label: 'Short note prompt', kind: 'text' },
  ],
  download: [
    { key: 'label', label: 'Label', kind: 'text', required: true },
    { key: 'sourcePath', label: 'PDF link', kind: 'text', required: true, help: 'An https link to the PDF. The site keeps its own copy.' },
  ],
  settings: [
    { key: 'key', label: 'Detail', kind: 'text', required: true, help: 'One of: email, address, linkedin, instagram, legal-line.' },
    { key: 'value', label: 'Value', kind: 'textarea' },
  ],
};
