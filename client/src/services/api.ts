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

const configuredApiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(
  /\/+$/,
  '',
);

export const API_BASE_URL = configuredApiUrl || '';

export function resolveWsUrl(matchId: string, since: number): string {
  const configuredWs = import.meta.env.VITE_WS_URL as string | undefined;
  let base: string;
  if (configuredWs && configuredWs.trim()) {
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

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function extractApiError(err: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string; message?: string } | undefined;
    if (data?.error) return data.error;
    if (data?.message) return data.message;
    if (err.message) return err.message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

export const authStorage = {
  getToken: () => localStorage.getItem(TOKEN_KEY),
  setToken: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clearToken: () => localStorage.removeItem(TOKEN_KEY),
};

export const api = {
  async health(): Promise<{ status: string }> {
    const { data } = await apiClient.get<{ status: string }>('/health');
    return data;
  },
  async signup(input: {
    email: string;
    password: string;
    name: string;
  }): Promise<AuthResponse> {
    const { data } = await apiClient.post<AuthResponse>('/auth/signup', input);
    return data;
  },
  async login(input: { email: string; password: string }): Promise<AuthResponse> {
    const { data } = await apiClient.post<AuthResponse>('/auth/login', input);
    return data;
  },
  async me(): Promise<{ user: AuthUser }> {
    const { data } = await apiClient.get<{ user: AuthUser }>('/auth/me');
    return data;
  },
  async listMatches(): Promise<MatchSummaryDTO[]> {
    const { data } = await apiClient.get<{ matches: MatchSummaryDTO[] }>('/matches');
    return data.matches;
  },
  async getMatch(matchId: string): Promise<MatchSummaryDTO> {
    const { data } = await apiClient.get<{ match: MatchSummaryDTO }>(
      `/matches/${encodeURIComponent(matchId)}`,
    );
    return data.match;
  },
  async getBallsSince(matchId: string, since = 0): Promise<BallEventDTO[]> {
    const { data } = await apiClient.get<{ balls: BallEventDTO[] }>(
      `/matches/${encodeURIComponent(matchId)}/balls`,
      { params: { since } },
    );
    return data.balls;
  },
  async getMyPredictions(matchId: string): Promise<PredictionDTO[]> {
    const { data } = await apiClient.get<{ predictions: PredictionDTO[] }>(
      `/matches/${encodeURIComponent(matchId)}/predictions`,
    );
    return data.predictions;
  },
  async submitPrediction(
    matchId: string,
    input: { innings: number; over: number; bucket: PredictionBucket },
  ): Promise<PredictionDTO> {
    const { data } = await apiClient.post<{ prediction: PredictionDTO }>(
      `/matches/${encodeURIComponent(matchId)}/predictions`,
      input,
    );
    return data.prediction;
  },
  async getLeaderboard(matchId: string): Promise<LeaderboardEntryDTO[]> {
    const { data } = await apiClient.get<{ leaderboard: LeaderboardEntryDTO[] }>(
      `/matches/${encodeURIComponent(matchId)}/leaderboard`,
    );
    return data.leaderboard;
  },
  async getChatMessages(matchId: string): Promise<ChatMessageDTO[]> {
    const { data } = await apiClient.get<{ messages: ChatMessageDTO[] }>(
      `/matches/${encodeURIComponent(matchId)}/chat`,
    );
    return data.messages;
  },
  async sendChatMessage(matchId: string, text: string): Promise<ChatMessageDTO> {
    const { data } = await apiClient.post<{ message: ChatMessageDTO }>(
      `/matches/${encodeURIComponent(matchId)}/chat`,
      { text },
    );
    return data.message;
  },
  async askMatch(matchId: string, question: string): Promise<AskMatchResponseDTO> {
    const { data } = await apiClient.post<AskMatchResponseDTO>(
      `/matches/${encodeURIComponent(matchId)}/ask`,
      { question },
    );
    return data;
  },
  async simulateBall(
    matchId: string,
  ): Promise<{ ball: BallEventDTO; match: MatchSummaryDTO }> {
    const { data } = await apiClient.post<{
      ball: BallEventDTO;
      match: MatchSummaryDTO;
    }>(`/matches/${encodeURIComponent(matchId)}/simulate`);
    return data;
  },
  async resetMatch(matchId: string): Promise<MatchSummaryDTO> {
    const { data } = await apiClient.post<{ match: MatchSummaryDTO }>(
      `/matches/${encodeURIComponent(matchId)}/reset`,
    );
    return data.match;
  },
};
