import type {
  ExtraType,
  MatchStatus,
  PredictionBucket,
  UserRole,
  WicketType,
} from '../constants/index.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface BatterStat {
  name: string;
  team: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
  onStrike: boolean;
}

export interface BowlerStat {
  name: string;
  team: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface InningsSummary {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  target: number | null;
  requiredRunRate: number | null;
  isCompleted: boolean;
}

export interface BallEventDTO {
  id: string;
  matchId: string;
  seq: number;
  innings: number;
  over: number; // 1-indexed over number (over 1 = balls 0.1..0.6)
  ball: number; // 1..6 legal delivery index within over (or current ball slot for extra)
  batter: string;
  nonStriker: string;
  bowler: string;
  battingTeam: string;
  bowlingTeam: string;
  runs: number; // runs off bat
  extras: number; // extra runs awarded
  totalRuns: number; // runs + extras
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedBatter: string | null;
  commentary: string | null;
  commentarySource: 'ai' | 'fallback' | 'pending';
  timestamp: string;
}

export interface MatchSummaryDTO {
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
  battingTeam: string;
  bowlingTeam: string;
  score: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
    extras: number;
    requiredRuns: number | null;
    remainingBalls: number | null;
    requiredRunRate: number | null;
  };
  innings: InningsSummary[];
  currentBatters: BatterStat[];
  currentBowler: BowlerStat | null;
  batters: BatterStat[];
  bowlers: BowlerStat[];
  updatedAt: string;
  startedAt: string;
}

export interface PredictionDTO {
  id: string;
  matchId: string;
  userId: string;
  userName?: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  isScored: boolean;
  createdAt: string;
  scoredAt: string | null;
}

export interface LeaderboardEntryDTO {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  exactHits: number;
  adjacentHits: number;
  predictionsCount: number;
  scoredCount: number;
}

export interface ChatMessageDTO {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  moderationStatus: 'approved' | 'flagged';
  createdAt: string;
}

export interface AskMatchResponseDTO {
  answer: string;
  grounded: boolean;
  source: 'groq' | 'deterministic' | 'refusal';
  facts?: Record<string, string | number | boolean | null>;
}

export interface WsBallMessage {
  type: 'ball';
  seq: number;
  ball: BallEventDTO;
  match?: MatchSummaryDTO;
}

export interface WsCommentaryMessage {
  type: 'commentary';
  seq: number;
  matchId: string;
  commentary: string;
  commentarySource: 'ai' | 'fallback';
}

export interface WsChatMessage {
  type: 'chat';
  matchId: string;
  message: ChatMessageDTO;
}

export interface WsLeaderboardMessage {
  type: 'leaderboard';
  matchId: string;
  entries: LeaderboardEntryDTO[];
}

export interface WsMatchStatusMessage {
  type: 'match_status';
  matchId: string;
  status: MatchStatus;
  match: MatchSummaryDTO;
}

export interface WsReplayCompleteMessage {
  type: 'replay_complete';
  matchId: string;
  lastSeq: number;
  replayedCount: number;
}

export interface WsErrorMessage {
  type: 'error';
  message: string;
  code?: string;
}

export type WsServerMessage =
  | WsBallMessage
  | WsCommentaryMessage
  | WsChatMessage
  | WsLeaderboardMessage
  | WsMatchStatusMessage
  | WsReplayCompleteMessage
  | WsErrorMessage
  | { type: 'pong'; ts: number };
