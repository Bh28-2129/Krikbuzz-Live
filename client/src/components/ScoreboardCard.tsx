import { Radio, Trophy } from 'lucide-react';
import type { MatchSummaryDTO } from '@krikbuzz/shared';
import type { ConnectionState } from '../hooks/useMatchSocket';
import { ConnectionBadge } from './ConnectionBadge';

function TeamEmblem({
  shortName,
  color,
  active,
}: {
  shortName: string;
  color: string;
  active: boolean;
}) {
  return (
    <div
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold tracking-wider transition ${
        active ? 'ring-2 ring-volt-400/70 shadow-glow' : 'opacity-80'
      }`}
      style={{
        background: `linear-gradient(135deg, ${color}33, ${color}11)`,
        border: `1px solid ${color}55`,
        color,
      }}
    >
      {shortName}
    </div>
  );
}

export function ScoreboardCard({
  match,
  connectionState,
  lastSeq,
}: {
  match: MatchSummaryDTO;
  connectionState: ConnectionState;
  lastSeq: number;
}) {
  const firstInnings = (match.innings ?? []).find((i) => i.inningsNumber === 1);
  const battingIsA = match.battingTeam === match.teamA;

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-volt-500/20 bg-gradient-to-br from-navy-850 via-navy-900 to-navy-950 p-5 shadow-card sm:p-6"
    >
      <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-volt-500/10 blur-3xl" />

      {/* Top status bar */}
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${
              match.status === 'completed'
                ? 'bg-sky-500/15 text-sky-300 border border-sky-400/30'
                : 'bg-volt-500/15 text-volt-400 border border-volt-500/30'
            }`}
          >
            {match.status === 'completed' ? (
              <Trophy className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Radio className="h-3 w-3 animate-pulse" aria-hidden="true" />
            )}
            {match.status === 'completed' ? 'Final' : `Innings ${match.currentInnings} · Live`}
          </span>
          <span className="text-xs font-medium text-slate-400">
            T20 ({match.totalOvers} overs)
          </span>
        </div>
        <ConnectionBadge state={connectionState} lastSeq={lastSeq} />
      </div>

      {/* Main score display */}
      <div className="relative mt-5 grid gap-5 md:grid-cols-[1fr_auto] md:items-center">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <TeamEmblem
                shortName={battingIsA ? match.teamAShort : match.teamBShort}
                color={battingIsA ? match.teamAColor : match.teamBColor}
                active={match.status !== 'completed'}
              />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-volt-400">
                  Batting
                </p>
                <h1 className="text-lg font-bold text-white sm:text-xl">
                  {match.battingTeam}
                </h1>
              </div>
            </div>
            <div className="text-right">
              <p className="tabular-nums text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                {match.score.runs}
                <span className="text-volt-400">/</span>
                {match.score.wickets}
              </p>
              <p className="tabular-nums text-xs font-medium text-slate-300">
                ({match.score.overs} / {match.totalOvers} ov)
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-3">
            <div className="flex items-center gap-3">
              <TeamEmblem
                shortName={battingIsA ? match.teamBShort : match.teamAShort}
                color={battingIsA ? match.teamBColor : match.teamAColor}
                active={false}
              />
              <div>
                <p className="text-xs font-medium text-slate-400">Bowling</p>
                <p className="text-sm font-semibold text-slate-200">{match.bowlingTeam}</p>
              </div>
            </div>
            {match.currentInnings === 2 && firstInnings ? (
              <p className="tabular-nums text-sm font-semibold text-slate-300">
                {firstInnings.runs}/{firstInnings.wickets}{' '}
                <span className="text-xs font-normal text-slate-400">
                  ({firstInnings.overs} ov)
                </span>
              </p>
            ) : (
              <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300">
                Yet to bat
              </span>
            )}
          </div>
        </div>

        {/* Metrics rail */}
        <div className="grid grid-cols-3 gap-2 md:w-52 md:grid-cols-1">
          <div className="rounded-xl border border-white/10 bg-navy-950/70 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">CRR</p>
            <p className="tabular-nums text-base font-bold text-white">
              {(match.score?.runRate ?? 0).toFixed(2)}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-navy-950/70 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Extras</p>
            <p className="tabular-nums text-base font-bold text-white">
              {match.score.extras}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-navy-950/70 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              {match.target ? 'Target' : 'RRR'}
            </p>
            <p className="tabular-nums text-base font-bold text-volt-400">
              {match.target ? match.target : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Chase / Result banner */}
      {match.resultText ? (
        <div className="relative mt-4 rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-2.5 text-sm font-semibold text-sky-200">
          {match.resultText}
        </div>
      ) : match.currentInnings === 2 &&
        match.score.requiredRuns !== null &&
        match.score.remainingBalls !== null ? (
        <div className="relative mt-4 rounded-xl border border-volt-500/25 bg-volt-500/10 px-4 py-2.5 text-sm font-medium text-volt-300">
          <span className="font-bold text-white">{match.battingTeam}</span> need{' '}
          <span className="tabular-nums font-bold text-volt-400">
            {match.score.requiredRuns}
          </span>{' '}
          runs in{' '}
          <span className="tabular-nums font-bold text-white">
            {match.score.remainingBalls}
          </span>{' '}
          balls (RRR{' '}
          <span className="tabular-nums font-bold">
            {match.score.requiredRunRate?.toFixed(2) ?? '0.00'}
          </span>
          )
        </div>
      ) : null}
    </section>
  );
}
