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
 * and "Tekzow" wordmark.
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
  const wordId = `tz-word-${uid}`;

  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 select-none ${className}`}>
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
        {/* Top dark-navy T bar (turns light in dark mode via currentColor fallback) */}
        <rect x="14" y="18" width="60" height="24" rx="12" className="fill-[#071A3F] dark:fill-white" />
        <rect x="48" y="32" width="58" height="12" rx="6" className="fill-[#071A3F] dark:fill-white" />
        {/* Cutout notch between top bar and lower bar */}
        <rect x="50" y="25" width="32" height="7" rx="3.5" className="fill-[var(--bg-surface,#ffffff)]" />
        {/* Electric cyan dot top-right */}
        <circle cx="98" cy="22" r="6" fill={`url(#${dotId})`} />
        {/* Vertical gradient stem */}
        <rect x="47" y="49" width="26" height="46" rx="13" fill={`url(#${stemId})`} />
        {/* Inner vertical stem slot */}
        <rect x="58" y="64" width="5" height="25" rx="2.5" className="fill-[var(--bg-surface,#ffffff)]" />
        {/* Bottom navy dot */}
        <circle cx="67" cy="102" r="5" className="fill-[#071A3F] dark:fill-[#93C5FD]" />
      </svg>

      {variant === 'full' && (
        <span className="inline-flex flex-col leading-none">
          <span
            className="font-bold tracking-tight"
            style={{ fontSize: Math.max(15, Math.round(size * 0.56)) }}
          >
            <span className="text-[#071A3F] dark:text-white">Tek</span>
            <svg
              className="inline-block align-baseline"
              style={{ height: '0.78em', width: '2.05em', marginLeft: '-0.02em' }}
              viewBox="0 0 112 42"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={wordId} x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#00A8FF" />
                  <stop offset="100%" stopColor="#2563EB" />
                </linearGradient>
              </defs>
              <text
                x="0"
                y="38"
                fontFamily="Inter, ui-sans-serif, system-ui, -apple-system, sans-serif"
                fontWeight="700"
                fontSize="50"
                letterSpacing="-1.5"
                fill={`url(#${wordId})`}
              >
                zow
              </text>
            </svg>
            <span className="sr-only">zow</span>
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
