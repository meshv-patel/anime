import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatUserFriendlyError } from '../lib/roomUi';
import type { Moment, WatchItem, EmaPlaque, EmaTheme, EmaCategory, EmaDiagnostics } from '../lib/types';
import { createStore } from '../services/roomStore';
import type { Session } from './useRoomSession';

export function useRoomStore(roomId: string, session: Session | null) {
  const store = useMemo(() => createStore(roomId), [roomId]);
  const [watch, setWatch] = useState<WatchItem[]>([]);
  const [moments, setMoments] = useState<Moment[]>([]);
  const [emaList, setEmaList] = useState<EmaPlaque[]>([]);
  const [emaDiagnostics, setEmaDiagnostics] = useState<EmaDiagnostics | null>(null);
  const [watchError, setWatchError] = useState('');
  const [momentsError, setMomentsError] = useState('');
  const [emaError, setEmaError] = useState('');

  const load = useCallback(async () => {
    const [wRes, mRes, eRes] = await Promise.allSettled([
      store.watchlist(),
      store.moments(),
      store.emaList()
    ]);

    if (wRes.status === 'fulfilled') {
      setWatch(wRes.value);
      setWatchError('');
    } else {
      setWatchError(formatUserFriendlyError(wRes.reason, 'Could not load watchlist right now.'));
    }

    if (mRes.status === 'fulfilled') {
      setMoments(mRes.value);
      setMomentsError('');
    } else {
      setMomentsError(formatUserFriendlyError(mRes.reason, 'Could not load saved moments right now.'));
    }

    if (eRes.status === 'fulfilled') {
      setEmaList(eRes.value);
      setEmaError('');
    } else {
      setEmaError(formatUserFriendlyError(eRes.reason, 'Could not load wish plaques right now.'));
    }

    setEmaDiagnostics(store.getEmaDiagnostics?.() ?? null);
  }, [store]);

  useEffect(() => {
    if (!session) return;
    void load();
    const offs = [
      session.transport.on('wl', () => void load()),
      session.transport.on('mom', () => void load()),
      session.transport.on('ema', () => void load())
    ];
    return () => offs.forEach((o) => o());
  }, [session, load]);

  const clearError = useCallback(() => {
    setWatchError('');
    setMomentsError('');
    setEmaError('');
  }, []);

  const run = (ping: 'wl' | 'mom' | 'ema', fn: () => Promise<void>) => async () => {
    const setFeatureErr = ping === 'wl' ? setWatchError : ping === 'mom' ? setMomentsError : setEmaError;
    const fallback =
      ping === 'wl'
        ? 'Could not update watchlist right now.'
        : ping === 'mom'
        ? 'Could not update saved moments right now.'
        : 'Could not update wish board right now.';
    setFeatureErr('');
    try {
      await fn();
      await load();
      session?.transport.send(ping, {});
    } catch (e) {
      setFeatureErr(formatUserFriendlyError(e, fallback));
      throw e;
    }
  };

  const error = watchError || momentsError || emaError;

  return {
    watch,
    moments,
    emaList,
    emaDiagnostics,
    error,
    watchError,
    momentsError,
    emaError,
    addWatch: (t: string) => run('wl', () => store.addWatch(t.trim().slice(0, 120)))(),
    updateWatch: (id: string, p: Partial<Pick<WatchItem, 'status' | 'progress'>>) => run('wl', () => store.updateWatch(id, p))(),
    removeWatch: (id: string) => run('wl', () => store.removeWatch(id))(),
    addMoment: async (m: Omit<Moment, 'id' | 'createdAt'>): Promise<boolean> => {
      await run('mom', () => store.addMoment(m))();
      return true;
    },
    removeMoment: (id: string) => run('mom', () => store.removeMoment(id))(),
    addEma: (ema: { message: string; authorNickname: string; theme: EmaTheme; category: EmaCategory; authorId?: string }) =>
      run('ema', () => store.addEma({ ...ema, authorId: ema.authorId ?? session?.userId }))(),
    removeEma: (id: string) => run('ema', () => store.removeEma(id))(),
    reload: load,
    clearError
  };
}
