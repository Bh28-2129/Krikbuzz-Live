import { Loader2, AlertCircle } from 'lucide-react';
import { useMatchSocket } from '../hooks/useMatchSocket';
import { ChatPanel } from '../components/ChatPanel';
import { AskMatchPanel } from '../components/AskMatchPanel';
import { ConnectionBadge } from '../components/ConnectionBadge';

export function ChatPage() {
  const live = useMatchSocket('demo');

  if (live.loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-volt-500" aria-label="Loading chat" />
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
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold text-white">Live Fan Chat & AI</h1>
          <p className="text-xs text-slate-400">
            {live.match.battingTeam} {live.match.score.runs}/{live.match.score.wickets} ({live.match.score.overs} ov)
          </p>
        </div>
        <ConnectionBadge state={live.connectionState} lastSeq={live.lastSeq} />
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <ChatPanel
          matchId="demo"
          messages={live.chatMessages}
          onNewMessage={live.appendChatMessage}
        />
        <AskMatchPanel matchId="demo" />
      </div>
    </div>
  );
}
