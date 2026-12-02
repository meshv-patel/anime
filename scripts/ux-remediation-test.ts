import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { EmaPanel, executeEmaManualRefresh } from '../src/components/EmaPanel';
import { BingoGameView } from '../src/components/BingoPanel';
import { attachRemoteAudioStream, RemoteAudioReceivers, type AudioElementLike } from '../src/components/MediaDock';
import { ActivePredictionView } from '../src/components/PredictionPanel';
import { Stage } from '../src/components/Stage';
import { performHostTransfer } from '../src/hooks/useRoomSession';
import {
  doesPredictionAnswerMatch,
  formatUserFriendlyError,
  getNextTabForKey,
  isRealWinnerNickname,
  resolveBingoWinnerNickname,
  resolveEffectiveControlMode,
  resolveNextViewMode,
  resolveScreenShareControl,
  ROOM_TAB_ORDER,
  selectCurrentBingoGame,
} from '../src/lib/roomUi';
import { hostKeyStore } from '../src/lib/security';
import RoomPage from '../src/pages/RoomPage';
import type { BingoBoard, BingoGame, Peer, PlayerScore, Prediction, PredictionAnswer, RoomInfo } from '../src/lib/types';
import { clearHostKeyPair, getHostKeyPair, resolveExpectedHostPublicKey, setHostKeyPair } from '../src/realtime/roomApi';
import { LiveGamesStore } from '../src/services/gamesStore';

// Lightweight sessionStorage mock for headless clearHostKeyPair tests
const sessionMem: Record<string, string> = {};
(globalThis as any).sessionStorage = {
  getItem: (k: string) => sessionMem[k] ?? null,
  setItem: (k: string, v: string) => { sessionMem[k] = v; },
  removeItem: (k: string) => { delete sessionMem[k]; },
  clear: () => { for (const k of Object.keys(sessionMem)) delete sessionMem[k]; }
};

let failed = 0;

function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error('       ', (err as Error).message);
  }
}

async function checkAsync(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error('       ', (err as Error).message);
  }
}

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

async function run() {
  console.log('\n=== UX Remediation Phase 1 + 1.1 Corrective Verification ===\n');

  console.log('1. Pure UI Helpers, Error Sanitization & Tab Navigation');

  check('getNextTabForKey navigates horizontally with wrapping and Home/End', () => {
    assert.equal(getNextTabForKey('chat', 'ArrowRight'), 'list');
    assert.equal(getNextTabForKey('room', 'ArrowRight'), 'chat');
    assert.equal(getNextTabForKey('chat', 'ArrowLeft'), 'room');
    assert.equal(getNextTabForKey('moments', 'Home'), ROOM_TAB_ORDER[0]);
    assert.equal(getNextTabForKey('moments', 'End'), ROOM_TAB_ORDER[ROOM_TAB_ORDER.length - 1]);
    assert.equal(getNextTabForKey('chat', 'Escape'), null);
  });

  check('resolveNextViewMode resets viewMode to video when active screen share stops', () => {
    assert.equal(resolveNextViewMode('video', false, true), 'screen');
    assert.equal(resolveNextViewMode('video', true, true), 'video');
    assert.equal(resolveNextViewMode('screen', true, false), 'video');
    assert.equal(resolveNextViewMode('screen', false, false), 'video');
    assert.equal(resolveNextViewMode('video', true, false), 'video');
  });

  check('resolveEffectiveControlMode prevents LIVE Screen control bar lockup when unavailable', () => {
    assert.equal(resolveEffectiveControlMode('screen', false), 'video');
    assert.equal(resolveEffectiveControlMode('screen', true), 'screen');
    assert.equal(resolveEffectiveControlMode('video', true), 'video');
  });

  check('resolveScreenShareControl allows non-host owner to stop lingering local screen share', () => {
    assert.deepEqual(resolveScreenShareControl(true, false), { visible: true, action: 'start' });
    assert.deepEqual(resolveScreenShareControl(true, true), { visible: true, action: 'stop' });
    assert.deepEqual(resolveScreenShareControl(false, true), { visible: true, action: 'stop' });
    assert.deepEqual(resolveScreenShareControl(false, false), { visible: false, action: null });
  });

  check('formatUserFriendlyError sanitizes Postgres, PostgREST, SQL, duplicate-key, and internal paths', () => {
    assert.equal(
      formatUserFriendlyError(new Error('new row violates row-level security policy for table "ema_cards"')),
      'You do not have permission to perform that action in this room.'
    );
    assert.equal(
      formatUserFriendlyError(new Error('duplicate key value violates unique constraint "uq_prediction_payout"')),
      'That entry already exists or was already submitted.'
    );
    assert.equal(
      formatUserFriendlyError(new Error('PGRST116: JSON object requested, multiple (or no) rows returned'), 'Fallback error'),
      'Fallback error'
    );
    assert.equal(
      formatUserFriendlyError(new Error('new row for relation "predictions" violates check constraint "predictions_question_check"'), 'Fallback error'),
      'Fallback error'
    );
    assert.equal(
      formatUserFriendlyError(new Error('Failed to load wishes from database: column "foo" of relation "ema_cards" does not exist'), 'Fallback error'),
      'Fallback error'
    );
    assert.equal(
      formatUserFriendlyError(new Error('TypeError: Cannot read properties of null at src/hooks/usePredictions.ts:42'), 'Fallback error'),
      'Fallback error'
    );
    assert.equal(
      formatUserFriendlyError(new Error('Anonymous sign-in failed (Signups not allowed). Enable "Anonymous sign-ins" in Supabase → Authentication → Providers.')),
      'Anonymous sign-in failed (Signups not allowed). Enable "Anonymous sign-ins" in Supabase → Authentication → Providers.'
    );
    assert.equal(
      formatUserFriendlyError(new Error('Screen sharing was cancelled or permission was denied.')),
      'Screen sharing was cancelled or permission was denied.'
    );
    assert.equal(
      formatUserFriendlyError(new Error('JWT expired')),
      'Your session expired. Refresh or rejoin the room to continue.'
    );
    assert.equal(
      formatUserFriendlyError(new Error('Auth session expired while refreshing credentials')),
      'Your session expired. Refresh or rejoin the room to continue.'
    );
    assert.equal(
      formatUserFriendlyError(new Error('This room has expired')),
      'This room has expired or could not be found.'
    );
    assert.equal(
      formatUserFriendlyError(new Error('Invite preview expired before opening')),
      'Invite preview expired before opening'
    );
  });

  console.log('\n2. P1 Host Transfer Key Preservation & Screen-Share Timing');

  const mkRoom = (hostId: string, hostEpoch = 2): RoomInfo => ({
    id: 'roomhosttest12345678',
    hostId,
    maxParticipants: 6,
    expiresAt: Date.now() + 60_000,
    hostEpoch
  });

  await checkAsync('Successful host transfer updates room, clears old key with expected pubkey, and notifies room', async () => {
    const rid = 'room-transfer-ok';
    setHostKeyPair(rid, { privateKeyJwk: { k: 'priv' }, publicKeyJwk: { k: 'old' }, publicKeyStr: 'old-pub-1' });
    await hostKeyStore.saveKey(rid, {} as CryptoKey, {} as CryptoKey, 'old-pub-1');

    const callOrder: string[] = [];
    let updatedRoom: RoomInfo | null = null;
    await performHostTransfer({
      roomId: rid,
      currentUserId: 'user-a',
      targetUserId: 'user-b',
      getExpectedPublicKey: async (id) => (await hostKeyStore.getKey(id))?.publicKeyStr ?? null,
      clearHostKeyPair: async (id, pub) => {
        callOrder.push(`clear:${pub}`);
        await clearHostKeyPair(id, pub);
      },
      transferHostRpc: async (id, target) => {
        callOrder.push(`rpc:${id}->${target}`);
        return mkRoom(target);
      },
      isLocalScreenSharing: () => false,
      stopLocalScreen: () => callOrder.push('stopScreen'),
      onRoomUpdated: (r) => {
        callOrder.push('roomUpdated');
        updatedRoom = r;
      },
      notifyRoomHostChanged: () => callOrder.push('notify')
    });

    assert.equal(updatedRoom?.hostId, 'user-b');
    assert.deepEqual(callOrder, ['rpc:room-transfer-ok->user-b', 'roomUpdated', 'clear:old-pub-1', 'notify']);
    assert.equal(await hostKeyStore.getKey(rid), null);
    assert.equal(getHostKeyPair(rid), null);
  });

  await checkAsync('Failed host transfer preserves existing signing key, role, and active screen share', async () => {
    const rid = 'room-transfer-fail';
    setHostKeyPair(rid, { privateKeyJwk: { k: 'priv' }, publicKeyJwk: { k: 'keep' }, publicKeyStr: 'keep-pub-1' });
    await hostKeyStore.saveKey(rid, {} as CryptoKey, {} as CryptoKey, 'keep-pub-1');

    let stopped = false;
    let cleared = false;
    let notified = false;
    await assert.rejects(
      performHostTransfer({
        roomId: rid,
        currentUserId: 'user-a',
        targetUserId: 'user-b',
        getExpectedPublicKey: async (id) => (await hostKeyStore.getKey(id))?.publicKeyStr ?? null,
        clearHostKeyPair: async () => { cleared = true; },
        transferHostRpc: async () => { throw new Error('Network timeout'); },
        isLocalScreenSharing: () => true,
        stopLocalScreen: () => { stopped = true; },
        onRoomUpdated: () => {},
        notifyRoomHostChanged: () => { notified = true; }
      }),
      /Network timeout/
    );

    assert.equal(cleared, false);
    assert.equal(stopped, false);
    assert.equal(notified, false);
    assert.equal((await hostKeyStore.getKey(rid))?.publicKeyStr, 'keep-pub-1');
    assert.equal(getHostKeyPair(rid)?.publicKeyStr, 'keep-pub-1');
    await clearHostKeyPair(rid, 'keep-pub-1');
  });

  await checkAsync('Transfer while screen sharing stops screen strictly after transfer resolves', async () => {
    const rid = 'room-transfer-screen';
    const order: string[] = [];
    await performHostTransfer({
      roomId: rid,
      currentUserId: 'user-a',
      targetUserId: 'user-b',
      getExpectedPublicKey: async () => 'screen-host-pub',
      clearHostKeyPair: async () => { order.push('clear'); },
      transferHostRpc: async () => {
        order.push('rpc');
        return mkRoom('user-b');
      },
      isLocalScreenSharing: () => true,
      stopLocalScreen: () => order.push('stopScreen'),
      onRoomUpdated: () => order.push('roomUpdated'),
      notifyRoomHostChanged: () => order.push('notify')
    });
    assert.deepEqual(order, ['rpc', 'roomUpdated', 'clear', 'stopScreen', 'notify']);
  });

  await checkAsync('Screen share stopping mid-request is NOT stopped twice when post-await state is false', async () => {
    const rid = 'room-transfer-midstop';
    let sharing = true;
    let stopCalls = 0;
    await performHostTransfer({
      roomId: rid,
      currentUserId: 'user-a',
      targetUserId: 'user-b',
      getExpectedPublicKey: async () => 'midstop-pub',
      clearHostKeyPair: async () => {},
      transferHostRpc: async () => {
        sharing = false; // User clicked browser "Stop sharing" during RPC
        return mkRoom('user-b');
      },
      isLocalScreenSharing: () => sharing,
      stopLocalScreen: () => { stopCalls++; },
      onRoomUpdated: () => {},
      notifyRoomHostChanged: () => {}
    });
    assert.equal(stopCalls, 0);
  });

  await checkAsync('clearHostKeyPair never deletes a newly registered host key when expectedPublicKeyStr mismatches', async () => {
    const rid = 'room-key-isolation';
    setHostKeyPair(rid, { privateKeyJwk: { k: 'p2' }, publicKeyJwk: { k: 'new' }, publicKeyStr: 'new-host-pub' });
    await hostKeyStore.saveKey(rid, {} as CryptoKey, {} as CryptoKey, 'new-host-pub');
    await clearHostKeyPair(rid, 'old-host-pub');
    assert.equal((await hostKeyStore.getKey(rid))?.publicKeyStr, 'new-host-pub');
    assert.equal(getHostKeyPair(rid)?.publicKeyStr, 'new-host-pub');
    await clearHostKeyPair(rid, 'new-host-pub');
  });

  await checkAsync('Post-RPC cleanup/notify exceptions do not fail confirmed server host transfer and record diagnostics', async () => {
    const rid = 'room-transfer-cleanup-warn';
    let diagWarnings: string[] = [];
    let updatedRoom: RoomInfo | null = null;
    let stopScreenCalls = 0;

    const result = await performHostTransfer({
      roomId: rid,
      currentUserId: 'user-a',
      targetUserId: 'user-b',
      getExpectedPublicKey: async () => 'expected-pub-1',
      clearHostKeyPair: async () => { throw new Error('Key deletion failed'); },
      transferHostRpc: async () => mkRoom('user-b', 3),
      isLocalScreenSharing: () => true,
      stopLocalScreen: () => {
        stopScreenCalls++;
        throw new Error('Track stop threw');
      },
      onRoomUpdated: (r) => { updatedRoom = r; },
      notifyRoomHostChanged: () => { throw new Error('Broadcast notify failed'); },
      onCleanupDiagnostic: (warnings) => { diagWarnings = warnings; }
    });

    assert.equal(result.room.hostId, 'user-b');
    assert.equal(updatedRoom?.hostId, 'user-b');
    assert.equal(stopScreenCalls, 1);
    assert.equal(result.cleanupErrors.length, 3);
    assert.equal(diagWarnings.length, 3);
    assert.ok(diagWarnings[0].includes('Local host key cleanup failed'));
    assert.ok(diagWarnings[1].includes('Could not stop previous local screen capture'));
    assert.ok(diagWarnings[2].includes('Could not broadcast host change notification'));

    // Also verify key inspection error does not invoke unconditional clearHostKeyPair or fail transfer
    let clearCalled = false;
    const inspectFailRes = await performHostTransfer({
      roomId: rid,
      currentUserId: 'user-a',
      targetUserId: 'user-b',
      getExpectedPublicKey: async () => { throw new Error('IDB temporarily unavailable'); },
      clearHostKeyPair: async () => { clearCalled = true; },
      transferHostRpc: async () => mkRoom('user-b', 4),
      isLocalScreenSharing: () => false,
      stopLocalScreen: () => {},
      onRoomUpdated: () => {},
      notifyRoomHostChanged: () => {}
    });
    assert.equal(inspectFailRes.room.hostId, 'user-b');
    assert.equal(clearCalled, false);
    assert.equal(inspectFailRes.cleanupErrors.length, 2);
  });

  await checkAsync('Missing expected public key skips deletion and legacy sessionStorage key resolves cleanly', async () => {
    const rid = 'room-missing-expected-key';
    await hostKeyStore.saveKey(rid, {} as CryptoKey, {} as CryptoKey, 'should-not-wipe');
    assert.equal(await hostKeyStore.clearKey(rid, undefined), false);
    assert.equal((await hostKeyStore.getKey(rid))?.publicKeyStr, 'should-not-wipe');
    assert.equal(await hostKeyStore.clearKey(rid, 'should-not-wipe'), true);

    assert.equal(await resolveExpectedHostPublicKey('room-completely-empty'), null);
    assert.equal(await clearHostKeyPair('room-completely-empty'), false);

    const legacyRid = 'room-legacy-session-key';
    setHostKeyPair(legacyRid, { privateKeyJwk: { k: 'p' }, publicKeyJwk: { k: 'pub' }, publicKeyStr: 'legacy-pub-1' });
    const legacyResolved = await resolveExpectedHostPublicKey(legacyRid);
    assert.equal(legacyResolved, 'legacy-pub-1');
    assert.equal(await clearHostKeyPair(legacyRid), false);
    assert.equal(getHostKeyPair(legacyRid)?.publicKeyStr, 'legacy-pub-1');
    assert.equal(await clearHostKeyPair(legacyRid, legacyResolved!), true);
    assert.equal(getHostKeyPair(legacyRid), null);
  });

  await checkAsync('HostKeyStore.clearKey settles cleanly on IndexedDB abort and preserves expected-key safety', async () => {
    const prevIdb = (globalThis as any).indexedDB;
    const idbRecords = new Map<string, any>();

    type Scenario = 'complete' | 'abort-before-get' | 'abort-after-delete';
    let scenario: Scenario = 'complete';
    let txAbortError: Error | null = null;
    let deleteCallCount = 0;

    (globalThis as any).indexedDB = {
      open: () => {
        const req: any = {
          result: {
            objectStoreNames: { contains: () => true },
            transaction: () => {
              const tx: any = {
                error: txAbortError,
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore: () => ({
                  get: (key: string) => {
                    const getReq: any = { result: undefined, error: null, onsuccess: null, onerror: null };
                    queueMicrotask(() => {
                      if (scenario === 'abort-before-get') {
                        tx.error = txAbortError;
                        tx.onabort?.();
                        // Duplicate event firing must remain safe and settle only once
                        tx.onerror?.();
                        getReq.onerror?.();
                        return;
                      }
                      getReq.result = idbRecords.get(key);
                      getReq.onsuccess?.();
                      queueMicrotask(() => {
                        if (scenario === 'abort-after-delete') {
                          tx.error = txAbortError;
                          tx.onabort?.();
                          tx.oncomplete?.();
                        } else {
                          tx.oncomplete?.();
                        }
                      });
                    });
                    return getReq;
                  },
                  delete: (key: string) => {
                    deleteCallCount++;
                    const delReq: any = { error: null, onerror: null };
                    if (scenario === 'complete') {
                      idbRecords.delete(key);
                    }
                    return delReq;
                  }
                })
              };
              return tx;
            }
          },
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null
        };
        queueMicrotask(() => req.onsuccess?.());
        return req;
      }
    };

    try {
      const rid = 'room-idb-abort-test';

      // 1. Mismatch in IDB must NOT call delete and returns false
      scenario = 'complete';
      idbRecords.set(rid, { roomId: rid, publicKeyStr: 'newer-idb-pub' });
      assert.equal(await hostKeyStore.clearKey(rid, 'older-idb-pub'), false);
      assert.equal(deleteCallCount, 0);
      assert.equal(idbRecords.get(rid)?.publicKeyStr, 'newer-idb-pub');

      // 2. Abort BEFORE request completes settles once via rejection without hanging
      scenario = 'abort-before-get';
      txAbortError = null;
      await assert.rejects(() => hostKeyStore.clearKey(rid, 'newer-idb-pub'), /IndexedDB transaction aborted/);
      assert.equal(deleteCallCount, 0);

      // 3. Abort AFTER delete (before commit) rejects with tx.error and does not report deleted=true
      scenario = 'abort-after-delete';
      txAbortError = new Error('AbortError: quota/lifecycle abort');
      await assert.rejects(() => hostKeyStore.clearKey(rid, 'newer-idb-pub'), /quota\/lifecycle abort/);
      assert.equal(deleteCallCount, 1);

      // 4. Confirmed host transfer isolates IDB abort cleanup failure cleanly
      const xfer = await performHostTransfer({
        roomId: rid,
        currentUserId: 'user-a',
        targetUserId: 'user-b',
        getExpectedPublicKey: async () => 'newer-idb-pub',
        clearHostKeyPair: (id, pub) => hostKeyStore.clearKey(id, pub),
        transferHostRpc: async () => mkRoom('user-b', 5),
        isLocalScreenSharing: () => false,
        stopLocalScreen: () => {},
        onRoomUpdated: () => {},
        notifyRoomHostChanged: () => {}
      });
      assert.equal(xfer.room.hostId, 'user-b');
      assert.equal(xfer.cleanupErrors.length, 1);
      assert.ok(xfer.cleanupErrors[0].includes('quota/lifecycle abort'));

      // 5. Normal IDB commit matching expected pubkey deletes cleanly and returns true
      scenario = 'complete';
      txAbortError = null;
      assert.equal(await hostKeyStore.clearKey(rid, 'newer-idb-pub'), true);
      assert.equal(idbRecords.has(rid), false);
    } finally {
      (globalThis as any).indexedDB = prevIdb;
    }
  });

  console.log('\n3. P1 Bingo Lifecycle, Ordering, Winner Nickname & Rendering');

  const mkBingo = (overrides: Partial<BingoGame>): BingoGame => ({
    id: 'g-1',
    roomId: 'r-1',
    mode: 'competitive',
    status: 'active',
    category: 'all',
    seed: 's',
    createdAt: 100,
    ...overrides
  });

  const dummyBoard: BingoBoard = {
    id: 'b-1',
    gameId: 'g-1',
    roomId: 'r-1',
    userId: 'u-1',
    tropes: Array.from({ length: 25 }, (_, i) => ({
      id: `t-${i}`,
      text: i === 12 ? 'Free Space' : `Trope ${i + 1}`,
      category: 'all',
      isFree: i === 12
    })),
    marks: [12, 0, 1, 2, 3, 4]
  };

  check('selectCurrentBingoGame prevents stale completed game resurrection after newer game is reset', () => {
    const olderCompleted = mkBingo({ id: 'g-old', status: 'completed', createdAt: 100 });
    const newerReset = mkBingo({ id: 'g-new', status: 'reset', createdAt: 200 });
    assert.equal(selectCurrentBingoGame([olderCompleted, newerReset]), null);
  });

  check('selectCurrentBingoGame returns newer active game over older completed game', () => {
    const olderCompleted = mkBingo({ id: 'g-old', status: 'completed', createdAt: 100 });
    const newerActive = mkBingo({ id: 'g-new', status: 'active', createdAt: 200 });
    assert.equal(selectCurrentBingoGame([olderCompleted, newerActive])?.id, 'g-new');
  });

  check('resolveBingoWinnerNickname resolves across persisted, self, presence peers, leaderboard, and fallback', () => {
    const peers: Peer[] = [{ clientId: 'c1', userId: 'u-peer', nickname: 'Hinata', avatar: '🏐', joinedAt: 1 }];
    const leaderboard: PlayerScore[] = [
      { userId: 'u-departed', nickname: 'Kageyama', score: 25, predictionsWon: 0, bingosWon: 1 }
    ];

    assert.equal(
      resolveBingoWinnerNickname({ winnerId: 'u-peer', currentUserId: 'u-me', currentUserNickname: 'Kenma', peers, leaderboard }),
      'Hinata'
    );
    assert.equal(
      resolveBingoWinnerNickname({ winnerId: 'u-departed', currentUserId: 'u-me', currentUserNickname: 'Kenma', peers: [], leaderboard }),
      'Kageyama'
    );
    assert.equal(
      resolveBingoWinnerNickname({ winnerId: 'u-ghost', currentUserId: 'u-me', currentUserNickname: 'Kenma', peers: [], leaderboard: [] }),
      'A participant'
    );
    assert.equal(
      resolveBingoWinnerNickname({ winnerId: 'u-departed', winnerNickname: 'PersistedName', currentUserId: 'u-me', currentUserNickname: 'Kenma', peers: [], leaderboard: [] }),
      'PersistedName'
    );
    // Synthetic placeholders ('Player', 'A participant') must never mask real names
    assert.equal(isRealWinnerNickname('Player'), false);
    assert.equal(isRealWinnerNickname('A participant'), false);
    assert.equal(isRealWinnerNickname('Kageyama'), true);
    assert.equal(
      resolveBingoWinnerNickname({
        winnerId: 'u-departed',
        winnerNickname: 'Player',
        currentUserId: 'u-me',
        currentUserNickname: 'Kenma',
        peers,
        leaderboard
      }),
      'Kageyama'
    );
    assert.equal(
      resolveBingoWinnerNickname({
        winnerId: 'u-peer',
        winnerNickname: 'A participant',
        currentUserId: 'u-me',
        currentUserNickname: 'Kenma',
        peers,
        leaderboard: [{ userId: 'u-peer', nickname: 'Player', score: 25, predictionsWon: 0, bingosWon: 1 }]
      }),
      'Hinata'
    );
  });

  check('selectCurrentBingoGame preserves microsecond ISO ordering and DB order on exact ties', () => {
    const olderIso = '2026-12-01T12:00:00.123456Z';
    const newerIso = '2026-12-01T12:00:00.123999Z';
    assert.equal(Date.parse(olderIso), Date.parse(newerIso));

    const olderCompleted = { ...mkBingo({ id: 'g-old', status: 'completed', createdAt: Date.parse(olderIso) }), createdAtRaw: olderIso };
    const newerReset = { ...mkBingo({ id: 'g-new', status: 'reset', createdAt: Date.parse(newerIso) }), createdAtRaw: newerIso };

    assert.equal(selectCurrentBingoGame([olderCompleted, newerReset]), null);
    assert.equal(selectCurrentBingoGame([newerReset, olderCompleted]), null);

    // Identical timestamp tie falls back strictly to Postgres row order (index 0)
    assert.equal(selectCurrentBingoGame([mkBingo({ id: 'g-reset-first', status: 'reset', createdAt: 500 }), mkBingo({ id: 'g-old-active', status: 'active', createdAt: 500 })]), null);
    assert.equal(selectCurrentBingoGame([mkBingo({ id: 'g-active-first', status: 'active', createdAt: 500 }), mkBingo({ id: 'g-old-completed', status: 'completed', createdAt: 500 })])?.id, 'g-active-first');
  });

  await checkAsync('LiveGamesStore.getBingoGame surfaces DB query errors and sanitizes synthetic winner nicknames', async () => {
    const mkClient = (resp: { data: unknown; error: { message: string } | null }) =>
      ({
        from: () => ({
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => resp
              })
            })
          })
        })
      }) as any;

    const failingStore = new LiveGamesStore(() => mkClient({ data: null, error: { message: 'database query timed out' } }));
    await assert.rejects(() => failingStore.getBingoGame('room-err'), /database query timed out/);

    const emptyStore = new LiveGamesStore(() => mkClient({ data: [], error: null }));
    assert.equal(await emptyStore.getBingoGame('room-empty'), null);

    const syntheticWinnerStore = new LiveGamesStore(() =>
      mkClient({
        data: [
          {
            id: 'g-completed',
            room_id: 'room-ok',
            mode: 'competitive',
            status: 'completed',
            category: 'all',
            seed: 's1',
            winner_id: 'u-departed',
            winner_nickname: 'Player',
            created_at: '2026-12-01T12:00:00.123456Z'
          }
        ],
        error: null
      })
    );
    const loaded = await syntheticWinnerStore.getBingoGame('room-ok');
    assert.equal(loaded?.status, 'completed');
    assert.equal(loaded?.winnerNickname, undefined);
  });

  check('useBingo only calls joinBingoBoard when competitive game is strictly active', () => {
    const useBingoSrc = read('src/hooks/useBingo.ts');
    assert.ok(useBingoSrc.includes("activeGame.mode === 'competitive' && activeGame.status === 'active'"));
  });

  check('BingoGameView renders completed state without board for guest late-joiner and host Play Again', () => {
    const completedGame = mkBingo({ status: 'completed', winnerId: 'u-departed' });
    const guestHtml = renderToStaticMarkup(
      React.createElement(BingoGameView, {
        game: completedGame,
        board: null,
        marks: [12],
        linesCount: 0,
        hasBingo: false,
        celebrating: false,
        winnerDisplay: 'Kageyama',
        isHost: false,
        busy: false,
        onToggleSquare: () => {},
        onReset: () => {}
      })
    );
    assert.ok(guestHtml.includes('Winner: Kageyama'));
    assert.ok(guestHtml.includes('This Bingo round has already ended.'));
    assert.ok(!guestHtml.includes('Play Again'));

    const hostHtml = renderToStaticMarkup(
      React.createElement(BingoGameView, {
        game: completedGame,
        board: null,
        marks: [12],
        linesCount: 0,
        hasBingo: false,
        celebrating: false,
        winnerDisplay: 'Kageyama',
        isHost: true,
        busy: false,
        onToggleSquare: () => {},
        onReset: () => {}
      })
    );
    assert.ok(hostHtml.includes('Play Again'));
    assert.ok(hostHtml.includes('Winner: Kageyama'));

    const withBoardHtml = renderToStaticMarkup(
      React.createElement(BingoGameView, {
        game: completedGame,
        board: dummyBoard,
        marks: dummyBoard.marks,
        linesCount: 1,
        hasBingo: true,
        celebrating: false,
        winnerDisplay: 'Kageyama',
        isHost: true,
        busy: false,
        onToggleSquare: () => {},
        onReset: () => {}
      })
    );
    assert.ok(withBoardHtml.includes('Trope 1'));
    assert.ok(withBoardHtml.includes('Play Again'));

    const activeNoBoardHtml = renderToStaticMarkup(
      React.createElement(BingoGameView, {
        game: mkBingo({ status: 'active' }),
        board: null,
        marks: [12],
        linesCount: 0,
        hasBingo: false,
        celebrating: false,
        winnerDisplay: 'A participant',
        isHost: false,
        busy: false,
        onToggleSquare: () => {},
        onReset: () => {}
      })
    );
    assert.ok(activeNoBoardHtml.includes('Loading your Bingo board'));
  });

  console.log('\n4. P1 Predictions Exact Case Match & Consistent Spoiler Hiding');

  check('doesPredictionAnswerMatch enforces trimmed exact case-sensitive equality for text', () => {
    assert.equal(doesPredictionAnswerMatch('Shinobu', 'Shinobu', 'text'), true);
    assert.equal(doesPredictionAnswerMatch('shinobu', 'Shinobu', 'text'), false);
    assert.equal(doesPredictionAnswerMatch('  Naruto  ', 'Naruto', 'text'), true);
    assert.equal(doesPredictionAnswerMatch('naruto', 'Naruto', 'text'), false);
    assert.equal(
      doesPredictionAnswerMatch('opt-1', 'Option One', 'choice', [{ id: 'opt-1', text: 'Option One' }]),
      true
    );
    assert.equal(
      doesPredictionAnswerMatch('option one', 'Option One', 'choice', [{ id: 'opt-1', text: 'Option One' }]),
      false
    );
    assert.equal(
      doesPredictionAnswerMatch('  Option One  ', 'Option One', 'choice', [{ id: 'opt-1', text: 'Option One' }]),
      true
    );
  });

  check('PredictionPanel preserves case-variant quick-pick answers as separate buttons (exact dedup)', () => {
    const predPanelSrc = read('src/components/PredictionPanel.tsx');
    assert.ok(!predPanelSrc.includes('trimmed.toLowerCase()'));
    assert.ok(predPanelSrc.includes('new Set<string>()'));
  });

  check('ActivePredictionView masks all spoiler-bearing info across roles & statuses until revealed', () => {
    const basePred: Prediction = {
      id: 'pred-spoil',
      roomId: 'room-1',
      question: 'Secret Twist Question',
      kind: 'choice',
      options: [
        { id: 'opt-1', text: 'SecretOptionAlpha' },
        { id: 'opt-2', text: 'SecretOptionBeta' }
      ],
      status: 'locked',
      isSpoiler: true,
      pointsReward: 20,
      createdBy: 'host-1',
      createdAt: 100,
      winningOption: 'SecretOptionAlpha'
    };
    const sampleAnswers: PredictionAnswer[] = [
      { id: 'a1', predictionId: 'pred-spoil', roomId: 'room-1', userId: 'u-1', nickname: 'Tanjiro', answer: 'SecretOptionAlpha', locked: true, submittedAt: 1 },
      { id: 'a2', predictionId: 'pred-spoil', roomId: 'room-1', userId: 'u-2', nickname: 'Zenitsu', answer: 'SecretOptionBeta', locked: true, submittedAt: 2 }
    ];

    const secrets = ['Secret Twist Question', 'SecretOptionAlpha', 'SecretOptionBeta', 'MySecretChoice'];
    for (const status of ['locked', 'revealed', 'resolved'] as const) {
      for (const isHost of [false, true]) {
        const maskedHtml = renderToStaticMarkup(
          React.createElement(ActivePredictionView, {
            predictions: [{ ...basePred, status }],
            activePrediction: { ...basePred, status },
            activeId: 'pred-spoil',
            activeAnswers: status === 'locked' ? [] : sampleAnswers,
            myAnswer: 'MySecretChoice',
            isHost,
            spoilerRevealed: false,
            textDraft: '',
            customOutcome: '',
            submitting: false,
            moderating: false,
            resolving: false,
            distinctRevealedAnswers: ['SecretOptionAlpha', 'SecretOptionBeta'],
            onSelectPrediction: () => {},
            onRevealSpoiler: () => {},
            onTextDraftChange: () => {},
            onCustomOutcomeChange: () => {},
            onSubmitChoice: () => {},
            onSubmitText: () => {},
            onLock: () => {},
            onRevealAnswers: () => {},
            onResolve: () => {}
          })
        );
        for (const s of secrets) {
          assert.ok(!maskedHtml.includes(s), `Masked ${status} (isHost=${isHost}) must NOT leak "${s}"`);
        }
        assert.ok(maskedHtml.includes('Click to reveal spoiler'));
        assert.ok(maskedHtml.includes(status));
      }
    }

    const revealedHtml = renderToStaticMarkup(
      React.createElement(ActivePredictionView, {
        predictions: [{ ...basePred, status: 'resolved' }],
        activePrediction: { ...basePred, status: 'resolved' },
        activeId: 'pred-spoil',
        activeAnswers: sampleAnswers,
        myAnswer: 'SecretOptionAlpha',
        isHost: false,
        spoilerRevealed: true,
        textDraft: '',
        customOutcome: '',
        submitting: false,
        moderating: false,
        resolving: false,
        distinctRevealedAnswers: ['SecretOptionAlpha', 'SecretOptionBeta'],
        onSelectPrediction: () => {},
        onRevealSpoiler: () => {},
        onTextDraftChange: () => {},
        onCustomOutcomeChange: () => {},
        onSubmitChoice: () => {},
        onSubmitText: () => {},
        onLock: () => {},
        onRevealAnswers: () => {},
        onResolve: () => {}
      })
    );
    assert.ok(revealedHtml.includes('Secret Twist Question'));
    assert.ok(revealedHtml.includes('Winning Outcome'));
    assert.ok(revealedHtml.includes('SecretOptionAlpha'));
  });

  console.log('\n5. Remote Audio Lifecycle, Recovery & Cleanup');

  await checkAsync('attachRemoteAudioStream handles mount, NotAllowedError, addtrack/removetrack, and cleanup', async () => {
    const handlers: Record<string, Array<() => void>> = {};
    let audioTracksCount = 1;
    const mockStream = {
      addEventListener: (ev: string, fn: () => void) => { (handlers[ev] ??= []).push(fn); },
      removeEventListener: (ev: string, fn: () => void) => {
        handlers[ev] = (handlers[ev] ?? []).filter((f) => f !== fn);
      },
      getAudioTracks: () => Array.from({ length: audioTracksCount }, () => ({}))
    } as unknown as MediaStream;

    let playCalls = 0;
    let pauseCalls = 0;
    let rejectOnce = true;
    const blockedHistory: boolean[] = [];

    const mockEl: AudioElementLike = {
      srcObject: null,
      play: () => {
        playCalls++;
        if (rejectOnce) {
          rejectOnce = false;
          const err = new Error('Autoplay prevented');
          err.name = 'NotAllowedError';
          return Promise.reject(err);
        }
        return Promise.resolve();
      },
      pause: () => { pauseCalls++; }
    };

    const detach = attachRemoteAudioStream(mockEl, mockStream, (b) => blockedHistory.push(b));
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(mockEl.srcObject, mockStream);
    assert.equal(playCalls, 1);
    assert.ok(blockedHistory.includes(true));
    assert.equal(handlers.addtrack?.length, 1);
    assert.equal(handlers.removetrack?.length, 1);

    // Simulate new track added -> triggers play & clears blocked
    handlers.addtrack?.[0]?.();
    await Promise.resolve();
    assert.equal(playCalls, 2);
    assert.equal(blockedHistory[blockedHistory.length - 1], false);

    // Simulate last audio track removed -> pauses element cleanly
    audioTracksCount = 0;
    handlers.removetrack?.[0]?.();
    assert.equal(pauseCalls, 1);

    // Simulate unmount cleanup -> detaches both listeners, pauses, clears srcObject
    detach();
    assert.equal(mockEl.srcObject, null);
    assert.equal(pauseCalls, 2);
    assert.equal(handlers.addtrack?.length, 0);
    assert.equal(handlers.removetrack?.length, 0);
  });

  console.log('\n6. Fullscreen Persistence, Accessibility & Scoped UX Integrations');

  const roomPage = read('src/pages/RoomPage.tsx');
  const mediaDock = read('src/components/MediaDock.tsx');
  const controlBar = read('src/components/ControlBar.tsx');
  const useRoomStore = read('src/hooks/useRoomStore.ts');
  const emaPanel = read('src/components/EmaPanel.tsx');
  const roomStore = read('src/services/roomStore.ts');
  const panels = read('src/components/Panels.tsx');
  const diagOverlay = read('src/components/DiagnosticsOverlay.tsx');
  const lobby = read('src/pages/Lobby.tsx');
  const landing = read('src/pages/Landing.tsx');
  const sourceForm = read('src/components/SourceForm.tsx');

  check('RoomPage mounts RemoteAudioReceivers before {!isFs && ( and hides MediaDock with CSS', () => {
    const receiverIdx = roomPage.indexOf('<RemoteAudioReceivers');
    const firstIsFsIdx = roomPage.indexOf('{!isFs && (');
    assert.ok(receiverIdx !== -1 && firstIsFsIdx !== -1 && receiverIdx < firstIsFsIdx);
    assert.ok(roomPage.includes('suppressFloatingPrompt={isFs}'));
    assert.ok(roomPage.includes('onBlockedStateChange={handleVoiceAudioStateChange}'));
    const hiddenDockIdx = roomPage.indexOf("${isFs ? 'hidden' : ''}");
    const mediaDockIdx = roomPage.indexOf('<MediaDock media={session.media}');
    assert.ok(hiddenDockIdx !== -1 && mediaDockIdx > hiddenDockIdx);
    assert.ok(mediaDock.includes('Tap to enable voice audio'));
    const dockBody = mediaDock.slice(mediaDock.indexOf('export function MediaDock'));
    assert.ok(!dockBody.includes('<RemoteAudio '));
    assert.ok(controlBar.includes('resolveEffectiveControlMode(p.viewMode, p.screenAvailable)'));
  });

  await checkAsync('executeEmaManualRefresh clears prior local error on refresh and preserves new refresh failure', async () => {
    let err = 'Failed to hang wish plaque.';
    let refreshing = false;
    const refreshingHistory: boolean[] = [];

    await executeEmaManualRefresh({
      onReload: async () => {
        // Prior error must already be cleared while reload runs
        assert.equal(err, '');
      },
      refreshing,
      setError: (msg) => { err = msg; },
      setRefreshing: (b) => { refreshing = b; refreshingHistory.push(b); }
    });
    assert.equal(err, '');
    assert.equal(refreshing, false);
    assert.deepEqual(refreshingHistory, [true, false]);

    // Subsequent failure clears prior mutation error first and sets formatted refresh failure
    err = 'Old write failure';
    await executeEmaManualRefresh({
      onReload: async () => { throw new Error('network timeout'); },
      refreshing: false,
      setError: (msg) => { err = msg; },
      setRefreshing: (b) => { refreshing = b; }
    });
    assert.ok(err.includes('Network error while reaching the server'));

    // Guard against concurrent invocation when already refreshing
    let called = false;
    await executeEmaManualRefresh({
      onReload: async () => { called = true; },
      refreshing: true,
      setError: () => {},
      setRefreshing: () => {}
    });
    assert.equal(called, false);

    const panelWithError = renderToStaticMarkup(
      React.createElement(EmaPanel, {
        items: [],
        currentUserId: 'u-1',
        authorNickname: 'Aki',
        isDemo: true,
        error: 'Could not reach database',
        onReload: async () => {},
        onAdd: async () => {},
        onRemove: async () => {}
      })
    );
    assert.ok(panelWithError.includes('Could not reach database'));

    const panelCleared = renderToStaticMarkup(
      React.createElement(EmaPanel, {
        items: [],
        currentUserId: 'u-1',
        authorNickname: 'Aki',
        isDemo: true,
        error: '',
        onReload: async () => {},
        onAdd: async () => {},
        onRemove: async () => {}
      })
    );
    assert.ok(!panelCleared.includes('Could not reach database'));
  });

  check('Stage renders Top-Layer fullscreen recovery controls only when isFs=true without duplicating <audio> elements', () => {
    const baseStageProps = {
      stageRef: { current: null },
      sync: null,
      source: null,
      localFile: null,
      canControl: true,
      syncStatus: 'synced' as const,
      fsSupported: true,
      onFs: () => {},
      viewMode: 'video' as const,
      onViewMode: () => {},
      screenStream: null,
      screenOwner: null,
      sharerName: 'Host',
      isHost: true,
      hostName: 'Host',
      screenStatus: 'idle' as const,
      hasScreenAudio: false,
      screenAudioWarning: null,
      onStartScreen: () => {},
      onStopScreen: () => {},
      floats: [],
      fx: [],
      toasts: [],
      unread: 0,
      countdown: null,
      theater: false,
      onPickLocal: () => {},
      voiceAudioBlocked: true,
      onRetryVoiceAudio: () => {},
      screenError: 'Screen sharing was cancelled or permission was denied.',
      onDismissScreenError: () => {}
    };

    const fsHtml = renderToStaticMarkup(React.createElement(Stage, { ...baseStageProps, isFs: true }));
    assert.ok(fsHtml.includes('data-voice-recovery="stage"'));
    assert.ok(fsHtml.includes('Tap to enable voice audio'));
    assert.ok(fsHtml.includes('data-stage-screen-error="true"'));
    assert.ok(fsHtml.includes('Screen sharing was cancelled or permission was denied.'));
    assert.ok(fsHtml.includes('Dismiss screen share error'));

    const normalHtml = renderToStaticMarkup(React.createElement(Stage, { ...baseStageProps, isFs: false }));
    assert.ok(!normalHtml.includes('data-voice-recovery="stage"'));
    assert.ok(!normalHtml.includes('data-stage-screen-error="true"'));
    assert.ok(!normalHtml.includes('Screen sharing was cancelled or permission was denied.'));

    const mockMedia = {
      version: 1,
      subscribe: () => () => {},
      remote: new Map([['peer-1', { mic: {} as MediaStream, cam: null, screen: null }]])
    } as any;
    const receiversNormal = renderToStaticMarkup(
      React.createElement(RemoteAudioReceivers, { media: mockMedia, suppressFloatingPrompt: false })
    );
    const receiversFs = renderToStaticMarkup(
      React.createElement(RemoteAudioReceivers, { media: mockMedia, suppressFloatingPrompt: true })
    );
    assert.equal((receiversNormal.match(/<audio/g) ?? []).length, 1);
    assert.equal((receiversFs.match(/<audio/g) ?? []).length, 1);
    assert.ok(receiversNormal.includes('data-voice-audio-layer="true"'));
    assert.ok(receiversFs.includes('data-voice-audio-layer="true"'));
  });

  check('RoomPage implements ARIA tablist keyboard navigation, screen error banner, and isolated store errors', () => {
    assert.ok(roomPage.includes('role="tablist"'));
    assert.ok(roomPage.includes('aria-controls={`room-tabpanel-${id}`}'));
    assert.ok(roomPage.includes('role="tabpanel"'));
    assert.ok(roomPage.includes('getNextTabForKey(tab, e.key, ROOM_TAB_ORDER)'));
    assert.ok(roomPage.includes('store.clearError()'));
    assert.ok(roomPage.includes('error={store.watchError}'));
    assert.ok(roomPage.includes('error={store.momentsError}'));
    assert.ok(roomPage.includes('error={store.emaError}'));
    assert.ok(roomPage.includes('setScreenErr('));
    assert.ok(useRoomStore.includes('watchError') && useRoomStore.includes('momentsError') && useRoomStore.includes('emaError'));
  });

  check('Lobby uses accessible pressed-state toggle buttons and RoomPanel puts auto inside season radiogroup', () => {
    assert.ok(!lobby.includes('role="tablist"') && lobby.includes('role="group"') && lobby.includes('aria-pressed={tab === t}'));
    const rgIdx = panels.indexOf('role="radiogroup" aria-label="Select seasonal atmosphere"');
    const autoIdx = panels.indexOf("handleSeasonChange('auto')");
    assert.ok(rgIdx !== -1 && autoIdx > rgIdx);
    assert.equal((panels.match(/role="radiogroup"/g) ?? []).length, 1);
  });

  check('RoomPage renders via SSR without Missing getServerSnapshot error', () => {
    const prevLocalStorage = (globalThis as any).localStorage;
    const lsMem: Record<string, string> = {
      at_profile: JSON.stringify({ nickname: 'SsrTester', avatar: '🌸|#f4a6c0' })
    };
    (globalThis as any).localStorage = {
      getItem: (k: string) => lsMem[k] ?? null,
      setItem: (k: string, v: string) => { lsMem[k] = v; },
      removeItem: (k: string) => { delete lsMem[k]; }
    };
    try {
      const ssrHtml = renderToStaticMarkup(
        React.createElement(
          StaticRouter,
          { location: '/room/roomssrtest234567234' },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/room/:roomId',
              element: React.createElement(RoomPage)
            })
          )
        )
      );
      assert.ok(ssrHtml.includes('Joining watch room'), `Unexpected SSR output: ${ssrHtml}`);
      assert.ok(roomPage.includes('useSyncExternalStore(subscribeMedia, getMediaVersion, getMediaVersion)'));
    } finally {
      (globalThis as any).localStorage = prevLocalStorage;
    }
  });

  check('Developer diagnostics/stubs removed from user UI and Lobby/Landing/SourceForm polish intact', () => {
    assert.ok(!emaPanel.includes('Database Diagnostics') && !emaPanel.includes('otherRooms'));
    assert.ok(!roomStore.includes(".neq('room_id'"));
    assert.ok(diagOverlay.includes('data?.ema'));
    assert.ok(!panels.includes('src/ai/companion.ts') && !panels.includes('AI companion'));
    assert.ok(!landing.includes('same local file'));
    assert.ok(lobby.includes('<form className="panel p-6 sm:p-8" onSubmit={handleSubmit}>') && lobby.includes('Okaeri'));
    assert.ok(sourceForm.includes('<form') && sourceForm.includes('type="submit"'));
  });

  console.log(`\n--- UX REMEDIATION TEST SUMMARY: ${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} ---`);
  process.exit(failed ? 1 : 0);
}

void run();
