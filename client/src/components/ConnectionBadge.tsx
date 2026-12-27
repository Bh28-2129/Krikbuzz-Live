import { Wifi, WifiOff, RefreshCw } from 'lucide-react';
import type { ConnectionState } from '../hooks/useMatchSocket';

export function ConnectionBadge({
  state,
  lastSeq,
}: {
  state: ConnectionState;
  lastSeq: number;
}) {
  if (state === 'connected') {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-volt-500/30 bg-volt-500/10 px-2.5 py-1 text-xs font-medium text-volt-400"
        role="status"
        aria-live="polite"
      >
        <span className="h-2 w-2 animate-pulse-slow rounded-full bg-volt-500" />
        <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
        Live · #{lastSeq}
      </span>
    );
  }

  if (state === 'reconnecting' || state === 'connecting') {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-300"
        role="status"
        aria-live="polite"
      >
        <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        {state === 'connecting' ? 'Connecting...' : 'Reconnecting...'}
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300"
      role="status"
      aria-live="polite"
    >
      <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
      Offline
    </span>
  );
}
