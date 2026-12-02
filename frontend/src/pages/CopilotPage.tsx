import React, { useState } from 'react';
import {
  Send,
  Trash2,
  Bot,
  ExternalLink,
  Sparkles,
  Database,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  CopilotContext,
  CopilotMessage,
  NavSection,
} from '../types/asset';
import { api } from '../api/client';
import { StatusBadge, SeverityBadge } from '../components/StatusBadge';
import { formatIssueTypeLabel } from '../utils/validation';

interface CopilotPageProps {
  context: CopilotContext | null;
  onClearContext: () => void;
  onOpenDevice: (assetTag: string) => void;
  onNavigate: (section: NavSection) => void;
  onDataUpdated: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const STARTER_PROMPTS = [
  'Summarize my asset inventory',
  'Find devices with data-quality issues',
  'Which warranties need attention?',
  'Show laptops under repair',
  'Which devices have duplicate serial numbers?',
  'What should I prioritize fixing first?',
];

export const CopilotPage: React.FC<CopilotPageProps> = ({
  context,
  onClearContext,
  onOpenDevice,
  onNavigate,
  onDataUpdated,
  onNotify,
}) => {
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const sendMessage = async (rawText?: string) => {
    const query = (rawText ?? input).trim();
    if (!query || sending) return;

    const userMsg: CopilotMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: query,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const recentHistory = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.text.slice(0, 400),
    }));

    setMessages((prev) => [...prev, userMsg]);
    if (!rawText) setInput('');
    setSending(true);

    try {
      const res = await api.copilotChat({
        message: query,
        history: recentHistory,
        context: context ?? undefined,
      });

      const botMsg: CopilotMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.answer,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        response: res,
      };
      setMessages((prev) => [...prev, botMsg]);
      if (res.suggestions.length > 0) {
        onDataUpdated();
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to reach Asset Operations Copilot.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: errMsg,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleActionClick = async (
    actionType: 'open_device' | 'navigate_section' | 'generate_suggestions',
    target: string
  ) => {
    if (actionType === 'open_device') {
      onOpenDevice(target);
      return;
    }
    if (actionType === 'navigate_section') {
      onNavigate(target as NavSection);
      return;
    }
    if (actionType === 'generate_suggestions') {
      try {
        const res = await api.generateSuggestions({ asset_tags: [target], limit: 5 });
        onNotify(
          'success',
          `Queued ${res.generated.length} proposal(s) for ${target} in Data Quality.`
        );
        onDataUpdated();
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Failed to generate suggestions.');
      }
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Asset Operations Copilot
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Your intelligent assistant for hardware asset operations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {context?.selected_asset_tag && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded-md">
              Context: <strong className="font-mono">{context.selected_asset_tag}</strong>
              <button
                type="button"
                onClick={onClearContext}
                aria-label="Clear device context"
                className="text-blue-600 hover:text-blue-900"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          )}

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Conversation
            </button>
          )}
        </div>
      </div>

      {/* Starter Prompt Chips */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
        <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
          Suggested Operations Queries
        </div>
        <div className="flex flex-wrap gap-2">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={sending}
              onClick={() => sendMessage(prompt)}
              className="text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 transition-colors disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation Area */}
      <section
        aria-label="Copilot Conversation History"
        className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[420px] max-h-[62vh]"
      >
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2.5">
              <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
                <Bot className="w-5 h-5" />
              </div>
              <h2 className="text-base font-semibold text-slate-900">
                Ask about your hardware inventory
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Every response is grounded in live database queries via validated backend tools. Copilot never executes raw SQL or alters device records without human approval.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-xl bg-blue-600 text-white px-4 py-2.5 rounded-xl rounded-tr-sm text-sm">
                    <p>{msg.text}</p>
                    <span className="block text-[10px] text-blue-100 mt-1 text-right">
                      {msg.timestamp}
                    </span>
                  </div>
                ) : (
                  <div className="w-full max-w-3xl bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80 text-xs">
                      <div className="flex items-center gap-2">
                        <Bot className="w-4 h-4 text-blue-600" />
                        <span className="font-semibold text-slate-800">
                          Asset Operations Copilot
                        </span>
                        {msg.response && (
                          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 font-mono text-[11px]">
                            {msg.response.tool_used}
                          </span>
                        )}
                      </div>
                      {msg.response && (
                        <span className="text-[11px] text-slate-500">
                          {msg.response.is_mock
                            ? 'Mock Copilot Mode'
                            : `Provider: ${msg.response.provider}`}
                        </span>
                      )}
                    </div>

                    {msg.isError ? (
                      <div className="flex items-start gap-2 text-sm text-red-700">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{msg.text}</span>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-800 leading-relaxed">{msg.text}</p>
                    )}

                    {/* Grounded Metrics */}
                    {msg.response && msg.response.metrics.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {msg.response.metrics.map((m) => (
                          <div
                            key={m.label}
                            className="bg-white border border-slate-200 rounded-lg px-3 py-2"
                          >
                            <div className="text-[11px] text-slate-500">{m.label}</div>
                            <div className="text-base font-semibold text-slate-900">{m.value}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Compact Grounded Devices Table */}
                    {msg.response && msg.response.devices.length > 0 && (
                      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                            <tr>
                              <th className="px-3 py-2 font-medium">Asset</th>
                              <th className="px-3 py-2 font-medium">Model</th>
                              <th className="px-3 py-2 font-medium">Status</th>
                              <th className="px-3 py-2 font-medium">Country</th>
                              <th className="px-3 py-2 font-medium">Warranty</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {msg.response.devices.map((d) => (
                              <tr
                                key={d.asset_tag}
                                onClick={() => onOpenDevice(d.asset_tag)}
                                className="hover:bg-blue-50/40 cursor-pointer"
                              >
                                <td className="px-3 py-2 font-mono font-semibold text-blue-700">
                                  {d.asset_tag}
                                </td>
                                <td className="px-3 py-2 text-slate-800">
                                  {d.manufacturer} {d.model}
                                </td>
                                <td className="px-3 py-2">
                                  <StatusBadge status={d.status} />
                                </td>
                                <td className="px-3 py-2 text-slate-600">{d.country}</td>
                                <td className="px-3 py-2 font-mono text-slate-600">
                                  {d.warranty_end}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Grounded Issues List */}
                    {msg.response && msg.response.issues.length > 0 && (
                      <div className="space-y-1.5">
                        {msg.response.issues.map((issue) => (
                          <div
                            key={issue.id}
                            className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onOpenDevice(issue.asset_tag)}
                                  className="font-mono font-semibold text-blue-700 hover:underline"
                                >
                                  {issue.asset_tag}
                                </button>
                                <SeverityBadge severity={issue.severity} />
                                <span className="font-medium text-slate-800">
                                  {formatIssueTypeLabel(issue.issue_type)}
                                </span>
                              </div>
                              <p className="text-slate-600">{issue.explanation}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Queued AI Suggestions Preview */}
                    {msg.response && msg.response.suggestions.length > 0 && (
                      <div className="space-y-1.5">
                        {msg.response.suggestions.map((sug) => (
                          <div
                            key={sug.id}
                            className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <span className="font-mono font-semibold text-blue-700 mr-2">
                                {sug.asset_tag}
                              </span>
                              <span className="font-mono text-slate-600">{sug.field_name}:</span>{' '}
                              <span className="text-red-700 line-through">
                                {sug.original_value ?? '(blank)'}
                              </span>{' '}
                              →{' '}
                              <span className="text-emerald-700 font-semibold">
                                {sug.suggested_value ?? 'Manual check'}
                              </span>
                            </div>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 capitalize">
                              {sug.review_status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Context Source & Action Links */}
                    {msg.response && (
                      <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Database className="w-3 h-3" />
                          Source: {msg.response.data_source}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {msg.response.actions.map((act) => (
                            <button
                              key={`${act.action_type}-${act.target}`}
                              type="button"
                              onClick={() => handleActionClick(act.action_type, act.target)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-300 text-slate-700 font-medium hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200"
                            >
                              {act.action_type === 'generate_suggestions' ? (
                                <Sparkles className="w-3 h-3" />
                              ) : (
                                <ExternalLink className="w-3 h-3" />
                              )}
                              {act.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div aria-live="polite" className="text-xs text-slate-500 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-600" />
              <span>Querying Asset Desk backend tools...</span>
            </div>
          )}
        </div>

        {/* Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="p-3 border-t border-slate-200 bg-slate-50/70 flex items-center gap-2"
        >
          <label htmlFor="copilot-message-input" className="sr-only">
            Ask Asset Operations Copilot
          </label>
          <input
            id="copilot-message-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about devices, warranties, duplicate serials, or ask to prepare fixes..."
            maxLength={600}
            className="flex-1 px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </form>
      </section>
    </div>
  );
};
