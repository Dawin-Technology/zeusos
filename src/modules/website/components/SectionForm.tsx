/**
 * The settings and blocks of one section, drawn from the registry.
 */

import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { SECTION_TYPES, type PageSection } from '../constants/websiteSections';
import { ContentFieldInput, type RefOption } from './ContentFieldInput';

interface Props {
  section: PageSection;
  disabled?: boolean;
  refOptions: Record<string, RefOption[]>;
  onChange: (section: PageSection) => void;
}

export function SectionForm({ section, disabled, refOptions, onChange }: Props) {
  const type = SECTION_TYPES[section.type];
  if (!type) return <p className="text-sm text-destructive">Unknown section type: {section.type}</p>;
  const blocks = section.blocks ?? [];
  const setBlocks = (next: Record<string, unknown>[]) => onChange({ ...section, blocks: next });
  const swap = (i: number, j: number) => {
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    setBlocks(next);
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">{type.label}</h2>
        {type.source && <p className="text-sm text-muted-foreground">{type.source}</p>}
        {type.locked && <p className="text-sm text-muted-foreground">This section can be reworded, but it stays on the page.</p>}
      </div>

      {type.settings.map((field) => (
        <ContentFieldInput
          key={field.key}
          idPrefix={section.id}
          field={field}
          value={section.settings?.[field.key]}
          disabled={disabled}
          refOptions={refOptions}
          onChange={(v) => onChange({ ...section, settings: { ...section.settings, [field.key]: v } })}
        />
      ))}

      {type.blocks && (
        <div className="space-y-3 border-t pt-4">
          <h3 className="text-sm font-semibold">{type.blocks.label}s</h3>
          {type.blocks.help && <p className="text-xs text-muted-foreground">{type.blocks.help}</p>}
          {blocks.map((block, i) => (
            <div key={i} className="space-y-3 rounded-md border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{type.blocks?.label} {i + 1}</span>
                {!disabled && (
                  <span className="flex gap-1">
                    <Button type="button" variant="ghost" size="icon" aria-label={`Move ${i + 1} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ChevronUp className="h-4 w-4" /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Move ${i + 1} down`} disabled={i === blocks.length - 1} onClick={() => swap(i, i + 1)}><ChevronDown className="h-4 w-4" /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${i + 1}`} onClick={() => setBlocks(blocks.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
                  </span>
                )}
              </div>
              {type.blocks?.fields.map((field) => (
                <ContentFieldInput
                  key={field.key}
                  idPrefix={`${section.id}-${i}`}
                  field={field}
                  value={block[field.key]}
                  disabled={disabled}
                  refOptions={refOptions}
                  onChange={(v) => setBlocks(blocks.map((b, j) => (j === i ? { ...b, [field.key]: v } : b)))}
                />
              ))}
            </div>
          ))}
          {!disabled && (
            <Button type="button" variant="outline" size="sm" onClick={() => setBlocks([...blocks, {}])}>
              <Plus className="mr-1.5 h-4 w-4" />Add {type.blocks.label.toLowerCase()}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
