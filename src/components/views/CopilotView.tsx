import React, { useEffect, useState } from 'react';
import { Send, MessageSquare, Copy, Check, Bot, User } from 'lucide-react';
import type { CopilotMessage, Project } from '../../shared/types';
import { apiRequest } from '../../lib/api';
import { formatDateTime, scoreColorClass } from '../../lib/format';
import { Button, INPUT_CLASS, NoticeBanner, PageHeader, Panel } from '../ui/Primitives';
import { CodeSnippet } from '../ui/CodeSnippet';

const STARTER_PROMPTS = [
  'Summarize verified security risks and distinguish them from unassessed gaps.',
  'What should we prioritize first based on current evidence and estimated effort?',
  'Which areas of this system currently lack assessment evidence?',
  'Propose a safe, approval-based optimization plan for the highest-severity findings.',
];

/**
 * Safe React-only inline formatter for bold and inline code (never uses dangerouslySetInnerHTML).
 */
function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-900 dark:text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 mx-0.5 rounded text-[12px] font-mono bg-slate-100 dark:bg-[#14223a] text-blue-700 dark:text-blue-300"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

/**
 * Safe React-only renderer for Copilot responses supporting fenced code blocks, headings, and lists.
 */
function renderStructuredMessage(content: string): React.ReactNode {
  const parts = content.split(/```(\w*)\n([\s\S]*?)```/g);
  const elements: React.ReactNode[] = [];

  for (let i = 0; i < parts.length; i++) {
    if (i % 3 === 1) {
      const lang = parts[i] || 'snippet';
      const code = parts[i + 1] || '';
      elements.push(
        <div key={`code-${i}`} className="my-3">
          <CodeSnippet code={code.replace(/\n$/, '')} filename={lang} maxHeightClass="max-h-72" />
        </div>,
      );
      i += 1;
      continue;
    }

    const block = parts[i];
    if (!block) continue;

    const lines = block.split('\n');
    let listItems: string[] = [];

    const flushList = (keyBase: string) => {
      if (listItems.length === 0) return;
      elements.push(
        <ul key={keyBase} className="list-disc pl-5 my-2 space-y-1 text-sm text-slate-700 dark:text-slate-200">
          {listItems.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ul>,
      );
      listItems = [];
    };

    lines.forEach((line, li) => {
      const trimmed = line.trim();
      if (!trimmed) {
        flushList(`ul-${i}-${li}`);
        return;
      }
      if (/^#{1,4}\s+/.test(trimmed)) {
        flushList(`ul-${i}-${li}`);
        const headingText = trimmed.replace(/^#{1,4}\s+/, '');
        elements.push(
          <h4
            key={`h-${i}-${li}`}
            className="text-sm font-semibold text-slate-900 dark:text-white mt-3.5 mb-1"
          >
            {renderInline(headingText)}
          </h4>,
        );
      } else if (/^[-*•]\s+/.test(trimmed)) {
        listItems.push(trimmed.replace(/^[-*•]\s+/, ''));
      } else {
        flushList(`ul-${i}-${li}`);
        elements.push(
          <p
            key={`p-${i}-${li}`}
            className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed my-1.5"
          >
            {renderInline(trimmed)}
          </p>,
        );
      }
    });
    flushList(`ul-end-${i}`);
  }

  return elements;
}

export function CopilotView({
  workspaceId,
  projects,
  selectedProject,
  geminiConfigured,
  onSelectProject,
  onNotify,
}: {
  workspaceId: string;
  projects: Project[];
  selectedProject: Project | null;
  geminiConfigured: boolean;
  onSelectProject: (id: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const projectIdParam = selectedProject?.id || '';

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ messages: CopilotMessage[] }>(
      `/api/workspaces/${workspaceId}/copilot/messages?projectId=${encodeURIComponent(projectIdParam)}`,
    )
      .then((res) => {
        if (active) setMessages(res.messages);
      })
      .catch(() => {
        if (active) setMessages([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workspaceId, projectIdParam]);

  const handleAsk = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (q.length < 3 || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ userMessage: CopilotMessage; assistantMessage: CopilotMessage }>(
        `/api/workspaces/${workspaceId}/copilot/ask`,
        {
          method: 'POST',
          body: JSON.stringify({
            projectId: selectedProject?.id || null,
            question: q,
          }),
        },
      );
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (!promptText) setQuestion('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Copilot request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (m: CopilotMessage) => {
    try {
      await navigator.clipboard.writeText(m.content);
      setCopiedId(m.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div>
      <PageHeader
        title="AI Engineering Copilot"
        description="Server-side engineering assistant grounded strictly in authorized project discovery, assessment evidence, and recorded findings."
        actions={
          projects.length > 0 ? (
            <select
              value={selectedProject?.id || ''}
              onChange={(e) => onSelectProject(e.target.value)}
              aria-label="Scope copilot to project"
              className={`${INPUT_CLASS} w-auto`}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  Context: {p.name}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />

      {!geminiConfigured && (
        <div className="mb-5">
          <NoticeBanner
            tone="warning"
            title="AI Copilot not configured on server"
            message="Configure GEMINI_API_KEY in server environment secrets to enable live server-side Copilot reasoning. No simulated responses are returned when unconfigured."
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Grounding context rail */}
        <Panel
          className="lg:col-span-4"
          title="Grounding Context"
          subtitle="Evidence supplied to server-side reasoning"
        >
          {selectedProject ? (
            <div className="space-y-4 text-xs">
              <div>
                <p className="font-semibold text-sm text-slate-900 dark:text-white">{selectedProject.name}</p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5 capitalize">
                  {selectedProject.sourceType.replace('_', ' ')} · {selectedProject.status}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-3 border-t so-border">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Overall Score</span>
                  <span className={`font-mono text-base font-semibold tabular-nums ${scoreColorClass(selectedProject.latestScorecard?.overallScore ?? null)}`}>
                    {selectedProject.latestScorecard?.overallScore != null
                      ? `${selectedProject.latestScorecard.overallScore}/100`
                      : 'Unassessed'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Coverage</span>
                  <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                    {selectedProject.latestScorecard ? `${selectedProject.latestScorecard.evidenceCoveragePct}%` : '0%'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Files Scanned</span>
                  <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                    {selectedProject.discovery?.totalFilesScanned ?? 0}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Routes Found</span>
                  <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                    {selectedProject.discovery?.apiRoutesDetected.length ?? 0}
                  </span>
                </div>
              </div>
              <p className="pt-3 border-t so-border text-slate-500 dark:text-slate-400 leading-relaxed">
                Copilot separates verified findings, engineering hypotheses, estimates, and unassessed gaps. Secrets are redacted before leaving storage.
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              No project selected. Responses will use workspace-level context only.
            </p>
          )}
        </Panel>

        {/* Chat workspace */}
        <Panel
          className="lg:col-span-8"
          title={selectedProject ? `Conversation — ${selectedProject.name}` : 'Workspace Conversation'}
          subtitle="Ask about architecture, security, performance, or remediation plans"
        >
          <div className="min-h-[360px] max-h-[560px] overflow-y-auto space-y-4 mb-5 pr-1">
            {loading ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4">Loading conversation history…</p>
            ) : messages.length === 0 ? (
              <div className="py-6">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200 mb-3.5">
                  <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Starter engineering prompts
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {STARTER_PROMPTS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      disabled={busy || !geminiConfigured}
                      onClick={() => handleAsk(sp)}
                      className="p-3.5 text-left text-xs text-slate-700 dark:text-slate-300 border so-border so-surface-well rounded-lg hover:border-blue-400 dark:hover:border-blue-500/60 transition-colors cursor-pointer disabled:opacity-50 leading-relaxed"
                    >
                      {sp}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => {
                const isUser = m.role === 'user';
                return (
                  <div
                    key={m.id}
                    className={`p-4 rounded-xl border ${
                      isUser
                        ? 'bg-blue-50/60 dark:bg-[#101e36] border-blue-200/70 dark:border-[#213861] ml-4 sm:ml-10'
                        : 'so-surface-well border-slate-200 dark:border-[#1b2840] mr-2 sm:mr-6'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                        {isUser ? (
                          <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        ) : (
                          <Bot className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        )}
                        {isUser ? 'Engineer' : 'SYSTEMOPTIMA Copilot'}
                      </span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-[11px]">
                          {m.model ? `${m.model} · ` : ''}
                          {formatDateTime(m.createdAt)}
                        </span>
                        {!isUser && (
                          <button
                            type="button"
                            onClick={() => handleCopy(m)}
                            aria-label="Copy response"
                            className="inline-flex items-center gap-1 text-[11px] hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            {copiedId === m.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      {isUser ? (
                        <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                          {m.content}
                        </p>
                      ) : (
                        renderStructuredMessage(m.content)
                      )}
                    </div>
                    {!isUser && m.contextSummary && (
                      <p className="mt-3 pt-2.5 border-t so-border text-[11px] text-slate-500 dark:text-slate-400">
                        Grounded in: {m.contextSummary}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk();
            }}
            className="flex flex-col sm:flex-row gap-2.5 pt-4 border-t so-border"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question grounded in your project's assessment evidence…"
              className={INPUT_CLASS}
              disabled={busy}
            />
            <Button type="submit" disabled={busy || question.trim().length < 3}>
              <Send className="w-4 h-4" />
              {busy ? 'Analyzing…' : 'Ask Copilot'}
            </Button>
          </form>
        </Panel>
      </div>
    </div>
  );
}
