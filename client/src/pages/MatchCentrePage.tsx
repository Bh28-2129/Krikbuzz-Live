import { useParams } from 'react-router-dom';
import { Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { useMatchSocket } from '../hooks/useMatchSocket';
import { ScoreboardCard } from '../components/ScoreboardCard';
import { CreaseStats } from '../components/CreaseStats';
import { BallTimeline } from '../components/BallTimeline';
import { PredictionPanel } from '../components/PredictionPanel';
import { LeaderboardPanel } from '../components/LeaderboardPanel';
import { ChatPanel } from '../components/ChatPanel';
import { AskMatchPanel } from '../components/AskMatchPanel';

export function MatchCentrePage() {
  const { id } = useParams<{ id: string }>();
  const matchId = id || 'demo';
  const live = useMatchSocket(matchId);

  if (live.loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-volt-500" aria-label="Loading live match" />
        <p className="text-sm text-slate-400">Syncing live match centre...</p>
      </div>
    );
  }

  if (live.error || !live.match) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="glass-card p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-rose-400" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold text-white">Unable to load match</h1>
          <p className="mt-1 text-sm text-slate-400">{live.error || 'Match not found.'}</p>
          <button type="button" onClick={() => void live.refresh()} className="btn-primary mt-5 text-xs">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
      <ScoreboardCard
        match={live.match}
        connectionState={live.connectionState}
        lastSeq={live.lastSeq}
      />

      {live.replayedCount > 0 && (
        <div className="rounded-xl border border-volt-500/20 bg-volt-500/5 px-3 py-1.5 text-xs text-volt-300">
          Replayed {live.replayedCount} missed {live.replayedCount === 1 ? 'delivery' : 'deliveries'} seamlessly via WebSocket.
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
        {/* Left primary column */}
        <div className="space-y-5">
          <CreaseStats match={live.match} />
          <BallTimeline balls={live.balls} />
          <AskMatchPanel matchId={matchId} />
        </div>

        {/* Right interactive column */}
        <div className="space-y-5">
          <PredictionPanel match={live.match} lastSeq={live.lastSeq} balls={live.balls} />
          <LeaderboardPanel entries={live.leaderboard} compact />
          <ChatPanel
            matchId={matchId}
            messages={live.chatMessages}
            onNewMessage={live.appendChatMessage}
          />
        </div>
      </div>
    </div>
  );
}
