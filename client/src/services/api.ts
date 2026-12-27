import axios from 'axios';
import type {
  AskMatchResponseDTO,
  AuthResponse,
  AuthUser,
  BallEventDTO,
  ChatMessageDTO,
  LeaderboardEntryDTO,
  MatchSummaryDTO,
  PredictionBucket,
  PredictionDTO,
} from '@krikbuzz/shared';

const TOKEN_KEY = 'krikbuzz_token';

const rawApiUrl = import.meta.env.VITE_API_URL;
const configuredApiUrl =
  typeof rawApiUrl === 'string' && rawApiUrl.trim()
    ? rawApiUrl.trim().replace(/\/+$/, '')
    : undefined;

export const API_BASE_URL = configuredApiUrl || '';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isMatchSummary(value: unknown): value is MatchSummaryDTO {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string') return false;
  if (typeof value.battingTeam !== 'string' || typeof value.bowlingTeam !== 'string') {
    return false;
  }
  if (typeof value.lastSeq !== 'number') return false;
  if (!isRecord(value.score)) return false;
  return (
    typeof value.score.runs === 'number' &&
    typeof value.score.wickets === 'number' &&
    typeof value.score.overs === 'string' &&
    typeof value.score.runRate === 'number'
  );
}

function isAuthUser(value: unknown): value is AuthUser {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.email === 'string' &&
    typeof value.name === 'string' &&
    (value.role === 'fan' || value.role === 'admin')
  );
}

function assertObjectResponse(data: unknown, endpoint: string): Record<string, unknown> {
  if (!isRecord(data)) {
    throw new Error(
      `Invalid non-JSON response from ${endpoint}. Check that VITE_API_URL points to the backend API.`,
    );
  }
  return data;
}

function assertObjectField<T>(data: unknown, key: string, endpoint: string): T {
  const obj = assertObjectResponse(data, endpoint);
  const value = obj[key];
  if (!isRecord(value)) {
    throw new Error(`Invalid response from ${endpoint}: missing "${key}" object.`);
  }
  return value as T;
}

function assertArrayField<T>(data: unknown, key: string, endpoint: string): T[] {
  const obj = assertObjectResponse(data, endpoint);
  const value = obj[key];
  if (!Array.isArray(value)) {
    throw new Error(`Invalid response from ${endpoint}: missing "${key}" array.`);
  }
  return value as T[];
}

function assertMatchSummary(value: unknown, endpoint: string): MatchSummaryDTO {
  if (!isMatchSummary(value)) {
    throw new Error(`Invalid match data received from ${endpoint}.`);
  }
  return value;
}

function assertAuthResponse(data: unknown, endpoint: string): AuthResponse {
  const obj = assertObjectResponse(data, endpoint);
  if (typeof obj.token !== 'string' || !isAuthUser(obj.user)) {
    throw new Error(`Invalid authentication response from ${endpoint}.`);
  }
  return { token: obj.token, user: obj.user };
}

export function resolveWsUrl(matchId: string, since: number): string {
  const configuredWs = import.meta.env.VITE_WS_URL;
  let base: string;
  if (typeof configuredWs === 'string' && configuredWs.trim()) {
    base = configuredWs.trim().replace(/\/+$/, '');
  } else if (configuredApiUrl) {
    base = configuredApiUrl.replace(/^http/i, 'ws') + '/ws';
  } else {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${protocol}//${window.location.host}/ws`;
  }
  const params = new URLSearchParams({ matchId, since: String(since) });
  return `${base}?${params.toString()}`;
}

export const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

function readStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

apiClient.interceptors.request.use((config) => {
  const token = readStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function extractApiError(err: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data;
    if (isRecord(data)) {
      if (typeof data.error === 'string' && data.error) return data.error;
      if (typeof data.message === 'string' && data.message) return data.message;
    }
    if (err.message) return err.message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

export const authStorage = {
  getToken: readStoredToken,
  setToken: (token: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      // ignore storage quota/privacy restrictions
    }
  },
  clearToken: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore storage restrictions
    }
  },
};

export const api = {
  async health(): Promise<{ status: string }> {
    const { data } = await apiClient.get<unknown>('/health');
    const obj = assertObjectResponse(data, '/api/health');
    if (typeof obj.status !== 'string') {
      throw new Error('Invalid response from /api/health.');
    }
    return { status: obj.status };
  },
  async signup(input: {
    email: string;
    password: string;
    name: string;
  }): Promise<AuthResponse> {
    const { data } = await apiClient.post<unknown>('/auth/signup', input);
    return assertAuthResponse(data, '/api/auth/signup');
  },
  async login(input: { email: string; password: string }): Promise<AuthResponse> {
    const { data } = await apiClient.post<unknown>('/auth/login', input);
    return assertAuthResponse(data, '/api/auth/login');
  },
  async me(): Promise<{ user: AuthUser }> {
    const { data } = await apiClient.get<unknown>('/auth/me');
    const obj = assertObjectResponse(data, '/api/auth/me');
    if (!isAuthUser(obj.user)) {
      throw new Error('Invalid user response from /api/auth/me.');
    }
    return { user: obj.user };
  },
  async listMatches(): Promise<MatchSummaryDTO[]> {
    const { data } = await apiClient.get<unknown>('/matches');
    const matches = assertArrayField<unknown>(data, 'matches', '/api/matches');
    return matches.filter(isMatchSummary);
  },
  async getMatch(matchId: string): Promise<MatchSummaryDTO> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}`;
    const { data } = await apiClient.get<unknown>(
      `/matches/${encodeURIComponent(matchId)}`,
    );
    const obj = assertObjectResponse(data, endpoint);
    return assertMatchSummary(obj.match, endpoint);
  },
  async getBallsSince(matchId: string, since = 0): Promise<BallEventDTO[]> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/balls`;
    const { data } = await apiClient.get<unknown>(
      `/matches/${encodeURIComponent(matchId)}/balls`,
      { params: { since } },
    );
    return assertArrayField<BallEventDTO>(data, 'balls', endpoint);
  },
  async getMyPredictions(matchId: string): Promise<PredictionDTO[]> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/predictions`;
    const { data } = await apiClient.get<unknown>(
      `/matches/${encodeURIComponent(matchId)}/predictions`,
    );
    return assertArrayField<PredictionDTO>(data, 'predictions', endpoint);
  },
  async submitPrediction(
    matchId: string,
    input: { innings: number; over: number; bucket: PredictionBucket },
  ): Promise<PredictionDTO> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/predictions`;
    const { data } = await apiClient.post<unknown>(
      `/matches/${encodeURIComponent(matchId)}/predictions`,
      input,
    );
    return assertObjectField<PredictionDTO>(data, 'prediction', endpoint);
  },
  async getLeaderboard(matchId: string): Promise<LeaderboardEntryDTO[]> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/leaderboard`;
    const { data } = await apiClient.get<unknown>(
      `/matches/${encodeURIComponent(matchId)}/leaderboard`,
    );
    return assertArrayField<LeaderboardEntryDTO>(data, 'leaderboard', endpoint);
  },
  async getChatMessages(matchId: string): Promise<ChatMessageDTO[]> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/chat`;
    const { data } = await apiClient.get<unknown>(
      `/matches/${encodeURIComponent(matchId)}/chat`,
    );
    return assertArrayField<ChatMessageDTO>(data, 'messages', endpoint);
  },
  async sendChatMessage(matchId: string, text: string): Promise<ChatMessageDTO> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/chat`;
    const { data } = await apiClient.post<unknown>(
      `/matches/${encodeURIComponent(matchId)}/chat`,
      { text },
    );
    return assertObjectField<ChatMessageDTO>(data, 'message', endpoint);
  },
  async askMatch(matchId: string, question: string): Promise<AskMatchResponseDTO> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/ask`;
    const { data } = await apiClient.post<unknown>(
      `/matches/${encodeURIComponent(matchId)}/ask`,
      { question },
    );
    const obj = assertObjectResponse(data, endpoint);
    if (typeof obj.answer !== 'string') {
      throw new Error(`Invalid response from ${endpoint}: missing "answer".`);
    }
    return obj as unknown as AskMatchResponseDTO;
  },
  async simulateBall(
    matchId: string,
  ): Promise<{ ball: BallEventDTO; match: MatchSummaryDTO }> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/simulate`;
    const { data } = await apiClient.post<unknown>(
      `/matches/${encodeURIComponent(matchId)}/simulate`,
    );
    const obj = assertObjectResponse(data, endpoint);
    const ball = assertObjectField<BallEventDTO>(obj, 'ball', endpoint);
    const match = assertMatchSummary(obj.match, endpoint);
    return { ball, match };
  },
  async resetMatch(matchId: string): Promise<MatchSummaryDTO> {
    const endpoint = `/api/matches/${encodeURIComponent(matchId)}/reset`;
    const { data } = await apiClient.post<unknown>(
      `/matches/${encodeURIComponent(matchId)}/reset`,
    );
    const obj = assertObjectResponse(data, endpoint);
    return assertMatchSummary(obj.match, endpoint);
  },
};
