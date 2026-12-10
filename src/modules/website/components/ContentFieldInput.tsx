/**
 * One field of a website content form, drawn from its definition. An image is a
 * link (copy one from the Asset Library); the site keeps its own copy at build time.
 */

import { Plus, X } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Textarea } from '@/core/components/ui/textarea';
import { Label } from '@/core/components/ui/label';
import type { FieldDef } from '../constants/contentFields';

type Row = Record<string, string>;

export interface RefOption { id: string; label: string }

interface Props {
  field: FieldDef;
  value: unknown;
  disabled?: boolean;
  /** Keeps ids unique when the same field appears in several sections or blocks. */
  idPrefix?: string;
  /** What a link field can point at, by content type. */
  refOptions?: Record<string, RefOption[]>;
  onChange: (value: unknown) => void;
}

export function ContentFieldInput({ field, value, disabled, idPrefix, refOptions, onChange }: Props) {
  const id = `field-${idPrefix ? `${idPrefix}-` : ''}${field.key}`;
  const text = typeof value === 'string' ? value : '';

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {field.label}
        {field.required && <span aria-hidden="true"> *</span>}
      </Label>

      {(field.kind === 'text' || field.kind === 'date') && (
        <Input id={id} type={field.kind === 'date' ? 'date' : 'text'} value={text} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      )}

      {field.kind === 'textarea' && (
        <Textarea id={id} rows={5} value={text} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      )}

      {field.kind === 'lines' && (
        <Textarea
          id={id}
          rows={4}
          value={Array.isArray(value) ? value.join('\n') : ''}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value.split('\n'))}
          onBlur={(e) => onChange(e.target.value.split('\n').map((l) => l.trim()).filter(Boolean))}
        />
      )}

      {field.kind === 'image' && (
        <div className="flex items-center gap-3">
          {/^https:\/\//i.test(text) && <img src={text} alt="" className="h-16 w-24 rounded-md border object-cover" />}
          <Input id={id} type="url" inputMode="url" placeholder="https://…" value={text} disabled={disabled} onChange={(e) => onChange(e.target.value.trim())} />
        </div>
      )}

      {field.kind === 'ref' && (
        <select id={id} className="w-full rounded-md border bg-background px-2 py-2 text-sm" value={text} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">Not linked</option>
          {text && !(refOptions?.[field.refType] ?? []).some((o) => o.id === text) && <option value={text}>No longer published</option>}
          {(refOptions?.[field.refType] ?? []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      )}

      {field.kind === 'rows' && (
        <RowsInput columns={field.columns} rows={Array.isArray(value) ? (value as Row[]) : []} disabled={disabled} onChange={onChange} />
      )}

      {field.help && <p className="text-xs text-muted-foreground">{field.help}</p>}
    </div>
  );
}

function RowsInput({ columns, rows, disabled, onChange }: { columns: { key: string; label: string }[]; rows: Row[]; disabled?: boolean; onChange: (rows: Row[]) => void }) {
  const setCell = (i: number, key: string, cell: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: cell } : r)));
  return (
    <div className="space-y-2">
      {rows.map((row, i) => (
        <div key={i} className="flex items-start gap-2">
          {columns.map((c) => (
            <Input key={c.key} aria-label={c.label} placeholder={c.label} value={row[c.key] ?? ''} disabled={disabled} onChange={(e) => setCell(i, c.key, e.target.value)} />
          ))}
          <Button type="button" variant="ghost" size="icon" aria-label="Remove row" disabled={disabled} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onChange([...rows, {}])}>
        <Plus className="mr-1.5 h-4 w-4" />
        Add
      </Button>
    </div>
  );
}
