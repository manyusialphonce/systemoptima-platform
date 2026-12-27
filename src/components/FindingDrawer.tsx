import React, { useEffect } from 'react';
import { X, ArrowUpRight, FileCode2, Clock, Wrench } from 'lucide-react';
import type { Finding, VerificationStatus } from '../shared/types';
import { formatDateTime } from '../lib/format';
import { Button, SeverityText } from './ui/Primitives';
import { CodeSnippet } from './ui/CodeSnippet';

export function FindingDrawer({
  finding,
  projectName,
  canEdit,
  onClose,
  onUpdateStatus,
  onProposeOptimization,
}: {
  finding: Finding | null;
  projectName: string;
  canEdit: boolean;
  onClose: () => void;
  onUpdateStatus: (findingId: string, status: VerificationStatus) => Promise<void>;
  onProposeOptimization: (finding: Finding) => void;
}) {
  useEffect(() => {
    if (!finding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finding, onClose]);

  if (!finding) return null;

  const statuses: VerificationStatus[] = [
    'verified',
    'needs_review',
    'unverified',
    'resolved',
    'dismissed',
  ];

  const locationLabel = finding.file
    ? `${finding.file}${finding.line ? `:${finding.line}` : ''}`
    : 'project-wide';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Finding ${finding.code}`}
        className="w-full max-w-2xl h-full so-surface border-l so-border shadow-[var(--so-shadow-overlay)] flex flex-col"
      >
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b so-border">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                {finding.code}
              </span>
              <span aria-hidden="true">·</span>
              <SeverityText severity={finding.severity} />
              <span aria-hidden="true">·</span>
              <span className="capitalize">{finding.category.replace('_', ' ')}</span>
              <span aria-hidden="true">·</span>
              <span>Confidence: {finding.confidence}</span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white mt-1.5 leading-snug">
              {finding.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{projectName}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {formatDateTime(finding.createdAt)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Wrench className="w-3 h-3" />
                {finding.engine}
              </span>
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close finding details"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#132038] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Metadata strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-lg border so-border so-surface-well text-xs">
            <div className="sm:col-span-2 min-w-0">
              <span className="text-slate-500 dark:text-slate-400 block">Affected Location</span>
              <span className="font-mono text-slate-900 dark:text-slate-100 mt-1 inline-flex items-center gap-1.5 break-all">
                <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {locationLabel}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Estimated Effort</span>
              <span className="text-slate-900 dark:text-slate-100 font-semibold capitalize mt-1 block">
                {finding.estimatedEffort}
              </span>
            </div>
            {(finding.cwe || finding.owasp || finding.evidenceBasis) && (
              <div className="sm:col-span-3 pt-2 border-t so-border flex flex-wrap gap-4 text-[11px] font-mono">
                {finding.cwe && <span className="text-slate-700 dark:text-slate-300">{finding.cwe}</span>}
                {finding.owasp && <span className="text-slate-700 dark:text-slate-300">{finding.owasp}</span>}
                {finding.evidenceBasis && (
                  <span className="text-blue-600 dark:text-blue-400 capitalize">Basis: {finding.evidenceBasis}</span>
                )}
              </div>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
              Description
            </h3>
            <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
              {finding.description}
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
              Recorded Evidence (secrets redacted on ingestion)
            </h3>
            <CodeSnippet
              code={finding.evidence}
              filename={locationLabel}
              startLine={finding.line || 1}
              maxHeightClass="max-h-60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t so-border">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Root-Cause Analysis
              </h3>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {finding.rootCause}
              </p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Recommended Remediation
              </h3>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {finding.remediation}
              </p>
            </div>
          </div>

          {(finding.howDetected || finding.whyItMatters || finding.reproductionSteps || finding.verifySteps) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t so-border text-xs">
              {finding.howDetected && (
                <div>
                  <h3 className="font-semibold text-slate-500 dark:text-slate-400 mb-1">How Detected</h3>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{finding.howDetected}</p>
                </div>
              )}
              {finding.whyItMatters && (
                <div>
                  <h3 className="font-semibold text-slate-500 dark:text-slate-400 mb-1">Why It Matters</h3>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{finding.whyItMatters}</p>
                </div>
              )}
              {finding.reproductionSteps && (
                <div>
                  <h3 className="font-semibold text-slate-500 dark:text-slate-400 mb-1">Reproduction Steps</h3>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">{finding.reproductionSteps}</p>
                </div>
              )}
              {finding.verifySteps && (
                <div>
                  <h3 className="font-semibold text-slate-500 dark:text-slate-400 mb-1">Verification Steps</h3>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">{finding.verifySteps}</p>
                </div>
              )}
            </div>
          )}

          {finding.statusHistory && finding.statusHistory.length > 0 && (
            <div className="pt-4 border-t so-border">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                Status History
              </h3>
              <ul className="space-y-1.5 text-xs">
                {finding.statusHistory.map((h, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded border so-border so-surface-well">
                    <span className="text-slate-800 dark:text-slate-200">
                      <strong className="capitalize">{h.status.replace('_', ' ')}</strong> — {h.note}
                    </span>
                    <span className="text-slate-500 font-mono text-[11px]">
                      {h.actor} · {formatDateTime(h.at)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-4 border-t so-border">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">
              Verification Status
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {statuses.map((st) => {
                const active = finding.verificationStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    disabled={!canEdit || active}
                    onClick={() => onUpdateStatus(finding.id, st)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border capitalize transition-colors cursor-pointer disabled:cursor-default ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 dark:bg-[#111c30] dark:text-slate-300 dark:border-[#24344f] dark:hover:bg-[#172540]'
                    }`}
                  >
                    {st.replace('_', ' ')}
                  </button>
                );
              })}
            </div>
            {!canEdit && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                Viewer role cannot modify finding verification statuses.
              </p>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t so-border so-surface-well flex items-center justify-between gap-3">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {canEdit && (
            <Button
              onClick={() => {
                onProposeOptimization(finding);
                onClose();
              }}
            >
              Create Optimization Proposal
              <ArrowUpRight className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
