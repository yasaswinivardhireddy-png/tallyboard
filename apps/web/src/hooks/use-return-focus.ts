import { useRef } from 'react';

/**
 * Gives the focus back to where it was when a dialog closes. Radix only does that for a dialog with its own trigger,
 * and these are opened from other places. A menu item is gone by then, so an id can name its menu button instead.
 */
export function useReturnFocus(elementId?: string) {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement as HTMLElement | null;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const target = elementId ? document.getElementById(elementId) : opener.current;
      target?.focus();
    },
  };
}
