import React, { useEffect, useRef, useState } from 'react';
import { Bot, Send, Sparkles, User, X } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

function FormattedText({ text, isUser = false }) {
  return (
    <div className="space-y-1 whitespace-pre-wrap text-xs leading-relaxed">
      {text.split('\n').map((line, i) => {
        const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <p key={i}>
            {parts.map((part, j) => {
              if (part.startsWith('**') && part.endsWith('**')) {
                return (
                  <strong
                    key={j}
                    className={isUser ? 'font-bold text-white' : 'font-bold text-slate-950'}
                  >
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              if (part.startsWith('`') && part.endsWith('`')) {
                return (
                  <code
                    key={j}
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                      isUser
                        ? 'bg-white/20 text-white'
                        : 'bg-sky-50 text-sky-900 ring-1 ring-sky-200/80'
                    }`}
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              return <span key={j}>{part}</span>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export default function AiChatbot() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [suggestions, setSuggestions] = useState([
    'How does QR tamper detection work?',
    'What is Maximum Permissible Error (MPE)?',
    'Explain the verification lifecycle',
  ]);
  const [messages, setMessages] = useState([
    {
      sender: 'bot',
      text: 'Hello! I am **MetriVerify AI**. Ask me about your instruments, expiring certificates, MPE rules, or QR verification.',
    },
  ]);
  const endRef = useRef(null);

  useEffect(() => {
    apiRequest('/api/chatbot/suggestions')
      .then((res) => {
        if (res.suggestions?.length) setSuggestions(res.suggestions);
      })
      .catch(() => {});
  }, [user?.id, user?.role]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  const sendMessage = async (text) => {
    const trimmed = (text ?? input).trim();
    if (!trimmed || sending) return;

    setInput('');
    setMessages((prev) => [...prev, { sender: 'user', text: trimmed }]);
    setSending(true);
    try {
      const res = await apiRequest('/api/chatbot/ask', {
        method: 'POST',
        body: { message: trimmed },
      });
      if (res.suggestions?.length) setSuggestions(res.suggestions);
      setMessages((prev) => [
        ...prev,
        { sender: 'bot', text: res.reply, mode: res.mode },
      ]);
    } catch (err) {
      const hint =
        err.status === 404
          ? 'Chatbot endpoint returned 404. Please restart the backend server (`npm run dev:memory`) so the new `/api/chatbot` route is loaded.'
          : `Unable to reach assistant: ${err.message}`;
      setMessages((prev) => [...prev, { sender: 'bot', text: hint }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end">
      {open && (
        <div className="mb-3 flex h-[490px] w-[375px] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-3xl border border-indigo-200/80 bg-white shadow-2xl shadow-indigo-950/20">
          {/* Colorful Gradient Header */}
          <div className="bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-900 px-4 py-3.5 text-white">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 shadow-md shadow-sky-500/30 ring-1 ring-white/25">
                  <Sparkles className="h-4 w-4 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-extrabold tracking-wide text-white">
                      MetriVerify AI
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-400/30">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      Live
                    </span>
                  </div>
                  <p className="text-[10px] text-sky-200/80">
                    Scope:{' '}
                    {user
                      ? `${user.role.toUpperCase()} • ${user.jurisdiction}`
                      : 'Public Registry'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="rounded-xl p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-gradient-to-b from-slate-50 to-sky-50/40 p-4">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex items-start gap-2.5 ${
                  m.sender === 'user' ? 'flex-row-reverse' : ''
                }`}
              >
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl shadow-sm ${
                    m.sender === 'user'
                      ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white'
                      : 'bg-gradient-to-br from-sky-500 to-cyan-600 text-white'
                  }`}
                >
                  {m.sender === 'user' ? (
                    <User className="h-3.5 w-3.5" />
                  ) : (
                    <Bot className="h-3.5 w-3.5" />
                  )}
                </div>
                <div
                  className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 shadow-sm ${
                    m.sender === 'user'
                      ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white'
                      : 'border border-slate-200/90 border-l-4 border-l-sky-500 bg-white text-slate-800'
                  }`}
                >
                  <FormattedText text={m.text} isUser={m.sender === 'user'} />
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex items-center gap-2 text-xs font-medium text-indigo-600">
                <Bot className="h-4 w-4 animate-pulse" />
                <span>Analyzing registry...</span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Colorful Suggested Prompts */}
          {suggestions.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-white px-3 py-2.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => sendMessage(s)}
                  className="shrink-0 rounded-full border border-indigo-200 bg-gradient-to-r from-sky-50 to-indigo-50 px-3 py-1 text-[10px] font-bold text-indigo-800 transition hover:from-sky-100 hover:to-indigo-100"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about certificates, MPE, or status..."
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm transition hover:from-blue-700 hover:to-indigo-700 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Vibrant Floating Launcher */}
      <button
        onClick={() => setOpen((v) => !v)}
        className="group flex items-center gap-2.5 rounded-full bg-gradient-to-r from-blue-600 via-indigo-600 to-sky-600 px-5 py-3 text-xs font-extrabold text-white shadow-xl shadow-indigo-600/30 ring-2 ring-white/80 transition hover:scale-105 hover:shadow-indigo-600/45"
      >
        <Sparkles className="h-4 w-4 text-amber-300 transition group-hover:rotate-12" />
        <span>MetriVerify AI</span>
      </button>
    </div>
  );
}
