import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doesPredictionAnswerMatch, formatUserFriendlyError } from '../lib/roomUi';
import type { PlayerScore, Prediction, PredictionAnswer, PredictionKind } from '../lib/types';
import { createGamesStore } from '../services/gamesStore';
import type { Session } from './useRoomSession';

export function usePredictions(
  session: Session | null,
  roomId: string,
  userId: string,
  nickname: string,
  avatar: string,
  isHost: boolean
) {
  const store = useMemo(() => createGamesStore(), []);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, PredictionAnswer[]>>({});
  const [leaderboard, setLeaderboard] = useState<PlayerScore[]>([]);
  const [celebrating, setCelebrating] = useState(false);
  const [error, setError] = useState('');
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  const loadData = useCallback(async () => {
    try {
      const preds = await store.getPredictions(roomId);
      setPredictions(preds);

      const targetId = activeIdRef.current ?? preds[0]?.id ?? null;
      if (targetId) {
        const cur = preds.find((p) => p.id === targetId);
        const isRevealed = cur?.status === 'revealed' || cur?.status === 'resolved';
        const ansList = await store.getPredictionAnswers(targetId, userId, isRevealed);
        setAnswers((prev) => ({ ...prev, [targetId]: ansList }));
      }

      const scores = await store.getLeaderboard(roomId);
      setLeaderboard(scores);
      setError('');
    } catch (e) {
      setError(formatUserFriendlyError(e, 'Unable to load predictions right now.'));
    }
  }, [store, roomId, userId]);

  const loadAnswersFor = useCallback(
    async (predId: string, status: string) => {
      try {
        const isRevealed = status === 'revealed' || status === 'resolved';
        const ansList = await store.getPredictionAnswers(predId, userId, isRevealed);
        setAnswers((prev) => ({ ...prev, [predId]: ansList }));
      } catch (e) {
        console.warn('[predictions] Could not load answers', e);
      }
    },
    [store, userId]
  );

  // Initial load & realtime broadcast handling
  useEffect(() => {
    if (!session) return;
    void loadData();

    const off = session.transport.on('pred', (payload: any) => {
      if (!payload || typeof payload.op !== 'string') return;
      void loadData();

      if (payload.op === 'resolve') {
        const myWin = payload.winnerUserIds && Array.isArray(payload.winnerUserIds) && payload.winnerUserIds.includes(userId);
        if (myWin) {
          setCelebrating(true);
          setTimeout(() => setCelebrating(false), 5000);
        }
      }
    });

    return () => off();
  }, [session, loadData, userId]);

  const activePrediction = useMemo(
    () => predictions.find((p) => p.id === activeId) ?? predictions[0] ?? null,
    [predictions, activeId]
  );

  const activeAnswers = useMemo(
    () => (activePrediction ? answers[activePrediction.id] ?? [] : []),
    [answers, activePrediction]
  );

  const myAnswer = useMemo(
    () => activeAnswers.find((a) => a.userId === userId)?.answer ?? '',
    [activeAnswers, userId]
  );

  const createPrediction = useCallback(
    async (
      question: string,
      kind: PredictionKind,
      options: string[],
      deadlineAt?: number | null,
      episodeTimestamp?: number | null,
      isSpoiler = false,
      pointsReward = 10
    ): Promise<boolean> => {
      if (!session) return false;
      try {
        setError('');
        const opts = options.map((t, i) => ({ id: `opt-${i + 1}`, text: t.trim() }));
        const created = await store.createPrediction(
          roomId,
          question,
          kind,
          opts,
          deadlineAt,
          episodeTimestamp,
          isSpoiler,
          pointsReward
        );
        setActiveId(created.id);
        session.transport.send('pred', { op: 'create', predictionId: created.id });
        await loadData();
        return true;
      } catch (e) {
        setError(formatUserFriendlyError(e, 'Could not post prediction.'));
        return false;
      }
    },
    [session, store, roomId, loadData]
  );

  const submitAnswer = useCallback(
    async (predictionId: string, answer: string): Promise<boolean> => {
      if (!session || !answer.trim()) return false;
      try {
        setError('');
        const submitted = await store.submitAnswer(
          predictionId,
          roomId,
          userId,
          nickname,
          avatar,
          answer
        );
        setAnswers((prev) => {
          const list = prev[predictionId] ?? [];
          const idx = list.findIndex((a) => a.userId === userId);
          const updated = [...list];
          if (idx >= 0) updated[idx] = submitted;
          else updated.push(submitted);
          return { ...prev, [predictionId]: updated };
        });
        session.transport.send('pred', { op: 'submit', predictionId, userId });
        return true;
      } catch (e) {
        setError(formatUserFriendlyError(e, 'Could not submit your prediction.'));
        return false;
      }
    },
    [session, store, roomId, userId, nickname, avatar]
  );

  const lockPrediction = useCallback(
    async (predictionId: string): Promise<boolean> => {
      if (!session || !isHost) {
        setError('Only the room host can lock predictions.');
        return false;
      }
      try {
        setError('');
        const locked = await store.lockPrediction(predictionId);
        setPredictions((list) => list.map((p) => (p.id === predictionId ? locked : p)));
        session.transport.send('pred', { op: 'lock', predictionId });
        return true;
      } catch (e) {
        setError(formatUserFriendlyError(e, 'Could not lock prediction.'));
        return false;
      }
    },
    [session, store, isHost]
  );

  const revealPrediction = useCallback(
    async (predictionId: string): Promise<boolean> => {
      if (!session || !isHost) {
        setError('Only the room host can reveal predictions.');
        return false;
      }
      try {
        setError('');
        const revealed = await store.revealPrediction(predictionId);
        setPredictions((list) => list.map((p) => (p.id === predictionId ? revealed : p)));
        await loadAnswersFor(predictionId, 'revealed');
        session.transport.send('pred', { op: 'reveal', predictionId });
        return true;
      } catch (e) {
        setError(formatUserFriendlyError(e, 'Could not reveal answers.'));
        return false;
      }
    },
    [session, store, loadAnswersFor, isHost]
  );

  const resolvePrediction = useCallback(
    async (predictionId: string, winningOption: string): Promise<boolean> => {
      if (!session || !isHost) {
        setError('Only the room host can resolve predictions.');
        return false;
      }
      if (!winningOption.trim()) {
        setError('Enter or select a winning outcome.');
        return false;
      }
      try {
        setError('');
        const resolved = await store.resolvePrediction(predictionId, winningOption.trim());
        setPredictions((list) => list.map((p) => (p.id === predictionId ? resolved : p)));
        const freshAnswers = await store.getPredictionAnswers(predictionId, userId, true);
        setAnswers((prev) => ({ ...prev, [predictionId]: freshAnswers }));
        await loadData();

        const winnerIds = freshAnswers
          .filter((a) =>
            doesPredictionAnswerMatch(
              a.answer,
              winningOption,
              resolved.kind,
              resolved.options
            )
          )
          .map((a) => a.userId);

        session.transport.send('pred', { op: 'resolve', predictionId, winningOption: winningOption.trim(), winnerUserIds: winnerIds });
        if (winnerIds.includes(userId)) {
          setCelebrating(true);
          setTimeout(() => setCelebrating(false), 5000);
        }
        return true;
      } catch (e) {
        setError(formatUserFriendlyError(e, 'Could not resolve prediction.'));
        return false;
      }
    },
    [session, store, loadData, userId, isHost]
  );

  return {
    predictions,
    activePrediction,
    activeAnswers,
    myAnswer,
    leaderboard,
    celebrating,
    error,
    activeId,
    setActiveId: (id: string) => {
      setActiveId(id);
      const p = predictions.find((x) => x.id === id);
      if (p) void loadAnswersFor(id, p.status);
    },
    createPrediction,
    submitAnswer,
    lockPrediction,
    revealPrediction,
    resolvePrediction,
    refresh: loadData
  };
}
