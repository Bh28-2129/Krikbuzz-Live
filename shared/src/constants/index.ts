export const DEMO_MATCH_ID = 'demo';

export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'] as const;
export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

export const PREDICTION_POINTS = {
  EXACT: 10,
  ADJACENT: 3,
  MISS: 0,
} as const;

export const EXTRA_TYPES = ['none', 'wide', 'no_ball', 'bye', 'leg_bye'] as const;
export type ExtraType = (typeof EXTRA_TYPES)[number];

export const WICKET_TYPES = [
  'bowled',
  'caught',
  'lbw',
  'run_out',
  'stumped',
  'hit_wicket',
] as const;
export type WicketType = (typeof WICKET_TYPES)[number];

export const USER_ROLES = ['fan', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const MATCH_STATUSES = ['upcoming', 'live', 'innings_break', 'completed'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const CHAT_RATE_LIMIT = {
  MAX_MESSAGES: 5,
  WINDOW_SECONDS: 10,
} as const;

export interface TeamDefinition {
  name: string;
  shortName: string;
  color: string;
  players: string[];
}

export const DEMO_TEAMS: { home: TeamDefinition; away: TeamDefinition } = {
  home: {
    name: 'Mumbai Strikers',
    shortName: 'MST',
    color: '#00E676',
    players: [
      'Aarav Sharma',
      'Rohan Verma',
      'Kabir Nair',
      'Vikram Iyer',
      'Dev Patel',
      'Arjun Rao',
      'Siddharth Menon',
      'Karan Joshi',
      'Nikhil Deshmukh',
      'Rahul Kulkarni',
      'Pranav Kapoor',
    ],
  },
  away: {
    name: 'Bengaluru Blazers',
    shortName: 'BBL',
    color: '#38BDF8',
    players: [
      'Ishaan Reddy',
      'Aditya Bhat',
      'Varun Gowda',
      'Rishi Hegde',
      'Tanmay Shetty',
      'Harshvardhan Rao',
      'Manish Kumar',
      'Surya Prakash',
      'Deepak Pillai',
      'Gautam Krishna',
      'Anirudh Murthy',
    ],
  },
};

export function runsToPredictionBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(
  predicted: PredictionBucket,
  actualRuns: number,
): number {
  const actual = runsToPredictionBucket(actualRuns);
  if (predicted === actual) return PREDICTION_POINTS.EXACT;
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actual);
  if (Math.abs(predictedIdx - actualIdx) === 1) return PREDICTION_POINTS.ADJACENT;
  return PREDICTION_POINTS.MISS;
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const remainder = legalBalls % 6;
  return `${completedOvers}.${remainder}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}
