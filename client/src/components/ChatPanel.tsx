import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import type { ChatMessageDTO } from '@krikbuzz/shared';
import { useAuth } from '../context/AuthContext';
import { api, extractApiError } from '../services/api';

export function ChatPanel({
  matchId,
  messages,
  onNewMessage,
}: {
  matchId: string;
  messages: ChatMessageDTO[];
  onNewMessage: (msg: ChatMessageDTO) => void;
}) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !user) return;
    setSending(true);
    setError(null);
    try {
      const msg = await api.sendChatMessage(matchId, trimmed);
      onNewMessage(msg);
      setText('');
    } catch (err) {
      setError(extractApiError(err, 'Unable to send message.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live fan chat"
      className="glass-card flex h-full flex-col p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-volt-500" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">
            Fan Chat
          </h2>
        </div>
        <span className="text-[11px] text-slate-400">AI moderated · 5/10s</span>
      </div>

      <div className="mt-3 max-h-72 min-h-[180px] flex-1 space-y-2 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-navy-950/40 px-4 py-8 text-center text-xs text-slate-400">
            No messages yet. Cheer on your team!
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-white/5 bg-navy-950/70 px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-volt-400">{m.userName}</span>
                <span className="text-[10px] text-slate-500 tabular-nums">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="mt-0.5 break-words text-xs text-slate-200">{m.text}</p>
            </div>
          ))
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-2.5 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
        >
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {user ? (
        <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
          <label htmlFor="fan-chat-input" className="sr-only">
            Chat message
          </label>
          <input
            id="fan-chat-input"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={400}
            placeholder="Say something about the match..."
            className="input-field py-2 text-xs"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="btn-primary shrink-0 px-3 py-2"
            aria-label="Send chat message"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      ) : (
        <div className="mt-3 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs">
          <span className="text-slate-300">Log in to join the chat.</span>
          <Link to="/login" className="font-semibold text-volt-400 hover:underline">
            Log in
          </Link>
        </div>
      )}
    </section>
  );
}
