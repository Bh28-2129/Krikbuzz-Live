import { Loader2, AlertCircle } from 'lucide-react';
import { useMatchSocket } from '../hooks/useMatchSocket';
import { LeaderboardPanel } from '../components/LeaderboardPanel';
import { ConnectionBadge } from '../components/ConnectionBadge';

export function LeaderboardPage() {
  const live = useMatchSocket('demo');

  if (live.loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-volt-500" aria-label="Loading leaderboard" />
      </div>
    );
  }

  if (live.error || !live.match) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <AlertCircle className="mx-auto h-7 w-7 text-rose-400" aria-hidden="true" />
        <p className="mt-2 text-sm text-slate-300">{live.error || 'Match unavailable.'}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold text-white">Fan Leaderboard</h1>
          <p className="text-xs text-slate-400">
            Live rankings updated automatically after every completed over.
          </p>
        </div>
        <ConnectionBadge state={live.connectionState} lastSeq={live.lastSeq} />
      </div>

      <LeaderboardPanel entries={live.leaderboard} />
    </div>
  );
}
