import type {
  BallEventDTO,
  ChatMessageDTO,
  ExtraType,
  LeaderboardEntryDTO,
  MatchStatus,
  PredictionBucket,
  PredictionDTO,
  UserRole,
  WicketType,
} from '@krikbuzz/shared';

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  createdAt: Date;
}

export interface StoredInnings {
  id: string;
  matchId: string;
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  target: number | null;
  isCompleted: boolean;
}

export interface StoredMatch {
  id: string;
  title: string;
  teamA: string;
  teamAShort: string;
  teamAColor: string;
  teamB: string;
  teamBShort: string;
  teamBColor: string;
  totalOvers: number;
  status: MatchStatus;
  currentInnings: number;
  lastSeq: number;
  target: number | null;
  winner: string | null;
  resultText: string | null;
  startedAt: Date;
  completedAt: Date | null;
  updatedAt: Date;
}

export interface NewBallInput {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  extras: number;
  totalRuns: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedBatter: string | null;
  commentary: string | null;
  commentarySource: 'ai' | 'fallback' | 'pending';
  timestamp: Date;
}

export interface PersistBallTxResult {
  ball: BallEventDTO;
  match: StoredMatch;
  innings: StoredInnings;
  overCompleted: boolean;
  completedOverNumber: number;
  completedOverRuns: number;
  inningsCompleted: boolean;
  matchCompleted: boolean;
  scoredPredictions: PredictionDTO[];
}

export interface MatchSimulationContext {
  match: StoredMatch;
  innings: StoredInnings[];
  balls: BallEventDTO[];
}

export interface CreateMatchInput {
  id: string;
  title: string;
  teamA: string;
  teamAShort: string;
  teamAColor: string;
  teamB: string;
  teamBShort: string;
  teamBColor: string;
  totalOvers: number;
}

export interface AppRepository {
  // Users
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(id: string): Promise<StoredUser | null>;
  createUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<StoredUser>;
  upsertAdminUser(input: {
    email: string;
    name: string;
    passwordHash: string;
  }): Promise<StoredUser>;

  // Matches
  listMatches(): Promise<StoredMatch[]>;
  getMatchById(id: string): Promise<StoredMatch | null>;
  ensureMatch(input: CreateMatchInput): Promise<StoredMatch>;
  resetMatch(id: string, totalOvers?: number): Promise<StoredMatch>;
  getMatchInnings(matchId: string): Promise<StoredInnings[]>;

  // Balls & Simulation (transactional)
  getBallsSince(matchId: string, since: number, limit?: number): Promise<BallEventDTO[]>;
  getAllBalls(matchId: string): Promise<BallEventDTO[]>;
  getBallsForInningsOver(
    matchId: string,
    innings: number,
    over: number,
  ): Promise<BallEventDTO[]>;
  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'ai' | 'fallback',
  ): Promise<BallEventDTO | null>;
  /**
   * Executes a simulation step inside a serialized transaction/lock so
   * sequence numbers are strictly increasing with zero duplicates and
   * over-completion prediction scoring is atomic and idempotent.
   */
  runSerializedMatchStep<T>(
    matchId: string,
    fn: (ctx: {
      match: StoredMatch;
      innings: StoredInnings[];
      balls: BallEventDTO[];
      persistBall: (
        ball: NewBallInput,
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
        },
      ) => Promise<PersistBallTxResult>;
    }) => Promise<T>,
  ): Promise<T>;

  // Predictions
  createPredictionAtomic(input: {
    matchId: string;
    userId: string;
    innings: number;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionDTO>;
  getUserPredictions(matchId: string, userId: string): Promise<PredictionDTO[]>;
  getLeaderboard(matchId: string, limit?: number): Promise<LeaderboardEntryDTO[]>;

  // Chat
  createChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    text: string;
    moderationStatus: 'approved' | 'flagged';
  }): Promise<ChatMessageDTO>;
  getRecentChatMessages(matchId: string, limit?: number): Promise<ChatMessageDTO[]>;

  // Lifecycle
  close(): Promise<void>;
}
