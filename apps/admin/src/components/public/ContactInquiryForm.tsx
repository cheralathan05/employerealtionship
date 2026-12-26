'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { publicInquirySchema } from '@tekzow/shared';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { apiFetch, ApiError } from '@/lib/api';

type InquiryInput = z.input<typeof publicInquirySchema>;
type InquiryOutput = z.output<typeof publicInquirySchema>;

export function ContactInquiryForm({
  defaultTopic = 'Platform Walkthrough',
}: {
  defaultTopic?: string;
}) {
  const [submittedRef, setSubmittedRef] = useState<{
    inquiryRef: string;
    companyName: string;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InquiryInput, unknown, InquiryOutput>({
    resolver: zodResolver(publicInquirySchema),
    defaultValues: {
      fullName: '',
      workEmail: '',
      companyName: '',
      teamSize: '10-100',
      topic: defaultTopic,
      message: '',
    },
  });

  const onSubmit = async (values: InquiryOutput) => {
    setErrorMessage(null);
    try {
      const res = await apiFetch<{ inquiryRef: string; companyName: string }>('/public/inquiries', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setSubmittedRef(res);
      reset();
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Unable to submit inquiry right now');
    }
  };

  if (submittedRef) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6 space-y-4 text-[var(--text-primary)] shadow-sm">
        <div className="flex items-center gap-2 text-emerald-700">
          <CheckCircle2 className="h-5 w-5" />
          <h3 className="font-display text-sm font-bold">Inquiry Stored in PostgreSQL</h3>
        </div>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          Thank you. Your inquiry for{' '}
          <strong className="text-[var(--text-primary)]">{submittedRef.companyName}</strong> has been
          saved with reference{' '}
          <span className="rounded border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--text-primary)]">
            {submittedRef.inquiryRef}
          </span>
          .
        </p>
        <button
          type="button"
          onClick={() => setSubmittedRef(null)}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 font-semibold tracking-wider text-[10px] uppercase text-[var(--text-primary)] shadow-sm hover:bg-[#2563EB] hover:text-white transition-colors cursor-pointer"
        >
          Submit Another Inquiry
        </button>
      </div>
    );
  }

  const fieldCls =
    'h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40';

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3 text-xs text-[var(--text-primary)]">
      {errorMessage && (
        <div className="rounded-lg border-2 border-rose-700 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-700">
          {errorMessage}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
            Full Name
          </label>
          <input placeholder="Arjun Nair" className={fieldCls} {...register('fullName')} />
          {errors.fullName && (
            <p className="mt-1 text-[11px] text-rose-600">{errors.fullName.message}</p>
          )}
        </div>
        <div>
          <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
            Work Email
          </label>
          <input
            type="email"
            placeholder="arjun@company.com"
            className={fieldCls}
            {...register('workEmail')}
          />
          {errors.workEmail && (
            <p className="mt-1 text-[11px] text-rose-600">{errors.workEmail.message}</p>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
            Organization
          </label>
          <input
            placeholder="Tekzow Operations"
            className={fieldCls}
            {...register('companyName')}
          />
          {errors.companyName && (
            <p className="mt-1 text-[11px] text-rose-600">{errors.companyName.message}</p>
          )}
        </div>
        <div>
          <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
            Team Size
          </label>
          <select className={fieldCls} {...register('teamSize')}>
            <option value="1-10">1-10 employees</option>
            <option value="10-100">10-100 employees</option>
            <option value="100-500">100-500 employees</option>
            <option value="500+">500+ employees</option>
          </select>
        </div>
      </div>

      <div>
        <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
          Inquiry Topic
        </label>
        <input className={fieldCls} {...register('topic')} />
      </div>

      <div>
        <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
          Deployment Scope
        </label>
        <textarea
          rows={3}
          placeholder="Share your Windows workforce requirements, timezone expectations, or walkthrough questions..."
          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
          {...register('message')}
        />
        {errors.message && (
          <p className="mt-1 text-[11px] text-rose-600">{errors.message.message}</p>
        )}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] font-semibold tracking-wider text-[11px] uppercase tracking-wider text-white shadow-sm transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer"
      >
        <span>{isSubmitting ? 'Saving to Database...' : 'Send Inquiry'}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </button>
    </form>
  );
}
