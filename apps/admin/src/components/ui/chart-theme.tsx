'use client';

import React from 'react';

export function ChartGradients() {
  return (
    <defs>
      <linearGradient id="tkzActiveGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#16A34A" stopOpacity={0.95} />
        <stop offset="100%" stopColor="#22C55E" stopOpacity={0.8} />
      </linearGradient>
      <linearGradient id="tkzIdleGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#F59E0B" stopOpacity={0.95} />
        <stop offset="100%" stopColor="#FBBF24" stopOpacity={0.8} />
      </linearGradient>
      <linearGradient id="tkzWorkGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#2563EB" stopOpacity={0.95} />
        <stop offset="100%" stopColor="#3B82F6" stopOpacity={0.82} />
      </linearGradient>
      <linearGradient id="tkzCyanGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#0284C7" stopOpacity={0.95} />
        <stop offset="100%" stopColor="#38BDF8" stopOpacity={0.82} />
      </linearGradient>
      <linearGradient id="tkzNeutralGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#64748B" stopOpacity={0.9} />
        <stop offset="100%" stopColor="#94A3B8" stopOpacity={0.78} />
      </linearGradient>
    </defs>
  );
}

export const CHART_GRID_PROPS = {
  vertical: false,
  strokeDasharray: '4 4',
  stroke: 'var(--border-subtle)',
  strokeOpacity: 0.85,
} as const;

export const CHART_AXIS_TICK = {
  fill: 'var(--text-muted)',
  fontSize: 11,
} as const;

export const CHART_CURSOR_STYLE = {
  fill: 'var(--bg-elevated)',
  fillOpacity: 0.65,
} as const;

function resolveDotColor(rawColor?: string, name?: string): string {
  if (rawColor && !rawColor.startsWith('url(')) return rawColor;
  const lower = (name || '').toLowerCase();
  if (lower.includes('active') || lower.includes('productive')) return '#16A34A';
  if (lower.includes('idle')) return '#F59E0B';
  if (lower.includes('break') || lower.includes('unclassified')) return '#64748B';
  if (lower.includes('key') || lower.includes('net')) return '#0284C7';
  if (lower.includes('target')) return '#2563EB';
  return '#2563EB';
}

export function ChartTooltip({
  active,
  payload,
  label,
  unit = '',
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: string;
  unit?: string;
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] shadow-[0_8px_24px_rgba(15,23,42,0.1)]">
      {label && (
        <div className="mb-1.5 border-b border-[var(--border-subtle)] pb-1 text-[11px] font-semibold text-[var(--text-primary)]">
          {label}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: resolveDotColor(entry.color, entry.name) }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-semibold tabular-nums text-[var(--text-primary)]">
              {entry.value}
              {unit}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChartLegendPills({
  items,
}: {
  items: Array<{ label: string; color: string }>;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
      {items.map((item) => (
        <span
          key={item.label}
          className="inline-flex items-center gap-1.5 font-medium"
        >
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: item.color }}
          />
          <span>{item.label}</span>
        </span>
      ))}
    </div>
  );
}
