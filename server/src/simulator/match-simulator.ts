import { DEMO_TEAMS, type BallEventDTO, type MatchSummaryDTO } from '@krikbuzz/shared';
import type { CommentaryService } from '../ai/commentary.js';
import type { AppConfig } from '../config/env.js';
import type { AppRepository } from '../repositories/interfaces.js';
import type { EventBus } from '../services/pubsub.js';
import { buildMatchSummary } from '../services/scoreboard.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import {
  planNextDelivery,
  ROSTERS_BY_TEAM,
  type DeliveryOutcome,
} from './cricket-engine.js';

export interface SimulationStepOutput {
  ball: BallEventDTO;
  match: MatchSummaryDTO;
  overCompleted: boolean;
  inningsCompleted: boolean;
  matchCompleted: boolean;
  scoredPredictionsCount: number;
}

export class MatchSimulatorService {
  private timer: NodeJS.Timeout | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private ticking = false;
  private stopped = true;

  constructor(
    private readonly repo: AppRepository,
    private readonly eventBus: EventBus,
    private readonly commentaryService: CommentaryService,
    private readonly config: AppConfig,
  ) {}

  async ensureDemoMatch(): Promise<void> {
    await this.repo.ensureMatch({
      id: this.config.DEMO_MATCH_ID,
      title: `${DEMO_TEAMS.home.name} vs ${DEMO_TEAMS.away.name}`,
      teamA: DEMO_TEAMS.home.name,
      teamAShort: DEMO_TEAMS.home.shortName,
      teamAColor: DEMO_TEAMS.home.color,
      teamB: DEMO_TEAMS.away.name,
      teamBShort: DEMO_TEAMS.away.shortName,
      teamBColor: DEMO_TEAMS.away.color,
      totalOvers: this.config.DEMO_MATCH_OVERS,
    });
  }

  async getMatchSummary(matchId: string): Promise<MatchSummaryDTO> {
    const match = await this.repo.getMatchById(matchId);
    if (!match) {
      throw new AppError(404, `Match '${matchId}' not found.`, 'MATCH_NOT_FOUND');
    }
    const [innings, balls] = await Promise.all([
      this.repo.getMatchInnings(matchId),
      this.repo.getAllBalls(matchId),
    ]);
    return buildMatchSummary(match, innings, balls, ROSTERS_BY_TEAM);
  }

  async listMatchSummaries(): Promise<MatchSummaryDTO[]> {
    const matches = await this.repo.listMatches();
    const summaries: MatchSummaryDTO[] = [];
    for (const m of matches) {
      const [innings, balls] = await Promise.all([
        this.repo.getMatchInnings(m.id),
        this.repo.getAllBalls(m.id),
      ]);
      summaries.push(buildMatchSummary(m, innings, balls, ROSTERS_BY_TEAM));
    }
    return summaries;
  }

  async simulateNextBall(
    matchId: string,
    overrideOutcome?: DeliveryOutcome,
  ): Promise<SimulationStepOutput | null> {
    const txResult = await this.repo.runSerializedMatchStep(
      matchId,
      async ({ match, innings, balls, persistBall }) => {
        const plan = planNextDelivery(match, innings, balls, overrideOutcome);
        if (!plan) return null;

        const saved = await persistBall(plan.ballInput, {
          inningsUpdate: plan.inningsUpdate,
          nextInnings: plan.nextInnings,
          matchUpdate: plan.matchUpdate,
          scoreCompletedOver: plan.scoreCompletedOver,
        });

        const updatedInningsList = await this.repo.getMatchInnings(matchId);
        // Use the latest balls snapshot including newly persisted ball
        const allBallsWithNew = [...balls, saved.ball];
        const summary = buildMatchSummary(
          saved.match,
          updatedInningsList,
          allBallsWithNew,
          ROSTERS_BY_TEAM,
        );

        return { saved, summary };
      },
    );

    if (!txResult) {
      return null;
    }

    const { saved, summary } = txResult;

    // Broadcast ball immediately (NEVER block on AI commentary)
    await this.eventBus.publish(matchId, {
      type: 'ball',
      seq: saved.ball.seq,
      ball: saved.ball,
      match: summary,
    });

    // If over completed and predictions were scored, broadcast updated leaderboard
    if (saved.overCompleted && saved.scoredPredictions.length > 0) {
      const leaderboard = await this.repo.getLeaderboard(matchId);
      await this.eventBus.publish(matchId, {
        type: 'leaderboard',
        matchId,
        entries: leaderboard,
      });
    }

    if (saved.matchCompleted) {
      await this.eventBus.publish(matchId, {
        type: 'match_status',
        matchId,
        status: 'completed',
        match: summary,
      });
    }

    // Generate & persist commentary asynchronously without blocking live feed
    this.generateAndPersistCommentary(saved.ball).catch((err) => {
      logger.warn('Async commentary task failed', {
        matchId,
        seq: saved.ball.seq,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    return {
      ball: saved.ball,
      match: summary,
      overCompleted: saved.overCompleted,
      inningsCompleted: saved.inningsCompleted,
      matchCompleted: saved.matchCompleted,
      scoredPredictionsCount: saved.scoredPredictions.length,
    };
  }

  private async generateAndPersistCommentary(ball: BallEventDTO): Promise<void> {
    const result = await this.commentaryService.generateForBall(ball);
    const updated = await this.repo.updateBallCommentary(
      ball.matchId,
      ball.seq,
      result.text,
      result.source,
    );
    if (updated) {
      await this.eventBus.publish(ball.matchId, {
        type: 'commentary',
        seq: updated.seq,
        matchId: updated.matchId,
        commentary: result.text,
        commentarySource: result.source,
      });
    }
  }

  async resetAndRestartMatch(matchId: string): Promise<MatchSummaryDTO> {
    await this.repo.resetMatch(matchId, this.config.DEMO_MATCH_OVERS);
    const summary = await this.getMatchSummary(matchId);
    await this.eventBus.publish(matchId, {
      type: 'match_status',
      matchId,
      status: 'live',
      match: summary,
    });
    return summary;
  }

  async start(): Promise<void> {
    await this.ensureDemoMatch();

    if (!this.config.SIMULATOR_ENABLED) {
      logger.info('Automatic simulator disabled by configuration');
      return;
    }

    this.stopped = false;
    logger.info('Starting automatic demo match simulator', {
      matchId: this.config.DEMO_MATCH_ID,
      intervalMs: this.config.SIMULATOR_INTERVAL_MS,
    });

    const tick = async () => {
      if (this.stopped || this.ticking) return;
      this.ticking = true;
      try {
        const res = await this.simulateNextBall(this.config.DEMO_MATCH_ID);
        if (!res) {
          // Match is completed — schedule a seamless restart so the live demo runs indefinitely
          const match = await this.repo.getMatchById(this.config.DEMO_MATCH_ID);
          if (match?.status === 'completed' && !this.restartTimer && !this.stopped) {
            logger.info('Demo match completed; scheduling automatic reset', {
              matchId: this.config.DEMO_MATCH_ID,
              delayMs: this.config.SIMULATOR_RESTART_DELAY_MS,
            });
            this.restartTimer = setTimeout(async () => {
              this.restartTimer = null;
              if (this.stopped) return;
              try {
                await this.resetAndRestartMatch(this.config.DEMO_MATCH_ID);
              } catch (err) {
                logger.error('Failed to restart completed demo match', {
                  error: err instanceof Error ? err.message : String(err),
                });
              }
            }, this.config.SIMULATOR_RESTART_DELAY_MS);
            this.restartTimer.unref?.();
          }
        }
      } catch (err) {
        logger.error('Simulator tick error', {
          matchId: this.config.DEMO_MATCH_ID,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        this.ticking = false;
      }
    };

    // Emit periodic balls every SIMULATOR_INTERVAL_MS (default 3000ms)
    this.timer = setInterval(() => {
      void tick();
    }, this.config.SIMULATOR_INTERVAL_MS);
    this.timer.unref?.();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }
}
