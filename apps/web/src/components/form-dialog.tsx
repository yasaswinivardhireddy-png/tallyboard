import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useReturnFocus } from '@/hooks/use-return-focus';

type Field = { name: string; label: string; value: string; isOptional?: boolean; maxLength: number };

type Props = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
  description: string;
  fields: readonly Field[];
  submitLabel: string;
  isPending?: boolean;
  error?: Error | null;
  onSubmit: (values: Record<string, string>) => void;
  /** The id of the element that gets the focus afterwards. By default it is the one that had it before. */
  returnFocusTo?: string | undefined;
  children?: ReactNode;
};

/** A dialog with a few text fields. Errors are written next to the field and read out when they appear. */
export function FormDialog({
  isOpen,
  onOpenChange,
  title,
  description,
  fields,
  submitLabel,
  isPending = false,
  error,
  onSubmit,
  returnFocusTo,
  children,
}: Props) {
  const id = useId();
  const returnFocus = useReturnFocus(returnFocusTo);
  const [missing, setMissing] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(fields.map((field) => [field.name, String(form.get(field.name) ?? '').trim()]));
    const empty = fields.find((field) => !field.isOptional && !values[field.name]);
    setMissing(empty?.name ?? null);
    if (empty) {
      document.getElementById(`${id}-${empty.name}`)?.focus();
      return;
    }
    onSubmit(values);
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        setMissing(null);
        onOpenChange(open);
      }}
    >
      <DialogContent {...returnFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="flex flex-col gap-4">
          {children}
          {fields.map((field) => {
            const isMissing = missing === field.name;
            return (
              <div key={field.name} className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-${field.name}`}>
                  {field.label}
                  {field.isOptional && <span className="font-normal text-muted-foreground">(optional)</span>}
                </Label>
                <Input
                  id={`${id}-${field.name}`}
                  name={field.name}
                  defaultValue={field.value}
                  maxLength={field.maxLength}
                  autoComplete="off"
                  required={!field.isOptional}
                  aria-invalid={isMissing}
                  aria-describedby={isMissing ? `${id}-${field.name}-error` : undefined}
                />
                {isMissing && (
                  <p id={`${id}-${field.name}-error`} role="alert" className="text-sm text-destructive">
                    Enter a {field.label.toLowerCase()}.
                  </p>
                )}
              </div>
            );
          })}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error.message}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Saving…' : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
