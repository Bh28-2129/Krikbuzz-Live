import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Target, CheckCircle2, Lock, AlertCircle } from 'lucide-react';
import {
  PREDICTION_BUCKETS,
  type BallEventDTO,
  type MatchSummaryDTO,
  type PredictionBucket,
  type PredictionDTO,
} from '@krikbuzz/shared';
import { useAuth } from '../context/AuthContext';
import { api, extractApiError } from '../services/api';

const BUCKET_META: Record<PredictionBucket, { label: string; hint: string }> = {
  '0-5': { label: '0–5 runs', hint: 'Tight bowling over' },
  '6-10': { label: '6–10 runs', hint: 'Balanced scoring' },
  '11+': { label: '11+ runs', hint: 'Big hitting over' },
};

export function PredictionPanel({
  match,
  lastSeq,
  balls = [],
}: {
  match: MatchSummaryDTO;
  lastSeq: number;
  balls?: BallEventDTO[];
}) {
  const { user } = useAuth();
  const currentInningsSummary = (match.innings ?? []).find(
    (i) => i.inningsNumber === match.currentInnings,
  );
  const currentLegalBalls = currentInningsSummary?.legalBalls ?? 0;

  // Determine the highest over that has already had at least one delivery (legal or illegal)
  const highestStartedOverFromBalls = balls
    .filter((b) => b.innings === match.currentInnings)
    .reduce((max, b) => (b.over > max ? b.over : max), 0);
  const highestStartedOverFromLegal =
    currentLegalBalls === 0
      ? 0
      : Math.floor((currentLegalBalls - 1) / 6) + 1;
  const highestStartedOver = Math.max(
    highestStartedOverFromBalls,
    highestStartedOverFromLegal,
  );

  // Next over that has NOT started yet (fixes off-by-one when legalBalls === 6, 12, ...)
  const nextOpenOver = Math.min(match.totalOvers, highestStartedOver + 1);
  const allOversStarted = highestStartedOver >= match.totalOvers;

  const [selectedOver, setSelectedOver] = useState(nextOpenOver);
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [predictions, setPredictions] = useState<PredictionDTO[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setSelectedOver(nextOpenOver);
  }, [match.currentInnings]);

  useEffect(() => {
    setSelectedOver((prev) => (prev < nextOpenOver ? nextOpenOver : prev));
  }, [nextOpenOver]);

  useEffect(() => {
    if (!user) {
      setPredictions([]);
      return;
    }
    let cancelled = false;
    api
      .getMyPredictions(match.id)
      .then((data) => {
        if (!cancelled) setPredictions(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [match.id, user, lastSeq]);

  const overStarted = allOversStarted || selectedOver <= highestStartedOver;

  const alreadyPredicted = predictions.some(
    (p) => p.innings === match.currentInnings && p.over === selectedOver,
  );

  const handleSubmit = async () => {
    if (!user) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const pred = await api.submitPrediction(match.id, {
        innings: match.currentInnings,
        over: selectedOver,
        bucket: selectedBucket,
      });
      setPredictions((prev) => [pred, ...prev]);
      setFeedback({
        type: 'ok',
        text: `Locked in "${pred.bucket}" for Inn ${pred.innings}, Over ${pred.over}!`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: extractApiError(err, 'Could not submit prediction.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-label="Over predictions" className="glass-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-volt-500" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">
            Predict Next Over
          </h2>
        </div>
        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-slate-300">
          10 exact · 3 adjacent
        </span>
      </div>

      {!user ? (
        <div className="mt-4 rounded-xl border border-dashed border-white/15 bg-navy-950/50 p-4 text-center">
          <p className="text-xs text-slate-300">
            Sign in to predict over run buckets and climb the live leaderboard.
          </p>
          <Link to="/login" className="btn-primary mt-3 text-xs py-2">
            Sign in to Predict
          </Link>
        </div>
      ) : match.status === 'completed' ? (
        <p className="mt-4 text-xs text-slate-400">
          Predictions are closed because this match is completed.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="prediction-over" className="text-xs font-medium text-slate-300">
              Innings {match.currentInnings} · Target Over
            </label>
            <select
              id="prediction-over"
              value={selectedOver}
              onChange={(e) => setSelectedOver(Number(e.target.value))}
              className="rounded-lg border border-white/15 bg-navy-950 px-2.5 py-1.5 text-xs font-semibold text-white focus:border-volt-500 focus:outline-none"
            >
              {Array.from({ length: Math.min(5, match.totalOvers - nextOpenOver + 1) }, (_, i) => {
                const ov = nextOpenOver + i;
                return (
                  <option key={ov} value={ov}>
                    Over {ov}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Run bucket">
            {PREDICTION_BUCKETS.map((bucket) => {
              const active = selectedBucket === bucket;
              return (
                <button
                  key={bucket}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSelectedBucket(bucket)}
                  className={`rounded-xl border px-2 py-2.5 text-center transition ${
                    active
                      ? 'border-volt-500 bg-volt-500/15 text-volt-300 shadow-glow'
                      : 'border-white/10 bg-navy-950/60 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <div className="text-sm font-bold tabular-nums">{BUCKET_META[bucket].label}</div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {BUCKET_META[bucket].hint}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || overStarted || alreadyPredicted || selectedOver > match.totalOvers}
            className="btn-primary w-full text-xs"
          >
            {alreadyPredicted ? (
              <>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Already Predicted Over {selectedOver}
              </>
            ) : overStarted ? (
              <>
                <Lock className="h-4 w-4" aria-hidden="true" />
                Over Locked
              </>
            ) : submitting ? (
              'Submitting...'
            ) : (
              `Lock Prediction (${selectedBucket}) for Over ${selectedOver}`
            )}
          </button>

          {feedback && (
            <div
              role="alert"
              className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${
                feedback.type === 'ok'
                  ? 'border border-volt-500/30 bg-volt-500/10 text-volt-300'
                  : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {predictions.length > 0 && (
            <div className="border-t border-white/10 pt-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Your Picks
              </p>
              <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                {predictions.slice(0, 8).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-slate-300 tabular-nums">
                      Inn {p.innings} · Ov {p.over}{' '}
                      <strong className="ml-1 text-white">{p.bucket}</strong>
                    </span>
                    {p.isScored ? (
                      <span
                        className={`tabular-nums rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          p.points === 10
                            ? 'bg-volt-500/20 text-volt-300'
                            : p.points === 3
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-white/10 text-slate-400'
                        }`}
                      >
                        +{p.points} pts ({p.actualRuns}r)
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500">Pending</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
