import {
  DEMO_TEAMS,
  type BallEventDTO,
  type ExtraType,
  type MatchStatus,
  type WicketType,
} from '@krikbuzz/shared';
import type { NewBallInput, StoredInnings, StoredMatch } from '../repositories/interfaces.js';
import { computeInningsState } from '../services/scoreboard.js';

export const ROSTERS_BY_TEAM: Record<string, string[]> = {
  [DEMO_TEAMS.home.name]: DEMO_TEAMS.home.players,
  [DEMO_TEAMS.away.name]: DEMO_TEAMS.away.players,
};

export type DeliveryOutcome = {
  runs: number;
  extras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
};

export interface RandomSource {
  next(): number; // [0, 1)
}

const defaultRandom: RandomSource = {
  next: () => Math.random(),
};

/**
 * Generates a realistic T20 delivery outcome distribution.
 */
export function sampleDeliveryOutcome(
  rng: RandomSource = defaultRandom,
): DeliveryOutcome {
  const r = rng.next();

  // ~5.5% wicket
  if (r < 0.055) {
    const wTypes: WicketType[] = [
      'caught',
      'caught',
      'caught',
      'bowled',
      'bowled',
      'lbw',
      'run_out',
      'stumped',
    ];
    const wicketType = wTypes[Math.floor(rng.next() * wTypes.length)];
    return {
      runs: 0,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      isWicket: true,
      wicketType,
    };
  }

  // ~4% wide (illegal)
  if (r < 0.095) {
    const extraRuns = rng.next() < 0.12 ? 2 : 1;
    return {
      runs: 0,
      extras: extraRuns,
      extraType: 'wide',
      isLegal: false,
      isWicket: false,
      wicketType: null,
    };
  }

  // ~2% no-ball (illegal)
  if (r < 0.115) {
    const batRuns = rng.next() < 0.35 ? 1 : rng.next() < 0.25 ? 4 : 0;
    return {
      runs: batRuns,
      extras: 1,
      extraType: 'no_ball',
      isLegal: false,
      isWicket: false,
      wicketType: null,
    };
  }

  // ~2% bye (legal)
  if (r < 0.135) {
    const byeRuns = rng.next() < 0.75 ? 1 : 2;
    return {
      runs: 0,
      extras: byeRuns,
      extraType: 'bye',
      isLegal: true,
      isWicket: false,
      wicketType: null,
    };
  }

  // ~2.5% leg-bye (legal)
  if (r < 0.16) {
    const lbRuns = rng.next() < 0.7 ? 1 : rng.next() < 0.85 ? 2 : 4;
    return {
      runs: 0,
      extras: lbRuns,
      extraType: 'leg_bye',
      isLegal: true,
      isWicket: false,
      wicketType: null,
    };
  }

  // Normal legal deliveries (0,1,2,3,4,6)
  const b = rng.next();
  let runs = 0;
  if (b < 0.31) runs = 0;
  else if (b < 0.67) runs = 1;
  else if (b < 0.78) runs = 2;
  else if (b < 0.81) runs = 3;
  else if (b < 0.94) runs = 4;
  else runs = 6;

  return {
    runs,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    isWicket: false,
    wicketType: null,
  };
}

export function selectNextBowler(
  bowlingRoster: string[],
  overNumber: number,
  lastBowler: string | null,
): string {
  // Use last 5 players in roster as the bowling attack (realistic T20 rotation)
  const bowlers = bowlingRoster.slice(-5);
  const pool = bowlers.length > 0 ? bowlers : bowlingRoster;
  let candidate = pool[(overNumber - 1) % pool.length];
  if (candidate === lastBowler && pool.length > 1) {
    candidate = pool[overNumber % pool.length];
  }
  return candidate;
}

export interface ComputedStepPlan {
  ballInput: NewBallInput;
  inningsUpdate: {
    runsDelta: number;
    wicketsDelta: number;
    legalBallsDelta: number;
    extrasDelta: number;
    isCompleted: boolean;
  };
  nextInnings?: {
    inningsNumber: number;
    battingTeam: string;
    bowlingTeam: string;
    target: number;
  };
  matchUpdate: {
    status: MatchStatus;
    currentInnings: number;
    target: number | null;
    winner: string | null;
    resultText: string | null;
    completedAt: Date | null;
  };
  scoreCompletedOver?: {
    innings: number;
    over: number;
    actualRuns: number;
  };
}

/**
 * Pure deterministic transition function computing the exact next persisted ball
 * event and state transitions (over completion, innings break, target, match result).
 */
export function planNextDelivery(
  match: StoredMatch,
  inningsList: StoredInnings[],
  balls: BallEventDTO[],
  overrideOutcome?: DeliveryOutcome,
  rng: RandomSource = defaultRandom,
): ComputedStepPlan | null {
  if (match.status === 'completed') {
    return null;
  }

  // Ensure we select the active innings (if innings 1 completed, move to 2)
  let currentInnings = inningsList.find(
    (i) => i.inningsNumber === match.currentInnings,
  );
  if (!currentInnings) {
    currentInnings = inningsList[inningsList.length - 1];
  }
  if (!currentInnings || currentInnings.isCompleted) {
    return null;
  }

  const battingTeam = currentInnings.battingTeam;
  const bowlingTeam = currentInnings.bowlingTeam;
  const battingRoster = ROSTERS_BY_TEAM[battingTeam] ?? DEMO_TEAMS.home.players;
  const bowlingRoster = ROSTERS_BY_TEAM[bowlingTeam] ?? DEMO_TEAMS.away.players;

  const derived = computeInningsState(
    currentInnings.inningsNumber,
    battingTeam,
    bowlingTeam,
    balls,
    battingRoster,
    bowlingRoster,
  );

  const overNumber = Math.floor(derived.legalBalls / 6) + 1;
  const ballInOver = (derived.legalBalls % 6) + 1;
  const bowler =
    derived.currentOverBowler ??
    selectNextBowler(bowlingRoster, overNumber, derived.lastBowler);

  const batter = derived.activeStriker ?? battingRoster[0];
  const nonStriker = derived.activeNonStriker ?? battingRoster[1];

  const outcome = overrideOutcome ?? sampleDeliveryOutcome(rng);
  const totalRuns = outcome.runs + outcome.extras;
  const nextSeq = match.lastSeq + 1;

  const newLegalBalls = derived.legalBalls + (outcome.isLegal ? 1 : 0);
  const newWickets = derived.wickets + (outcome.isWicket ? 1 : 0);
  const newRuns = derived.runs + totalRuns;

  const maxLegalBalls = match.totalOvers * 6;
  const overFinished = outcome.isLegal && newLegalBalls % 6 === 0;
  const allOut = newWickets >= 10;
  const oversExhausted = newLegalBalls >= maxLegalBalls;
  const targetChased =
    currentInnings.inningsNumber === 2 &&
    match.target !== null &&
    newRuns >= match.target;

  const inningsCompleted = allOut || oversExhausted || targetChased;

  // Calculate total runs scored in this over if it just finished (including partial final over on all-out/chase)
  let scoreCompletedOver: ComputedStepPlan['scoreCompletedOver'];
  if (overFinished || inningsCompleted) {
    const priorRunsInOver = balls
      .filter(
        (b) => b.innings === currentInnings!.inningsNumber && b.over === overNumber,
      )
      .reduce((acc, b) => acc + b.totalRuns, 0);
    scoreCompletedOver = {
      innings: currentInnings.inningsNumber,
      over: overNumber,
      actualRuns: priorRunsInOver + totalRuns,
    };
  }

  let nextInnings: ComputedStepPlan['nextInnings'];
  let matchStatus: MatchStatus = 'live';
  let nextCurrentInnings = currentInnings.inningsNumber;
  let target = match.target;
  let winner: string | null = null;
  let resultText: string | null = null;
  let completedAt: Date | null = null;

  if (inningsCompleted) {
    if (currentInnings.inningsNumber === 1) {
      const computedTarget = newRuns + 1;
      target = computedTarget;
      nextCurrentInnings = 2;
      matchStatus = 'live';
      nextInnings = {
        inningsNumber: 2,
        battingTeam: bowlingTeam,
        bowlingTeam: battingTeam,
        target: computedTarget,
      };
    } else {
      matchStatus = 'completed';
      completedAt = new Date();
      const firstInn = inningsList.find((i) => i.inningsNumber === 1);
      const firstRuns = firstInn ? firstInn.runs : (match.target ?? 1) - 1;
      if (newRuns >= (match.target ?? firstRuns + 1)) {
        const wicketsLeft = Math.max(0, 10 - newWickets);
        winner = battingTeam;
        resultText = `${battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
      } else if (newRuns === firstRuns) {
        winner = 'Tie';
        resultText = 'Match tied!';
      } else {
        const runMargin = firstRuns - newRuns;
        winner = bowlingTeam;
        resultText = `${bowlingTeam} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
      }
    }
  }

  return {
    ballInput: {
      matchId: match.id,
      seq: nextSeq,
      innings: currentInnings.inningsNumber,
      over: overNumber,
      ball: ballInOver,
      batter,
      nonStriker,
      bowler,
      battingTeam,
      bowlingTeam,
      runs: outcome.runs,
      extras: outcome.extras,
      totalRuns,
      extraType: outcome.extraType,
      isLegal: outcome.isLegal,
      isWicket: outcome.isWicket,
      wicketType: outcome.wicketType,
      dismissedBatter: outcome.isWicket ? batter : null,
      commentary: null,
      commentarySource: 'pending',
      timestamp: new Date(),
    },
    inningsUpdate: {
      runsDelta: totalRuns,
      wicketsDelta: outcome.isWicket ? 1 : 0,
      legalBallsDelta: outcome.isLegal ? 1 : 0,
      extrasDelta: outcome.extras,
      isCompleted: inningsCompleted,
    },
    nextInnings,
    matchUpdate: {
      status: matchStatus,
      currentInnings: nextCurrentInnings,
      target,
      winner,
      resultText,
      completedAt,
    },
    scoreCompletedOver,
  };
}

/**
 * Generates deterministic, strictly factual one-line commentary using ONLY the ball event.
 */
export function buildFallbackCommentary(ball: BallEventDTO): string {
  const overLabel = `${ball.over - 1}.${ball.ball}`;
  if (ball.isWicket) {
    const how = (ball.wicketType ?? 'out').replace('_', ' ');
    return `${overLabel} WICKET! ${ball.bowler} removes ${ball.dismissedBatter ?? ball.batter} (${how}).`;
  }
  if (ball.extraType === 'wide') {
    return `${overLabel} Wide ball from ${ball.bowler}, ${ball.extras} extra run${ball.extras === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'no_ball') {
    return `${overLabel} No-ball by ${ball.bowler}, ${ball.runs} run${ball.runs === 1 ? '' : 's'} off the bat plus 1 extra.`;
  }
  if (ball.extraType === 'bye') {
    return `${overLabel} ${ball.extras} bye${ball.extras === 1 ? '' : 's'} taken off ${ball.bowler}.`;
  }
  if (ball.extraType === 'leg_bye') {
    return `${overLabel} ${ball.extras} leg-bye${ball.extras === 1 ? '' : 's'} off ${ball.bowler}.`;
  }
  if (ball.runs === 6) {
    return `${overLabel} SIX! ${ball.batter} launches ${ball.bowler} over the boundary.`;
  }
  if (ball.runs === 4) {
    return `${overLabel} FOUR! ${ball.batter} finds the rope off ${ball.bowler}.`;
  }
  if (ball.runs === 0) {
    return `${overLabel} Dot ball from ${ball.bowler} to ${ball.batter}.`;
  }
  return `${overLabel} ${ball.batter} takes ${ball.runs} run${ball.runs === 1 ? '' : 's'} off ${ball.bowler}.`;
}
