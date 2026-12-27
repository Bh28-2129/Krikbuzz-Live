import {
  PrismaClient,
  PredictionBucket as PrismaPredictionBucket,
  type BallEvent as PrismaBallEvent,
  type Match as PrismaMatch,
  type Innings as PrismaInnings,
  type Prediction as PrismaPrediction,
  type ChatMessage as PrismaChatMessage,
} from '@prisma/client';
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

function toPrismaBucket(bucket: PredictionBucket): PrismaPredictionBucket {
  switch (bucket) {
    case '0-5':
      return PrismaPredictionBucket.ZERO_TO_FIVE;
    case '6-10':
      return PrismaPredictionBucket.SIX_TO_TEN;
    case '11+':
      return PrismaPredictionBucket.ELEVEN_PLUS;
  }
}

function fromPrismaBucket(bucket: PrismaPredictionBucket): PredictionBucket {
  switch (bucket) {
    case PrismaPredictionBucket.ZERO_TO_FIVE:
      return '0-5';
    case PrismaPredictionBucket.SIX_TO_TEN:
      return '6-10';
    case PrismaPredictionBucket.ELEVEN_PLUS:
      return '11+';
  }
}

function mapMatch(m: PrismaMatch): StoredMatch {
  return {
    id: m.id,
    title: m.title,
    teamA: m.teamA,
    teamAShort: m.teamAShort,
    teamAColor: m.teamAColor,
    teamB: m.teamB,
    teamBShort: m.teamBShort,
    teamBColor: m.teamBColor,
    totalOvers: m.totalOvers,
    status: m.status,
    currentInnings: m.currentInnings,
    lastSeq: m.lastSeq,
    target: m.target,
    winner: m.winner,
    resultText: m.resultText,
    startedAt: m.startedAt,
    completedAt: m.completedAt,
    updatedAt: m.updatedAt,
  };
}

function mapInnings(i: PrismaInnings): StoredInnings {
  return {
    id: i.id,
    matchId: i.matchId,
    inningsNumber: i.inningsNumber,
    battingTeam: i.battingTeam,
    bowlingTeam: i.bowlingTeam,
    runs: i.runs,
    wickets: i.wickets,
    legalBalls: i.legalBalls,
    extras: i.extras,
    target: i.target,
    isCompleted: i.isCompleted,
  };
}

function mapBall(b: PrismaBallEvent): BallEventDTO {
  return {
    id: b.id,
    matchId: b.matchId,
    seq: b.seq,
    innings: b.innings,
    over: b.over,
    ball: b.ball,
    batter: b.batter,
    nonStriker: b.nonStriker,
    bowler: b.bowler,
    battingTeam: b.battingTeam,
    bowlingTeam: b.bowlingTeam,
    runs: b.runs,
    extras: b.extras,
    totalRuns: b.totalRuns,
    extraType: b.extraType,
    isLegal: b.isLegal,
    isWicket: b.isWicket,
    wicketType: b.wicketType,
    dismissedBatter: b.dismissedBatter,
    commentary: b.commentary,
    commentarySource: b.commentarySource,
    timestamp: b.timestamp.toISOString(),
  };
}

function mapPrediction(p: PrismaPrediction & { user?: { name: string } }): PredictionDTO {
  return {
    id: p.id,
    matchId: p.matchId,
    userId: p.userId,
    userName: p.user?.name,
    innings: p.innings,
    over: p.over,
    bucket: fromPrismaBucket(p.bucket),
    actualRuns: p.actualRuns,
    actualBucket: p.actualBucket ? fromPrismaBucket(p.actualBucket) : null,
    points: p.points,
    isScored: p.isScored,
    createdAt: p.createdAt.toISOString(),
    scoredAt: p.scoredAt ? p.scoredAt.toISOString() : null,
  };
}

function mapChat(c: PrismaChatMessage): ChatMessageDTO {
  return {
    id: c.id,
    matchId: c.matchId,
    userId: c.userId,
    userName: c.userName,
    text: c.text,
    moderationStatus: c.moderationStatus,
    createdAt: c.createdAt.toISOString(),
  };
}

function withConnectTimeout(url?: string): string | undefined {
  if (!url) return undefined;
  if (/connect_timeout=/i.test(url)) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}connect_timeout=20`;
}

export class PrismaRepository implements AppRepository {
  public readonly prisma: PrismaClient;

  constructor(databaseUrl?: string) {
    const resolvedUrl = withConnectTimeout(databaseUrl);
    this.prisma = new PrismaClient(
      resolvedUrl ? { datasources: { db: { url: resolvedUrl } } } : undefined,
    );
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const u = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    return u
      ? {
          id: u.id,
          email: u.email,
          name: u.name,
          passwordHash: u.passwordHash,
          role: u.role,
          createdAt: u.createdAt,
        }
      : null;
  }

  async findUserById(id: string): Promise<StoredUser | null> {
    const u = await this.prisma.user.findUnique({ where: { id } });
    return u
      ? {
          id: u.id,
          email: u.email,
          name: u.name,
          passwordHash: u.passwordHash,
          role: u.role,
          createdAt: u.createdAt,
        }
      : null;
  }

  async createUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: 'fan' | 'admin';
  }): Promise<StoredUser> {
    try {
      const u = await this.prisma.user.create({
        data: {
          email: input.email.toLowerCase(),
          name: input.name,
          passwordHash: input.passwordHash,
          role: input.role,
        },
      });
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        passwordHash: u.passwordHash,
        role: u.role,
        createdAt: u.createdAt,
      };
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'P2002') {
        throw new AppError(409, 'An account with this email already exists.', 'EMAIL_EXISTS');
      }
      throw err;
    }
  }

  async upsertAdminUser(input: {
    email: string;
    name: string;
    passwordHash: string;
  }): Promise<StoredUser> {
    const u = await this.prisma.user.upsert({
      where: { email: input.email.toLowerCase() },
      update: { name: input.name, role: 'admin', passwordHash: input.passwordHash },
      create: {
        email: input.email.toLowerCase(),
        name: input.name,
        passwordHash: input.passwordHash,
        role: 'admin',
      },
    });
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      passwordHash: u.passwordHash,
      role: u.role,
      createdAt: u.createdAt,
    };
  }

  async listMatches(): Promise<StoredMatch[]> {
    const rows = await this.prisma.match.findMany({ orderBy: { startedAt: 'desc' } });
    return rows.map(mapMatch);
  }

  async getMatchById(id: string): Promise<StoredMatch | null> {
    const row = await this.prisma.match.findUnique({ where: { id } });
    return row ? mapMatch(row) : null;
  }

  async ensureMatch(input: CreateMatchInput): Promise<StoredMatch> {
    const existing = await this.prisma.match.findUnique({ where: { id: input.id } });
    if (existing) return mapMatch(existing);

    const created = await this.prisma.match.create({
      data: {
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
        innings: {
          create: {
            inningsNumber: 1,
            battingTeam: input.teamA,
            bowlingTeam: input.teamB,
          },
        },
      },
    });
    return mapMatch(created);
  }

  async resetMatch(id: string, totalOvers?: number): Promise<StoredMatch> {
    return this.prisma.$transaction(async (tx) => {
      // Lock the match row to serialize against any concurrent simulator tick
      await tx.$executeRaw`SELECT id FROM matches WHERE id = ${id} FOR UPDATE`;
      const existing = await tx.match.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, `Match '${id}' not found.`, 'MATCH_NOT_FOUND');
      }
      await tx.ballEvent.deleteMany({ where: { matchId: id } });
      await tx.prediction.deleteMany({ where: { matchId: id } });
      await tx.innings.deleteMany({ where: { matchId: id } });

      const updated = await tx.match.update({
        where: { id },
        data: {
          totalOvers: totalOvers ?? existing.totalOvers,
          status: 'live',
          currentInnings: 1,
          lastSeq: 0,
          target: null,
          winner: null,
          resultText: null,
          startedAt: new Date(),
          completedAt: null,
          innings: {
            create: {
              inningsNumber: 1,
              battingTeam: existing.teamA,
              bowlingTeam: existing.teamB,
            },
          },
        },
      });
      return mapMatch(updated);
    });
  }

  async getMatchInnings(matchId: string): Promise<StoredInnings[]> {
    const rows = await this.prisma.innings.findMany({
      where: { matchId },
      orderBy: { inningsNumber: 'asc' },
    });
    return rows.map(mapInnings);
  }

  async getBallsSince(
    matchId: string,
    since: number,
    limit = 2000,
  ): Promise<BallEventDTO[]> {
    const rows = await this.prisma.ballEvent.findMany({
      where: { matchId, seq: { gt: since } },
      orderBy: { seq: 'asc' },
      take: limit,
    });
    return rows.map(mapBall);
  }

  async getAllBalls(matchId: string): Promise<BallEventDTO[]> {
    const rows = await this.prisma.ballEvent.findMany({
      where: { matchId },
      orderBy: { seq: 'asc' },
    });
    return rows.map(mapBall);
  }

  async getBallsForInningsOver(
    matchId: string,
    innings: number,
    over: number,
  ): Promise<BallEventDTO[]> {
    const rows = await this.prisma.ballEvent.findMany({
      where: { matchId, innings, over },
      orderBy: { seq: 'asc' },
    });
    return rows.map(mapBall);
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'ai' | 'fallback',
  ): Promise<BallEventDTO | null> {
    const existing = await this.prisma.ballEvent.findUnique({
      where: { matchId_seq: { matchId, seq } },
    });
    if (!existing) return null;
    const updated = await this.prisma.ballEvent.update({
      where: { id: existing.id },
      data: { commentary, commentarySource: source },
    });
    return mapBall(updated);
  }

  async runSerializedMatchStep<T>(
    matchId: string,
    fn: Parameters<AppRepository['runSerializedMatchStep']>[1],
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        // Serialize concurrent writers for this match (multi-instance safe on Postgres)
        await tx.$executeRaw`SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE`;

        const matchRow = await tx.match.findUnique({ where: { id: matchId } });
        if (!matchRow) {
          throw new AppError(404, `Match '${matchId}' not found.`, 'MATCH_NOT_FOUND');
        }
        const inningsRows = await tx.innings.findMany({
          where: { matchId },
          orderBy: { inningsNumber: 'asc' },
        });
        const ballRows = await tx.ballEvent.findMany({
          where: { matchId },
          orderBy: { seq: 'asc' },
        });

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
          const createdBall = await tx.ballEvent.create({
            data: {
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
              timestamp: ballInput.timestamp,
            },
          });

          const updatedInnings = await tx.innings.update({
            where: {
              matchId_inningsNumber: {
                matchId: ballInput.matchId,
                inningsNumber: ballInput.innings,
              },
            },
            data: {
              runs: { increment: updates.inningsUpdate.runsDelta },
              wickets: { increment: updates.inningsUpdate.wicketsDelta },
              legalBalls: { increment: updates.inningsUpdate.legalBallsDelta },
              extras: { increment: updates.inningsUpdate.extrasDelta },
              isCompleted: updates.inningsUpdate.isCompleted,
            },
          });

          if (updates.nextInnings) {
            await tx.innings.upsert({
              where: {
                matchId_inningsNumber: {
                  matchId: ballInput.matchId,
                  inningsNumber: updates.nextInnings.inningsNumber,
                },
              },
              update: {},
              create: {
                matchId: ballInput.matchId,
                inningsNumber: updates.nextInnings.inningsNumber,
                battingTeam: updates.nextInnings.battingTeam,
                bowlingTeam: updates.nextInnings.bowlingTeam,
                target: updates.nextInnings.target,
              },
            });
          }

          const updatedMatch = await tx.match.update({
            where: { id: ballInput.matchId },
            data: {
              lastSeq: ballInput.seq,
              status: updates.matchUpdate.status,
              currentInnings: updates.matchUpdate.currentInnings,
              target: updates.matchUpdate.target,
              winner: updates.matchUpdate.winner,
              resultText: updates.matchUpdate.resultText,
              completedAt: updates.matchUpdate.completedAt,
            },
          });

          const scoredPredictions: PredictionDTO[] = [];
          if (updates.scoreCompletedOver) {
            const { innings, over, actualRuns } = updates.scoreCompletedOver;
            const actualBucket = runsToPredictionBucket(actualRuns);
            const prismaActualBucket = toPrismaBucket(actualBucket);
            const pending = await tx.prediction.findMany({
              where: {
                matchId: ballInput.matchId,
                innings,
                over,
                isScored: false,
              },
              include: { user: { select: { name: true } } },
            });
            const now = new Date();
            for (const pred of pending) {
              const pts = scorePredictionBucket(fromPrismaBucket(pred.bucket), actualRuns);
              const res = await tx.prediction.updateMany({
                where: { id: pred.id, isScored: false },
                data: {
                  actualRuns,
                  actualBucket: prismaActualBucket,
                  points: pts,
                  isScored: true,
                  scoredAt: now,
                },
              });
              if (res.count === 1) {
                scoredPredictions.push(
                  mapPrediction({
                    ...pred,
                    actualRuns,
                    actualBucket: prismaActualBucket,
                    points: pts,
                    isScored: true,
                    scoredAt: now,
                  }),
                );
              }
            }
          }

          return {
            ball: mapBall(createdBall),
            match: mapMatch(updatedMatch),
            innings: mapInnings(updatedInnings),
            overCompleted: Boolean(updates.scoreCompletedOver),
            completedOverNumber: updates.scoreCompletedOver?.over ?? 0,
            completedOverRuns: updates.scoreCompletedOver?.actualRuns ?? 0,
            inningsCompleted: updates.inningsUpdate.isCompleted,
            matchCompleted: updates.matchUpdate.status === 'completed',
            scoredPredictions,
          };
        };

        return fn({
          match: mapMatch(matchRow),
          innings: inningsRows.map(mapInnings),
          balls: ballRows.map(mapBall),
          persistBall,
        });
      },
      { maxWait: 5000, timeout: 15000 },
    ) as Promise<T>;
  }

  async createPredictionAtomic(input: {
    matchId: string;
    userId: string;
    innings: number;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionDTO> {
    return this.prisma.$transaction(
      async (tx) => {
        // Same FOR UPDATE lock as the simulator guarantees strict ordering
        // when prediction submission races with over-start delivery.
        await tx.$executeRaw`SELECT id FROM matches WHERE id = ${input.matchId} FOR UPDATE`;

        const match = await tx.match.findUnique({ where: { id: input.matchId } });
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

        const targetInnings = await tx.innings.findUnique({
          where: {
            matchId_inningsNumber: {
              matchId: input.matchId,
              inningsNumber: input.innings,
            },
          },
        });
        if (targetInnings?.isCompleted) {
          throw new AppError(
            409,
            'Predictions are closed for a completed innings.',
            'PREDICTION_LOCKED',
          );
        }

        // Check whether ANY ball in this innings & over has already been bowled
        const existingBallInOver = await tx.ballEvent.findFirst({
          where: {
            matchId: input.matchId,
            innings: input.innings,
            over: input.over,
          },
          select: { id: true },
        });
        if (existingBallInOver) {
          throw new AppError(
            409,
            `Predictions for innings ${input.innings}, over ${input.over} are closed because the over has already started.`,
            'PREDICTION_LOCKED',
          );
        }

        try {
          const created = await tx.prediction.create({
            data: {
              matchId: input.matchId,
              userId: input.userId,
              innings: input.innings,
              over: input.over,
              bucket: toPrismaBucket(input.bucket),
            },
            include: { user: { select: { name: true } } },
          });
          return mapPrediction(created);
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code;
          if (code === 'P2002') {
            throw new AppError(
              409,
              `You already submitted a prediction for innings ${input.innings}, over ${input.over}.`,
              'DUPLICATE_PREDICTION',
            );
          }
          throw err;
        }
      },
      { maxWait: 5000, timeout: 10000 },
    );
  }

  async getUserPredictions(matchId: string, userId: string): Promise<PredictionDTO[]> {
    const rows = await this.prisma.prediction.findMany({
      where: { matchId, userId },
      orderBy: [{ innings: 'desc' }, { over: 'desc' }],
    });
    return rows.map(mapPrediction);
  }

  async getLeaderboard(matchId: string, limit = 50): Promise<LeaderboardEntryDTO[]> {
    const predictions = await this.prisma.prediction.findMany({
      where: { matchId },
      include: { user: { select: { id: true, name: true } } },
    });

    const statsMap = new Map<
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

    for (const p of predictions) {
      const entry = statsMap.get(p.userId) ?? {
        userId: p.userId,
        name: p.user.name,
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
      statsMap.set(p.userId, entry);
    }

    const sorted = Array.from(statsMap.values())
      .sort((a, b) => {
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
        if (b.adjacentHits !== a.adjacentHits) return b.adjacentHits - a.adjacentHits;
        return a.name.localeCompare(b.name);
      })
      .slice(0, limit);

    return sorted.map((entry, idx) => ({ rank: idx + 1, ...entry }));
  }

  async createChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    text: string;
    moderationStatus: 'approved' | 'flagged';
  }): Promise<ChatMessageDTO> {
    const created = await this.prisma.chatMessage.create({
      data: {
        matchId: input.matchId,
        userId: input.userId,
        userName: input.userName,
        text: input.text,
        moderationStatus: input.moderationStatus,
      },
    });
    return mapChat(created);
  }

  async getRecentChatMessages(matchId: string, limit = 100): Promise<ChatMessageDTO[]> {
    const rows = await this.prisma.chatMessage.findMany({
      where: { matchId, moderationStatus: 'approved' },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.reverse().map(mapChat);
  }

  async close(): Promise<void> {
    await this.prisma.$disconnect();
  }
}
