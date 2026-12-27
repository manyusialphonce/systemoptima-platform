import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  ArrowRight,
  FolderGit2,
  ShieldAlert,
  FolderPlus,
  Globe,
  FileText,
  SunMoon,
} from 'lucide-react';
import type { AppView, Finding, Project } from '../shared/types';
import { ALL_NAV_ITEMS, severityLabel } from '../lib/format';

interface PaletteEntry {
  id: string;
  section: 'Quick Actions' | 'Navigation' | 'Projects' | 'Findings';
  title: string;
  subtitle: string;
  code?: string;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  projects,
  findings,
  onSelectProject,
  onSelectFinding,
  onNewProject,
  onToggleTheme,
  canEdit,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: AppView) => void;
  projects: Project[];
  findings: Finding[];
  onSelectProject: (projectId: string) => void;
  onSelectFinding: (finding: Finding) => void;
  onNewProject: () => void;
  onToggleTheme: () => void;
  canEdit: boolean;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    const quickActions: PaletteEntry[] = [
      ...(canEdit
        ? [
            {
              id: 'qa-new-project',
              section: 'Quick Actions' as const,
              title: 'Create New Project',
              subtitle: 'Connect a GitHub repository, ZIP archive, or live URL',
              onSelect: () => onNewProject(),
            },
            {
              id: 'qa-live',
              section: 'Quick Actions' as const,
              title: 'Run Live URL Assessment',
              subtitle: 'Inspect HTTP status, TLS certificate, and security headers',
              onSelect: () => onNavigate('live-testing'),
            },
          ]
        : []),
      {
        id: 'qa-report',
        section: 'Quick Actions',
        title: 'Generate Assessment Report',
        subtitle: 'Open Technical & Executive report builder',
        onSelect: () => onNavigate('reports'),
      },
      {
        id: 'qa-theme',
        section: 'Quick Actions',
        title: 'Toggle Color Theme',
        subtitle: 'Switch between light and midnight dark theme',
        onSelect: () => onToggleTheme(),
      },
    ];

    quickActions
      .filter((a) => !q || a.title.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q))
      .forEach((a) => list.push(a));

    ALL_NAV_ITEMS.filter(
      (item) =>
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q),
    )
      .slice(0, q ? 10 : 8)
      .forEach((item) => {
        list.push({
          id: `nav-${item.id}`,
          section: 'Navigation',
          title: item.label,
          subtitle: `${item.group} · ${item.description}`,
          onSelect: () => onNavigate(item.id),
        });
      });

    projects
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q),
      )
      .slice(0, 5)
      .forEach((p) => {
        list.push({
          id: `prj-${p.id}`,
          section: 'Projects',
          title: p.name,
          subtitle: `${p.sourceType} · ${
            p.latestScorecard?.overallScore != null
              ? `${p.latestScorecard.overallScore}/100`
              : 'Unassessed'
          }`,
          onSelect: () => {
            onSelectProject(p.id);
            onNavigate('projects');
          },
        });
      });

    if (q) {
      findings
        .filter(
          (f) =>
            f.title.toLowerCase().includes(q) ||
            f.code.toLowerCase().includes(q) ||
            (f.file && f.file.toLowerCase().includes(q)),
        )
        .slice(0, 6)
        .forEach((f) => {
          list.push({
            id: `fnd-${f.id}`,
            section: 'Findings',
            code: f.code,
            title: f.title,
            subtitle: `${severityLabel(f.severity)} · ${f.file || 'project-wide'}`,
            onSelect: () => onSelectFinding(f),
          });
        });
    }

    return list;
  }, [query, projects, findings, canEdit, onNavigate, onSelectProject, onSelectFinding, onNewProject, onToggleTheme]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (entries.length === 0 ? 0 : (prev + 1) % entries.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          entries.length === 0 ? 0 : (prev - 1 + entries.length) % entries.length,
        );
      } else if (e.key === 'Enter' && entries[activeIndex]) {
        e.preventDefault();
        entries[activeIndex].onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, entries, activeIndex, onClose]);

  if (!open) return null;

  const sections: PaletteEntry['section'][] = [
    'Quick Actions',
    'Navigation',
    'Projects',
    'Findings',
  ];

  const renderIcon = (entry: PaletteEntry) => {
    if (entry.id === 'qa-new-project') return <FolderPlus className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
    if (entry.id === 'qa-live') return <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
    if (entry.id === 'qa-report') return <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
    if (entry.id === 'qa-theme') return <SunMoon className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />;
    if (entry.section === 'Projects') return <FolderGit2 className="w-4 h-4 text-slate-400 shrink-0" />;
    if (entry.section === 'Findings') return <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />;
    return <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  };

  let runningIdx = -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-slate-950/60 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global search and command palette"
        className="w-full max-w-xl so-surface border rounded-xl shadow-[var(--so-shadow-overlay)] overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b so-border">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, project, finding, or action…"
            className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded border so-border shrink-0">
            ESC
          </span>
        </div>

        <div className="max-h-[58vh] overflow-y-auto divide-y so-border">
          {entries.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching commands, projects, or findings.
            </p>
          ) : (
            sections.map((section) => {
              const groupItems = entries.filter((e) => e.section === section);
              if (groupItems.length === 0) return null;
              return (
                <div key={section} className="p-2">
                  <p className="px-2.5 py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {section}
                  </p>
                  {groupItems.map((entry) => {
                    runningIdx += 1;
                    const idx = runningIdx;
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          entry.onSelect();
                          onClose();
                        }}
                        className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-50 dark:bg-[#13223d]'
                            : 'hover:bg-slate-100 dark:hover:bg-[#111c30]'
                        }`}
                      >
                        {renderIcon(entry)}
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {entry.code && (
                              <span className="font-mono text-xs mr-2 text-slate-500 dark:text-slate-400">
                                {entry.code}
                              </span>
                            )}
                            {entry.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {entry.subtitle}
                          </p>
                        </div>
                        {active && (
                          <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400 shrink-0">
                            Enter
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t so-border so-surface-well flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono">
          <span>↑↓ Navigate · Enter Select</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
