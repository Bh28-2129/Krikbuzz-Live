import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BallEventDTO,
  ChatMessageDTO,
  LeaderboardEntryDTO,
  MatchSummaryDTO,
  WsServerMessage,
} from '@krikbuzz/shared';
import { api, extractApiError, isMatchSummary, isRecord, resolveWsUrl } from '../services/api';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface LiveMatchState {
  match: MatchSummaryDTO | null;
  balls: BallEventDTO[];
  chatMessages: ChatMessageDTO[];
  leaderboard: LeaderboardEntryDTO[];
  connectionState: ConnectionState;
  lastSeq: number;
  loading: boolean;
  error: string | null;
  replayedCount: number;
  refresh: () => Promise<void>;
  appendChatMessage: (msg: ChatMessageDTO) => void;
}

export function useMatchSocket(matchId: string): LiveMatchState {
  const [match, setMatch] = useState<MatchSummaryDTO | null>(null);
  const [balls, setBalls] = useState<BallEventDTO[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageDTO[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryDTO[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [lastSeq, setLastSeq] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [replayedCount, setReplayedCount] = useState(0);

  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const retryCountRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  const mergeBall = useCallback((ball: BallEventDTO) => {
    if (seenSeqsRef.current.has(ball.seq)) return;
    seenSeqsRef.current.add(ball.seq);
    if (ball.seq > lastSeqRef.current) {
      lastSeqRef.current = ball.seq;
      setLastSeq(ball.seq);
    }
    setBalls((prev) => {
      const next = [...prev, ball];
      next.sort((a, b) => a.seq - b.seq);
      return next;
    });
  }, []);

  const appendChatMessage = useCallback((msg: ChatMessageDTO) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-149), msg];
    });
  }, []);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [matchData, ballsData, chatData, lbData] = await Promise.all([
        api.getMatch(matchId),
        api.getBallsSince(matchId, 0),
        api.getChatMessages(matchId),
        api.getLeaderboard(matchId),
      ]);
      if (unmountedRef.current) return;

      seenSeqsRef.current = new Set(ballsData.map((b) => b.seq));
      const maxSeq =
        ballsData.length > 0 ? ballsData[ballsData.length - 1].seq : (matchData.lastSeq ?? 0);
      lastSeqRef.current = maxSeq;

      setMatch(matchData);
      setBalls(ballsData);
      setChatMessages(chatData);
      setLeaderboard(lbData);
      setLastSeq(maxSeq);
    } catch (err) {
      if (!unmountedRef.current) {
        setError(extractApiError(err, 'Failed to load match data.'));
      }
    } finally {
      if (!unmountedRef.current) {
        setLoading(false);
      }
    }
  }, [matchId]);

  useEffect(() => {
    unmountedRef.current = false;
    seenSeqsRef.current = new Set();
    lastSeqRef.current = 0;
    retryCountRef.current = 0;

    let pingInterval: number | null = null;

    const connectWs = () => {
      if (unmountedRef.current) return;

      const isReconnect = retryCountRef.current > 0;
      setConnectionState(isReconnect ? 'reconnecting' : 'connecting');

      const wsUrl = resolveWsUrl(matchId, lastSeqRef.current);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        retryCountRef.current = 0;
        setConnectionState('connected');

        pingInterval = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        try {
          const parsed: unknown = JSON.parse(event.data as string);
          if (!isRecord(parsed) || typeof parsed.type !== 'string') return;
          const msg = parsed as unknown as WsServerMessage;
          if (msg.type === 'ball') {
            if (isRecord(msg.ball) && typeof msg.ball.seq === 'number') {
              mergeBall(msg.ball);
            }
            if (isMatchSummary(msg.match)) {
              setMatch(msg.match);
            } else {
              // Refresh summary if replay delivered balls without embedded summary
              api
                .getMatch(matchId)
                .then((m) => {
                  if (!unmountedRef.current && isMatchSummary(m)) setMatch(m);
                })
                .catch(() => {});
            }
          } else if (msg.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === msg.seq
                  ? {
                      ...b,
                      commentary: msg.commentary,
                      commentarySource: msg.commentarySource,
                    }
                  : b,
              ),
            );
          } else if (msg.type === 'chat') {
            if (isRecord(msg.message) && typeof msg.message.id === 'string') {
              appendChatMessage(msg.message);
            }
          } else if (msg.type === 'leaderboard') {
            if (Array.isArray(msg.entries)) {
              setLeaderboard(msg.entries);
            }
          } else if (msg.type === 'match_status') {
            if (isMatchSummary(msg.match)) {
              setMatch(msg.match);
              if (msg.match.lastSeq === 0) {
                // Match was reset — reload clean ball feed
                seenSeqsRef.current = new Set();
                lastSeqRef.current = 0;
                setLastSeq(0);
                setBalls([]);
              }
            }
          } else if (msg.type === 'replay_complete') {
            if (typeof msg.replayedCount === 'number') {
              setReplayedCount(msg.replayedCount);
            }
            if (typeof msg.lastSeq === 'number' && msg.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = msg.lastSeq;
              setLastSeq(msg.lastSeq);
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (pingInterval) {
          window.clearInterval(pingInterval);
          pingInterval = null;
        }
        if (unmountedRef.current) return;
        retryCountRef.current += 1;
        setConnectionState(retryCountRef.current > 5 ? 'offline' : 'reconnecting');
        const delay = Math.min(10000, 1000 * Math.pow(1.6, retryCountRef.current - 1));
        reconnectTimerRef.current = window.setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    void loadSnapshot().then(() => {
      if (!unmountedRef.current) {
        connectWs();
      }
    });

    return () => {
      unmountedRef.current = true;
      if (pingInterval) window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [matchId, loadSnapshot, mergeBall, appendChatMessage]);

  return {
    match,
    balls,
    chatMessages,
    leaderboard,
    connectionState,
    lastSeq,
    loading,
    error,
    replayedCount,
    refresh: loadSnapshot,
    appendChatMessage,
  };
}
