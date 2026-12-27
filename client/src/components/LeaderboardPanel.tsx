import { Trophy } from 'lucide-react';
import type { LeaderboardEntryDTO } from '@krikbuzz/shared';

export function LeaderboardPanel({
  entries,
  compact = false,
}: {
  entries: LeaderboardEntryDTO[];
  compact?: boolean;
}) {
  const list = compact ? entries.slice(0, 8) : entries;

  return (
    <section aria-label="Prediction leaderboard" className="glass-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">
            Leaderboard
          </h2>
        </div>
        <span className="text-xs text-slate-400">{entries.length} fans ranked</span>
      </div>

      {list.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-white/15 bg-navy-950/40 px-4 py-6 text-center text-xs text-slate-400">
          No predictions yet. Be the first to predict the next over!
        </div>
      ) : (
        <ul className="mt-3 space-y-2">
          {list.map((entry) => (
            <li
              key={entry.userId}
              className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                    entry.rank === 1
                      ? 'bg-amber-400 text-navy-950'
                      : entry.rank === 2
                        ? 'bg-slate-300 text-navy-950'
                        : entry.rank === 3
                          ? 'bg-amber-700 text-white'
                          : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {entry.rank}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">{entry.name}</p>
                  <p className="text-[10px] text-slate-400 tabular-nums">
                    {entry.exactHits} exact · {entry.adjacentHits} close · {entry.predictionsCount} picks
                  </p>
                </div>
              </div>
              <span className="tabular-nums shrink-0 text-sm font-extrabold text-volt-400">
                {entry.totalPoints}
                <span className="ml-0.5 text-[10px] font-medium text-slate-400">pts</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
