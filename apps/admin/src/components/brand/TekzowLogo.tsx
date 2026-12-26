'use client';

import React from 'react';

interface TekzowLogoProps {
  /** 'mark' renders only the stylized T emblem; 'full' renders emblem + Tekzow wordmark. */
  variant?: 'mark' | 'full';
  /** Show the tagline beneath the wordmark (when variant === 'full'). */
  showTagline?: boolean;
  /** Icon size in pixels. */
  size?: number;
  className?: string;
}

/**
 * Official Tekzow brand logo matching the dark-navy + electric-cyan geometric T mark
 * and "Tekzow" wordmark. Uses CSS theme tokens so it stays crisp in both light & dark modes
 * regardless of OS prefers-color-scheme.
 */
export function TekzowLogo({
  variant = 'full',
  showTagline = false,
  size = 32,
  className = '',
}: TekzowLogoProps) {
  const uid = React.useId().replace(/:/g, '');
  const stemId = `tz-stem-${uid}`;
  const dotId = `tz-dot-${uid}`;

  return (
    <span className={`inline-flex items-center gap-2 shrink-0 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id={stemId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00C4FF" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
          <linearGradient id={dotId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#00C4FF" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
        </defs>
        {/* Top T bar — follows the app theme via var(--text-primary) */}
        <rect x="14" y="18" width="60" height="24" rx="12" fill="var(--text-primary, #071A3F)" />
        <rect x="48" y="32" width="58" height="12" rx="6" fill="var(--text-primary, #071A3F)" />
        {/* Cutout notch matching the surface background */}
        <rect x="50" y="25" width="32" height="7" rx="3.5" fill="var(--bg-surface, #ffffff)" />
        {/* Electric cyan accent dot top-right */}
        <circle cx="98" cy="22" r="6" fill={`url(#${dotId})`} />
        {/* Vertical gradient stem */}
        <rect x="47" y="49" width="26" height="46" rx="13" fill={`url(#${stemId})`} />
        {/* Inner vertical stem slot */}
        <rect x="58" y="64" width="5" height="25" rx="2.5" fill="var(--bg-surface, #ffffff)" />
        {/* Bottom accent dot */}
        <circle cx="67" cy="102" r="5" fill="var(--text-primary, #071A3F)" />
      </svg>

      {variant === 'full' && (
        <span className="inline-flex flex-col leading-none">
          <span
            className="inline-flex items-baseline font-bold tracking-tight leading-none"
            style={{ fontSize: Math.max(16, Math.round(size * 0.58)) }}
          >
            <span className="text-[var(--text-primary)]">Tek</span>
            <span
              className="bg-gradient-to-r from-[#00A8FF] to-[#2563EB] bg-clip-text text-transparent"
            >
              zow
            </span>
          </span>
          {showTagline && (
            <span className="mt-1 text-[9px] font-medium tracking-wide text-[var(--text-muted)]">
              Elevating possibilities Connecting Future
            </span>
          )}
        </span>
      )}
    </span>
  );
}
