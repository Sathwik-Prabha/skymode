import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  MessageSquare,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AlertFeedStatus,
  GeoLocation,
  UserPreferences,
  WeatherBundle,
  WeatherChatMessage,
  WeatherChatMode,
} from '../types/weather';
import { streamWeatherChat } from '../services/weatherChat';
import {
  buildStarterPrompts,
  buildWeatherContextSummary,
  MAX_CHAT_MESSAGE_CHARS,
  parseSafeMarkdownBlocks,
} from '../utils/weatherChat';
import { formatTemp, getWeatherCondition } from '../utils/weather';

interface WeatherChatDrawerProps {
  open: boolean;
  onClose: () => void;
  bundle: WeatherBundle | null;
  alertStatus: AlertFeedStatus | null;
  favorites: GeoLocation[];
  prefs: UserPreferences;
  queuedPrompt: string | null;
  onConsumeQueuedPrompt: () => void;
}

const SESSION_STORAGE_KEY = 'skymode_weather_chat_thread_v1';

function loadSessionMessages(): WeatherChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is WeatherChatMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as WeatherChatMessage).id === 'string' &&
          ((m as WeatherChatMessage).role === 'user' || (m as WeatherChatMessage).role === 'model') &&
          typeof (m as WeatherChatMessage).text === 'string'
      )
      .slice(-30);
  } catch {
    return [];
  }
}

function makeMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const FormattedAssistantText: React.FC<{ text: string }> = ({ text }) => {
  const blocks = useMemo(() => parseSafeMarkdownBlocks(text), [text]);
  if (blocks.length === 0) return null;

  return (
    <div className="space-y-2.5 text-[14px] leading-relaxed text-slate-800 dark:text-slate-100">
      {blocks.map((block, bIdx) => {
        if (block.type === 'list') {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-4 list-disc marker:text-[#6D4AFF] dark:marker:text-[#C8F560]">
              {block.items.map((runs, iIdx) => (
                <li key={iIdx}>
                  {runs.map((run, rIdx) =>
                    run.bold ? (
                      <strong key={rIdx} className="font-semibold text-slate-950 dark:text-white">
                        {run.text}
                      </strong>
                    ) : (
                      <React.Fragment key={rIdx}>{run.text}</React.Fragment>
                    )
                  )}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={bIdx}>
            {block.runs.map((run, rIdx) =>
              run.bold ? (
                <strong key={rIdx} className="font-semibold text-slate-950 dark:text-white">
                  {run.text}
                </strong>
              ) : (
                <React.Fragment key={rIdx}>{run.text}</React.Fragment>
              )
            )}
          </p>
        );
      })}
    </div>
  );
};

export const WeatherChatDrawer: React.FC<WeatherChatDrawerProps> = ({
  open,
  onClose,
  bundle,
  alertStatus,
  favorites,
  prefs,
  queuedPrompt,
  onConsumeQueuedPrompt,
}) => {
  const [messages, setMessages] = useState<WeatherChatMessage[]>(() => loadSessionMessages());
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<WeatherChatMode>('fast');
  const [streaming, setStreaming] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const weatherContext = useMemo(
    () => buildWeatherContextSummary(bundle, alertStatus, favorites, prefs),
    [bundle, alertStatus, favorites, prefs]
  );

  const starterPrompts = useMemo(
    () => buildStarterPrompts(bundle, alertStatus),
    [bundle, alertStatus]
  );

  const activeConditionSummary = useMemo(() => {
    if (!bundle) return 'Syncing live forecast';
    const cond = getWeatherCondition(bundle.current.weatherCode, bundle.current.isDay);
    const alertCount = alertStatus?.alerts.length ?? 0;
    const parts = [
      bundle.location.name,
      formatTemp(bundle.current.temperatureC, prefs.tempUnit),
      cond.shortLabel,
    ];
    if (alertCount > 0) {
      parts.push(`${alertCount} ${alertCount === 1 ? 'alert' : 'alerts'}`);
    }
    return parts.join(' · ');
  }, [bundle, alertStatus, prefs.tempUnit]);

  // Persist recent conversation across tab switches in the current session
  useEffect(() => {
    try {
      const toStore = messages.filter((m) => m.text.trim().length > 0).slice(-30);
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // ignore storage quota errors
    }
  }, [messages]);

  // Smooth auto-scroll on new messages or streamed tokens
  useEffect(() => {
    if (!open) return;
    scrollEndRef.current?.scrollIntoView({
      behavior: prefs.motion === 'reduced' ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [messages, open, prefs.motion]);

  // Focus input when opened and allow Escape to close
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 120);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  // Cancel any active stream on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleStopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStreamingMessageId(null);
  }, []);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim().slice(0, MAX_CHAT_MESSAGE_CHARS);
      if (!trimmed || streaming) return;

      setErrorMessage(null);
      setLastFailedPrompt(null);
      setInput('');

      const historyBefore = messages;
      const userMsg: WeatherChatMessage = {
        id: makeMessageId('user'),
        role: 'user',
        text: trimmed,
        createdAt: Date.now(),
      };
      const assistantId = makeMessageId('model');
      const assistantPlaceholder: WeatherChatMessage = {
        id: assistantId,
        role: 'model',
        text: '',
        createdAt: Date.now(),
        mode,
      };

      setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
      setStreaming(true);
      setStreamingMessageId(assistantId);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const result = await streamWeatherChat({
          message: trimmed,
          history: historyBefore,
          mode,
          weatherContext,
          signal: controller.signal,
          onToken: (delta) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + delta } : m))
            );
          },
        });

        if (!result.fullText.trim()) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    text: 'I could not generate a response for that question. Please try rephrasing.',
                  }
                : m
            )
          );
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) {
          setMessages((prev) =>
            prev.filter((m) => !(m.id === assistantId && m.text.trim().length === 0))
          );
          return;
        }
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to reach the weather assistant right now.';
        setErrorMessage(msg);
        setLastFailedPrompt(trimmed);
        // Remove the empty placeholder assistant bubble on failure
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantId && m.text.trim().length === 0))
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setStreaming(false);
        setStreamingMessageId(null);
      }
    },
    [messages, mode, streaming, weatherContext]
  );

  // If opened from an alert banner ("Ask Weather AI"), automatically send the queued alert prompt
  useEffect(() => {
    if (!open || !queuedPrompt || streaming) return;
    const promptToRun = queuedPrompt;
    onConsumeQueuedPrompt();
    void sendMessage(promptToRun);
  }, [open, queuedPrompt, streaming, onConsumeQueuedPrompt, sendMessage]);

  const handleClearChat = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStreamingMessageId(null);
    setErrorMessage(null);
    setLastFailedPrompt(null);
    setMessages([]);
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  if (!open) return null;

  const activeAlertsCount = alertStatus?.alerts.length ?? 0;

  return (
    <div
      className="fixed inset-0 sky-modal-layer flex justify-end p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weather-chat-title"
    >
      {/* Scrim backdrop */}
      <button
        type="button"
        aria-label="Close weather assistant"
        onClick={onClose}
        className="fixed inset-0 sky-modal-scrim transition-opacity"
      />

      {/* Slide-over Liquid Glass drawer panel */}
      <aside className="relative z-10 w-full max-w-[440px] flex flex-col lg-chat-drawer rounded-[28px] overflow-hidden shadow-2xl">
        {/* Drawer Header */}
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-200/80 dark:border-white/10 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="weather-chat-title"
                className="font-display text-base sm:text-lg font-semibold tracking-tight text-slate-950 dark:text-[#F5F3EF]"
              >
                Weather Assistant
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono-num truncate">
                {activeConditionSummary}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearChat}
                  aria-label="Clear conversation"
                  title="Clear conversation"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.07] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close weather assistant"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.07] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

        </div>

        {/* Scrollable Conversation Thread */}
        <div
          className="flex-1 sky-modal-scroll overflow-y-auto px-4 sm:px-5 py-4 space-y-4"
          aria-live="polite"
          aria-relevant="additions text"
        >
          {messages.length === 0 ? (
            <div className="space-y-5 pt-2">
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-900 dark:text-[#F5F3EF]">
                  Ask about live forecasts, weather alerts, air quality, or outdoor plans.
                </p>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Answers use {bundle?.location.name ?? 'your active city'}&apos;s live Open-Meteo
                  readings
                  {activeAlertsCount > 0
                    ? ` and ${activeAlertsCount} active weather ${activeAlertsCount === 1 ? 'alert' : 'alerts'}`
                    : ' and active alert monitors'}
                  .
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Suggested questions
                </p>
                <div className="space-y-2">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={streaming}
                      onClick={() => void sendMessage(prompt)}
                      className="w-full text-left align-top px-3.5 py-2.5 rounded-xl border border-slate-200/85 dark:border-white/10 bg-white/10 hover:bg-white/20 hover:border-[#6D4AFF]/45 dark:hover:border-[#C8F560]/40 text-xs sm:text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isCurrentStream = streaming && msg.id === streamingMessageId;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={
                      isUser
                        ? 'max-w-[88%] rounded-2xl rounded-br-md px-3.5 py-2.5 bg-[#6D4AFF] dark:bg-[#C8F560] text-white dark:text-[#080B13] text-[14px] leading-relaxed font-medium whitespace-pre-wrap break-words'
                        : 'max-w-[94%] rounded-2xl rounded-bl-md px-4 py-3 bg-white/10 border border-white/20 break-words'
                    }
                  >
                    {isUser ? (
                      msg.text
                    ) : msg.text.length > 0 ? (
                      <FormattedAssistantText text={msg.text} />
                    ) : (
                      <span className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        Checking live weather telemetry...
                      </span>
                    )}
                    {isCurrentStream && msg.text.length > 0 && (
                      <span
                        aria-hidden="true"
                        className="inline-block w-1.5 h-4 ml-1 align-middle bg-[#6D4AFF] dark:bg-[#C8F560] animate-pulse rounded-xs"
                      />
                    )}
                  </div>
                </div>
              );
            })
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-rose-300/80 dark:border-rose-400/35 bg-rose-50/90 dark:bg-rose-500/10 px-3.5 py-3 text-xs text-rose-900 dark:text-rose-200 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-300" aria-hidden="true" />
                <p className="leading-relaxed">{errorMessage}</p>
              </div>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => void sendMessage(lastFailedPrompt)}
                  className="inline-flex items-center gap-1.5 font-semibold text-rose-800 dark:text-rose-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 rounded px-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry question</span>
                </button>
              )}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleFormSubmit}
          className="sky-chat-composer px-4 sm:px-5 pt-3 pb-5 border-t border-white/15 shrink-0"
        >
          <div className="sky-chat-input flex items-center gap-2 rounded-2xl border pl-4 pr-2 py-2 focus-within:border-[#6D4AFF] dark:focus-within:border-[#C8F560] transition-colors">
            <label htmlFor="weather-chat-input" className="sr-only">
              Ask about weather, forecasts, or active alerts
            </label>
            <textarea
              ref={textareaRef}
              id="weather-chat-input"
              rows={1}
              value={input}
              maxLength={MAX_CHAT_MESSAGE_CHARS}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={`Ask about ${bundle?.location.name ?? 'weather'}, alerts, rain, or AQI...`}
              disabled={streaming}
              className="min-w-0 flex-1 resize-none bg-transparent text-left text-sm text-slate-900 dark:text-[#F5F3EF] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none max-h-28 py-2 leading-5 placeholder:truncate"
            />

            {streaming ? (
              <button
                type="button"
                onClick={handleStopStreaming}
                aria-label="Stop response"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-900 dark:bg-white/15 text-white hover:opacity-90 transition-opacity shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={input.trim().length === 0}
                aria-label="Send message"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#6D4AFF] dark:bg-[#C8F560] text-white dark:text-[#080B13] hover:opacity-92 disabled:opacity-35 disabled:cursor-not-allowed transition-opacity shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="mt-2 px-1 text-[11px] leading-none text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
            <span>Enter to send · Shift+Enter for new line</span>
            <span className="font-mono-num">
              Fast mode
            </span>
          </p>
        </form>
      </aside>
    </div>
  );
};

interface WeatherChatLauncherProps {
  onOpen: () => void;
  alertCount: number;
}

export const WeatherChatLauncher: React.FC<WeatherChatLauncherProps> = ({
  onOpen,
  alertCount,
}) => {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Open Weather Assistant chat"
      className="sky-pressable lg-ask-ai-pill fixed z-[60] right-4 bottom-[96px] md:right-6 md:bottom-6 md:bottom-6 h-11 px-4 rounded-full inline-flex items-center justify-center gap-2 text-[13.5px] font-semibold whitespace-nowrap hover:brightness-110 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-95" aria-hidden="true" />
      <span className="hidden sm:inline">Ask AI</span>
      {alertCount > 0 ? (
        <span
          aria-label={`${alertCount} active ${alertCount === 1 ? 'alert' : 'alerts'}`}
          className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-mono-num font-semibold bg-white/25 border border-white/45 text-white"
        >
          {alertCount}
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="w-2 h-2 rounded-full bg-white/70 ring-2 ring-white/25"
        />
      )}
    </button>
  );
};
