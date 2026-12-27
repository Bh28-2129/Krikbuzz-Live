import { Sparkles, CircleDot } from 'lucide-react';
import type { BallEventDTO } from '@krikbuzz/shared';

function badgeForBall(ball: BallEventDTO): { label: string; className: string } {
  if (ball.isWicket) {
    return {
      label: 'W',
      className: 'bg-rose-500 text-white border-rose-400/50',
    };
  }
  if (ball.extraType === 'wide') {
    return {
      label: `${ball.extras}wd`,
      className: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
    };
  }
  if (ball.extraType === 'no_ball') {
    return {
      label: `${ball.totalRuns}nb`,
      className: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
    };
  }
  if (ball.extraType === 'bye') {
    return {
      label: `${ball.extras}b`,
      className: 'bg-slate-600/40 text-slate-200 border-slate-400/30',
    };
  }
  if (ball.extraType === 'leg_bye') {
    return {
      label: `${ball.extras}lb`,
      className: 'bg-slate-600/40 text-slate-200 border-slate-400/30',
    };
  }
  if (ball.runs === 6) {
    return {
      label: '6',
      className: 'bg-volt-500 text-navy-950 border-volt-400 shadow-glow',
    };
  }
  if (ball.runs === 4) {
    return {
      label: '4',
      className: 'bg-sky-500 text-navy-950 border-sky-300',
    };
  }
  if (ball.runs === 0) {
    return {
      label: '•',
      className: 'bg-white/5 text-slate-400 border-white/15',
    };
  }
  return {
    label: String(ball.runs),
    className: 'bg-white/10 text-white border-white/20',
  };
}

export function BallTimeline({ balls }: { balls: BallEventDTO[] }) {
  const recentBalls = balls.slice().reverse().slice(0, 30);
  const lastTwelve = balls.slice(-12);

  return (
    <section aria-label="Ball-by-ball timeline" className="glass-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CircleDot className="h-4 w-4 text-volt-500" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">
            Ball-by-Ball Commentary
          </h2>
        </div>
        <span className="text-xs text-slate-400 tabular-nums">
          {balls.length} deliveries recorded
        </span>
      </div>

      {/* Recent strip */}
      {lastTwelve.length > 0 && (
        <div
          className="mt-3 flex items-center gap-2 overflow-x-auto pb-2"
          aria-label="Recent deliveries strip"
        >
          {lastTwelve.map((b) => {
            const badge = badgeForBall(b);
            return (
              <div
                key={b.seq}
                className="flex shrink-0 flex-col items-center gap-1"
                title={`Seq #${b.seq} — Over ${b.over - 1}.${b.ball}`}
              >
                <span
                  className={`flex h-8 min-w-[2rem] items-center justify-center rounded-full border px-1.5 font-mono text-xs font-bold ${badge.className}`}
                >
                  {badge.label}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {b.over - 1}.{b.ball}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Timeline feed */}
      {recentBalls.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-white/15 bg-navy-950/40 px-4 py-8 text-center text-sm text-slate-400">
          Waiting for the first live delivery from the simulator...
        </div>
      ) : (
        <ul className="mt-3 max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
          {recentBalls.map((ball, idx) => {
            const badge = badgeForBall(ball);
            return (
              <li
                key={ball.seq}
                className={`rounded-xl border border-white/10 bg-navy-950/60 p-3 transition ${
                  idx === 0 ? 'animate-slide-in border-volt-500/35' : ''
                }`}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`mt-0.5 flex h-8 min-w-[2.25rem] shrink-0 items-center justify-center rounded-lg border px-1.5 font-mono text-xs font-bold ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-white">
                        <span className="font-mono text-volt-400">
                          Inn {ball.innings} · {ball.over - 1}.{ball.ball}
                        </span>{' '}
                        · {ball.bowler} to {ball.batter}
                      </p>
                      <span className="font-mono text-[10px] text-slate-500">
                        #{ball.seq}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      {ball.commentary ?? 'Generating live commentary...'}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-500">
                      {ball.commentarySource === 'ai' && (
                        <span className="inline-flex items-center gap-1 rounded bg-volt-500/10 px-1.5 py-0.5 font-medium text-volt-400">
                          <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                          AI
                        </span>
                      )}
                      {!ball.isLegal && (
                        <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                          Extra delivery (re-bowled)
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
