import type { QuerySpec, Widget } from '@tallyboard/core';
import { ArrowLeftIcon, ArrowRightIcon, ChartNoAxesCombinedIcon, EllipsisVerticalIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { specLink } from '@/lib/url-state';

const SIZES: Record<Widget['size'], string> = { small: 'Small', medium: 'Half width', large: 'Full width' };

/** Lets a dialog that was opened from the menu give the focus back to its button. */
export const menuId = (widget: Widget) => `options-${widget.id}`;

type Props = {
  widget: Widget;
  /** The query on screen, with the dates and filters of the dashboard. */
  spec: QuerySpec;
  isFirst: boolean;
  isLast: boolean;
  onMove: (step: -1 | 1) => void;
  onResize: (size: Widget['size']) => void;
  onRename: () => void;
  onRemove: () => void;
};

/** Everything that can be done to a chart. Moving works from here, so nobody needs to be able to drag (WCAG 2.5.7). */
export function WidgetMenu({ widget, spec, isFirst, isLast, onMove, onResize, onRename, onRemove }: Props) {
  const navigate = useNavigate();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button id={menuId(widget)} variant="ghost" size="icon-sm" aria-label={`Options for "${widget.title}"`}>
          <EllipsisVerticalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={() => void navigate(specLink(spec))}>
          <ChartNoAxesCombinedIcon />
          Open in Explore
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onRename}>
          <PencilIcon />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem disabled={isFirst} onSelect={() => onMove(-1)}>
          <ArrowLeftIcon />
          Move earlier
        </DropdownMenuItem>
        <DropdownMenuItem disabled={isLast} onSelect={() => onMove(1)}>
          <ArrowRightIcon />
          Move later
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Size</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={widget.size} onValueChange={(size) => onResize(size as Widget['size'])}>
          {Object.entries(SIZES).map(([size, label]) => (
            <DropdownMenuRadioItem key={size} value={size}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onRemove}>
          <Trash2Icon />
          Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
