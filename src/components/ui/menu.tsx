import * as React from 'react';
import * as DM from '@radix-ui/react-dropdown-menu';
import * as T from '@radix-ui/react-tooltip';
import * as Tabs from '@radix-ui/react-tabs';
import * as P from '@radix-ui/react-popover';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

export const DropdownMenu = DM.Root;
export const DropdownMenuTrigger = DM.Trigger;
export function DropdownMenuContent({ className, align = 'end', ...p }: DM.DropdownMenuContentProps) {
  return (
    <DM.Portal>
      <DM.Content align={align} sideOffset={6} className={cn('z-50 min-w-[11rem] overflow-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg', className)} {...p} />
    </DM.Portal>
  );
}
export function DropdownMenuItem({ className, destructive, ...p }: DM.DropdownMenuItemProps & { destructive?: boolean }) {
  return (
    <DM.Item
      className={cn(
        'relative flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-secondary data-[disabled]:opacity-50 [&_svg]:size-4',
        destructive && 'text-destructive',
        className,
      )}
      {...p}
    />
  );
}
export const DropdownMenuSeparator = () => <DM.Separator className="-mx-1 my-1 h-px bg-border" />;
export const DropdownMenuLabel = ({ children }: { children: React.ReactNode }) => (
  <DM.Label className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{children}</DM.Label>
);

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export function PopoverContent({ className, align = 'end', ...p }: P.PopoverContentProps) {
  return (
    <P.Portal>
      <P.Content align={align} sideOffset={8} className={cn('z-50 rounded-lg border bg-popover text-popover-foreground shadow-lg outline-none', className)} {...p} />
    </P.Portal>
  );
}

export const TooltipProvider = T.Provider;
export function Tooltip({ content, children }: { content: React.ReactNode; children: React.ReactNode }) {
  return (
    <T.Root delayDuration={200}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content sideOffset={6} className="z-50 max-w-xs rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground shadow-md dark:bg-secondary dark:text-foreground">
          {content}
          <T.Arrow className="fill-primary dark:fill-secondary" />
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
export function InfoTip({ content, label = 'More information' }: { content: React.ReactNode; label?: string }) {
  return (
    <Tooltip content={content}>
      <button type="button" aria-label={label} className="inline-flex text-muted-foreground hover:text-foreground">
        <Info className="h-3.5 w-3.5" />
      </button>
    </Tooltip>
  );
}

export const TabsRoot = Tabs.Root;
export const TabsContent = Tabs.Content;
export function TabsList({ className, ...p }: Tabs.TabsListProps) {
  return <Tabs.List className={cn('inline-flex h-9 items-center rounded-lg bg-secondary p-1 text-muted-foreground', className)} {...p} />;
}
export function TabsTrigger({ className, ...p }: Tabs.TabsTriggerProps) {
  return (
    <Tabs.Trigger
      className={cn('inline-flex h-7 items-center justify-center whitespace-nowrap rounded-md px-3 text-xs font-medium transition-all data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm', className)}
      {...p}
    />
  );
}

/** Small segmented control used for period switches. */
export function Segmented<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-9 items-center rounded-lg bg-secondary p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('h-7 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-all sm:px-3', value === o.value && 'bg-card text-foreground shadow-sm')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
