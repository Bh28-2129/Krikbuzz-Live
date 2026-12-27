import type {
  AskMatchResponseDTO,
  BallEventDTO,
  MatchSummaryDTO,
} from '@krikbuzz/shared';
import type { LlmClient } from './groq-client.js';

interface VerifiedFacts {
  summary: MatchSummaryDTO;
  totalFours: number;
  totalSixes: number;
  totalWides: number;
  totalNoBalls: number;
  totalByes: number;
  totalLegByes: number;
  totalDots: number;
  topScorer: { name: string; runs: number; balls: number; team: string } | null;
  topBowler: { name: string; wickets: number; runs: number; overs: string; team: string } | null;
}

function computeVerifiedFacts(
  summary: MatchSummaryDTO,
  balls: BallEventDTO[],
): VerifiedFacts {
  const activeBalls = balls;
  let totalFours = 0;
  let totalSixes = 0;
  let totalWides = 0;
  let totalNoBalls = 0;
  let totalByes = 0;
  let totalLegByes = 0;
  let totalDots = 0;

  const batterTotals = new Map<string, { runs: number; balls: number; team: string }>();
  const bowlerTotals = new Map<
    string,
    { wickets: number; runs: number; legalBalls: number; team: string }
  >();

  for (const b of activeBalls) {
    if ((b.extraType === 'none' || b.extraType === 'no_ball') && b.runs === 4) {
      totalFours += 1;
    }
    if ((b.extraType === 'none' || b.extraType === 'no_ball') && b.runs === 6) {
      totalSixes += 1;
    }
    if (b.extraType === 'wide') totalWides += 1;
    if (b.extraType === 'no_ball') totalNoBalls += 1;
    if (b.extraType === 'bye') totalByes += 1;
    if (b.extraType === 'leg_bye') totalLegByes += 1;
    if (b.isLegal && b.totalRuns === 0 && !b.isWicket) totalDots += 1;

    const bt = batterTotals.get(b.batter) ?? {
      runs: 0,
      balls: 0,
      team: b.battingTeam,
    };
    if (b.extraType !== 'wide') bt.balls += 1;
    if (b.extraType === 'none' || b.extraType === 'no_ball') bt.runs += b.runs;
    batterTotals.set(b.batter, bt);

    const bw = bowlerTotals.get(b.bowler) ?? {
      wickets: 0,
      runs: 0,
      legalBalls: 0,
      team: b.bowlingTeam,
    };
    if (b.isLegal) bw.legalBalls += 1;
    if (b.extraType !== 'bye' && b.extraType !== 'leg_bye') bw.runs += b.totalRuns;
    if (b.isWicket && b.wicketType !== 'run_out') bw.wickets += 1;
    bowlerTotals.set(b.bowler, bw);
  }

  let topScorer: VerifiedFacts['topScorer'] = null;
  for (const [name, st] of batterTotals.entries()) {
    if (
      !topScorer ||
      st.runs > topScorer.runs ||
      (st.runs === topScorer.runs && st.balls < topScorer.balls)
    ) {
      topScorer = { name, runs: st.runs, balls: st.balls, team: st.team };
    }
  }

  let topBowler: VerifiedFacts['topBowler'] = null;
  for (const [name, st] of bowlerTotals.entries()) {
    const overs = `${Math.floor(st.legalBalls / 6)}.${st.legalBalls % 6}`;
    if (
      !topBowler ||
      st.wickets > topBowler.wickets ||
      (st.wickets === topBowler.wickets && st.runs < topBowler.runs)
    ) {
      topBowler = { name, wickets: st.wickets, runs: st.runs, overs, team: st.team };
    }
  }

  return {
    summary,
    totalFours,
    totalSixes,
    totalWides,
    totalNoBalls,
    totalByes,
    totalLegByes,
    totalDots,
    topScorer,
    topBowler,
  };
}

interface DeterministicIntentResult {
  matched: boolean;
  answer: string;
  grounded: boolean;
  facts: Record<string, string | number | boolean | null>;
}

function answerDeterministically(
  question: string,
  verified: VerifiedFacts,
): DeterministicIntentResult {
  const q = question.toLowerCase().trim();
  const s = verified.summary;

  // Reject clearly unanswerable / off-topic / unavailable-data questions
  const unsupportedPatterns = [
    /\b(weather|temperature|rain|humidity|wind|forecast)\b/i,
    /\b(pitch\s+report|stadium|venue|city|capacity|attendance|crowd\s+size)\b/i,
    /\b(umpire|referee|coach|owner|sponsor|ticket\s+price|broadcast|tv\s+channel)\b/i,
    /\b(career|world\s+cup|ipl\s+20\d\d|test\s+match|salary|age|birthday|height|wife|net\s+worth|previous\s+match|next\s+match|head\s+to\s+head)\b/i,
    /\b(who\s+will\s+win|predict\s+the\s+winner|betting|odds|stock|president|capital\s+of|recipe|poem|joke|code)\b/i,
  ];
  if (unsupportedPatterns.some((p) => p.test(q))) {
    return {
      matched: true,
      grounded: false,
      answer:
        "I can only answer questions based on this match's stored ball-by-ball data. That information is not available in the match database.",
      facts: {},
    };
  }

  // Top scorer / highest run getter
  if (
    /\b(top\s+scorer|highest\s+scorer|most\s+runs|leading\s+scorer|leading\s+run)\b/i.test(
      q,
    )
  ) {
    if (!verified.topScorer) {
      return {
        matched: true,
        grounded: true,
        answer: 'No deliveries have been bowled yet, so there is no top scorer yet.',
        facts: { ballsRecorded: 0 },
      };
    }
    return {
      matched: true,
      grounded: true,
      answer: `${verified.topScorer.name} (${verified.topScorer.team}) is the top scorer with ${verified.topScorer.runs} runs off ${verified.topScorer.balls} balls.`,
      facts: {
        topScorer: verified.topScorer.name,
        runs: verified.topScorer.runs,
        balls: verified.topScorer.balls,
        team: verified.topScorer.team,
      },
    };
  }

  // Top wicket taker / best bowler
  if (
    /\b(most\s+wickets|top\s+bowler|best\s+bowler|leading\s+wicket|highest\s+wicket)\b/i.test(
      q,
    )
  ) {
    if (!verified.topBowler) {
      return {
        matched: true,
        grounded: true,
        answer: 'No deliveries have been bowled yet, so no bowler has recorded figures.',
        facts: { ballsRecorded: 0 },
      };
    }
    return {
      matched: true,
      grounded: true,
      answer: `${verified.topBowler.name} (${verified.topBowler.team}) leads the bowling with ${verified.topBowler.wickets} wicket${verified.topBowler.wickets === 1 ? '' : 's'} for ${verified.topBowler.runs} runs in ${verified.topBowler.overs} overs.`,
      facts: {
        topBowler: verified.topBowler.name,
        wickets: verified.topBowler.wickets,
        runsConceded: verified.topBowler.runs,
        overs: verified.topBowler.overs,
      },
    };
  }

  // Current run rate / required run rate
  if (/\b(required\s+run\s+rate|rrr)\b/i.test(q)) {
    if (s.score.requiredRunRate === null) {
      return {
        matched: true,
        grounded: true,
        answer: 'There is no required run rate yet because the target has not been set (innings 1 is in progress).',
        facts: { currentInnings: s.currentInnings, target: s.target },
      };
    }
    return {
      matched: true,
      grounded: true,
      answer: `The required run rate is ${s.score.requiredRunRate} (${s.score.requiredRuns} runs needed from ${s.score.remainingBalls} balls).`,
      facts: {
        requiredRunRate: s.score.requiredRunRate,
        requiredRuns: s.score.requiredRuns,
        remainingBalls: s.score.remainingBalls,
      },
    };
  }

  if (/\b(run\s+rate|crr|scoring\s+rate)\b/i.test(q)) {
    return {
      matched: true,
      grounded: true,
      answer: `The current run rate for ${s.battingTeam} is ${s.score.runRate} runs per over (${s.score.runs}/${s.score.wickets} in ${s.score.overs} overs).`,
      facts: {
        battingTeam: s.battingTeam,
        runRate: s.score.runRate,
        runs: s.score.runs,
        wickets: s.score.wickets,
        overs: s.score.overs,
      },
    };
  }

  // Combined fours & sixes
  if (/\b(fours?|4s)\b/i.test(q) && /\b(six(es)?|6s|maximums?)\b/i.test(q)) {
    return {
      matched: true,
      grounded: true,
      answer: `${verified.totalFours} four${verified.totalFours === 1 ? '' : 's'} and ${verified.totalSixes} six${verified.totalSixes === 1 ? '' : 'es'} have been hit so far in this match.`,
      facts: { fours: verified.totalFours, sixes: verified.totalSixes },
    };
  }

  // Fours
  if (/\b(fours?|4s|boundaries)\b/i.test(q) && !/\b(six|6s)\b/i.test(q)) {
    return {
      matched: true,
      grounded: true,
      answer: `${verified.totalFours} four${verified.totalFours === 1 ? '' : 's'} ${verified.totalFours === 1 ? 'has' : 'have'} been scored so far in this match.`,
      facts: { fours: verified.totalFours },
    };
  }

  // Sixes
  if (/\b(six(es)?|6s|maximums?)\b/i.test(q)) {
    return {
      matched: true,
      grounded: true,
      answer: `${verified.totalSixes} six${verified.totalSixes === 1 ? '' : 'es'} ${verified.totalSixes === 1 ? 'has' : 'have'} been hit so far in this match.`,
      facts: { sixes: verified.totalSixes },
    };
  }

  // Extras / wides / no-balls
  if (/\b(extras?|wides?|no[\s-]?balls?|byes?)\b/i.test(q)) {
    return {
      matched: true,
      grounded: true,
      answer: `In the current innings, there are ${s.score.extras} extras. Across the match so far: ${verified.totalWides} wides, ${verified.totalNoBalls} no-balls, ${verified.totalByes} byes, and ${verified.totalLegByes} leg-byes.`,
      facts: {
        currentInningsExtras: s.score.extras,
        wides: verified.totalWides,
        noBalls: verified.totalNoBalls,
        byes: verified.totalByes,
        legByes: verified.totalLegByes,
      },
    };
  }

  // Wickets
  if (/\b(wickets?|outs?|dismissals?)\b/i.test(q)) {
    return {
      matched: true,
      grounded: true,
      answer: `${s.score.wickets} wicket${s.score.wickets === 1 ? '' : 's'} ${s.score.wickets === 1 ? 'has' : 'have'} fallen in innings ${s.currentInnings} (${s.battingTeam} are ${s.score.runs}/${s.score.wickets} in ${s.score.overs} overs).`,
      facts: {
        innings: s.currentInnings,
        wickets: s.score.wickets,
        runs: s.score.runs,
        overs: s.score.overs,
      },
    };
  }

  // Who is batting
  if (/\b(who\s+is\s+batting|batters?\s+at\s+the\s+crease|current\s+batters?|on\s+strike)\b/i.test(q)) {
    if (s.currentBatters.length === 0) {
      return {
        matched: true,
        grounded: true,
        answer: `${s.battingTeam} are currently batting, though batter crease stats will update after the next delivery.`,
        facts: { battingTeam: s.battingTeam },
      };
    }
    const desc = s.currentBatters
      .map((b) => `${b.name}${b.onStrike ? ' (on strike)' : ''} ${b.runs} (${b.ballsFaced})`)
      .join(' and ');
    return {
      matched: true,
      grounded: true,
      answer: `Currently batting for ${s.battingTeam}: ${desc}.`,
      facts: {
        battingTeam: s.battingTeam,
        batters: desc,
      },
    };
  }

  // Who is bowling
  if (/\b(who\s+is\s+bowling|current\s+bowler|bowler)\b/i.test(q)) {
    if (!s.currentBowler) {
      return {
        matched: true,
        grounded: true,
        answer: `No bowler has delivered a ball yet for ${s.bowlingTeam}.`,
        facts: { bowlingTeam: s.bowlingTeam },
      };
    }
    const bw = s.currentBowler;
    return {
      matched: true,
      grounded: true,
      answer: `${bw.name} (${s.bowlingTeam}) is bowling: ${bw.wickets}/${bw.runsConceded} in ${bw.overs} overs (economy ${bw.economy}).`,
      facts: {
        bowler: bw.name,
        overs: bw.overs,
        runsConceded: bw.runsConceded,
        wickets: bw.wickets,
        economy: bw.economy,
      },
    };
  }

  // Target
  if (/\b(target|need\s+to\s+win|chase|chasing)\b/i.test(q)) {
    if (s.target === null) {
      return {
        matched: true,
        grounded: true,
        answer: `No target has been set yet. ${s.battingTeam} are batting first on ${s.score.runs}/${s.score.wickets} in ${s.score.overs} overs.`,
        facts: { target: null, runs: s.score.runs, overs: s.score.overs },
      };
    }
    return {
      matched: true,
      grounded: true,
      answer: `The target is ${s.target}. ${s.battingTeam} are ${s.score.runs}/${s.score.wickets} in ${s.score.overs} overs${s.score.requiredRuns !== null ? ` and need ${s.score.requiredRuns} runs from ${s.score.remainingBalls} balls` : ''}.`,
      facts: {
        target: s.target,
        requiredRuns: s.score.requiredRuns,
        remainingBalls: s.score.remainingBalls,
      },
    };
  }

  // Current score / overs / status
  if (/\b(score|overs?|status|how\s+many\s+runs|result|who\s+won)\b/i.test(q)) {
    if (s.status === 'completed' && s.resultText) {
      return {
        matched: true,
        grounded: true,
        answer: `Match completed: ${s.resultText}. Latest innings score: ${s.battingTeam} ${s.score.runs}/${s.score.wickets} (${s.score.overs} overs).`,
        facts: {
          status: s.status,
          resultText: s.resultText,
          runs: s.score.runs,
          wickets: s.score.wickets,
          overs: s.score.overs,
        },
      };
    }
    return {
      matched: true,
      grounded: true,
      answer: `${s.battingTeam} are ${s.score.runs}/${s.score.wickets} in ${s.score.overs} overs (run rate ${s.score.runRate}) in innings ${s.currentInnings} against ${s.bowlingTeam}.`,
      facts: {
        battingTeam: s.battingTeam,
        bowlingTeam: s.bowlingTeam,
        innings: s.currentInnings,
        runs: s.score.runs,
        wickets: s.score.wickets,
        overs: s.score.overs,
        runRate: s.score.runRate,
      },
    };
  }

  // Unknown question not covered by stored match schema
  return {
    matched: false,
    grounded: false,
    answer:
      "I don't have enough data in the match database to answer that reliably. Try asking about the current score, wickets, run rate, fours, sixes, top scorer, top bowler, current batters, target, or extras.",
    facts: {},
  };
}

export class AskMatchService {
  constructor(private readonly llm: LlmClient) {}

  async answer(
    question: string,
    summary: MatchSummaryDTO,
    balls: BallEventDTO[],
  ): Promise<AskMatchResponseDTO> {
    const verified = computeVerifiedFacts(summary, balls);
    const deterministic = answerDeterministically(question, verified);

    if (!deterministic.grounded) {
      return {
        answer: deterministic.answer,
        grounded: false,
        source: 'refusal',
        facts: deterministic.facts,
      };
    }

    // If Groq is configured, let it polish ONLY the verified facts into a crisp natural sentence.
    // We never pass open-ended authority to the LLM.
    if (this.llm.isConfigured) {
      const factsJson = JSON.stringify({
        question,
        verifiedAnswer: deterministic.answer,
        verifiedFacts: deterministic.facts,
      });
      const phrased = await this.llm.complete(
        [
          {
            role: 'system',
            content:
              'You are Krikbuzz Live match assistant. Rewrite the verifiedAnswer in one clear, natural cricket sentence using ONLY the numbers and names inside verifiedFacts. Never invent, alter, round, or add any statistic or fact.',
          },
          { role: 'user', content: factsJson },
        ],
        { temperature: 0.1, maxTokens: 120 },
      );

      if (phrased) {
        // Guardrail: verify every numeric token returned by LLM exists in verifiedFacts/deterministic answer
        const allowedNumbers = new Set(
          (deterministic.answer + ' ' + JSON.stringify(deterministic.facts)).match(
            /\d+(\.\d+)?/g,
          ) ?? [],
        );
        const returnedNumbers = phrased.match(/\d+(\.\d+)?/g) ?? [];
        const allVerified = returnedNumbers.every((n) => allowedNumbers.has(n));
        if (allVerified) {
          return {
            answer: phrased,
            grounded: true,
            source: 'groq',
            facts: deterministic.facts,
          };
        }
      }
    }

    return {
      answer: deterministic.answer,
      grounded: true,
      source: 'deterministic',
      facts: deterministic.facts,
    };
  }
}
