import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Send, Trash2 } from 'lucide-react';
import type { ChatMessage, SavedOpportunity, UserRequirements } from '../types';

interface ChatViewProps {
  messages: ChatMessage[];
  requirements: UserRequirements;
  saved: SavedOpportunity[];
  onMessagesChange: (next: ChatMessage[]) => void;
}

const STARTER_QUESTIONS = [
  'How should I tailor my resume for these target roles?',
  'What should I ask when requesting a referral on LinkedIn?',
  'How do I prepare for a software engineering intern interview?',
  'Help me prioritize my saved internships by deadline.',
];

function renderInlineText(text: string) {
  const cleaned = text.replace(/\$\\rightarrow\$/g, '→').replace(/\$\\to\$/g, '→');
  const tokens = cleaned.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="font-mono text-[12px] px-1 py-0.5 rounded bg-slate-200/70 text-slate-900"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      return <em key={idx}>{token.slice(1, -1)}</em>;
    }
    return <span key={idx}>{token}</span>;
  });
}

function renderSafeParagraphs(text: string) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" aria-hidden="true" />;
        }
        if (/^[-*_]{3,}$/.test(trimmed)) {
          return <hr key={idx} className="border-slate-200 my-2" />;
        }
        if (/^#{1,4}\s+/.test(trimmed)) {
          return (
            <h3 key={idx} className="font-display text-sm font-semibold text-slate-900 pt-1.5">
              {renderInlineText(trimmed.replace(/^#{1,4}\s+/, ''))}
            </h3>
          );
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <p key={idx} className="pl-3.5 relative leading-relaxed">
              <span className="absolute left-0 text-slate-400" aria-hidden="true">·</span>
              {renderInlineText(trimmed.replace(/^[-*•]\s+/, ''))}
            </p>
          );
        }
        const numberedMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
        if (numberedMatch) {
          return (
            <p key={idx} className="pl-5 relative leading-relaxed">
              <span className="absolute left-0 font-mono text-xs text-slate-500 top-0.5">
                {numberedMatch[1]}
              </span>
              {renderInlineText(numberedMatch[2])}
            </p>
          );
        }
        return (
          <p key={idx} className="leading-relaxed">
            {renderInlineText(trimmed)}
          </p>
        );
      })}
    </div>
  );
}

export function ChatView({ messages, requirements, saved, onMessagesChange }: ChatViewProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  const sendQuestion = async (rawText: string) => {
    const question = rawText.trim();
    if (!question || loading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now().toString(36)}`,
      role: 'user',
      text: question,
      createdAt: new Date().toISOString(),
    };
    const updatedHistory = [...messages, userMsg];
    onMessagesChange(updatedHistory);
    setInput('');
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: updatedHistory.slice(-12),
          requirements,
          savedSummary: saved.slice(0, 8).map((item) => ({
            title: item.title,
            company: item.company,
            status: item.status,
            deadline: item.deadline,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Unable to reach career advisor (${res.status}).`);
      }

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now().toString(36)}`,
        role: 'assistant',
        text: String(data.reply || ''),
        createdAt: new Date().toISOString(),
      };
      onMessagesChange([...updatedHistory, assistantMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong sending your question.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendQuestion(input);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-8.5rem)] min-h-[520px] w-full max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Career Doubts Assistant
          </h1>
          <p className="text-sm text-slate-600">
            Ask questions about internship eligibility, resume tailoring, interview prep, referrals, or your saved opportunities.
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onMessagesChange([]);
              setError('');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Clear chat
          </button>
        )}
      </div>

      {/* Chat transcript container */}
      <section
        aria-label="Conversation transcript"
        className="flex-1 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-0"
      >
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col justify-center items-start max-w-xl mx-auto py-8 space-y-5">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-500">
                  Context loaded · {requirements.major || 'Student profile'}
                  {requirements.graduationYear ? ` · Class of ${requirements.graduationYear}` : ''}
                  {` · ${saved.length} saved`}
                </p>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  What would you like to clarify about your job or internship search?
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Answers take your target roles, skills, and saved tracker deadlines into account so guidance stays specific to your search.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                {STARTER_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendQuestion(q)}
                    className="text-left px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 hover:border-slate-300 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-sm ${
                      isUser
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-50 text-slate-800 border border-slate-200'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-medium mb-1 ${
                        isUser ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {isUser ? 'You' : 'Career Advisor'}
                      {' · '}
                      <span className="font-mono tabular-nums">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </p>
                    {renderSafeParagraphs(msg.text)}
                  </div>
                </div>
              );
            })
          )}

          {loading && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-xl">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" aria-hidden="true" />
                Thinking...
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {error && (
          <div
            role="alert"
            className="mx-4 mb-3 flex items-start gap-2 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900"
          >
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-200 p-3 flex items-end gap-2.5 bg-slate-50/70"
        >
          <label htmlFor="career-chat-input" className="sr-only">
            Ask a question about jobs, internships, or applications
          </label>
          <textarea
            id="career-chat-input"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendQuestion(input);
              }
            }}
            placeholder="Ask a doubt (e.g. Am I eligible for Summer 2027 internships as a sophomore?)..."
            className="flex-1 resize-none px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 max-h-32"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send message"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            Send
          </button>
        </form>
      </section>
    </div>
  );
}
