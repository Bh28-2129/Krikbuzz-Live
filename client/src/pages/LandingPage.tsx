import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Zap,
  Target,
  MessageSquare,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import type { MatchSummaryDTO } from '@krikbuzz/shared';
import { api, isMatchSummary } from '../services/api';

export function LandingPage() {
  const [liveMatch, setLiveMatch] = useState<MatchSummaryDTO | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getMatch('demo')
      .then((match) => {
        if (!cancelled && isMatchSummary(match)) {
          setLiveMatch(match);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-20">
      <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr]">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-volt-500/30 bg-volt-500/10 px-3 py-1 text-xs font-semibold text-volt-400">
            <span className="h-2 w-2 animate-pulse rounded-full bg-volt-500" />
            Live Real-Time Cricket Engine
          </span>
          <h1 className="mt-5 text-4xl font-extrabold leading-tight tracking-tight text-white sm:text-5xl lg:text-6xl">
            Every ball. Zero missed{' '}
            <span className="bg-gradient-to-r from-volt-400 to-sky-400 bg-clip-text text-transparent">
              deliveries.
            </span>
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
            Follow the live match stream over native WebSockets with sequence replay, predict over run buckets against other fans, chat safely with AI moderation, and query verified match facts instantly.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/match/demo" className="btn-primary px-6 py-3 text-sm">
              Watch Live Match
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to="/signup" className="btn-secondary px-6 py-3 text-sm">
              Create Fan Account
            </Link>
          </div>
        </div>

        {/* Live snapshot card pulled directly from backend */}
        <div className="glass-card relative overflow-hidden p-6">
          <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-volt-500/15 blur-3xl" />
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold uppercase tracking-wider text-volt-400">
              Featured Match · ID: demo
            </span>
            <Activity className="h-4 w-4 text-volt-400" aria-hidden="true" />
          </div>
          {liveMatch ? (
            <div className="mt-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-400">Batting</p>
                  <p className="text-lg font-bold text-white">{liveMatch.battingTeam}</p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="text-3xl font-extrabold text-white">
                    {liveMatch.score?.runs ?? 0}/{liveMatch.score?.wickets ?? 0}
                  </p>
                  <p className="text-xs text-slate-400">
                    {liveMatch.score?.overs ?? '0.0'} overs · CRR {(liveMatch.score?.runRate ?? 0).toFixed(2)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-white/10 pt-3 text-xs text-slate-300">
                <span>vs {liveMatch.bowlingTeam}</span>
                <span className="font-mono text-volt-400">Seq #{liveMatch.lastSeq}</span>
              </div>
              <Link to="/match/demo" className="btn-primary w-full text-xs">
                Open Full Match Centre
              </Link>
            </div>
          ) : (
            <div className="mt-6 flex items-center gap-2 text-sm text-slate-400">
              <RefreshCw className="h-4 w-4 animate-spin text-volt-400" aria-hidden="true" />
              Connecting to live backend...
            </div>
          )}
        </div>
      </div>

      {/* Feature grid */}
      <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Zap,
            title: 'Gapless WS Replay',
            desc: 'Native /ws endpoint with subscribe-then-replay barrier so reconnections never miss or duplicate a ball.',
          },
          {
            icon: Target,
            title: 'Over Predictions',
            desc: 'Atomic locking closes bets the moment an over begins. Score 10 for exact buckets and 3 for adjacent.',
          },
          {
            icon: MessageSquare,
            title: 'Moderated Fan Chat',
            desc: 'Real-time match rooms protected by sliding-window rate limits and AI + deterministic abuse moderation.',
          },
          {
            icon: Sparkles,
            title: 'DB-Grounded AI',
            desc: 'Live one-line commentary and Ask the Match answers backed exclusively by verified PostgreSQL ball data.',
          },
        ].map(({ icon: Icon, title, desc }) => (
          <div key={title} className="glass-card p-5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-volt-500/15 text-volt-400">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-3 text-base font-bold text-white">{title}</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
