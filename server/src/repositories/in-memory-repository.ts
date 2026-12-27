import { randomUUID } from 'node:crypto';
import {
  runsToPredictionBucket,
  scorePredictionBucket,
  type BallEventDTO,
  type ChatMessageDTO,
  type LeaderboardEntryDTO,
  type PredictionBucket,
  type PredictionDTO,
} from '@krikbuzz/shared';
import { AppError } from '../utils/errors.js';
import type {
  AppRepository,
  CreateMatchInput,
  NewBallInput,
  PersistBallTxResult,
  StoredInnings,
  StoredMatch,
  StoredUser,
} from './interfaces.js';

interface InternalPrediction {
  id: string;
  matchId: string;
  userId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  isScored: boolean;
  createdAt: Date;
  scoredAt: Date | null;
}

class AsyncMutex {
  private chain: Promise<void> = Promise.resolve();
  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.chain;
    let release!: () => void;
    this.chain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

/**
 * Contract-faithful in-memory repository with per-match serialized locking
 * mirroring PostgreSQL `SELECT ... FOR UPDATE` semantics.
 * Used exclusively for automated tests and offline development without DATABASE_URL.
 */
export class InMemoryRepository implements AppRepository {
  private users = new Map<string, StoredUser>();
  private usersByEmail = new Map<string, string>();
  private matches = new Map<string, StoredMatch>();
  private innings = new Map<string, StoredInnings[]>();
  private balls = new Map<string, BallEventDTO[]>();
  private predictions = new Map<string, InternalPrediction[]>();
  private chatMessages = new Map<string, ChatMessageDTO[]>();
  private matchLocks = new Map<string, AsyncMutex>();

  private getLock(matchId: string): AsyncMutex {
    let lock = this.matchLocks.get(matchId);
    if (!lock) {
      lock = new AsyncMutex();
      this.matchLocks.set(matchId, lock);
    }
    return lock;
  }

  private cloneMatch(m: StoredMatch): StoredMatch {
    return {
      ...m,
      startedAt: new Date(m.startedAt),
      completedAt: m.completedAt ? new Date(m.completedAt) : null,
      updatedAt: new Date(m.updatedAt),
    };
  }

  private toPredictionDTO(p: InternalPrediction): PredictionDTO {
    const user = this.users.get(p.userId);
    return {
      id: p.id,
      matchId: p.matchId,
      userId: p.userId,
      userName: user?.name,
      innings: p.innings,
      over: p.over,
      bucket: p.bucket,
      actualRuns: p.actualRuns,
      actualBucket: p.actualBucket,
      points: p.points,
      isScored: p.isScored,
      createdAt: p.createdAt.toISOString(),
      scoredAt: p.scoredAt ? p.scoredAt.toISOString() : null,
    };
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const id = this.usersByEmail.get(email.toLowerCase());
    if (!id) return null;
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async findUserById(id: string): Promise<StoredUser | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async createUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: 'fan' | 'admin';
  }): Promise<StoredUser> {
    const normalized = input.email.toLowerCase();
    if (this.usersByEmail.has(normalized)) {
      throw new AppError(409, 'An account with this email already exists.', 'EMAIL_EXISTS');
    }
    const user: StoredUser = {
      id: randomUUID(),
      email: normalized,
      name: input.name,
      passwordHash: input.passwordHash,
      role: input.role,
      createdAt: new Date(),
    };
    this.users.set(user.id, user);
    this.usersByEmail.set(normalized, user.id);
    return { ...user };
  }

  async upsertAdminUser(input: {
    email: string;
    name: string;
    passwordHash: string;
  }): Promise<StoredUser> {
    const normalized = input.email.toLowerCase();
    const existingId = this.usersByEmail.get(normalized);
    if (existingId) {
      const existing = this.users.get(existingId)!;
      const updated: StoredUser = {
        ...existing,
        name: input.name,
        passwordHash: input.passwordHash,
        role: 'admin',
      };
      this.users.set(updated.id, updated);
      return { ...updated };
    }
    return this.createUser({
      email: normalized,
      name: input.name,
      passwordHash: input.passwordHash,
      role: 'admin',
    });
  }

  async listMatches(): Promise<StoredMatch[]> {
    return Array.from(this.matches.values())
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
      .map((m) => this.cloneMatch(m));
  }

  async getMatchById(id: string): Promise<StoredMatch | null> {
    const m = this.matches.get(id);
    return m ? this.cloneMatch(m) : null;
  }

  async ensureMatch(input: CreateMatchInput): Promise<StoredMatch> {
    return this.getLock(input.id).runExclusive(async () => {
      const existing = this.matches.get(input.id);
      if (existing) return this.cloneMatch(existing);

      const now = new Date();
      const match: StoredMatch = {
        id: input.id,
        title: input.title,
        teamA: input.teamA,
        teamAShort: input.teamAShort,
        teamAColor: input.teamAColor,
        teamB: input.teamB,
        teamBShort: input.teamBShort,
        teamBColor: input.teamBColor,
        totalOvers: input.totalOvers,
        status: 'live',
        currentInnings: 1,
        lastSeq: 0,
        target: null,
        winner: null,
        resultText: null,
        startedAt: now,
        completedAt: null,
        updatedAt: now,
      };
      this.matches.set(match.id, match);
      this.innings.set(match.id, [
        {
          id: randomUUID(),
          matchId: match.id,
          inningsNumber: 1,
          battingTeam: input.teamA,
          bowlingTeam: input.teamB,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          extras: 0,
          target: null,
          isCompleted: false,
        },
      ]);
      this.balls.set(match.id, []);
      this.predictions.set(match.id, []);
      this.chatMessages.set(match.id, []);
      return this.cloneMatch(match);
    });
  }

  async resetMatch(id: string, totalOvers?: number): Promise<StoredMatch> {
    return this.getLock(id).runExclusive(async () => {
      const existing = this.matches.get(id);
      if (!existing) {
        throw new AppError(404, `Match '${id}' not found.`, 'MATCH_NOT_FOUND');
      }
      const now = new Date();
      const updated: StoredMatch = {
        ...existing,
        totalOvers: totalOvers ?? existing.totalOvers,
        status: 'live',
        currentInnings: 1,
        lastSeq: 0,
        target: null,
        winner: null,
        resultText: null,
        startedAt: now,
        completedAt: null,
        updatedAt: now,
      };
      this.matches.set(id, updated);
      this.balls.set(id, []);
      this.predictions.set(id, []);
      this.innings.set(id, [
        {
          id: randomUUID(),
          matchId: id,
          inningsNumber: 1,
          battingTeam: existing.teamA,
          bowlingTeam: existing.teamB,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          extras: 0,
          target: null,
          isCompleted: false,
        },
      ]);
      return this.cloneMatch(updated);
    });
  }

  async getMatchInnings(matchId: string): Promise<StoredInnings[]> {
    return (this.innings.get(matchId) ?? [])
      .slice()
      .sort((a, b) => a.inningsNumber - b.inningsNumber)
      .map((i) => ({ ...i }));
  }

  async getBallsSince(
    matchId: string,
    since: number,
    limit = 2000,
  ): Promise<BallEventDTO[]> {
    return (this.balls.get(matchId) ?? [])
      .filter((b) => b.seq > since)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit)
      .map((b) => ({ ...b }));
  }

  async getAllBalls(matchId: string): Promise<BallEventDTO[]> {
    return (this.balls.get(matchId) ?? [])
      .slice()
      .sort((a, b) => a.seq - b.seq)
      .map((b) => ({ ...b }));
  }

  async getBallsForInningsOver(
    matchId: string,
    innings: number,
    over: number,
  ): Promise<BallEventDTO[]> {
    return (this.balls.get(matchId) ?? [])
      .filter((b) => b.innings === innings && b.over === over)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => ({ ...b }));
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'ai' | 'fallback',
  ): Promise<BallEventDTO | null> {
    return this.getLock(matchId).runExclusive(async () => {
      const list = this.balls.get(matchId) ?? [];
      const target = list.find((b) => b.seq === seq);
      if (!target) return null;
      target.commentary = commentary;
      target.commentarySource = source;
      return { ...target };
    });
  }

  async runSerializedMatchStep<T>(
    matchId: string,
    fn: Parameters<AppRepository['runSerializedMatchStep']>[1],
  ): Promise<T> {
    return this.getLock(matchId).runExclusive(async () => {
      const match = this.matches.get(matchId);
      if (!match) {
        throw new AppError(404, `Match '${matchId}' not found.`, 'MATCH_NOT_FOUND');
      }
      const inningsList = this.innings.get(matchId) ?? [];
      const ballList = this.balls.get(matchId) ?? [];

      const persistBall = async (
        ballInput: NewBallInput,
        updates: {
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
            status: StoredMatch['status'];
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
        },
      ): Promise<PersistBallTxResult> => {
        if (ballList.some((b) => b.seq === ballInput.seq)) {
          throw new AppError(409, `Duplicate ball sequence ${ballInput.seq}`, 'DUPLICATE_SEQ');
        }

        const ballDTO: BallEventDTO = {
          id: randomUUID(),
          matchId: ballInput.matchId,
          seq: ballInput.seq,
          innings: ballInput.innings,
          over: ballInput.over,
          ball: ballInput.ball,
          batter: ballInput.batter,
          nonStriker: ballInput.nonStriker,
          bowler: ballInput.bowler,
          battingTeam: ballInput.battingTeam,
          bowlingTeam: ballInput.bowlingTeam,
          runs: ballInput.runs,
          extras: ballInput.extras,
          totalRuns: ballInput.totalRuns,
          extraType: ballInput.extraType,
          isLegal: ballInput.isLegal,
          isWicket: ballInput.isWicket,
          wicketType: ballInput.wicketType,
          dismissedBatter: ballInput.dismissedBatter,
          commentary: ballInput.commentary,
          commentarySource: ballInput.commentarySource,
          timestamp: ballInput.timestamp.toISOString(),
        };
        ballList.push(ballDTO);

        const targetInnings = inningsList.find(
          (i) => i.inningsNumber === ballInput.innings,
        );
        if (!targetInnings) {
          throw new Error(`Innings ${ballInput.innings} missing for match ${matchId}`);
        }
        targetInnings.runs += updates.inningsUpdate.runsDelta;
        targetInnings.wickets += updates.inningsUpdate.wicketsDelta;
        targetInnings.legalBalls += updates.inningsUpdate.legalBallsDelta;
        targetInnings.extras += updates.inningsUpdate.extrasDelta;
        targetInnings.isCompleted = updates.inningsUpdate.isCompleted;

        if (
          updates.nextInnings &&
          !inningsList.some((i) => i.inningsNumber === updates.nextInnings!.inningsNumber)
        ) {
          inningsList.push({
            id: randomUUID(),
            matchId,
            inningsNumber: updates.nextInnings.inningsNumber,
            battingTeam: updates.nextInnings.battingTeam,
            bowlingTeam: updates.nextInnings.bowlingTeam,
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            extras: 0,
            target: updates.nextInnings.target,
            isCompleted: false,
          });
        }

        match.lastSeq = ballInput.seq;
        match.status = updates.matchUpdate.status;
        match.currentInnings = updates.matchUpdate.currentInnings;
        match.target = updates.matchUpdate.target;
        match.winner = updates.matchUpdate.winner;
        match.resultText = updates.matchUpdate.resultText;
        match.completedAt = updates.matchUpdate.completedAt;
        match.updatedAt = new Date();

        const scoredPredictions: PredictionDTO[] = [];
        if (updates.scoreCompletedOver) {
          const { innings, over, actualRuns } = updates.scoreCompletedOver;
          const actualBucket = runsToPredictionBucket(actualRuns);
          const now = new Date();
          const preds = this.predictions.get(matchId) ?? [];
          for (const p of preds) {
            if (p.innings === innings && p.over === over && !p.isScored) {
              p.actualRuns = actualRuns;
              p.actualBucket = actualBucket;
              p.points = scorePredictionBucket(p.bucket, actualRuns);
              p.isScored = true;
              p.scoredAt = now;
              scoredPredictions.push(this.toPredictionDTO(p));
            }
          }
        }

        return {
          ball: { ...ballDTO },
          match: this.cloneMatch(match),
          innings: { ...targetInnings },
          overCompleted: Boolean(updates.scoreCompletedOver),
          completedOverNumber: updates.scoreCompletedOver?.over ?? 0,
          completedOverRuns: updates.scoreCompletedOver?.actualRuns ?? 0,
          inningsCompleted: updates.inningsUpdate.isCompleted,
          matchCompleted: updates.matchUpdate.status === 'completed',
          scoredPredictions,
        };
      };

      return fn({
        match: this.cloneMatch(match),
        innings: inningsList.map((i) => ({ ...i })),
        balls: ballList.map((b) => ({ ...b })),
        persistBall,
      }) as Promise<T>;
    });
  }

  async createPredictionAtomic(input: {
    matchId: string;
    userId: string;
    innings: number;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionDTO> {
    return this.getLock(input.matchId).runExclusive(async () => {
      const match = this.matches.get(input.matchId);
      if (!match) {
        throw new AppError(404, `Match '${input.matchId}' not found.`, 'MATCH_NOT_FOUND');
      }
      if (match.status === 'completed') {
        throw new AppError(409, 'Match has already completed.', 'MATCH_COMPLETED');
      }
      if (input.over < 1 || input.over > match.totalOvers) {
        throw new AppError(
          400,
          `Over must be between 1 and ${match.totalOvers}.`,
          'INVALID_OVER',
        );
      }
      if (input.innings < 1 || input.innings > 2) {
        throw new AppError(400, 'Innings must be 1 or 2.', 'INVALID_INNINGS');
      }
      if (input.innings < match.currentInnings) {
        throw new AppError(
          409,
          'Predictions are closed for a completed innings.',
          'PREDICTION_LOCKED',
        );
      }
      const inningsList = this.innings.get(input.matchId) ?? [];
      const targetInnings = inningsList.find((i) => i.inningsNumber === input.innings);
      if (targetInnings?.isCompleted) {
        throw new AppError(
          409,
          'Predictions are closed for a completed innings.',
          'PREDICTION_LOCKED',
        );
      }

      const ballList = this.balls.get(input.matchId) ?? [];
      const alreadyStarted = ballList.some(
        (b) => b.innings === input.innings && b.over === input.over,
      );
      if (alreadyStarted) {
        throw new AppError(
          409,
          `Predictions for innings ${input.innings}, over ${input.over} are closed because the over has already started.`,
          'PREDICTION_LOCKED',
        );
      }

      const preds = this.predictions.get(input.matchId) ?? [];
      const duplicate = preds.some(
        (p) =>
          p.userId === input.userId &&
          p.innings === input.innings &&
          p.over === input.over,
      );
      if (duplicate) {
        throw new AppError(
          409,
          `You already submitted a prediction for innings ${input.innings}, over ${input.over}.`,
          'DUPLICATE_PREDICTION',
        );
      }

      const pred: InternalPrediction = {
        id: randomUUID(),
        matchId: input.matchId,
        userId: input.userId,
        innings: input.innings,
        over: input.over,
        bucket: input.bucket,
        actualRuns: null,
        actualBucket: null,
        points: null,
        isScored: false,
        createdAt: new Date(),
        scoredAt: null,
      };
      preds.push(pred);
      this.predictions.set(input.matchId, preds);
      return this.toPredictionDTO(pred);
    });
  }

  async getUserPredictions(matchId: string, userId: string): Promise<PredictionDTO[]> {
    return (this.predictions.get(matchId) ?? [])
      .filter((p) => p.userId === userId)
      .sort((a, b) => {
        if (b.innings !== a.innings) return b.innings - a.innings;
        return b.over - a.over;
      })
      .map((p) => this.toPredictionDTO(p));
  }

  async getLeaderboard(matchId: string, limit = 50): Promise<LeaderboardEntryDTO[]> {
    const preds = this.predictions.get(matchId) ?? [];
    const map = new Map<
      string,
      {
        userId: string;
        name: string;
        totalPoints: number;
        exactHits: number;
        adjacentHits: number;
        predictionsCount: number;
        scoredCount: number;
      }
    >();

    for (const p of preds) {
      const user = this.users.get(p.userId);
      const entry = map.get(p.userId) ?? {
        userId: p.userId,
        name: user?.name ?? 'Fan',
        totalPoints: 0,
        exactHits: 0,
        adjacentHits: 0,
        predictionsCount: 0,
        scoredCount: 0,
      };
      entry.predictionsCount += 1;
      if (p.isScored) {
        entry.scoredCount += 1;
        const pts = p.points ?? 0;
        entry.totalPoints += pts;
        if (pts === 10) entry.exactHits += 1;
        else if (pts === 3) entry.adjacentHits += 1;
      }
      map.set(p.userId, entry);
    }

    return Array.from(map.values())
      .sort((a, b) => {
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
        if (b.adjacentHits !== a.adjacentHits) return b.adjacentHits - a.adjacentHits;
        return a.name.localeCompare(b.name);
      })
      .slice(0, limit)
      .map((e, i) => ({ rank: i + 1, ...e }));
  }

  async createChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    text: string;
    moderationStatus: 'approved' | 'flagged';
  }): Promise<ChatMessageDTO> {
    const list = this.chatMessages.get(input.matchId) ?? [];
    const msg: ChatMessageDTO = {
      id: randomUUID(),
      matchId: input.matchId,
      userId: input.userId,
      userName: input.userName,
      text: input.text,
      moderationStatus: input.moderationStatus,
      createdAt: new Date().toISOString(),
    };
    list.push(msg);
    this.chatMessages.set(input.matchId, list);
    return { ...msg };
  }

  async getRecentChatMessages(matchId: string, limit = 100): Promise<ChatMessageDTO[]> {
    return (this.chatMessages.get(matchId) ?? [])
      .filter((m) => m.moderationStatus === 'approved')
      .slice(-limit)
      .map((m) => ({ ...m }));
  }

  async close(): Promise<void> {
    // Nothing to release for in-memory store
  }
}
