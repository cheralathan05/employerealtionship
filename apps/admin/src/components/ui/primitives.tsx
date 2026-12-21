'use client';

import { AlertTriangle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import React from 'react';
import { cn } from '@/lib/format';

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}) {
  const variants = {
    primary:
      'bg-[#7546FF] text-white border-2 border-[var(--border-ink)] font-semibold shadow-[3px_3px_0_var(--shadow-ink)] hover:bg-[#6435f2] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_var(--shadow-ink)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-50',
    secondary:
      'bg-[var(--bg-surface)] text-[var(--text-primary)] border-2 border-[var(--border-ink)] font-medium shadow-[2px_2px_0_var(--shadow-ink)] hover:bg-[var(--bg-elevated)] hover:-translate-y-[1px] hover:shadow-[3px_3px_0_var(--shadow-ink)] active:translate-y-[1px] active:shadow-none disabled:opacity-50',
    ghost:
      'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border border-transparent hover:border-[var(--border-subtle)] disabled:opacity-50',
    danger:
      'bg-[#FF2A7A] text-white border-2 border-[var(--border-ink)] font-semibold shadow-[3px_3px_0_var(--shadow-ink)] hover:bg-[#e51f69] hover:-translate-y-[1px] active:translate-y-[1px] active:shadow-none disabled:opacity-50',
  };
  const sizes = {
    sm: 'h-8 px-3 text-xs rounded-lg',
    md: 'h-9 px-4 text-sm rounded-lg',
    lg: 'h-10 px-5 text-sm rounded-lg',
  };

  return (
    <button
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7546FF]/60 cursor-pointer disabled:cursor-not-allowed disabled:transform-none whitespace-nowrap',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />}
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
        'h-9 w-full rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:shadow-[3px_3px_0_#7546FF] transition-all',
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
        'h-9 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:shadow-[3px_3px_0_#7546FF] transition-all',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Card({
  title,
  subtitle,
  action,
  className,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] shadow-[4px_4px_0_var(--shadow-ink)] transition-transform duration-150',
        title && 'p-5',
        className,
      )}
    >
      {title && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b-2 border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: 'neutral' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'danger';
  className?: string;
  children: React.ReactNode;
}) {
  const tones = {
    neutral: 'bg-[#EBE9E0] text-[#0A0A0A] border-[#0A0A0A]',
    cyan: 'bg-[#A5F3FC] text-[#083344] border-[#0A0A0A]',
    emerald: 'bg-[#D9F99D] text-[#1A2E05] border-[#0A0A0A]',
    amber: 'bg-[#FEF08A] text-[#0A0A0A] border-[#0A0A0A]',
    rose: 'bg-[#FBCFE8] text-[#831843] border-[#0A0A0A]',
    danger: 'bg-[#FBCFE8] text-[#831843] border-[#0A0A0A]',
    indigo: 'bg-[#DDD6FE] text-[#2E1065] border-[#0A0A0A]',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border-[1.5px] px-2.5 py-0.5 text-[11px] font-mono font-bold tracking-wide shadow-[1.5px_1.5px_0_var(--shadow-ink)]',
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
  href,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: React.ReactNode;
  accent?: 'cyan' | 'emerald' | 'amber' | 'rose' | 'neutral';
  href?: string;
}) {
  const barColors = {
    cyan: 'bg-[#00E5FF]',
    emerald: 'bg-[#8BAC0F]',
    amber: 'bg-[#FACC15]',
    rose: 'bg-[#FF2A7A]',
    neutral: 'bg-[#7546FF]',
  };
  const dotColors = {
    cyan: 'bg-[#00E5FF] border border-[#0a0a0a]',
    emerald: 'bg-[#8BAC0F] border border-[#0a0a0a]',
    amber: 'bg-[#FACC15] border border-[#0a0a0a]',
    rose: 'bg-[#FF2A7A] border border-[#0a0a0a]',
    neutral: 'bg-[#7546FF] border border-[#0a0a0a]',
  };
  const inner = (
    <Card
      className={cn(
        'overflow-hidden flex flex-col justify-between transition-all duration-150',
        href
          ? 'hover:-translate-x-[2px] hover:-translate-y-[2px] hover:shadow-[6px_6px_0_var(--shadow-ink)] cursor-pointer'
          : '',
      )}
    >
      <div className={cn('h-1.5 w-full', barColors[accent ?? 'neutral'])} />
      <div className="p-4 flex flex-col justify-between gap-2">
        <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
          <span className="flex items-center gap-2">
            {accent && <span className={cn('h-2 w-2 rounded-xs', dotColors[accent])} />}
            <span className="font-mono uppercase tracking-wider text-[11px]">{label}</span>
          </span>
          {icon && <span className="text-[var(--text-primary)]">{icon}</span>}
        </div>
        <div className="font-display text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
          {value}
        </div>
        {sublabel && <div className="text-xs text-[var(--text-muted)]">{sublabel}</div>}
      </div>
    </Card>
  );

  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function SkeletonRow({ cols = 5 }: { cols?: number }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3 border-b border-[var(--border-subtle)] animate-pulse">
      {Array.from({ length: cols }).map((_, i) => (
        <div
          key={i}
          className="h-4 rounded bg-[var(--bg-elevated)]"
          style={{ width: `${i === 0 ? 22 : 14}%` }}
        />
      ))}
    </div>
  );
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
    <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[var(--border-ink)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[4px_4px_0_var(--shadow-ink)]">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border-2 border-[var(--border-ink)] bg-[#FEF08A] text-[#0a0a0a] shadow-[2px_2px_0_#0a0a0a]">
        <Inbox className="h-5 w-5" />
      </div>
      <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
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
    <div className="flex flex-col items-center justify-center rounded-xl border-2 border-[#0a0a0a] bg-[#FBCFE8] px-6 py-10 text-center text-[#0a0a0a] shadow-[4px_4px_0_#0a0a0a]">
      <AlertTriangle className="mb-2 h-6 w-6 text-[#9F1239]" />
      <p className="text-sm font-semibold">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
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
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'w-full rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] shadow-[6px_6px_0_var(--shadow-ink)] overflow-hidden animate-panel-enter',
          maxWidth,
        )}
      >
        <div className="flex items-center justify-between border-b-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] px-5 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
              <span className="h-2.5 w-2.5 border border-[#0a0a0a] bg-[#FF2A7A]" />
              <span className="h-2.5 w-2.5 border border-[#0a0a0a] bg-[#FACC15]" />
              <span className="h-2.5 w-2.5 border border-[#0a0a0a] bg-[#00E5FF]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[var(--text-primary)] truncate">
                {title}
              </h2>
              {description && (
                <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">{description}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[var(--border-ink)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-mono font-bold text-[var(--text-primary)] hover:bg-[#FEF08A] hover:text-[#0a0a0a] cursor-pointer"
          >
            Esc
          </button>
        </div>
        <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
