import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * Safe React-only code/evidence viewer with line numbers and one-click copy.
 * Never injects raw HTML.
 */
export function CodeSnippet({
  code,
  filename,
  startLine = 1,
  maxHeightClass = 'max-h-72',
}: {
  code: string;
  filename?: string;
  startLine?: number;
  maxHeightClass?: string;
}) {
  const [copied, setCopied] = useState(false);
  const lines = code.replace(/\r\n/g, '\n').split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable in restricted contexts
    }
  };

  return (
    <div className="rounded-lg border so-border overflow-hidden so-surface-well">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2 border-b so-border bg-slate-100/70 dark:bg-[#0e1729]">
        <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
          {filename || 'evidence-snippet'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy snippet"
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              Copy
            </>
          )}
        </button>
      </div>
      <div className={`${maxHeightClass} overflow-auto`}>
        <pre className="p-0 m-0 text-xs font-mono leading-relaxed">
          <code>
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="flex hover:bg-slate-200/40 dark:hover:bg-slate-800/40 px-3.5"
              >
                <span className="select-none w-9 shrink-0 pr-3 text-right text-slate-400 dark:text-slate-500 tabular-nums py-0.5">
                  {startLine + idx}
                </span>
                <span className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-all py-0.5 flex-1">
                  {line.length > 0 ? line : ' '}
                </span>
              </div>
            ))}
          </code>
        </pre>
      </div>
    </div>
  );
}
