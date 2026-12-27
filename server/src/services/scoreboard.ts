import {
  calculateRunRate,
  formatOvers,
  type BallEventDTO,
  type BatterStat,
  type BowlerStat,
  type InningsSummary,
  type MatchSummaryDTO,
} from '@krikbuzz/shared';
import type { StoredInnings, StoredMatch } from '../repositories/interfaces.js';

export interface DerivedInningsState {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  batters: BatterStat[];
  bowlers: BowlerStat[];
  activeStriker: string | null;
  activeNonStriker: string | null;
  lastBowler: string | null;
  currentOverBowler: string | null;
  dismissedPlayers: Set<string>;
}

/**
 * Pure, deterministic cricket scoreboard derivation from persisted ball events.
 * Never relies on frontend counters or mutable cached totals.
 */
export function computeInningsState(
  inningsNumber: number,
  battingTeam: string,
  bowlingTeam: string,
  allBalls: BallEventDTO[],
  battingRoster: string[],
  bowlingRoster: string[],
): DerivedInningsState {
  const balls = allBalls
    .filter((b) => b.innings === inningsNumber)
    .sort((a, b) => a.seq - b.seq);

  const batterMap = new Map<string, BatterStat>();
  const bowlerMap = new Map<string, BowlerStat>();
  const dismissedPlayers = new Set<string>();

  const ensureBatter = (name: string): BatterStat => {
    let stat = batterMap.get(name);
    if (!stat) {
      stat = {
        name,
        team: battingTeam,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
        onStrike: false,
      };
      batterMap.set(name, stat);
    }
    return stat;
  };

  const ensureBowler = (name: string): BowlerStat => {
    let stat = bowlerMap.get(name);
    if (!stat) {
      stat = {
        name,
        team: bowlingTeam,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
      };
      bowlerMap.set(name, stat);
    }
    return stat;
  };

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;

  let activeStriker: string | null = battingRoster[0] ?? null;
  let activeNonStriker: string | null = battingRoster[1] ?? null;
  let lastBowler: string | null = null;
  let currentOverBowler: string | null = null;

  const getNextBatter = (): string | null => {
    for (const candidate of battingRoster) {
      if (
        candidate !== activeStriker &&
        candidate !== activeNonStriker &&
        !dismissedPlayers.has(candidate)
      ) {
        return candidate;
      }
    }
    return null;
  };

  for (const ball of balls) {
    activeStriker = ball.batter;
    activeNonStriker = ball.nonStriker;
    lastBowler = ball.bowler;
    currentOverBowler = ball.bowler;

    const bat = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    const bowl = ensureBowler(ball.bowler);

    runs += ball.totalRuns;
    extras += ball.extras;

    // Batter runs & balls faced
    if (ball.extraType !== 'wide') {
      bat.ballsFaced += 1;
    }
    if (ball.extraType === 'none' || ball.extraType === 'no_ball') {
      bat.runs += ball.runs;
      if (ball.runs === 4) bat.fours += 1;
      if (ball.runs === 6) bat.sixes += 1;
    }

    // Bowler stats
    if (ball.isLegal) {
      legalBalls += 1;
      bowl.legalBalls += 1;
    }
    if (ball.extraType === 'wide') {
      bowl.wides += 1;
      bowl.runsConceded += ball.totalRuns;
    } else if (ball.extraType === 'no_ball') {
      bowl.noBalls += 1;
      bowl.runsConceded += ball.totalRuns;
    } else if (ball.extraType === 'bye' || ball.extraType === 'leg_bye') {
      // Byes and leg byes do NOT count against the bowler
    } else {
      bowl.runsConceded += ball.totalRuns;
    }

    // Wicket handling
    if (ball.isWicket) {
      wickets += 1;
      const outPlayer = ball.dismissedBatter || ball.batter;
      dismissedPlayers.add(outPlayer);
      const outStat = ensureBatter(outPlayer);
      outStat.isOut = true;
      outStat.dismissal = `${ball.wicketType ?? 'out'} b ${ball.bowler}`;
      if (ball.wicketType !== 'run_out') {
        bowl.wickets += 1;
      }

      if (wickets < 10) {
        const nextBat = getNextBatter();
        if (outPlayer === activeStriker) {
          activeStriker = nextBat;
        } else if (outPlayer === activeNonStriker) {
          activeNonStriker = nextBat;
        }
      }
    }

    // Strike rotation on odd runs (applies to bat runs, byes, leg-byes, or running extras)
    const runsForRotation =
      ball.extraType === 'bye' || ball.extraType === 'leg_bye'
        ? ball.extras
        : ball.extraType === 'wide'
          ? Math.max(0, ball.extras - 1)
          : ball.runs;

    if (runsForRotation % 2 === 1 && activeStriker && activeNonStriker) {
      const tmp = activeStriker;
      activeStriker = activeNonStriker;
      activeNonStriker = tmp;
    }

    // End of over: swap strike and clear currentOverBowler
    if (ball.isLegal && legalBalls % 6 === 0) {
      if (activeStriker && activeNonStriker) {
        const tmp = activeStriker;
        activeStriker = activeNonStriker;
        activeNonStriker = tmp;
      }
      currentOverBowler = null;
    }
  }

  // Ensure opening batters appear even before ball 1
  if (balls.length === 0 && activeStriker) ensureBatter(activeStriker);
  if (balls.length === 0 && activeNonStriker) ensureBatter(activeNonStriker);

  const batters: BatterStat[] = Array.from(batterMap.values()).map((b) => ({
    ...b,
    onStrike: b.name === activeStriker && !b.isOut,
    strikeRate: b.ballsFaced > 0 ? Number(((b.runs * 100) / b.ballsFaced).toFixed(1)) : 0,
  }));

  const bowlers: BowlerStat[] = Array.from(bowlerMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0,
  }));

  // If no current over bowler is set, ensure we know who bowls next from roster
  void bowlingRoster;

  return {
    inningsNumber,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    extras,
    batters,
    bowlers,
    activeStriker,
    activeNonStriker,
    lastBowler,
    currentOverBowler,
    dismissedPlayers,
  };
}

export function buildMatchSummary(
  match: StoredMatch,
  inningsRecords: StoredInnings[],
  balls: BallEventDTO[],
  rostersByTeam: Record<string, string[]>,
): MatchSummaryDTO {
  const inningsSummaries: InningsSummary[] = [];
  const derivedByNum = new Map<number, DerivedInningsState>();

  const orderedInnings =
    inningsRecords.length > 0
      ? inningsRecords.slice().sort((a, b) => a.inningsNumber - b.inningsNumber)
      : [
          {
            id: 'init',
            matchId: match.id,
            inningsNumber: 1,
            battingTeam: match.teamA,
            bowlingTeam: match.teamB,
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            extras: 0,
            target: null,
            isCompleted: false,
          },
        ];

  for (const inn of orderedInnings) {
    const derived = computeInningsState(
      inn.inningsNumber,
      inn.battingTeam,
      inn.bowlingTeam,
      balls,
      rostersByTeam[inn.battingTeam] ?? [],
      rostersByTeam[inn.bowlingTeam] ?? [],
    );
    derivedByNum.set(inn.inningsNumber, derived);

    const remainingBalls = Math.max(0, match.totalOvers * 6 - derived.legalBalls);
    const reqRuns =
      inn.target !== null ? Math.max(0, inn.target - derived.runs) : null;
    const reqRR =
      inn.target !== null && remainingBalls > 0 && reqRuns !== null
        ? Number(((reqRuns * 6) / remainingBalls).toFixed(2))
        : null;

    inningsSummaries.push({
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: derived.runs,
      wickets: derived.wickets,
      legalBalls: derived.legalBalls,
      overs: formatOvers(derived.legalBalls),
      runRate: calculateRunRate(derived.runs, derived.legalBalls),
      extras: derived.extras,
      target: inn.target,
      requiredRunRate: reqRR,
      isCompleted: inn.isCompleted,
    });
  }

  const currentDerived =
    derivedByNum.get(match.currentInnings) ??
    derivedByNum.get(orderedInnings[orderedInnings.length - 1].inningsNumber)!;

  const currentSummary =
    inningsSummaries.find((s) => s.inningsNumber === currentDerived.inningsNumber) ??
    inningsSummaries[inningsSummaries.length - 1];

  const remainingBalls =
    currentDerived.inningsNumber === 2 && match.target !== null
      ? Math.max(0, match.totalOvers * 6 - currentDerived.legalBalls)
      : null;
  const requiredRuns =
    currentDerived.inningsNumber === 2 && match.target !== null
      ? Math.max(0, match.target - currentDerived.runs)
      : null;

  const currentBatters = currentDerived.batters.filter(
    (b) =>
      b.name === currentDerived.activeStriker ||
      b.name === currentDerived.activeNonStriker,
  );
  // Put striker first
  currentBatters.sort((a, b) => (a.onStrike ? -1 : b.onStrike ? 1 : 0));

  const currentBowlerName =
    currentDerived.currentOverBowler ?? currentDerived.lastBowler;
  const currentBowler = currentBowlerName
    ? (currentDerived.bowlers.find((b) => b.name === currentBowlerName) ?? null)
    : null;

  return {
    id: match.id,
    title: match.title,
    teamA: match.teamA,
    teamAShort: match.teamAShort,
    teamAColor: match.teamAColor,
    teamB: match.teamB,
    teamBShort: match.teamBShort,
    teamBColor: match.teamBColor,
    totalOvers: match.totalOvers,
    status: match.status,
    currentInnings: currentDerived.inningsNumber,
    lastSeq: match.lastSeq,
    target: match.target,
    winner: match.winner,
    resultText: match.resultText,
    battingTeam: currentDerived.battingTeam,
    bowlingTeam: currentDerived.bowlingTeam,
    score: {
      runs: currentDerived.runs,
      wickets: currentDerived.wickets,
      legalBalls: currentDerived.legalBalls,
      overs: currentSummary.overs,
      runRate: currentSummary.runRate,
      extras: currentDerived.extras,
      requiredRuns,
      remainingBalls,
      requiredRunRate: currentSummary.requiredRunRate,
    },
    innings: inningsSummaries,
    currentBatters,
    currentBowler,
    batters: currentDerived.batters,
    bowlers: currentDerived.bowlers,
    startedAt: match.startedAt.toISOString(),
    updatedAt: match.updatedAt.toISOString(),
  };
}
