import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { MatchSummaryDTO } from '@krikbuzz/shared';

export function CreaseStats({ match }: { match: MatchSummaryDTO }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section aria-label="Current batters and bowler" className="glass-card overflow-hidden">
      <div className="grid divide-y divide-white/10 md:grid-cols-2 md:divide-x md:divide-y-0">
        {/* Batters */}
        <div className="p-4">
          <div className="mb-2.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>At the Crease</span>
            <span className="grid w-36 grid-cols-3 text-right">
              <span>R (B)</span>
              <span>4/6</span>
              <span>SR</span>
            </span>
          </div>
          {(match.currentBatters ?? []).length === 0 ? (
            <p className="text-xs text-slate-400">Waiting for first delivery.</p>
          ) : (
            <div className="space-y-2">
              {(match.currentBatters ?? []).map((b) => (
                <div
                  key={b.name}
                  className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-2"
                >
                  <span className="truncate text-sm font-medium text-white">
                    {b.name}
                    {b.onStrike && (
                      <span
                        className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-volt-500 align-middle"
                        aria-label="on strike"
                      />
                    )}
                  </span>
                  <span className="tabular-nums grid w-36 shrink-0 grid-cols-3 text-right text-xs">
                    <span className="font-bold text-white">
                      {b.runs} ({b.ballsFaced})
                    </span>
                    <span className="text-slate-300">
                      {b.fours}/{b.sixes}
                    </span>
                    <span className="text-slate-400">{(b.strikeRate ?? 0).toFixed(0)}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bowler */}
        <div className="p-4">
          <div className="mb-2.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Current Bowler</span>
            <span className="grid w-36 grid-cols-3 text-right">
              <span>O</span>
              <span>W-R</span>
              <span>ECON</span>
            </span>
          </div>
          {!match.currentBowler ? (
            <p className="text-xs text-slate-400">Bowler ready for over 1.</p>
          ) : (
            <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-2">
              <span className="truncate text-sm font-medium text-white">
                {match.currentBowler.name}
              </span>
              <span className="tabular-nums grid w-36 shrink-0 grid-cols-3 text-right text-xs">
                <span className="text-slate-200">{match.currentBowler.overs}</span>
                <span className="font-bold text-volt-400">
                  {match.currentBowler.wickets}-{match.currentBowler.runsConceded}
                </span>
                <span className="text-slate-400">
                  {(match.currentBowler.economy ?? 0).toFixed(1)}
                </span>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Expandable full scorecard */}
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full items-center justify-center gap-1.5 border-t border-white/10 bg-white/[0.02] py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.05] hover:text-white"
        aria-expanded={expanded}
      >
        {expanded ? (
          <>
            Hide Full Scorecard <ChevronUp className="h-3.5 w-3.5" />
          </>
        ) : (
          <>
            View Full Scorecard <ChevronDown className="h-3.5 w-3.5" />
          </>
        )}
      </button>

      {expanded && (
        <div className="border-t border-white/10 p-4 space-y-5">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-volt-400">
              Batting — {match.battingTeam}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400">
                  <tr className="border-b border-white/10">
                    <th className="py-1.5 pr-3">Batter</th>
                    <th className="py-1.5 px-2 text-right">R</th>
                    <th className="py-1.5 px-2 text-right">B</th>
                    <th className="py-1.5 px-2 text-right">4s</th>
                    <th className="py-1.5 px-2 text-right">6s</th>
                    <th className="py-1.5 pl-2 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 tabular-nums">
                  {(match.batters ?? []).map((b) => (
                    <tr key={b.name}>
                      <td className="py-2 pr-3">
                        <div className="font-medium text-white">
                          {b.name}
                          {b.onStrike ? ' *' : ''}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {b.isOut ? b.dismissal : 'not out'}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-white">{b.runs}</td>
                      <td className="py-2 px-2 text-right text-slate-300">{b.ballsFaced}</td>
                      <td className="py-2 px-2 text-right text-slate-300">{b.fours}</td>
                      <td className="py-2 px-2 text-right text-slate-300">{b.sixes}</td>
                      <td className="py-2 pl-2 text-right text-slate-400">{(b.strikeRate ?? 0).toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
              Bowling — {match.bowlingTeam}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400">
                  <tr className="border-b border-white/10">
                    <th className="py-1.5 pr-3">Bowler</th>
                    <th className="py-1.5 px-2 text-right">O</th>
                    <th className="py-1.5 px-2 text-right">R</th>
                    <th className="py-1.5 px-2 text-right">W</th>
                    <th className="py-1.5 px-2 text-right">Wd/Nb</th>
                    <th className="py-1.5 pl-2 text-right">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 tabular-nums">
                  {(match.bowlers ?? []).map((bw) => (
                    <tr key={bw.name}>
                      <td className="py-2 pr-3 font-medium text-white">{bw.name}</td>
                      <td className="py-2 px-2 text-right text-slate-300">{bw.overs}</td>
                      <td className="py-2 px-2 text-right text-slate-300">{bw.runsConceded}</td>
                      <td className="py-2 px-2 text-right font-semibold text-volt-400">{bw.wickets}</td>
                      <td className="py-2 px-2 text-right text-slate-400">
                        {bw.wides}/{bw.noBalls}
                      </td>
                      <td className="py-2 pl-2 text-right text-slate-400">{(bw.economy ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
