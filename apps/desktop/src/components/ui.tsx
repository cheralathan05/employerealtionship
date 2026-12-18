import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import React from 'react';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.2)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'amber' | 'emerald';
  size?: 'sm' | 'md' | 'lg';
}) {
  const variants = {
    primary: 'bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400',
    secondary:
      'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-cyan-500/45',
    ghost:
      'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
    danger: 'bg-rose-500/15 text-rose-300 border border-rose-500/35 hover:bg-rose-500/25',
    amber: 'bg-amber-500/15 text-amber-200 border border-amber-500/35 hover:bg-amber-500/25',
    emerald:
      'bg-emerald-500/15 text-emerald-200 border border-emerald-500/35 hover:bg-emerald-500/25',
  };
  const sizes = {
    sm: 'h-8 px-3 text-xs rounded-md',
    md: 'h-9 px-3.5 text-xs rounded-lg',
    lg: 'h-10 px-4 text-sm rounded-lg',
  };

  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-cyan-500/70 focus:outline-none focus:ring-1 focus:ring-cyan-500/35 transition-colors',
        className,
      )}
      {...props}
    />
  );
}

export function SelectInput({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] focus:border-cyan-500/70 focus:outline-none',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: 'neutral' | 'cyan' | 'emerald' | 'amber' | 'rose';
  className?: string;
  children: React.ReactNode;
}) {
  const tones = {
    neutral: 'bg-slate-800/80 text-slate-300 border-slate-700/80',
    cyan: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30',
    emerald: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30',
    amber: 'bg-amber-500/12 text-amber-300 border-amber-500/30',
    rose: 'bg-rose-500/12 text-rose-300 border-rose-500/30',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon,
  accent,
  onClick,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: React.ReactNode;
  accent?: 'cyan' | 'emerald' | 'amber' | 'rose' | 'neutral';
  onClick?: () => void;
}) {
  const dots = {
    cyan: 'bg-cyan-400',
    emerald: 'bg-emerald-400',
    amber: 'bg-amber-400',
    rose: 'bg-rose-400',
    neutral: 'bg-slate-400',
  };
  const card = (
    <Card
      className={cn(
        'p-4 flex flex-col justify-between gap-1.5 text-left transition-colors',
        onClick && 'hover:border-cyan-500/45 cursor-pointer',
      )}
    >
      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
        <span className="flex items-center gap-2">
          {accent && <span className={cn('h-1.5 w-1.5 rounded-full', dots[accent])} />}
          {label}
        </span>
        {icon && <span className="text-[var(--text-muted)]">{icon}</span>}
      </div>
      <div className="text-xl font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
        {value}
      </div>
      {sublabel && <div className="text-[11px] text-[var(--text-muted)]">{sublabel}</div>}
    </Card>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className="text-left w-full cursor-pointer">
        {card}
      </button>
    );
  }
  return card;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/40 px-6 py-10 text-center">
      <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
        <Inbox className="h-4 w-4" />
      </div>
      <div className="text-sm font-semibold text-[var(--text-primary)]">{title}</div>
      <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/5 px-6 py-8 text-center">
      <AlertTriangle className="mb-2 h-5 w-5 text-rose-400" />
      <p className="text-xs font-medium text-rose-200">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </Button>
      )}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl animate-panel">
        <div className="flex items-start justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Esc
          </button>
        </div>
        <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
