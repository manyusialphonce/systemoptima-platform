import React, { useEffect } from 'react';
import {
  X,
  AlertTriangle,
  CheckCircle2,
  Info,
  AlertCircle,
  ShieldAlert,
  ShieldCheck,
  MinusCircle,
} from 'lucide-react';
import type { FindingSeverity } from '../../shared/types';
import { severityLabel, severityTextClass } from '../../lib/format';

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-md whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-blue-500 focus-visible:outline-offset-2 active:scale-[0.99]';
  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
  };
  const variants = {
    primary:
      'bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 shadow-[0_1px_2px_rgba(37,99,235,0.3)] hover:shadow-[0_4px_12px_-4px_rgba(37,99,235,0.45)]',
    secondary:
      'bg-white text-slate-900 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 dark:bg-[#101a2e] dark:text-slate-100 dark:border-[#24344f] dark:hover:bg-[#16233d] dark:hover:border-[#30466b]',
    ghost:
      'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#132038] dark:hover:text-white',
    danger:
      'bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500 shadow-xs',
  };

  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
  noPadding = false,
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  noPadding?: boolean;
}) {
  return (
    <section
      className={`so-card rounded-xl overflow-hidden ${className}`}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b so-border">
          <div className="min-w-0">
            {title && (
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight truncate">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {subtitle}
              </p>
            )}
          </div>
          {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
        </div>
      )}
      <div className={noPadding ? '' : 'p-5'}>{children}</div>
    </section>
  );
}

export function MetricTile({
  label,
  value,
  meta,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  meta?: React.ReactNode;
  tone?: 'default' | 'critical' | 'high' | 'medium' | 'success' | 'accent';
  onClick?: () => void;
}) {
  const toneClass = {
    default: 'text-slate-900 dark:text-white',
    critical: 'text-red-600 dark:text-red-400',
    high: 'text-orange-600 dark:text-orange-400',
    medium: 'text-amber-600 dark:text-amber-400',
    success: 'text-emerald-600 dark:text-emerald-400',
    accent: 'text-blue-600 dark:text-blue-400',
  }[tone];

  const content = (
    <>
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{label}</p>
      <p className={`text-2xl sm:text-[1.75rem] font-semibold tabular-nums tracking-tight mt-1.5 leading-none ${toneClass}`}>
        {value}
      </p>
      {meta && (
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums leading-snug">
          {meta}
        </p>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`w-full so-card-interactive rounded-xl p-4 sm:p-5 text-left cursor-pointer`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="so-card rounded-xl p-4 sm:p-5">
      {content}
    </div>
  );
}

/**
 * Executive readiness summary card deriving verdict strictly from real findings & coverage.
 */
export function ReadinessVerdictCard({
  verdict,
  title,
  subtitle,
  metrics,
  action,
}: {
  verdict: 'not_ready' | 'attention' | 'clear' | 'unassessed';
  title: string;
  subtitle: string;
  metrics: { label: string; value: number | string; tone?: 'critical' | 'high' | 'medium' | 'success' | 'default' }[];
  action?: React.ReactNode;
}) {
  const styles = {
    not_ready: {
      surface: 'bg-red-50/70 dark:bg-[#1a0f17] border-red-200 dark:border-red-900/60',
      label: 'text-red-700 dark:text-red-400',
      icon: ShieldAlert,
    },
    attention: {
      surface: 'bg-amber-50/70 dark:bg-[#1a150e] border-amber-200 dark:border-amber-900/60',
      label: 'text-amber-700 dark:text-amber-400',
      icon: AlertTriangle,
    },
    clear: {
      surface: 'bg-emerald-50/70 dark:bg-[#0c1c1b] border-emerald-200 dark:border-emerald-900/60',
      label: 'text-emerald-700 dark:text-emerald-400',
      icon: ShieldCheck,
    },
    unassessed: {
      surface: 'so-surface border-slate-200 dark:border-[#1b2840]',
      label: 'text-slate-600 dark:text-slate-300',
      icon: MinusCircle,
    },
  }[verdict];

  const Icon = styles.icon;

  return (
    <section className={`border rounded-xl p-5 sm:p-6 ${styles.surface}`}>
      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-white/10">
        <div className="min-w-0">
          <div className={`flex items-center gap-2 text-lg sm:text-xl font-bold tracking-tight ${styles.label}`}>
            <Icon className="w-5 h-5 shrink-0" />
            <span>{title}</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
            {subtitle}
          </p>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 pt-5">
        {metrics.map((m) => {
          const valClass =
            m.tone === 'critical'
              ? 'text-red-600 dark:text-red-400'
              : m.tone === 'high'
                ? 'text-orange-600 dark:text-orange-400'
                : m.tone === 'medium'
                  ? 'text-amber-600 dark:text-amber-400'
                  : m.tone === 'success'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-white';
          return (
            <div key={m.label}>
              <p className={`text-2xl sm:text-3xl font-semibold font-mono tabular-nums leading-none ${valClass}`}>
                {m.value}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">{m.label}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#080f1c] border border-slate-200/80 dark:border-[#1b2840]"
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              active
                ? 'bg-white text-slate-900 shadow-xs dark:bg-[#132038] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className={`font-mono tabular-nums text-[11px] ${active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'}`}>
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function ProgressBar({
  value,
  max = 100,
  tone = 'accent',
  heightClass = 'h-1.5',
}: {
  value: number;
  max?: number;
  tone?: 'accent' | 'critical' | 'high' | 'medium' | 'success';
  heightClass?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const barColor = {
    accent: 'bg-blue-600 dark:bg-blue-500',
    critical: 'bg-red-600 dark:bg-red-500',
    high: 'bg-orange-500 dark:bg-orange-400',
    medium: 'bg-amber-500 dark:bg-amber-400',
    success: 'bg-emerald-600 dark:bg-emerald-500',
  }[tone];

  return (
    <div className={`w-full ${heightClass} rounded-full bg-slate-200/80 dark:bg-[#18253d] overflow-hidden`}>
      <div
        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      {icon && (
        <div className="mb-3.5 text-slate-400 dark:text-slate-500">{icon}</div>
      )}
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-md leading-relaxed">
        {description}
      </p>
      {action && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>
      )}
    </div>
  );
}

export function SeverityText({ severity }: { severity: FindingSeverity }) {
  return (
    <span className={`text-xs font-mono uppercase tracking-wide ${severityTextClass(severity)}`}>
      {severityLabel(severity)}
    </span>
  );
}

export function Badge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: 'neutral' | 'accent' | 'cyan' | 'success' | 'warning' | 'danger';
  children: React.ReactNode;
  className?: string;
}) {
  const toneStyles = {
    neutral:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-[#132038] dark:text-slate-300 dark:border-[#24344f]',
    accent:
      'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-500/12 dark:text-blue-300 dark:border-blue-500/30',
    cyan:
      'bg-cyan-50 text-cyan-800 border-cyan-200/80 dark:bg-cyan-500/10 dark:text-cyan-300 dark:border-cyan-500/25',
    success:
      'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/12 dark:text-emerald-300 dark:border-emerald-500/30',
    warning:
      'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-500/12 dark:text-amber-300 dark:border-amber-500/30',
    danger:
      'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-500/12 dark:text-red-300 dark:border-red-500/30',
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border whitespace-nowrap ${toneStyles} ${className}`}
    >
      {children}
    </span>
  );
}

export const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--so-tooltip-bg)',
  border: '1px solid var(--so-tooltip-border)',
  borderRadius: '8px',
  color: 'var(--so-tooltip-text)',
  fontSize: '12px',
  boxShadow: 'var(--so-shadow-card-hover)',
};

export function NoticeBanner({
  tone = 'info',
  title,
  message,
  onDismiss,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  message: string;
  onDismiss?: () => void;
}) {
  const styles = {
    info: 'bg-sky-50 border-sky-200 text-sky-900 dark:bg-[#0b1f33] dark:border-sky-900/70 dark:text-sky-200',
    success:
      'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-[#0b211c] dark:border-emerald-900/70 dark:text-emerald-200',
    warning:
      'bg-amber-50 border-amber-200 text-amber-900 dark:bg-[#21190c] dark:border-amber-900/70 dark:text-amber-200',
    error:
      'bg-red-50 border-red-200 text-red-900 dark:bg-[#210f16] dark:border-red-900/70 dark:text-red-200',
  };
  const icons = {
    info: <Info className="w-4 h-4 shrink-0 mt-0.5" />,
    success: <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />,
    warning: <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />,
    error: <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />,
  };

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-3 px-4 py-3 border rounded-lg text-sm ${styles[tone]}`}
    >
      {icons[tone]}
      <div className="flex-1 min-w-0">
        {title && <p className="font-semibold text-xs mb-0.5">{title}</p>}
        <p className="leading-snug text-xs sm:text-sm">{message}</p>
      </div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col so-surface border rounded-xl shadow-[var(--so-shadow-overlay)]`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b so-border">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm Delete',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth="max-w-md">
      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{message}</p>
      <div className="flex items-center justify-end gap-2 mt-6">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>
          {busy ? 'Working…' : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading workspace data">
      <div className="h-8 w-56 rounded-lg bg-slate-200/70 dark:bg-[#111c30] animate-pulse" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl bg-slate-200/60 dark:bg-[#111c30] animate-pulse" />
        ))}
      </div>
      <div className="so-surface border rounded-xl p-5 space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-10 rounded-md bg-slate-100 dark:bg-[#111c30] animate-pulse" />
        ))}
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-5 mb-6 border-b so-border">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white text-balance">
          {title}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
          {description}
        </p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export const INPUT_CLASS =
  'w-full px-3 py-2 text-sm bg-white dark:bg-[#080f1c] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24344f] rounded-md placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 transition-colors';

export const LABEL_CLASS =
  'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5';
