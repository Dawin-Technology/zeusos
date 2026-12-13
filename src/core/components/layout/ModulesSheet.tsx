/**
 * The All-modules sheet: every sidebar entry as a tile, grouped the way the
 * sidebar groups them (Today · Commercial · Delivery · Operations · System),
 * plus the Group shared services. A bottom sheet with a grab handle on a
 * phone; a centred dialog from 641px. The difference is CSS (nav.css). Opened
 * by the tab bar's Modules tab. Hand-ported from DawinOS.
 *
 * The blocks come from the same resolved manifest the sidebar renders, so the
 * sheet can never offer a module the sidebar would not.
 *
 * Radix Dialog gives it the focus trap, Esc and the scroll lock; it also
 * closes itself on ANY route change, because a sheet left open over the page
 * just chosen reads as the tap not having worked.
 */
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { getIconByName } from '@/shared/utils/iconMap';
import type { NavItem } from '@/config/navigation.unified';
import { cn } from '@/shared/lib/utils';

export interface ModulesSheetBlock {
  id: string;
  label: string;
  items: NavItem[];
}

export interface ModulesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blocks: ModulesSheetBlock[];
  isActiveItem: (item: NavItem) => boolean;
  navTarget: (item: NavItem) => string;
}

export function ModulesSheet({ open, onOpenChange, blocks, isActiveItem, navTarget }: ModulesSheetProps) {
  const { pathname, search } = useLocation();

  // Closes on navigation, whichever link did it (not on the first render: a
  // sheet mounted open stays open).
  const address = `${pathname}${search}`;
  const lastAddress = useRef(address);
  useEffect(() => {
    if (lastAddress.current === address) return;
    lastAddress.current = address;
    onOpenChange(false);
  }, [address, onOpenChange]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="msheet-scrim" />
        <DialogPrimitive.Content className="msheet" aria-describedby={undefined} data-testid="modules-sheet">
          <div className="msheet-grab" aria-hidden="true" />
          <div className="msheet-head">
            <DialogPrimitive.Title asChild>
              <b>Modules</b>
            </DialogPrimitive.Title>
            <DialogPrimitive.Close className="msheet-close" aria-label="Close">
              <X size={16} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          <div className="msheet-body">
            {blocks
              .filter((b) => b.items.length > 0)
              .map((block) => (
                <section key={block.id} aria-label={block.label}>
                  <h6>{block.label}</h6>
                  <div className="msheet-grid">
                    {block.items.map((item) => {
                      const Icon = getIconByName(item.icon);
                      const on = isActiveItem(item);
                      return (
                        <Link
                          key={item.id}
                          to={navTarget(item)}
                          className={cn('msheet-tile', on && 'on')}
                          aria-current={on ? 'page' : undefined}
                          // A second tap on the page you are on changes no route,
                          // so the effect above would leave the sheet open.
                          onClick={() => onOpenChange(false)}
                        >
                          <i>{Icon && <Icon size={18} aria-hidden="true" />}</i>
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ))}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default ModulesSheet;
