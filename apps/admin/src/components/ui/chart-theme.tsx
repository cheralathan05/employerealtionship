'use client';

import React from 'react';

export function ChartGradients() {
  return (
    <defs>
      <linearGradient id="tkzActiveGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#22c55e" stopOpacity={0.98} />
        <stop offset="100%" stopColor="#15803d" stopOpacity={0.88} />
      </linearGradient>
      <linearGradient id="tkzIdleGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#facc15" stopOpacity={0.98} />
        <stop offset="100%" stopColor="#ea580c" stopOpacity={0.88} />
      </linearGradient>
      <linearGradient id="tkzWorkGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.98} />
        <stop offset="100%" stopColor="#5b21b6" stopOpacity={0.9} />
      </linearGradient>
      <linearGradient id="tkzCyanGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#06b6d4" stopOpacity={0.95} />
        <stop offset="100%" stopColor="#0e7490" stopOpacity={0.88} />
      </linearGradient>
      <linearGradient id="tkzNeutralGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#94a3b8" stopOpacity={0.92} />
        <stop offset="100%" stopColor="#475569" stopOpacity={0.85} />
      </linearGradient>
    </defs>
  );
}

export const CHART_GRID_PROPS = {
  vertical: false,
  strokeDasharray: '4 4',
  stroke: 'var(--border-subtle)',
  strokeOpacity: 0.75,
} as const;

export const CHART_AXIS_TICK = {
  fill: 'var(--text-muted)',
  fontSize: 11,
} as const;

export const CHART_CURSOR_STYLE = {
  fill: 'var(--bg-elevated)',
  fillOpacity: 0.45,
} as const;

function resolveDotColor(rawColor?: string, name?: string): string {
  if (rawColor && !rawColor.startsWith('url(')) return rawColor;
  const lower = (name || '').toLowerCase();
  if (lower.includes('active')) return '#22c55e';
  if (lower.includes('idle')) return '#f59e0b';
  if (lower.includes('break') || lower.includes('unclassified')) return '#64748b';
  if (lower.includes('key') || lower.includes('net')) return '#06b6d4';
  if (lower.includes('target')) return '#7546FF';
  return '#7546FF';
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
    <div className="rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] shadow-[3px_3px_0_var(--shadow-ink)]">
      {label && (
        <div className="mb-1.5 border-b border-[var(--border-subtle)] pb-1 font-mono text-[11px] font-bold">
          {label}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span
                className="h-2.5 w-2.5 rounded-xs border border-[#0a0a0a]"
                style={{ backgroundColor: resolveDotColor(entry.color, entry.name) }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono font-bold tabular-nums text-[var(--text-primary)]">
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
    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
      {items.map((item) => (
        <span
          key={item.label}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium"
        >
          <span
            className="h-2 w-2 rounded-xs border border-[#0a0a0a]"
            style={{ backgroundColor: item.color }}
          />
          <span>{item.label}</span>
        </span>
      ))}
    </div>
  );
}
