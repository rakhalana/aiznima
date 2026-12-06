import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface SegmentedTabOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
}

interface SegmentedTabsProps<T extends string = string> {
  options: ReadonlyArray<SegmentedTabOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  panelId?: string;
  variant?: 'segmented' | 'pill';
  size?: 'sm' | 'md';
  className?: string;
  tabClassName?: string;
  stretch?: boolean;
}

export function handleTablistKeyDown<T extends string>(
  event: KeyboardEvent<HTMLElement>,
  items: ReadonlyArray<T>,
  currentValue: T,
  onSelect: (nextValue: T) => void,
  container?: HTMLElement | null,
): void {
  if (items.length === 0) {
    return;
  }

  const currentIdx = Math.max(0, items.indexOf(currentValue));
  let nextIdx: number | null = null;

  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      nextIdx = (currentIdx + 1) % items.length;
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
      nextIdx = (currentIdx - 1 + items.length) % items.length;
      break;
    case 'Home':
      nextIdx = 0;
      break;
    case 'End':
      nextIdx = items.length - 1;
      break;
    default:
      return;
  }

  event.preventDefault();
  const nextValue = items[nextIdx]!;
  onSelect(nextValue);

  const tablistEl = container ?? event.currentTarget.closest('[role="tablist"]');
  if (tablistEl) {
    const tabButtons = tablistEl.querySelectorAll<HTMLElement>('[role="tab"]');
    tabButtons[nextIdx]?.focus();
  }
}

export function SegmentedTabs<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  panelId,
  variant = 'segmented',
  size = 'md',
  className = '',
  tabClassName = '',
  stretch = false,
}: SegmentedTabsProps<T>) {
  const baseId = useId();
  const listRef = useRef<HTMLDivElement | null>(null);
  const values = options.map((o) => o.value);

  const containerClass =
    variant === 'pill'
      ? 'no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1'
      : 'inline-flex rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1';

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`${containerClass} ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const padding = size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs';
        const styleClass =
          variant === 'pill'
            ? active
              ? 'shrink-0 rounded-full border border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
              : 'shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            : active
              ? 'rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-token-xs'
              : 'rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]';

        return (
          <button
            key={opt.value}
            id={`${baseId}-tab-${opt.value}`}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            aria-controls={active && panelId ? panelId : undefined}
            onClick={() => onChange(opt.value)}
            onKeyDown={(event) =>
              handleTablistKeyDown(event, values, value, onChange, listRef.current)
            }
            className={`inline-flex items-center justify-center gap-1.5 font-semibold transition-crisp focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              stretch ? 'flex-auto whitespace-nowrap' : ''
            } ${padding} ${styleClass} ${tabClassName}`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.badge !== undefined ? (
              <span className="tabular-nums rounded-md bg-[var(--bg-canvas)]/80 px-1.5 py-0.5 text-[10px] font-bold">
                {opt.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
