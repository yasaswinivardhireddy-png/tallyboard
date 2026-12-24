import { XIcon } from 'lucide-react';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

type Toast = { message: string; action?: { label: string; run: () => void } };

const ToastContext = createContext<(toast: Toast) => void>(() => {});
export const useToast = () => useContext(ToastContext);

const SECONDS = 10;

/**
 * Shows one short message at a time and reads it out without moving the focus. The countdown stops while a person
 * points at the message or has the focus in it, so nobody has to hurry to press "Undo".
 */
export function Toaster({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(Toast & { id: number }) | null>(null);
  const [isHeld, setIsHeld] = useState(false);
  const nextId = useRef(1);
  const show = useCallback((next: Toast) => setToast({ ...next, id: nextId.current++ }), []);

  useEffect(() => {
    if (!toast || isHeld) return;
    const timer = setTimeout(() => setToast(null), SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [toast, isHeld]);

  const close = () => {
    setToast(null);
    setIsHeld(false);
  };

  return (
    <ToastContext value={show}>
      {children}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center"
        onPointerEnter={() => setIsHeld(true)}
        onPointerLeave={() => setIsHeld(false)}
        onFocus={() => setIsHeld(true)}
        onBlur={() => setIsHeld(false)}
      >
        {toast && (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-center gap-2 rounded-lg bg-foreground py-1.5 pr-1.5 pl-4 text-sm text-background shadow-lg"
          >
            <span>{toast.message}</span>
            {toast.action && (
              <Button
                size="sm"
                variant="link"
                className="font-semibold text-background underline"
                onClick={() => {
                  toast.action?.run();
                  close();
                }}
              >
                {toast.action.label}
              </Button>
            )}
            <Button
              size="icon-sm"
              variant="ghost"
              className="hover:bg-background/15 hover:text-background"
              aria-label="Close message"
              onClick={close}
            >
              <XIcon />
            </Button>
          </div>
        )}
      </div>
    </ToastContext>
  );
}
