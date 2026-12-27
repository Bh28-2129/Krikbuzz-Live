import { useState } from 'react';
import { Shield, Play, RotateCcw, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { useMatchSocket } from '../hooks/useMatchSocket';
import { api, extractApiError } from '../services/api';
import { ScoreboardCard } from '../components/ScoreboardCard';

export function AdminPage() {
  const live = useMatchSocket('demo');
  const [busy, setBusy] = useState<'sim' | 'reset' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSimulate = async () => {
    setBusy('sim');
    setFeedback(null);
    try {
      const res = await api.simulateBall('demo');
      setFeedback({
        type: 'ok',
        text: `Simulated delivery #${res.ball.seq} (${res.ball.over - 1}.${res.ball.ball}): ${res.ball.totalRuns} run(s)${res.ball.isWicket ? ' · WICKET' : ''}.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: extractApiError(err, 'Simulation failed.') });
    } finally {
      setBusy(null);
    }
  };

  const handleReset = async () => {
    setBusy('reset');
    setFeedback(null);
    try {
      await api.resetMatch('demo');
      await live.refresh();
      setFeedback({ type: 'ok', text: 'Demo match reset to ball #0 and live.' });
    } catch (err) {
      setFeedback({ type: 'err', text: extractApiError(err, 'Reset failed.') });
    } finally {
      setBusy(null);
    }
  };

  if (live.loading || !live.match) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-volt-500" aria-label="Loading admin panel" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-volt-500/15 text-volt-400">
            <Shield className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-extrabold text-white">Admin Match Controls</h1>
            <p className="text-xs text-slate-400">
              Trigger manual deliveries or reset the permanent demo match.
            </p>
          </div>
        </div>
      </div>

      <ScoreboardCard
        match={live.match}
        connectionState={live.connectionState}
        lastSeq={live.lastSeq}
      />

      <div className="glass-card p-5 space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-white">
          Simulator Actions
        </h2>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleSimulate()}
            className="btn-primary text-xs"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {busy === 'sim' ? 'Simulating...' : 'Simulate Next Ball'}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleReset()}
            className="btn-secondary text-xs border-rose-500/30 text-rose-300 hover:bg-rose-500/10"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {busy === 'reset' ? 'Resetting...' : 'Reset Demo Match'}
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs ${
              feedback.type === 'ok'
                ? 'border border-volt-500/30 bg-volt-500/10 text-volt-300'
                : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="grid gap-3 pt-2 sm:grid-cols-3 text-xs">
          <div className="rounded-xl border border-white/10 bg-navy-950/60 p-3">
            <p className="text-slate-400">Match ID</p>
            <p className="mt-1 font-mono font-bold text-white">{live.match.id}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-navy-950/60 p-3">
            <p className="text-slate-400">Persisted Deliveries</p>
            <p className="mt-1 font-mono font-bold text-volt-400 tabular-nums">
              {live.balls.length}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-navy-950/60 p-3">
            <p className="text-slate-400">Last Sequence</p>
            <p className="mt-1 font-mono font-bold text-white tabular-nums">
              #{live.lastSeq}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
