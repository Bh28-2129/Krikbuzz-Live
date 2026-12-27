import { useState, type FormEvent } from 'react';
import { Sparkles, Send, Database, AlertTriangle } from 'lucide-react';
import type { AskMatchResponseDTO } from '@krikbuzz/shared';
import { api, extractApiError } from '../services/api';

const QUICK_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'How many fours have been scored?',
  'Who is batting?',
];

export function AskMatchPanel({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<
    Array<{ question: string; response: AskMatchResponseDTO }>
  >([]);
  const [error, setError] = useState<string | null>(null);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [{ question: trimmed, response }, ...prev.slice(0, 7)]);
      setQuestion('');
    } catch (err) {
      setError(extractApiError(err, 'Failed to query match data.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  return (
    <section aria-label="Ask the Match AI" className="glass-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">
            Ask the Match
          </h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
          <Database className="h-2.5 w-2.5" aria-hidden="true" />
          DB Grounded
        </span>
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about this match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, wickets, top scorer, run rate..."
          className="input-field py-2 text-xs"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="btn-primary shrink-0 px-3 py-2"
          aria-label="Ask question"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(q)}
            className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-volt-500/40 hover:text-volt-300"
          >
            {q}
          </button>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
        >
          {error}
        </div>
      )}

      {history.length > 0 && (
        <div className="mt-3 max-h-60 space-y-2 overflow-y-auto pr-1">
          {history.map((item, idx) => (
            <div
              key={`${idx}-${item.question}`}
              className="rounded-xl border border-white/10 bg-navy-950/70 p-3"
            >
              <p className="text-[11px] font-semibold text-slate-400">
                Q: {item.question}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-white">
                {item.response.answer}
              </p>
              <div className="mt-1.5 flex items-center gap-1.5 text-[10px]">
                {item.response.grounded ? (
                  <span className="inline-flex items-center gap-1 rounded bg-volt-500/10 px-1.5 py-0.5 text-volt-400">
                    <Database className="h-2.5 w-2.5" aria-hidden="true" />
                    Verified ({item.response.source})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                    <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                    Data unavailable
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
