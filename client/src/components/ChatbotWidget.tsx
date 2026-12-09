import { useMutation, useQuery } from '@tanstack/react-query';
import { MessageCircleQuestion, SendHorizontal, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { ChatReply } from '@/lib/types';

type Turn =
  | { id: number; from: 'user'; text: string }
  | { id: number; from: 'bot'; reply: ChatReply; rated?: 'helpful' | 'not_helpful' }
  | { id: number; from: 'error'; text: string };

const MAX = 500;

/**
 * Help assistant. Answers come from the server's curated FAQ; it never sees
 * the user's records. Conversations live only in this component's state.
 */
export function ChatbotWidget() {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const nextId = useRef(1);
  const listRef = useRef<HTMLDivElement>(null);

  const starters = useQuery({
    queryKey: ['chatbot', 'suggestions', session?.user.id ?? 'anon'],
    queryFn: () => api.get<{ suggestions: string[] }>('/chatbot/suggestions'),
    enabled: open,
    staleTime: Infinity,
  });

  const ask = useMutation({
    mutationFn: (message: string) => api.post<ChatReply>('/chatbot/message', { message }),
    onSuccess: (reply) => setTurns((t) => [...t, { id: nextId.current++, from: 'bot', reply }]),
    onError: (err) => setTurns((t) => [...t, { id: nextId.current++, from: 'error', text: errorMessage(err) }]),
  });

  const rate = useMutation({
    mutationFn: (v: { turnId: number; faqId: string | null; category: 'helpful' | 'not_helpful' }) =>
      api.post('/chatbot/feedback', { category: v.category, faqId: v.faqId }),
    onSuccess: (_d, v) =>
      setTurns((t) => t.map((x) => (x.id === v.turnId && x.from === 'bot' ? { ...x, rated: v.category } : x))),
  });

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [turns, ask.isPending]);

  function send(text: string) {
    const message = text.trim().slice(0, MAX);
    if (!message || ask.isPending) return;
    setTurns((t) => [...t, { id: nextId.current++, from: 'user', text: message }]);
    setInput('');
    ask.mutate(message);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  const lastBot = [...turns].reverse().find((t) => t.from === 'bot');
  const suggestions = lastBot?.from === 'bot' ? lastBot.reply.suggestions : (starters.data?.suggestions ?? []);

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 rounded-full bg-brand-solid px-4 py-2.5 text-sm font-medium text-white shadow-pop hover:bg-brand-solid-hover"
        >
          <MessageCircleQuestion className="size-4" aria-hidden />
          Help
        </button>
      )}
      {open && (
        <section
          aria-label="Help assistant"
          className="fixed inset-x-3 bottom-3 z-40 flex max-h-[80vh] flex-col overflow-hidden rounded-card border border-line bg-surface shadow-pop sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-96"
        >
          <header className="flex items-center justify-between border-b border-line px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Help assistant</h2>
              <p className="text-xs text-ink-3">Answers from the MetriVerify help library</p>
            </div>
            <button onClick={() => setOpen(false)} className="rounded-md p-1 text-ink-3 hover:bg-subtle hover:text-ink" aria-label="Close help">
              <X className="size-4" />
            </button>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
            {turns.length === 0 && (
              <p className="text-sm text-ink-2">
                Ask how verification works, what a certificate status means, or how to use a page. I can’t see your records.
              </p>
            )}
            {turns.map((t) =>
              t.from === 'user' ? (
                <p key={t.id} className="ml-8 rounded-2xl rounded-br-sm bg-brand-solid px-3 py-2 text-sm text-white">
                  {t.text}
                </p>
              ) : t.from === 'error' ? (
                <p key={t.id} role="alert" className="mr-8 rounded-2xl bg-bad-soft px-3 py-2 text-sm text-bad">
                  {t.text}
                </p>
              ) : (
                <div key={t.id} className="mr-6 space-y-2 rounded-2xl rounded-bl-sm bg-subtle px-3 py-2.5 text-sm text-ink">
                  <p className="whitespace-pre-line">{t.reply.reply}</p>
                  {t.reply.links.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {t.reply.links.map((l) => (
                        <Link key={l.href} to={l.href} className="text-sm font-medium text-brand hover:underline" onClick={() => setOpen(false)}>
                          {l.label} →
                        </Link>
                      ))}
                    </div>
                  )}
                  {t.reply.faqId && (
                    <div className="flex items-center gap-1 pt-1 text-xs text-ink-3">
                      {t.rated ? (
                        <span>Thanks for the feedback.</span>
                      ) : (
                        <>
                          <span className="mr-1">Helpful?</span>
                          {(['helpful', 'not_helpful'] as const).map((c) => (
                            <button
                              key={c}
                              onClick={() => rate.mutate({ turnId: t.id, faqId: t.reply.faqId, category: c })}
                              className="rounded p-1 hover:bg-line hover:text-ink"
                              aria-label={c === 'helpful' ? 'Yes, helpful' : 'Not helpful'}
                            >
                              {c === 'helpful' ? <ThumbsUp className="size-3.5" /> : <ThumbsDown className="size-3.5" />}
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            )}
            {ask.isPending && <p className="mr-8 animate-pulse rounded-2xl bg-subtle px-3 py-2 text-sm text-ink-3">Looking that up…</p>}
          </div>

          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-line px-4 py-2.5">
              {suggestions.slice(0, 3).map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-full border border-line-strong px-2.5 py-1 text-xs text-ink-2 hover:border-brand hover:text-brand"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-line px-3 py-3">
            <label htmlFor="chat-input" className="sr-only">
              Your question
            </label>
            <input
              id="chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={MAX}
              placeholder="Ask a question"
              autoComplete="off"
              className="h-9 flex-1 rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:border-brand focus:ring-[3px] focus:ring-brand/20 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || ask.isPending}
              className={cn('grid size-9 place-items-center rounded-lg bg-brand-solid text-white hover:bg-brand-solid-hover disabled:opacity-40')}
              aria-label="Send"
            >
              <SendHorizontal className="size-4" />
            </button>
          </form>
          <p className="px-4 pb-3 text-[11px] leading-snug text-ink-3">General guidance, not legal advice. Conversations are not stored.</p>
        </section>
      )}
    </>
  );
}
