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

  console.log('\n7. ISS-07A + ISS-07A.1 Host Authority, Recovery & Reconnection Reconciliation');

  const {
    classifyAuthorityError,
    createRoomAuthorityController,
    resolveAuthoritativeHostClientId,
    resolveEpochSequenceBaseline,
    resolveHostScreenShareReadiness,
    wireRoomSessionRuntime
  } = await import('../src/hooks/useRoomSession');
  const { BaseTransport } = await import('../src/realtime/transport');
  const { MediaManager, MediaError } = await import('../src/media/mediaManager');
  const { LocalTransport } = await import('../src/realtime/localTransport');
  const { createRoom: createDemoRoom, getRoom: getDemoRoom, registerHostPubKey: registerDemoPubKey, heartbeat: demoHeartbeat, setHostOnly: setDemoHostOnly, updatePlayback: updateDemoPlayback } = await import('../src/realtime/roomApi');
  const { generateHostKeyHandle: realGenerateHostKeyHandle, resetReplayCacheForTests: resetSecReplayCache, signPlaybackPayload: realSignPlaybackPayload, verifyPlaybackSignature: realVerifyPlaybackSignature } = await import('../src/lib/security');
  type AuthorityDeps = Parameters<typeof createRoomAuthorityController>[0];
  type HarnessPeer = ReturnType<AuthorityDeps['getPeers']>[number];
  type HarnessStatus = ReturnType<AuthorityDeps['getStatus']>;
  type HarnessRoom = AuthorityDeps['initialRoom'];

  const deferred = <T>() => {
    let resolve!: (val: T) => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

  const waitForCondition = async (cond: () => boolean, timeoutMs = 1500) => {
    const deadline = Date.now() + timeoutMs;
    while (!cond()) {
      if (Date.now() > deadline) {
        throw new Error('Timed out waiting for async condition');
      }
      await new Promise((r) => setTimeout(r, 5));
    }
  };

  const mkPeer = (userId: string, clientId: string, joinedAt = 1000): HarnessPeer => ({
    clientId,
    userId,
    nickname: userId,
    avatar: '🌸|#f4a6c0',
    joinedAt
  });

  const mkKey = (publicKeyStr: string) => ({
    privateKey: {} as CryptoKey,
    publicKey: {} as CryptoKey,
    publicKeyStr
  });

  const mkPlayback = (seq: number, epoch?: number) => ({
    kind: 'pause' as const,
    pos: 12,
    t: 1000,
    seq,
    ...(epoch !== undefined ? { epoch } : {})
  });

  const createHarness = (opts: {
    userId?: string;
    clientId?: string;
    initialRoom?: HarnessRoom;
    initialAuthorityVerified?: boolean;
    initialBaseline?: { epoch: number; seq: number };
    initialStatus?: HarnessStatus;
    initialPeers?: HarnessPeer[];
    initialStoredPubkey?: string | null;
    now?: () => number;
    initialRequestDelayMs?: number;
    retryDelayMs?: number;
    maxRetryDelayMs?: number;
    maxRecoveryAttempts?: number;
    random?: () => number;
    onGetRoom?: (callIdx: number) => Promise<HarnessRoom>;
    onClaimHost?: (callIdx: number) => Promise<HarnessRoom>;
    onHeartbeat?: (callIdx: number) => Promise<void>;
    onGetHostKeyHandle?: (roomId: string) => Promise<ReturnType<typeof mkKey> | null>;
    onGenerateHostKeyHandle?: (roomId: string) => Promise<ReturnType<typeof mkKey>>;
    onRegisterHostPubKey?: (roomId: string, pubkey: string, epoch: number) => Promise<HarnessRoom>;
    onInitBaseline?: (roomId: string, epoch: number, seq: number) => Promise<void>;
  } = {}) => {
    const userId = opts.userId ?? 'user-b';
    const clientId = opts.clientId ?? 'cid-b';
    let status: HarnessStatus = opts.initialStatus ?? 'connected';
    let peers: HarnessPeer[] = opts.initialPeers ?? [mkPeer(userId, clientId, 1000)];
    let storedKey = opts.initialStoredPubkey ? mkKey(opts.initialStoredPubkey) : null;
    let keyCounter = 0;

    const initialRoom: HarnessRoom = opts.initialRoom ?? {
      ...mkRoom('user-a', 1),
      hostSeq: 0,
      hostPubkey: 'pk-user-a-1',
      hostOnly: false
    };

    const events: string[] = [];
    const baselineInits: Array<{ epoch: number; seq: number }> = [];
    const registerKeyCalls: Array<{ epoch: number; pubkey: string }> = [];
    const roomUpdates: HarnessRoom[] = [];
    const hostOnlyUpdates: boolean[] = [];
    const authorityChanges: boolean[] = [];
    const expiredErrors: string[] = [];

    let getRoomCalls = 0;
    let claimHostCalls = 0;
    let heartbeatCalls = 0;
    let getHostKeyCalls = 0;
    let generateKeyCalls = 0;
    let notifyCount = 0;
    let requestStateCount = 0;

    const controller = createRoomAuthorityController({
      roomId: initialRoom.id,
      userId,
      initialRoom,
      initialAuthorityVerified: opts.initialAuthorityVerified,
      initialBaseline: opts.initialBaseline,
      getClientId: () => clientId,
      getStatus: () => status,
      getPeers: () => peers,
      now: opts.now,
      initialRequestDelayMs: opts.initialRequestDelayMs ?? 15,
      retryDelayMs: opts.retryDelayMs ?? 10,
      maxRetryDelayMs: opts.maxRetryDelayMs ?? 40,
      maxRecoveryAttempts: opts.maxRecoveryAttempts ?? 3,
      random: opts.random,
      getRoomApi: {
        getRoom: async () => {
          getRoomCalls += 1;
          events.push(`getRoom:${getRoomCalls}`);
          if (opts.onGetRoom) return opts.onGetRoom(getRoomCalls);
          return controller.getRoom();
        },
        claimHost: async () => {
          claimHostCalls += 1;
          events.push(`claimHost:${claimHostCalls}`);
          if (opts.onClaimHost) return opts.onClaimHost(claimHostCalls);
          return { ...controller.getRoom(), hostId: userId, hostEpoch: (controller.getRoom().hostEpoch ?? 1) + 1, hostSeq: 0, hostPubkey: null };
        },
        heartbeat: async () => {
          heartbeatCalls += 1;
          events.push(`heartbeat:${heartbeatCalls}`);
          if (opts.onHeartbeat) return opts.onHeartbeat(heartbeatCalls);
        },
        getHostKeyHandle: async (roomId) => {
          getHostKeyCalls += 1;
          events.push(`getHostKeyHandle:${getHostKeyCalls}`);
          if (opts.onGetHostKeyHandle) return opts.onGetHostKeyHandle(roomId);
          return storedKey;
        },
        generateHostKeyHandle: async (roomId) => {
          generateKeyCalls += 1;
          events.push(`generateHostKeyHandle:${generateKeyCalls}`);
          if (opts.onGenerateHostKeyHandle) return opts.onGenerateHostKeyHandle(roomId);
          storedKey = mkKey(`pk-${userId}-gen-${++keyCounter}`);
          return storedKey;
        },
        registerHostPubKey: async (roomId, pubkey, epoch) => {
          registerKeyCalls.push({ epoch, pubkey });
          events.push(`registerHostPubKey:${epoch}`);
          if (opts.onRegisterHostPubKey) return opts.onRegisterHostPubKey(roomId, pubkey, epoch);
          return { ...controller.getRoom(), hostId: userId, hostEpoch: epoch, hostPubkey: pubkey };
        }
      },
      initSequenceBaseline: async (roomId, epoch, seq) => {
        baselineInits.push({ epoch, seq });
        events.push(`initBaseline:${epoch}:${seq}`);
        if (opts.onInitBaseline) return opts.onInitBaseline(roomId, epoch, seq);
      },
      onRoomUpdated: (r) => {
        roomUpdates.push(r);
        events.push(`onRoomUpdated:${r.hostId}:${r.hostEpoch}`);
      },
      onHostOnlyUpdated: (v) => {
        hostOnlyUpdates.push(v);
        events.push(`onHostOnlyUpdated:${v}`);
      },
      onAuthorityChange: (verified) => {
        authorityChanges.push(verified);
        events.push(`onAuthorityChange:${verified}`);
      },
      onRequestState: () => {
        requestStateCount += 1;
        events.push(`requestState:${requestStateCount}`);
      },
      onNotifyHostChanged: () => {
        notifyCount += 1;
        events.push(`notifyHostChanged:${notifyCount}`);
      },
      onRoomExpired: (msg) => {
        expiredErrors.push(msg);
        events.push(`onRoomExpired:${msg}`);
      }
    });

    return {
      controller,
      events,
      baselineInits,
      registerKeyCalls,
      roomUpdates,
      hostOnlyUpdates,
      authorityChanges,
      expiredErrors,
      setStatus: (s: HarnessStatus) => { status = s; },
      setPeers: (p: HarnessPeer[]) => { peers = p; },
      setStoredKey: (pk: string | null) => { storedKey = pk ? mkKey(pk) : null; },
      stats: () => ({
        getRoomCalls,
        claimHostCalls,
        heartbeatCalls,
        getHostKeyCalls,
        generateKeyCalls,
        notifyCount,
        requestStateCount
      })
    };
  };

  check('resolveEpochSequenceBaseline isolates epoch baselines and ignores stale prior-epoch playbackState.seq', () => {
    const stalePlaybackRoom: HarnessRoom = {
      ...mkRoom('user-b', 2),
      hostSeq: 0,
      playbackState: mkPlayback(42, 1)
    };
    assert.equal(resolveEpochSequenceBaseline(stalePlaybackRoom), 0);

    const matchingFallbackRoom: HarnessRoom = {
      ...mkRoom('user-b', 2),
      hostSeq: undefined,
      playbackState: mkPlayback(17, 2)
    };
    assert.equal(resolveEpochSequenceBaseline(matchingFallbackRoom), 17);

    const mismatchedFallbackRoom: HarnessRoom = {
      ...mkRoom('user-b', 2),
      hostSeq: undefined,
      playbackState: mkPlayback(42, 1)
    };
    assert.equal(resolveEpochSequenceBaseline(mismatchedFallbackRoom), 0);

    const negativeRoom: HarnessRoom = {
      ...mkRoom('user-b', 2),
      hostSeq: -5
    };
    assert.equal(resolveEpochSequenceBaseline(negativeRoom), 0);
  });

  await checkAsync('Automatic claimHost() initializes new epoch baseline, verifies registerHostPubKey, updates local room, then broadcasts host', async () => {
    let nowMs = 10_000;
    const h = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      now: () => nowMs,
      initialRoom: {
        ...mkRoom('user-a', 1),
        hostSeq: 19,
        hostPubkey: 'pk-user-a-1',
        playbackState: mkPlayback(19, 1)
      },
      initialPeers: [mkPeer('user-b', 'cid-b', 1000), mkPeer('user-c', 'cid-c', 2000)],
      onClaimHost: async () => ({
        ...mkRoom('user-b', 2),
        hostSeq: 0,
        hostPubkey: null,
        playbackState: mkPlayback(19, 1)
      }),
      onRegisterHostPubKey: async (_roomId, pubkey, epoch) => ({
        ...mkRoom('user-b', 2),
        hostSeq: 0,
        hostPubkey: pubkey,
        hostEpoch: epoch,
        playbackState: mkPlayback(19, 1)
      })
    });

    h.controller.handlePresenceChange([mkPeer('user-b', 'cid-b', 1000), mkPeer('user-c', 'cid-c', 2000)]);
    assert.equal(h.controller.getHostMissingCount(), 0);
    nowMs += 10_000;
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 1);
    assert.equal(h.stats().claimHostCalls, 0);

    nowMs += 10_000;
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 0);
    assert.equal(h.stats().claimHostCalls, 1);

    assert.equal(h.stats().claimHostCalls, 1);
    assert.deepEqual(h.baselineInits, [{ epoch: 2, seq: 0 }]);
    assert.equal(h.registerKeyCalls.length, 1);
    assert.equal(h.registerKeyCalls[0].epoch, 2);
    assert.equal(h.controller.isHost(), true);
    assert.equal(h.controller.canControl(), true);
    assert.equal(h.controller.isAuthorityVerified(), true);
    assert.equal(h.controller.getRoom().hostId, 'user-b');
    assert.equal(h.controller.getRoom().hostEpoch, 2);
    assert.equal(h.controller.getRoom().hostPubkey, h.registerKeyCalls[0].pubkey);
    assert.equal(h.stats().notifyCount, 1);

    const regIdx = h.events.indexOf('registerHostPubKey:2');
    const baseIdx = h.events.indexOf('initBaseline:2:0');
    const roomIdx = h.events.lastIndexOf('onRoomUpdated:user-b:2');
    const authIdx = h.events.indexOf('onAuthorityChange:true');
    const notifyIdx = h.events.indexOf('notifyHostChanged:1');
    assert.ok(regIdx !== -1 && baseIdx !== -1 && roomIdx !== -1 && authIdx !== -1 && notifyIdx !== -1);
    assert.ok(regIdx < roomIdx && regIdx < authIdx && baseIdx < notifyIdx && roomIdx < notifyIdx && authIdx < notifyIdx);
  });

  await checkAsync('registerHostPubKey failure and competing claim winner never announce host, deduplicate concurrent claims, and keep unverified host false', async () => {
    const claimGate = deferred<HarnessRoom>();
    const h = createHarness({
      userId: 'user-b',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 4, hostPubkey: 'pk-a-1' },
      onClaimHost: () => claimGate.promise,
      onRegisterHostPubKey: async () => {
        throw new Error('register failed');
      }
    });

    const p1 = h.controller.attemptHostClaim();
    const p2 = h.controller.attemptHostClaim();
    claimGate.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(h.stats().claimHostCalls, 1);
    assert.equal(r1, null);
    assert.equal(r2, null);
    assert.equal(h.stats().notifyCount, 0);
    assert.equal(h.controller.getRoom().hostId, 'user-b');
    assert.equal(h.controller.getRoom().hostEpoch, 2);
    assert.equal(h.controller.isHost(), false);
    assert.equal(h.controller.canControl(), false);
    assert.equal(h.controller.isAuthorityVerified(), false);
    assert.equal(h.controller.isRecoveryPending(), true);
    h.controller.dispose();

    // Competing winner returned by server claim_host must demote cleanly without registering own key or notifying.
    const hWinner = createHarness({
      userId: 'user-b',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 4, hostPubkey: 'pk-a-1' },
      onClaimHost: async () => ({
        ...mkRoom('user-c', 2),
        hostSeq: 0,
        hostPubkey: 'pk-user-c-2'
      })
    });
    await hWinner.controller.attemptHostClaim();
    assert.equal(hWinner.registerKeyCalls.length, 0);
    assert.equal(hWinner.stats().notifyCount, 0);
    assert.equal(hWinner.controller.isHost(), false);
    assert.equal(hWinner.controller.getRoom().hostId, 'user-c');
    assert.equal(hWinner.controller.getRoom().hostEpoch, 2);
  });

  await checkAsync('Returning former host refreshes on connected, demotes immediately, updates epoch/pubkey/baseline, heartbeats, then requests state', async () => {
    const h = createHarness({
      userId: 'user-a',
      clientId: 'cid-a',
      initialStoredPubkey: 'pk-user-a-1',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 5, hostPubkey: 'pk-user-a-1', hostOnly: true },
      onGetRoom: async () => ({
        ...mkRoom('user-b', 2),
        hostSeq: 3,
        hostPubkey: 'pk-user-b-2',
        hostOnly: true
      })
    });

    assert.equal(h.controller.isHost(), true);
    h.setStatus('offline');
    h.controller.handleStatusChange('offline');
    h.setStatus('connected');
    h.controller.handleStatusChange('connected');
    const ok = await h.controller.reconcileRoom('connected');

    assert.equal(ok, true);
    assert.equal(h.controller.isHost(), false);
    assert.equal(h.controller.canControl(), false);
    assert.equal(h.controller.isAuthorityVerified(), true);
    assert.equal(h.controller.getRoom().hostId, 'user-b');
    assert.equal(h.controller.getRoom().hostEpoch, 2);
    assert.equal(h.controller.getRoom().hostPubkey, 'pk-user-b-2');
    assert.deepEqual(h.baselineInits, [{ epoch: 2, seq: 3 }]);
    assert.equal(h.registerKeyCalls.length, 0);
    assert.equal(h.stats().heartbeatCalls, 1);
    assert.equal(h.stats().requestStateCount, 1);

    const updIdx = h.events.indexOf('onRoomUpdated:user-b:2');
    const hbIdx = h.events.indexOf('heartbeat:1');
    const reqIdx = h.events.indexOf('requestState:1');
    assert.ok(updIdx !== -1 && hbIdx !== -1 && reqIdx !== -1);
    assert.ok(updIdx < hbIdx && hbIdx < reqIdx);
  });

  await checkAsync('Returning current host reconciles epoch & repairs missing pubkey without duplicate registration when already valid', async () => {
    // Case A: Pubkey matches stored key -> skip duplicate registerHostPubKey
    const hMatch = createHarness({
      userId: 'user-a',
      clientId: 'cid-a',
      initialStoredPubkey: 'pk-user-a-1',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 2, hostPubkey: 'pk-user-a-1' },
      onGetRoom: async () => ({
        ...mkRoom('user-a', 2),
        hostSeq: 0,
        hostPubkey: 'pk-user-a-1'
      })
    });
    hMatch.setStatus('offline');
    hMatch.controller.handleStatusChange('offline');
    hMatch.setStatus('connected');
    hMatch.controller.handleStatusChange('connected');
    await hMatch.controller.reconcileRoom('connected');

    assert.equal(hMatch.registerKeyCalls.length, 0);
    assert.equal(hMatch.stats().notifyCount, 0);
    assert.deepEqual(hMatch.baselineInits, [{ epoch: 2, seq: 0 }]);
    assert.equal(hMatch.controller.isHost(), true);
    assert.equal(hMatch.stats().requestStateCount, 1);

    // Case B: Server lost/mismatched pubkey for current epoch -> re-register and verify before notify + heartbeat + requestState
    const hRepair = createHarness({
      userId: 'user-a',
      clientId: 'cid-a',
      initialStoredPubkey: 'pk-user-a-local',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 2, hostPubkey: 'pk-user-a-local' },
      onGetRoom: async () => ({
        ...mkRoom('user-a', 3),
        hostSeq: 0,
        hostPubkey: null
      }),
      onRegisterHostPubKey: async (_roomId, pubkey, epoch) => ({
        ...mkRoom('user-a', epoch),
        hostSeq: 0,
        hostPubkey: pubkey
      })
    });
    hRepair.setStatus('offline');
    hRepair.controller.handleStatusChange('offline');
    hRepair.setStatus('connected');
    hRepair.controller.handleStatusChange('connected');
    await hRepair.controller.reconcileRoom('connected');

    assert.deepEqual(hRepair.registerKeyCalls, [{ epoch: 3, pubkey: 'pk-user-a-local' }]);
    assert.equal(hRepair.controller.getRoom().hostPubkey, 'pk-user-a-local');
    assert.equal(hRepair.controller.getRoom().hostEpoch, 3);
    assert.equal(hRepair.controller.isHost(), true);
    assert.equal(hRepair.stats().notifyCount, 1);
    assert.equal(hRepair.stats().heartbeatCalls, 1);
    assert.equal(hRepair.stats().requestStateCount, 1);
  });

  await checkAsync('Reconnecting guest refreshes authority, heartbeats, then calls requestState; failed refresh suspends authority without retry loop', async () => {
    const hOk = createHarness({
      userId: 'user-c',
      clientId: 'cid-c',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 1, hostPubkey: 'pk-a-1', hostOnly: true },
      onGetRoom: async () => ({
        ...mkRoom('user-b', 2),
        hostSeq: 6,
        hostPubkey: 'pk-b-2',
        hostOnly: true
      })
    });
    hOk.setStatus('reconnecting');
    hOk.controller.handleStatusChange('reconnecting');
    hOk.setStatus('connected');
    hOk.controller.handleStatusChange('connected');
    await hOk.controller.reconcileRoom('connected');

    assert.equal(hOk.controller.isAuthorityVerified(), true);
    assert.equal(hOk.controller.isHost(), false);
    assert.equal(hOk.controller.canControl(), false);
    assert.equal(hOk.controller.getRoom().hostId, 'user-b');
    assert.deepEqual(hOk.baselineInits, [{ epoch: 2, seq: 6 }]);
    assert.ok(hOk.events.indexOf('heartbeat:1') < hOk.events.indexOf('requestState:1'));

    // Failed getRoom() on reconnect must suspend authority without requesting state or looping
    const hFail = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      initialRoom: { ...mkRoom('user-b', 1), hostSeq: 2, hostPubkey: 'pk-b-1', hostOnly: true },
      onGetRoom: async () => {
        throw new Error('network down');
      }
    });
    assert.equal(hFail.controller.isHost(), true);
    hFail.setStatus('offline');
    hFail.controller.handleStatusChange('offline');
    hFail.setStatus('connected');
    hFail.controller.handleStatusChange('connected');
    const failOk = await hFail.controller.reconcileRoom('connected');
    await flushMicrotasks();

    assert.equal(failOk, false);
    assert.equal(hFail.controller.isAuthorityVerified(), false);
    assert.equal(hFail.controller.isHost(), false);
    assert.equal(hFail.controller.canControl(), false);
    assert.equal(hFail.stats().heartbeatCalls, 0);
    assert.equal(hFail.stats().requestStateCount, 0);
    assert.equal(hFail.stats().getRoomCalls, 1);
  });

  await checkAsync('Duplicate connected callbacks and concurrent connected transitions coalesce cleanly; disconnect invalidates stale refresh', async () => {
    const getRoomGate = deferred<HarnessRoom>();
    const h = createHarness({
      userId: 'user-b',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      initialStatus: 'reconnecting',
      onGetRoom: () => getRoomGate.promise
    });

    // Transition 1: reconnecting -> connected
    h.setStatus('connected');
    h.controller.handleStatusChange('connected');
    // Duplicate connected while already connected + concurrent reconcileRoom('connected')
    h.controller.handleStatusChange('connected');
    const coalesced = h.controller.reconcileRoom('connected');

    assert.equal(h.stats().getRoomCalls, 1);

    getRoomGate.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
    assert.equal(await coalesced, true);
    await flushMicrotasks();

    assert.equal(h.stats().getRoomCalls, 1);
    assert.equal(h.registerKeyCalls.length, 1);
    assert.equal(h.stats().requestStateCount, 1);
    assert.equal(h.stats().notifyCount, 1);

    // Calling handleStatusChange('connected') again while already connected is a no-op
    h.controller.handleStatusChange('connected');
    await flushMicrotasks();
    assert.equal(h.stats().getRoomCalls, 1);

    // Real disconnect flap mid-flight invalidates stale #1 and commits only fresh #2
    const staleGate = deferred<HarnessRoom>();
    let flapCall = 0;
    const hFlap = createHarness({
      userId: 'user-b',
      initialStatus: 'reconnecting',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      onGetRoom: () => {
        flapCall += 1;
        if (flapCall === 1) return staleGate.promise;
        return Promise.resolve({ ...mkRoom('user-c', 3), hostSeq: 2, hostPubkey: 'pk-c-3' });
      }
    });
    hFlap.setStatus('connected');
    hFlap.controller.handleStatusChange('connected');
    hFlap.setStatus('reconnecting');
    hFlap.controller.handleStatusChange('reconnecting');
    hFlap.setStatus('connected');
    hFlap.controller.handleStatusChange('connected');
    await hFlap.controller.reconcileRoom('connected');

    staleGate.resolve({ ...mkRoom('user-a', 1), hostSeq: 99, hostPubkey: 'pk-a-1' });
    await flushMicrotasks();

    assert.equal(hFlap.controller.getRoom().hostId, 'user-c');
    assert.equal(hFlap.controller.getRoom().hostEpoch, 3);
    assert.equal(hFlap.roomUpdates.some((r) => r.hostId === 'user-a'), false);
    assert.equal(hFlap.stats().requestStateCount, 1);
  });

  await checkAsync('Stale refresh completion cannot overwrite newer host event or applyAuthoritativeRoom state', async () => {
    const staleGate = deferred<HarnessRoom>();
    let callNum = 0;
    const h = createHarness({
      userId: 'user-d',
      clientId: 'cid-d',
      initialStatus: 'reconnecting',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 1, hostPubkey: 'pk-a-1' },
      onGetRoom: () => {
        callNum += 1;
        if (callNum === 1) return staleGate.promise;
        return Promise.resolve({
          ...mkRoom('user-c', 3),
          hostSeq: 1,
          hostPubkey: 'pk-c-3'
        });
      }
    });

    h.setStatus('connected');
    h.controller.handleStatusChange('connected');
    const hostOk = await h.controller.handleHostEvent();
    assert.equal(hostOk, true);
    assert.equal(h.controller.getRoom().hostId, 'user-c');
    assert.equal(h.controller.getRoom().hostEpoch, 3);
    // Pending connect sync is satisfied once by the superseding authoritative epoch-3 reconcile
    assert.equal(h.stats().requestStateCount, 1);

    staleGate.resolve({ ...mkRoom('user-a', 1), hostSeq: 99, hostPubkey: 'pk-a-1' });
    await flushMicrotasks();

    assert.equal(h.controller.getRoom().hostId, 'user-c');
    assert.equal(h.controller.getRoom().hostEpoch, 3);
    assert.equal(h.roomUpdates.some((r) => r.hostId === 'user-a'), false);
    assert.equal(h.stats().requestStateCount, 1);

    // Explicit applyAuthoritativeRoom also invalidates an in-flight handleHostEvent()
    const eventGate = deferred<HarnessRoom>();
    const hExplicit = createHarness({
      userId: 'user-d',
      clientId: 'cid-d',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      onGetRoom: () => eventGate.promise
    });
    const hostP = hExplicit.controller.handleHostEvent();
    hExplicit.controller.applyAuthoritativeRoom({ ...mkRoom('user-d', 4), hostSeq: 0, hostPubkey: 'pk-d-4' });
    eventGate.resolve({ ...mkRoom('user-c', 3), hostSeq: 0, hostPubkey: 'pk-c-3' });
    assert.equal(await hostP, false);
    assert.equal(hExplicit.controller.getRoom().hostId, 'user-d');
    assert.equal(hExplicit.controller.getRoom().hostEpoch, 4);
  });

  await checkAsync('tickMonitor() enforces disconnect/presence/leader/verified gates, host-active non-loop, and expiry', async () => {
    let nowMs = 5_000;
    const baseRoom = { ...mkRoom('user-a', 1), expiresAt: 60_000, hostSeq: 0, hostPubkey: 'pk-a-1' };
    let claimResult: HarnessRoom | Error = new Error('Current host is still active');
    const h = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      now: () => nowMs,
      initialStatus: 'offline',
      initialRoom: baseRoom,
      onClaimHost: async () => {
        if (claimResult instanceof Error) throw claimResult;
        return claimResult;
      }
    });

    // Disconnected presence/monitor ticks must never advance hostMissing or claim host
    h.controller.handlePresenceChange([mkPeer('user-b', 'cid-b', 1000)]);
    await h.controller.tickMonitor();
    nowMs += 10_000;
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 0);
    assert.equal(h.stats().claimHostCalls, 0);

    // Connected, but no fresh presence received after connect yet
    h.setStatus('connected');
    h.controller.handleStatusChange('connected');
    await h.controller.reconcileRoom('connected');
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 0);

    // Fresh presence missing self ('cid-b') must not advance hostMissing
    h.controller.handlePresenceChange([mkPeer('user-c', 'cid-c', 2000)]);
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 0);

    // Host present in peers resets/keeps hostMissing = 0
    h.controller.handlePresenceChange([mkPeer('user-a', 'cid-a', 500), mkPeer('user-b', 'cid-b', 1000)]);
    h.setPeers([mkPeer('user-a', 'cid-a', 500), mkPeer('user-b', 'cid-b', 1000)]);
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 0);

    // Non-leader peer (user-c is list[0]) advances counter but must NOT call claimHost() on tick 2
    h.setPeers([mkPeer('user-c', 'cid-c', 900), mkPeer('user-b', 'cid-b', 1000)]);
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 1);
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 2);
    assert.equal(h.stats().claimHostCalls, 0);

    // Leader peer reaches threshold when self is list[0]; failed claim ("Current host is still active") resets count without rapid retry
    h.setPeers([mkPeer('user-b', 'cid-b', 1000), mkPeer('user-c', 'cid-c', 2000)]);
    await h.controller.tickMonitor();
    assert.equal(h.stats().claimHostCalls, 1);
    assert.equal(h.controller.getHostMissingCount(), 0);
    await h.controller.tickMonitor();
    assert.equal(h.controller.getHostMissingCount(), 1);
    assert.equal(h.stats().claimHostCalls, 1);

    // Disconnect resets hostMissing
    h.setStatus('offline');
    h.controller.handleStatusChange('offline');
    assert.equal(h.controller.getHostMissingCount(), 0);

    // Room expiry triggers onRoomExpired
    nowMs = 65_000;
    await h.controller.tickMonitor();
    assert.deepEqual(h.expiredErrors, ['This room has expired.']);
  });

  await checkAsync('dispose() during in-flight getRoom, claimHost, or registerHostPubKey cancels all post-dispose mutations and broadcasts', async () => {
    // Subcase A: dispose while reconnect getRoom is in flight
    const getRoomGate = deferred<HarnessRoom>();
    const hRecon = createHarness({
      userId: 'user-b',
      initialStatus: 'reconnecting',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      onGetRoom: () => getRoomGate.promise
    });
    hRecon.setStatus('connected');
    hRecon.controller.handleStatusChange('connected');
    hRecon.controller.dispose();
    getRoomGate.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
    await flushMicrotasks();

    assert.equal(hRecon.roomUpdates.length, 0);
    assert.equal(hRecon.baselineInits.length, 0);
    assert.equal(hRecon.registerKeyCalls.length, 0);
    assert.equal(hRecon.stats().heartbeatCalls, 0);
    assert.equal(hRecon.stats().notifyCount, 0);
    assert.equal(hRecon.stats().requestStateCount, 0);

    // Subcase B: dispose while claimHost registerHostPubKey is in flight
    const regGate = deferred<HarnessRoom>();
    const hClaim = createHarness({
      userId: 'user-b',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      onClaimHost: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
      onRegisterHostPubKey: () => regGate.promise
    });
    const claimP = hClaim.controller.attemptHostClaim();
    await flushMicrotasks();
    // Claim already updated hostId/epoch locally unverified, before registerHostPubKey settles
    assert.equal(hClaim.roomUpdates.length, 1);
    hClaim.controller.dispose();
    regGate.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: 'pk-b-2' });
    const res = await claimP;

    assert.equal(res, null);
    assert.equal(hClaim.roomUpdates.length, 1);
    assert.equal(hClaim.stats().notifyCount, 0);
    assert.equal(hClaim.controller.getRoom().hostEpoch, 2);
    assert.equal(hClaim.controller.getRoom().hostPubkey, null);
    assert.equal(hClaim.controller.isAuthorityVerified(), false);
  });

  check('applyLiveHostOnly and applyAuthoritativeRoom keep hostOnly and canControl synchronized', () => {
    const h = createHarness({
      userId: 'user-b',
      initialRoom: { ...mkRoom('user-a', 1), hostOnly: false }
    });
    assert.equal(h.controller.canControl(), true);
    h.controller.applyLiveHostOnly(true);
    assert.equal(h.controller.getRoom().hostOnly, true);
    assert.equal(h.controller.canControl(), false);
    assert.deepEqual(h.hostOnlyUpdates, [true]);

    h.controller.applyAuthoritativeRoom({ ...mkRoom('user-b', 2), hostOnly: true });
    assert.equal(h.controller.isHost(), true);
    assert.equal(h.controller.canControl(), true);
  });

  console.log('\n7b. ISS-07A.1 Recovery, Lifecycle Distinction, Race Closures & Runtime Integration');

  await checkAsync('Post-claim key generation failure reconciles owner locally, suppresses heartbeat & duplicate claims, and recovers cleanly', async () => {
    let genAttempt = 0;
    const h = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 4, hostPubkey: 'pk-a-1', hostOnly: true },
      retryDelayMs: 12,
      maxRetryDelayMs: 30,
      maxRecoveryAttempts: 3,
      onClaimHost: async () => ({
        ...mkRoom('user-b', 2),
        hostSeq: 0,
        hostPubkey: null,
        hostOnly: true
      }),
      onGenerateHostKeyHandle: async () => {
        genAttempt += 1;
        if (genAttempt === 1) throw new Error('KeyStore temporarily busy');
        return mkKey('pk-user-b-epoch2');
      }
    });

    const first = await h.controller.attemptHostClaim();
    assert.equal(first, null);
    assert.equal(h.stats().claimHostCalls, 1);
    assert.equal(h.controller.getRoom().hostId, 'user-b');
    assert.equal(h.controller.getRoom().hostEpoch, 2);
    assert.equal(h.controller.isAuthorityVerified(), false);
    assert.equal(h.controller.isHost(), false);
    assert.equal(h.controller.canControl(), false);
    assert.equal(h.stats().notifyCount, 0);

    // Repeated monitor ticks while recovery is pending must not send heartbeats, re-claim, or schedule duplicates
    await h.controller.tickMonitor();
    await h.controller.tickMonitor();
    assert.equal(h.stats().heartbeatCalls, 0);
    assert.equal(h.stats().claimHostCalls, 1);

    await waitForCondition(() => h.controller.isAuthorityVerified() && h.stats().notifyCount === 1);
    assert.equal(h.stats().claimHostCalls, 1);
    assert.equal(h.controller.getRoom().hostEpoch, 2);
    assert.equal(h.controller.getRoom().hostPubkey, 'pk-user-b-epoch2');
    assert.equal(h.controller.isHost(), true);
    assert.equal(h.controller.canControl(), true);
    assert.equal(h.stats().notifyCount, 1);
    assert.equal(h.stats().heartbeatCalls, 1);

    await h.controller.tickMonitor();
    assert.equal(h.stats().heartbeatCalls, 2);
    h.controller.dispose();
  });

  await checkAsync('Post-claim key registration failure recovers via bounded backoff without a second claim or epoch bump', async () => {
    let regAttempt = 0;
    const h = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 2, hostPubkey: 'pk-a-1' },
      retryDelayMs: 12,
      maxRetryDelayMs: 30,
      maxRecoveryAttempts: 3,
      onClaimHost: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
      onRegisterHostPubKey: async (_roomId, pubkey, epoch) => {
        regAttempt += 1;
        if (regAttempt <= 2) throw new Error('503 transient gateway failure');
        return { ...mkRoom('user-b', epoch), hostSeq: 0, hostPubkey: pubkey };
      }
    });

    await h.controller.attemptHostClaim();
    assert.equal(h.controller.getRoom().hostId, 'user-b');
    assert.equal(h.controller.getRoom().hostEpoch, 2);
    assert.equal(h.controller.isAuthorityVerified(), false);
    assert.equal(h.stats().notifyCount, 0);

    await waitForCondition(() => h.controller.isAuthorityVerified() && h.stats().notifyCount === 1);
    assert.equal(regAttempt, 3);
    assert.equal(h.stats().claimHostCalls, 1);
    assert.equal(h.controller.getRoom().hostEpoch, 2);
    assert.equal(h.stats().notifyCount, 1);
    h.controller.dispose();
  });

  await checkAsync('Ownership change before host-key recovery runs abandons old recovery without false broadcast', async () => {
    let serverRoom: HarnessRoom = { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
    const h = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      retryDelayMs: 40,
      maxRetryDelayMs: 80,
      maxRecoveryAttempts: 3,
      onClaimHost: async () => serverRoom,
      onGetRoom: async () => serverRoom,
      onRegisterHostPubKey: async () => {
        throw new Error('temporary network error');
      }
    });

    await h.controller.attemptHostClaim();
    assert.equal(h.registerKeyCalls.length, 1);
    assert.equal(h.controller.isRecoveryPending(), true);
    assert.equal(h.stats().notifyCount, 0);

    serverRoom = { ...mkRoom('user-c', 3), hostSeq: 1, hostPubkey: 'pk-c-3' };
    assert.equal(await h.controller.handleHostEvent(), true);
    assert.equal(h.controller.getRoom().hostId, 'user-c');
    assert.equal(h.controller.getRoom().hostEpoch, 3);
    assert.equal(h.controller.isRecoveryPending(), false);
    assert.equal(h.controller.isAuthorityVerified(), true);
    assert.equal(h.controller.isHost(), false);

    await new Promise((r) => setTimeout(r, 70));
    assert.equal(h.registerKeyCalls.length, 1);
    assert.equal(h.stats().notifyCount, 0);
    h.controller.dispose();
  });

  await checkAsync('Initial connecting -> connected skips duplicate getRoom, respects Presence readiness, and distinguishes real reconnects', async () => {
    // Subcase A: initial connecting -> connected defers requestState until self Presence arrives (no getRoom!)
    const hInit = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      initialStatus: 'connecting',
      initialRequestDelayMs: 40,
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' }
    });
    assert.equal(hInit.controller.getLifecyclePhase(), 'awaiting_initial_connect');

    hInit.setStatus('connected');
    hInit.controller.handleStatusChange('connected');
    assert.equal(hInit.controller.getLifecyclePhase(), 'connected');
    assert.equal(hInit.stats().getRoomCalls, 0);
    assert.equal(hInit.stats().requestStateCount, 0);

    // Duplicate connected stays a no-op
    hInit.controller.handleStatusChange('connected');
    await flushMicrotasks();
    assert.equal(hInit.stats().getRoomCalls, 0);
    assert.equal(hInit.stats().requestStateCount, 0);

    // Presence without self keeps requestState waiting
    hInit.controller.handlePresenceChange([mkPeer('user-a', 'cid-a', 500)]);
    assert.equal(hInit.stats().requestStateCount, 0);

    // Presence containing self fires initial requestState immediately with zero getRoom()
    hInit.controller.handlePresenceChange([mkPeer('user-a', 'cid-a', 500), mkPeer('user-b', 'cid-b', 1000)]);
    assert.equal(hInit.stats().requestStateCount, 1);
    assert.equal(hInit.stats().getRoomCalls, 0);

    // Later disconnect -> reconnect triggers full authoritative reconciliation
    hInit.setStatus('reconnecting');
    hInit.controller.handleStatusChange('reconnecting');
    assert.equal(hInit.controller.getLifecyclePhase(), 'disconnected_after_join');
    hInit.setStatus('connected');
    hInit.controller.handleStatusChange('connected');
    await hInit.controller.reconcileRoom('connected');
    assert.equal(hInit.stats().getRoomCalls, 1);
    assert.equal(hInit.stats().heartbeatCalls, 1);
    assert.equal(hInit.stats().requestStateCount, 2);

    // Subcase B: fallback timer fires requestState if Presence track never settles, and cancels on disconnect
    const hFallback = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      initialStatus: 'connecting',
      initialRequestDelayMs: 18,
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' }
    });
    hFallback.setStatus('connected');
    hFallback.controller.handleStatusChange('connected');
    assert.equal(hFallback.stats().requestStateCount, 0);
    await waitForCondition(() => hFallback.stats().requestStateCount === 1);
    assert.equal(hFallback.stats().getRoomCalls, 0);

    const hCancel = createHarness({
      userId: 'user-b',
      clientId: 'cid-b',
      initialStatus: 'connecting',
      initialRequestDelayMs: 30,
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' }
    });
    hCancel.setStatus('connected');
    hCancel.controller.handleStatusChange('connected');
    hCancel.setStatus('reconnecting');
    hCancel.controller.handleStatusChange('reconnecting');
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(hCancel.stats().requestStateCount, 0);
    hInit.controller.dispose();
    hFallback.controller.dispose();
    hCancel.controller.dispose();
  });

  await checkAsync('Reconnect reconciliation retries transiently with bounded backoff, stops on permanent errors, and honors disconnect/dispose cancellation', async () => {
    // Subcase A: transient failures recover and run heartbeat + requestState exactly once
    let getAttempt = 0;
    const hRecover = createHarness({
      userId: 'user-c',
      clientId: 'cid-c',
      initialStatus: 'reconnecting',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 1, hostPubkey: 'pk-a-1', hostOnly: true },
      retryDelayMs: 10,
      maxRetryDelayMs: 25,
      maxRecoveryAttempts: 4,
      random: () => 0.5,
      onGetRoom: async () => {
        getAttempt += 1;
        if (getAttempt <= 2) throw new Error('network timeout');
        return { ...mkRoom('user-b', 2), hostSeq: 5, hostPubkey: 'pk-b-2', hostOnly: true };
      }
    });
    hRecover.setStatus('connected');
    hRecover.controller.handleStatusChange('connected');
    await flushMicrotasks();
    assert.equal(hRecover.controller.isAuthorityVerified(), false);
    assert.equal(hRecover.controller.canControl(), false);
    assert.equal(hRecover.controller.isRecoveryPending(), true);
    await hRecover.controller.tickMonitor();
    assert.equal(hRecover.stats().heartbeatCalls, 0);

    await waitForCondition(() => hRecover.controller.isAuthorityVerified() && hRecover.stats().requestStateCount === 1);
    assert.equal(getAttempt, 3);
    assert.equal(hRecover.controller.getRoom().hostId, 'user-b');
    assert.equal(hRecover.controller.getRoom().hostEpoch, 2);
    assert.equal(hRecover.stats().heartbeatCalls, 1);
    assert.equal(hRecover.stats().requestStateCount, 1);
    assert.ok(hRecover.events.indexOf('heartbeat:1') < hRecover.events.indexOf('requestState:1'));
    hRecover.controller.dispose();

    // Subcase B: persistent failures respect retry bound (1 initial + maxRecoveryAttempts)
    const hBound = createHarness({
      userId: 'user-c',
      clientId: 'cid-c',
      initialStatus: 'offline',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      retryDelayMs: 8,
      maxRetryDelayMs: 16,
      maxRecoveryAttempts: 2,
      onGetRoom: async () => {
        throw new Error('503 temporary outage');
      }
    });
    hBound.setStatus('connected');
    hBound.controller.handleStatusChange('connected');
    await waitForCondition(() => !hBound.controller.isRecoveryPending() && hBound.stats().getRoomCalls === 3);
    await new Promise((r) => setTimeout(r, 40));
    await hBound.controller.tickMonitor();
    assert.equal(hBound.stats().getRoomCalls, 3);
    assert.equal(hBound.controller.isAuthorityVerified(), false);
    hBound.controller.dispose();

    // Subcase C: permanent errors classified accurately and trigger zero retries
    assert.equal(classifyAuthorityError(new Error('Not a member of this room')), 'permanent_auth');
    assert.equal(classifyAuthorityError(new Error('JWT expired')), 'permanent_auth');
    assert.equal(classifyAuthorityError(Object.assign(new Error('Forbidden'), { status: 403 })), 'permanent_auth');
    assert.equal(classifyAuthorityError(Object.assign(new Error('Unauthorized'), { code: 'PGRST301' })), 'permanent_auth');
    assert.equal(classifyAuthorityError(new Error('Room not found or expired')), 'expired');
    assert.equal(classifyAuthorityError(new Error('network reset')), 'transient');

    const hPerm = createHarness({
      userId: 'user-c',
      initialStatus: 'offline',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      retryDelayMs: 8,
      maxRecoveryAttempts: 3,
      onGetRoom: async () => {
        throw new Error('Room not found or expired');
      }
    });
    hPerm.setStatus('connected');
    hPerm.controller.handleStatusChange('connected');
    await flushMicrotasks();
    assert.equal(hPerm.controller.isRecoveryPending(), false);
    assert.deepEqual(hPerm.expiredErrors, ['This room has expired.']);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(hPerm.stats().getRoomCalls, 1);
    hPerm.controller.dispose();

    // Subcase D: disconnect and dispose both cancel armed retry timers cleanly
    const hDiscCancel = createHarness({
      userId: 'user-c',
      initialStatus: 'offline',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      retryDelayMs: 25,
      maxRecoveryAttempts: 3,
      onGetRoom: async () => {
        throw new Error('transient');
      }
    });
    hDiscCancel.setStatus('connected');
    hDiscCancel.controller.handleStatusChange('connected');
    await flushMicrotasks();
    assert.equal(hDiscCancel.controller.isRecoveryPending(), true);
    hDiscCancel.setStatus('reconnecting');
    hDiscCancel.controller.handleStatusChange('reconnecting');
    assert.equal(hDiscCancel.controller.isRecoveryPending(), false);
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(hDiscCancel.stats().getRoomCalls, 1);
    hDiscCancel.controller.dispose();
  });

  await checkAsync('Disconnect during claimHost, concurrent host event during registerHostPubKey, and superseded hung claims behave safely', async () => {
    // Race A: disconnect while claimHost HTTP RPC is pending cannot verify or broadcast while offline
    const claimGate = deferred<HarnessRoom>();
    let reconnectGetCalls = 0;
    const hDiscClaim = createHarness({
      userId: 'user-b',
      initialStatus: 'connected',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      onClaimHost: () => claimGate.promise,
      onGetRoom: async () => {
        reconnectGetCalls += 1;
        return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
      }
    });
    const claimP = hDiscClaim.controller.attemptHostClaim();
    hDiscClaim.setStatus('reconnecting');
    hDiscClaim.controller.handleStatusChange('reconnecting');
    claimGate.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
    assert.equal(await claimP, null);
    assert.equal(hDiscClaim.controller.getRoom().hostId, 'user-a');
    assert.equal(hDiscClaim.controller.isAuthorityVerified(), false);
    assert.equal(hDiscClaim.stats().notifyCount, 0);
    assert.equal(hDiscClaim.registerKeyCalls.length, 0);

    // Reconnecting completes key registration and emits host once online
    hDiscClaim.setStatus('connected');
    hDiscClaim.controller.handleStatusChange('connected');
    await hDiscClaim.controller.reconcileRoom('connected');
    assert.equal(reconnectGetCalls, 1);
    assert.equal(hDiscClaim.controller.getRoom().hostId, 'user-b');
    assert.equal(hDiscClaim.controller.isAuthorityVerified(), true);
    assert.equal(hDiscClaim.controller.isHost(), true);
    assert.equal(hDiscClaim.stats().notifyCount, 1);
    hDiscClaim.controller.dispose();

    // Race B: concurrent handleHostEvent() during registerHostPubKey for the SAME epoch emits host strictly ONCE
    const regGate = deferred<HarnessRoom>();
    let currentServerRoom: HarnessRoom = { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' };
    const hOverlap = createHarness({
      userId: 'user-b',
      initialRoom: currentServerRoom,
      onClaimHost: async () => {
        currentServerRoom = { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
        return currentServerRoom;
      },
      onRegisterHostPubKey: async (_rid, pubkey, epoch) => {
        const res = await regGate.promise;
        currentServerRoom = { ...res, hostPubkey: pubkey, hostEpoch: epoch };
        return currentServerRoom;
      },
      onGetRoom: async () => currentServerRoom
    });
    const claimOverlapP = hOverlap.controller.attemptHostClaim();
    await flushMicrotasks();
    const hostEventP = hOverlap.controller.handleHostEvent();
    regGate.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
    await Promise.all([claimOverlapP, hostEventP]);
    assert.equal(hOverlap.controller.isHost(), true);
    assert.equal(hOverlap.stats().notifyCount, 1);
    hOverlap.controller.dispose();

    // Race C: hung claimInFlight superseded by applyAuthoritativeRoom (epoch 3) cannot block future claims or overwrite epoch 3
    const hungClaim = deferred<HarnessRoom>();
    let claimSeq = 0;
    const hHung = createHarness({
      userId: 'user-b',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      onClaimHost: () => {
        claimSeq += 1;
        if (claimSeq === 1) return hungClaim.promise;
        return Promise.resolve({ ...mkRoom('user-b', 4), hostSeq: 0, hostPubkey: null });
      }
    });
    const pHung = hHung.controller.attemptHostClaim();
    hHung.controller.applyAuthoritativeRoom({ ...mkRoom('user-c', 3), hostSeq: 0, hostPubkey: 'pk-c-3' });
    const nextClaim = await hHung.controller.attemptHostClaim();
    assert.equal(nextClaim?.hostEpoch, 4);
    assert.equal(hHung.controller.isHost(), true);
    hungClaim.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
    assert.equal(await pHung, null);
    assert.equal(hHung.controller.getRoom().hostEpoch, 4);
    hHung.controller.dispose();

    // Race D: older failing reconcileRoom cannot cancel newer active recovery or wipe pendingConnectSync
    const slowFailGate = deferred<HarnessRoom>();
    let raceCall = 0;
    const hStaleErr = createHarness({
      userId: 'user-c',
      initialStatus: 'reconnecting',
      initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
      retryDelayMs: 15,
      maxRecoveryAttempts: 3,
      onGetRoom: () => {
        raceCall += 1;
        if (raceCall === 1) return slowFailGate.promise;
        if (raceCall === 2) return Promise.reject(new Error('transient #2'));
        return Promise.resolve({ ...mkRoom('user-d', 2), hostSeq: 3, hostPubkey: 'pk-d-2' });
      }
    });
    hStaleErr.setStatus('connected');
    hStaleErr.controller.handleStatusChange('connected');
    // Force a newer host event which fails transiently and arms recovery
    await hStaleErr.controller.handleHostEvent();
    assert.equal(hStaleErr.controller.isRecoveryPending(), true);
    slowFailGate.reject(new Error('Room not found or expired'));
    await flushMicrotasks();
    assert.deepEqual(hStaleErr.expiredErrors, []);
    await waitForCondition(() => hStaleErr.controller.isAuthorityVerified() && hStaleErr.stats().requestStateCount === 1);
    assert.equal(hStaleErr.controller.getRoom().hostId, 'user-d');
    hStaleErr.controller.dispose();
  });

  check('applyAuthoritativeRoom keeps authority unverified if transport disconnected while RPC was in flight', () => {
    const h = createHarness({
      userId: 'user-a',
      initialStatus: 'connected',
      initialRoom: { ...mkRoom('user-a', 1), hostOnly: false, hostPubkey: 'pk-a-1' }
    });
    assert.equal(h.controller.isAuthorityVerified(), true);
    h.setStatus('reconnecting');
    h.controller.handleStatusChange('reconnecting');
    h.controller.applyAuthoritativeRoom({ ...mkRoom('user-a', 1), hostOnly: true, hostPubkey: 'pk-a-1' });

    assert.equal(h.controller.getRoom().hostOnly, true);
    assert.equal(h.controller.isAuthorityVerified(), false);
    assert.equal(h.controller.isHost(), false);
    assert.equal(h.controller.canControl(), false);
    h.controller.dispose();
  });

  await checkAsync('Runtime integration (wireRoomSessionRuntime + LocalTransport + SyncService + Web Crypto + demo roomApi) handles takeover and former-host return', async () => {
    const prevLocal = (globalThis as any).localStorage;
    const localMem: Record<string, string> = {};
    (globalThis as any).localStorage = {
      getItem: (k: string) => localMem[k] ?? null,
      setItem: (k: string, v: string) => { localMem[k] = v; },
      removeItem: (k: string) => { delete localMem[k]; },
      clear: () => { for (const k of Object.keys(localMem)) delete localMem[k]; }
    };
    resetSecReplayCache();
    await hostKeyStore.clearKey('dummy').catch(() => {});

    try {
      // Tab A creates a room as host (stored demo uid 'tab-a-uid')
      sessionMem['at_demo_uid'] = 'tab-a-uid';
      let created = await createDemoRoom('HostA');
      const hostKeyA = await realGenerateHostKeyHandle(created.id);
      created = await registerDemoPubKey(created.id, hostKeyA.publicKeyStr, created.hostEpoch ?? 1);
      created = await setDemoHostOnly(created.id, true);

      // Switch demo identity to Guest B when creating Guest runtime later, keeping per-tab wrapped roomApi
      const mkApiForUser = (uidStr: string) => ({
        getRoom: async (rid: string) => {
          sessionMem['at_demo_uid'] = uidStr;
          return getDemoRoom(rid);
        },
        // Demo roomApi.claimHost delegates to transferHost (requiring old host uid); mirror server claim_host RPC semantics in local storage.
        claimHost: async (rid: string) => {
          sessionMem['at_demo_uid'] = uidStr;
          const rooms = JSON.parse(localMem['at_demo_rooms'] || '{}');
          const cur = rooms[rid];
          if (!cur) throw new Error('Room not found');
          const updated: HarnessRoom = {
            ...cur,
            hostId: uidStr,
            hostPubkey: null,
            hostEpoch: (cur.hostEpoch || 1) + 1,
            hostSeq: 0
          };
          rooms[rid] = updated;
          localMem['at_demo_rooms'] = JSON.stringify(rooms);
          return updated;
        },
        heartbeat: async (rid: string) => {
          sessionMem['at_demo_uid'] = uidStr;
          await demoHeartbeat(rid);
        },
        getHostKeyHandle: async (rid: string) => hostKeyStore.getKey(rid),
        generateHostKeyHandle: realGenerateHostKeyHandle,
        registerHostPubKey: async (rid: string, pub: string, epoch: number) => {
          sessionMem['at_demo_uid'] = uidStr;
          return registerDemoPubKey(rid, pub, epoch);
        },
        updatePlayback: async (rid: string, op: string, t: number, p: boolean, src?: any, seq?: number) => {
          sessionMem['at_demo_uid'] = uidStr;
          return updateDemoPlayback(rid, op, t, p, src, seq);
        }
      });

      const transportA = new LocalTransport(created.id);
      const transportB = new LocalTransport(created.id);
      const roomRefA: { current: HarnessRoom | null } = { current: created };
      const peersRefA: { current: HarnessPeer[] } = { current: [] };
      const hostOnlyRefA = { current: true };
      const roomRefB: { current: HarnessRoom | null } = { current: created };
      const peersRefB: { current: HarnessPeer[] } = { current: [] };
      const hostOnlyRefB = { current: true };

      // Wrap hostKeyStore reads per user identity so Host A and Guest B isolate their local keys in one Node process
      const userKeyA = hostKeyA;
      let userKeyB: Awaited<ReturnType<typeof realGenerateHostKeyHandle>> | null = null;
      const apiA = {
        ...mkApiForUser('tab-a-uid'),
        getHostKeyHandle: async () => userKeyA,
        generateHostKeyHandle: async () => userKeyA
      };
      const apiB = {
        ...mkApiForUser('tab-b-uid'),
        getHostKeyHandle: async () => userKeyB,
        generateHostKeyHandle: async (rid: string) => {
          userKeyB = await realGenerateHostKeyHandle(rid);
          return userKeyB;
        }
      };

      const runtimeA = wireRoomSessionRuntime({
        roomId: created.id,
        userId: 'tab-a-uid',
        initialRoom: created,
        initialAuthorityVerified: true,
        initialBaselineSeq: 0,
        profile: { nickname: 'HostA', avatar: '🌸|#f4a6c0' },
        transport: transportA,
        roomRef: roomRefA,
        peersRef: peersRefA,
        hostOnlyRef: hostOnlyRefA,
        isDisposed: () => false,
        onRoomUpdated: () => {},
        onHostOnlyUpdated: () => {},
        onAuthorityChange: () => {},
        onPeersUpdated: () => {},
        onStatusUpdated: () => {},
        onSourceUpdated: () => {},
        onSyncStatusUpdated: () => {},
        onRoomExpired: () => {},
        roomApi: apiA,
        monitorIntervalMs: 60_000,
        authorityTiming: { initialRequestDelayMs: 50, retryDelayMs: 10, maxRecoveryAttempts: 3 }
      });

      await runtimeA.sync.setSource({ kind: 'mp4', url: 'https://example.com/ep1.mp4', title: 'Episode 1' });
      let guestSource: string | null = null;
      const runtimeB = wireRoomSessionRuntime({
        roomId: created.id,
        userId: 'tab-b-uid',
        initialRoom: created,
        initialAuthorityVerified: true,
        initialBaselineSeq: 0,
        profile: { nickname: 'GuestB', avatar: '🦊|#ffb86b' },
        transport: transportB,
        roomRef: roomRefB,
        peersRef: peersRefB,
        hostOnlyRef: hostOnlyRefB,
        isDisposed: () => false,
        onRoomUpdated: () => {},
        onHostOnlyUpdated: () => {},
        onAuthorityChange: () => {},
        onPeersUpdated: () => {},
        onStatusUpdated: () => {},
        onSourceUpdated: (s) => { guestSource = s?.title ?? null; },
        onSyncStatusUpdated: () => {},
        onRoomExpired: () => {},
        roomApi: apiB,
        monitorIntervalMs: 60_000,
        authorityTiming: { initialRequestDelayMs: 50, retryDelayMs: 10, maxRecoveryAttempts: 3 }
      });

      await waitForCondition(() => guestSource === 'Episode 1');
      assert.equal(runtimeA.authority.isHost(), true);
      assert.equal(runtimeB.authority.isHost(), false);
      assert.equal(runtimeB.authority.canControl(), false);

      // Simulate Host A backgrounding/dropping and losing Presence from B's view
      runtimeA.authority.handleStatusChange('offline');
      peersRefB.current = peersRefB.current.filter((p) => p.userId !== 'tab-a-uid');
      await runtimeB.authority.tickMonitor();
      assert.equal(runtimeB.authority.getHostMissingCount(), 1);
      await runtimeB.authority.tickMonitor();

      assert.equal(runtimeB.authority.isHost(), true);
      assert.equal(runtimeB.authority.isAuthorityVerified(), true);
      assert.equal(runtimeB.authority.getRoom().hostEpoch, 2);

      // New host B signs a command in epoch 2; returning former host A reconnects, demotes, and accepts epoch 2
      runtimeA.authority.handleStatusChange('connected');
      await runtimeA.authority.reconcileRoom('connected');
      assert.equal(runtimeA.authority.isHost(), false);
      assert.equal(runtimeA.authority.canControl(), false);
      assert.equal(runtimeA.authority.getRoom().hostEpoch, 2);

      await runtimeB.sync.seek(42);
      await waitForCondition(() => Math.abs(runtimeA.sync.currentTime() - 42) < 0.1);
      assert.equal(Math.round(runtimeA.sync.currentTime()), 42);

      // Verify old epoch-1 packet signed by former host A is strictly rejected under epoch 2 verification
      const staleEpoch1Auth = await realSignPlaybackPayload(userKeyA.privateKey, {
        roomId: created.id,
        hostId: 'tab-a-uid',
        op: 'play',
        time: 99,
        playing: true,
        seq: 10,
        epoch: 1
      });
      const replayAccepted = await realVerifyPlaybackSignature(
        runtimeA.authority.getRoom().hostPubkey,
        { op: 'play', time: 99, playing: true },
        staleEpoch1Auth,
        { expectedRoomId: created.id, expectedHostId: 'tab-b-uid', expectedEpoch: 2 }
      );
      assert.equal(replayAccepted, false);

      runtimeA.cleanup();
      runtimeB.cleanup();
    } finally {
      (globalThis as any).localStorage = prevLocal;
      resetSecReplayCache();
    }
  });

  console.log('\n7c. ISS-07A.2 Bounded Recovery Budget, Ownership Convergence & Deterministic Fake Clock');

  const withFakeClock = async (
    fn: (ctl: {
      advanceBy: (ms: number) => Promise<void>;
      flush: () => Promise<void>;
      scheduledDelays: number[];
      pendingCount: () => number;
    }) => Promise<void>
  ) => {
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    const origDateNow = Date.now;
    let fakeNow = origDateNow();
    let nextId = 1;
    const timers = new Map<number, { fn: () => void; fireAt: number }>();
    const scheduledDelays: number[] = [];

    const flush = async () => {
      for (let i = 0; i < 16; i += 1) {
        await Promise.resolve();
      }
    };

    const advanceBy = async (ms: number) => {
      const target = fakeNow + ms;
      while (true) {
        let next: [number, { fn: () => void; fireAt: number }] | null = null;
        for (const entry of timers.entries()) {
          if (entry[1].fireAt <= target && (!next || entry[1].fireAt < next[1].fireAt)) {
            next = entry;
          }
        }
        if (!next) break;
        const [id, t] = next;
        timers.delete(id);
        fakeNow = t.fireAt;
        t.fn();
        await flush();
      }
      fakeNow = target;
    };

    Date.now = () => fakeNow;
    (globalThis as any).setTimeout = (cb: () => void, delay = 0) => {
      const d = Math.max(0, Number(delay) || 0);
      scheduledDelays.push(d);
      const id = nextId++;
      timers.set(id, { fn: cb, fireAt: fakeNow + d });
      return id;
    };
    (globalThis as any).clearTimeout = (id: unknown) => {
      timers.delete(Number(id));
    };

    try {
      await fn({
        advanceBy,
        flush,
        scheduledDelays,
        pendingCount: () => timers.size
      });
    } finally {
      Date.now = origDateNow;
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  };

  await checkAsync('Default production recovery schedule fits comfortably within 30s server liveness window (4 retries, <=15s cumulative)', async () => {
    await withFakeClock(async ({ advanceBy, flush, scheduledDelays, pendingCount }) => {
      const makeRawController = (randomVal: number) => {
        const registerKeyCalls: Array<{ epoch: number; pubkey: string }> = [];
        const ctrl = createRoomAuthorityController({
          roomId: 'room-timing-default',
          userId: 'user-b',
          initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
          getClientId: () => 'cid-b',
          getStatus: () => 'connected',
          getPeers: () => [mkPeer('user-b', 'cid-b', 1000)],
          random: () => randomVal,
          getRoomApi: {
            getRoom: async () => ctrl.getRoom(),
            claimHost: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
            heartbeat: async () => {},
            getHostKeyHandle: async () => mkKey('pk-user-b-2'),
            generateHostKeyHandle: async () => mkKey('pk-user-b-2'),
            registerHostPubKey: async (_rid, pubkey, epoch) => {
              registerKeyCalls.push({ epoch, pubkey });
              throw new Error('503 transient gateway failure');
            }
          },
          initSequenceBaseline: async () => {},
          onRoomUpdated: () => {},
          onHostOnlyUpdated: () => {},
          onRequestState: () => {},
          onNotifyHostChanged: () => {}
        });
        return { ctrl, registerKeyCalls };
      };

      // Max jitter (random = 1.0): 1000 + 2000 + 4000 + 8000 = 15000ms
      const upper = makeRawController(1.0);
      await upper.ctrl.attemptHostClaim();
      await flush();
      assert.equal(upper.registerKeyCalls.length, 1);
      assert.equal(upper.ctrl.isRecoveryPending(), true);

      await advanceBy(1000);
      assert.equal(upper.registerKeyCalls.length, 2);
      await advanceBy(2000);
      assert.equal(upper.registerKeyCalls.length, 3);
      await advanceBy(4000);
      assert.equal(upper.registerKeyCalls.length, 4);
      await advanceBy(8000);
      assert.equal(upper.registerKeyCalls.length, 5);

      // Exhausted after 4 retries: no 5th retry scheduled even well past 60s
      assert.equal(upper.ctrl.isRecoveryPending(), false);
      assert.equal(pendingCount(), 0);
      await advanceBy(60_000);
      assert.equal(upper.registerKeyCalls.length, 5);

      assert.deepEqual(scheduledDelays, [1000, 2000, 4000, 8000]);
      const cumulativeUpperMs = scheduledDelays.reduce((sum, d) => sum + d, 0);
      assert.equal(cumulativeUpperMs, 15_000);
      assert.ok(cumulativeUpperMs < 20_000);
      upper.ctrl.dispose();

      // Min jitter (random = 0.0): 800 + 1600 + 3200 + 6400 = 12000ms
      scheduledDelays.length = 0;
      const lower = makeRawController(0.0);
      await lower.ctrl.attemptHostClaim();
      await flush();
      await advanceBy(15_000);
      assert.equal(lower.registerKeyCalls.length, 5);
      assert.equal(lower.ctrl.isRecoveryPending(), false);
      assert.deepEqual(scheduledDelays, [800, 1600, 3200, 6400]);
      assert.equal(scheduledDelays.reduce((sum, d) => sum + d, 0), 12_000);
      lower.ctrl.dispose();
    });
  });

  await checkAsync('Final-retry ownership_mismatch still triggers getRoom() reconciliation and adopts newer owner cleanly', async () => {
    await withFakeClock(async ({ advanceBy, flush, pendingCount }) => {
      let regCall = 0;
      let getRoomCalls = 0;
      let serverRoom: HarnessRoom = { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
      const h = createHarness({
        userId: 'user-b',
        clientId: 'cid-b',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1', hostOnly: true },
        retryDelayMs: 100,
        maxRetryDelayMs: 800,
        maxRecoveryAttempts: 4,
        random: () => 1,
        onClaimHost: async () => serverRoom,
        onRegisterHostPubKey: async () => {
          regCall += 1;
          if (regCall <= 4) {
            throw new Error('503 temporary outage');
          }
          // On 4th (final) retry, user-c already claimed epoch 3 on the server
          serverRoom = { ...mkRoom('user-c', 3), hostSeq: 2, hostPubkey: 'pk-c-3', hostOnly: true };
          throw new Error('Only the current host can register a host key');
        },
        onGetRoom: async () => {
          getRoomCalls += 1;
          return serverRoom;
        }
      });

      await h.controller.attemptHostClaim();
      await flush();
      assert.equal(regCall, 1);
      assert.equal(getRoomCalls, 0);

      // Retries 1, 2, 3 fail transiently (delays 100, 200, 400 -> consumes all 3 -> schedules 4th at 800)
      await advanceBy(100 + 200 + 400);
      assert.equal(regCall, 4);
      assert.equal(getRoomCalls, 0);

      // 4th (final) retry detects ownership_mismatch -> must trigger getRoom() and adopt user-c epoch 3
      await advanceBy(800);
      assert.equal(regCall, 5);
      assert.equal(getRoomCalls, 1);
      assert.equal(h.controller.getRoom().hostId, 'user-c');
      assert.equal(h.controller.getRoom().hostEpoch, 3);
      assert.equal(h.controller.getRoom().hostPubkey, 'pk-c-3');
      assert.equal(h.controller.isAuthorityVerified(), true);
      assert.equal(h.controller.isHost(), false);
      assert.equal(h.controller.canControl(), false);
      assert.equal(h.stats().notifyCount, 0);
      assert.equal(h.controller.isRecoveryPending(), false);
      assert.equal(pendingCount(), 0);
      h.controller.dispose();
    });
  });

  await checkAsync('ownership_mismatch inside reconcile mode consumes exactly one budget unit per failure without double increment', async () => {
    await withFakeClock(async ({ advanceBy, flush, scheduledDelays, pendingCount }) => {
      let getCalls = 0;
      let regCalls = 0;
      const h = createHarness({
        userId: 'user-b',
        clientId: 'cid-b',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 100,
        maxRetryDelayMs: 800,
        maxRecoveryAttempts: 4,
        random: () => 1,
        onGetRoom: async () => {
          getCalls += 1;
          return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
        },
        onRegisterHostPubKey: async () => {
          regCalls += 1;
          throw new Error('Stale host epoch; key registration rejected');
        }
      });

      h.setStatus('connected');
      h.controller.handleStatusChange('connected');
      await flush();
      assert.equal(getCalls, 1);
      assert.equal(regCalls, 1);
      assert.deepEqual(scheduledDelays, [100]);

      await advanceBy(100);
      assert.equal(getCalls, 2);
      assert.equal(regCalls, 2);
      assert.deepEqual(scheduledDelays, [100, 200]);

      await advanceBy(200);
      assert.equal(getCalls, 3);
      assert.equal(regCalls, 3);
      assert.deepEqual(scheduledDelays, [100, 200, 400]);

      await advanceBy(400);
      assert.equal(getCalls, 4);
      assert.equal(regCalls, 4);
      assert.deepEqual(scheduledDelays, [100, 200, 400, 800]);

      // Exhausted after 4th reconcile attempt + 1 bounded read-only final ownership probe (no 6th registerHostPubKey)
      await advanceBy(800);
      assert.equal(getCalls, 6);
      assert.equal(regCalls, 5);
      assert.equal(h.controller.isRecoveryPending(), false);
      assert.equal(pendingCount(), 0);

      await advanceBy(10_000);
      assert.equal(getCalls, 6);
      assert.equal(regCalls, 5);
      assert.equal(h.controller.isAuthorityVerified(), false);
      assert.equal(h.stats().notifyCount, 0);
      h.controller.dispose();
    });
  });

  await checkAsync('Alternating host_key transient and ownership_mismatch reconcile errors do not reset budget or loop', async () => {
    await withFakeClock(async ({ advanceBy, flush, scheduledDelays, pendingCount }) => {
      let regCalls = 0;
      let getCalls = 0;
      const h = createHarness({
        userId: 'user-b',
        clientId: 'cid-b',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 100,
        maxRetryDelayMs: 800,
        maxRecoveryAttempts: 4,
        random: () => 1,
        onClaimHost: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
        onGetRoom: async () => {
          getCalls += 1;
          return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
        },
        onRegisterHostPubKey: async () => {
          regCalls += 1;
          // Alternate transient and ownership_mismatch failures across retries & convergence checks
          if (regCalls % 2 === 1) {
            throw new Error('503 transient gateway failure');
          }
          throw new Error('Only the current host can register a host key');
        }
      });

      await h.controller.attemptHostClaim(); // regCalls=1 (transient) -> arms retry 1 (100ms)
      await flush();
      assert.deepEqual(scheduledDelays, [100]);

      await advanceBy(100); // retry 1 -> regCalls=2 (mismatch) -> getRoom #1 -> regCalls=3 (transient) -> retry 2 (200ms)
      assert.deepEqual(scheduledDelays, [100, 200]);

      await advanceBy(200); // retry 2 -> regCalls=4 (mismatch) -> getRoom #2 -> regCalls=5 (transient) -> retry 3 (400ms)
      assert.deepEqual(scheduledDelays, [100, 200, 400]);

      await advanceBy(400); // retry 3 -> regCalls=6 (mismatch) -> getRoom #3 -> regCalls=7 (transient) -> retry 4 (800ms)
      assert.deepEqual(scheduledDelays, [100, 200, 400, 800]);

      await advanceBy(800); // retry 4 -> regCalls=8 (mismatch) -> getRoom #4 -> regCalls=9 (transient) -> exhausted!
      assert.equal(h.controller.isRecoveryPending(), false);
      assert.equal(pendingCount(), 0);
      assert.deepEqual(scheduledDelays, [100, 200, 400, 800]);

      const settledGet = getCalls;
      const settledReg = regCalls;
      await advanceBy(30_000);
      assert.equal(getCalls, settledGet);
      assert.equal(regCalls, settledReg);
      assert.equal(h.controller.isAuthorityVerified(), false);
      assert.equal(h.stats().notifyCount, 0);
      h.controller.dispose();
    });
  });

  await checkAsync('Fake-clock recovery cancellation on newer epoch, disconnect, and dispose leaves zero leaked timers or stale overrides', async () => {
    await withFakeClock(async ({ advanceBy, flush, pendingCount }) => {
      // Case A: stale in-flight getRoom rejection after disconnect + reconnect cannot clear new connection timer
      const oldGetGate = deferred<HarnessRoom>();
      let call = 0;
      const hConnRace = createHarness({
        userId: 'user-c',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 100,
        maxRetryDelayMs: 400,
        maxRecoveryAttempts: 3,
        random: () => 1,
        onGetRoom: () => {
          call += 1;
          if (call === 1) return oldGetGate.promise;
          if (call === 2) return Promise.reject(new Error('transient conn 2'));
          return Promise.resolve({ ...mkRoom('user-d', 3), hostSeq: 1, hostPubkey: 'pk-d-3' });
        }
      });

      // Connection 1 starts pending getRoom
      hConnRace.setStatus('connected');
      hConnRace.controller.handleStatusChange('connected');
      await flush();
      // Drop and reconnect -> arms retry timer on connection 2 after call #2 rejects transiently
      hConnRace.setStatus('reconnecting');
      hConnRace.controller.handleStatusChange('reconnecting');
      hConnRace.setStatus('connected');
      hConnRace.controller.handleStatusChange('connected');
      await flush();
      assert.equal(pendingCount(), 1);
      assert.equal(hConnRace.controller.isRecoveryPending(), true);

      // Late permanent rejection from stale connection 1 must NOT cancel connection 2 timer or mark expired
      oldGetGate.reject(new Error('Room not found or expired'));
      await flush();
      assert.equal(pendingCount(), 1);
      assert.equal(hConnRace.expiredErrors.length, 0);

      // Advance fake clock 100ms -> connection 2 retry recovers epoch 3 cleanly
      await advanceBy(100);
      assert.equal(hConnRace.controller.getRoom().hostId, 'user-d');
      assert.equal(hConnRace.controller.getRoom().hostEpoch, 3);
      assert.equal(hConnRace.controller.isAuthorityVerified(), true);
      assert.equal(pendingCount(), 0);
      hConnRace.controller.dispose();

      // Case B: higher epoch via applyAuthoritativeRoom cancels pending host_key retry timer cleanly
      const hEpochCancel = createHarness({
        userId: 'user-b',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 100,
        maxRetryDelayMs: 400,
        maxRecoveryAttempts: 3,
        onClaimHost: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
        onRegisterHostPubKey: async () => {
          throw new Error('503 transient');
        }
      });
      await hEpochCancel.controller.attemptHostClaim();
      await flush();
      assert.equal(pendingCount(), 1);
      hEpochCancel.controller.applyAuthoritativeRoom({ ...mkRoom('user-c', 4), hostSeq: 0, hostPubkey: 'pk-c-4' });
      assert.equal(pendingCount(), 0);
      assert.equal(hEpochCancel.controller.isRecoveryPending(), false);
      await advanceBy(5_000);
      assert.equal(hEpochCancel.registerKeyCalls.length, 1);
      assert.equal(hEpochCancel.controller.getRoom().hostEpoch, 4);
      hEpochCancel.controller.dispose();

      // Case C: dispose clears pending timer cleanly
      const hDisp = createHarness({
        userId: 'user-b',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 100,
        onGetRoom: async () => Promise.reject(new Error('transient'))
      });
      hDisp.setStatus('connected');
      hDisp.controller.handleStatusChange('connected');
      await flush();
      assert.equal(pendingCount(), 1);
      hDisp.controller.dispose();
      assert.equal(pendingCount(), 0);
      await advanceBy(5_000);
      assert.equal(hDisp.stats().getRoomCalls, 1);

      // Case D: reconnect recovery that falls back to host_key still completes deferred heartbeat + onRequestState
      let reconRegCalls = 0;
      const hConnHostKey = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: 'pk-b-2' },
        retryDelayMs: 100,
        maxRetryDelayMs: 400,
        maxRecoveryAttempts: 3,
        random: () => 1.0,
        onGetRoom: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
        onRegisterHostPubKey: async (_rid, pubkey, epoch) => {
          reconRegCalls += 1;
          if (reconRegCalls === 1) throw new Error('503 transient during reconnect key sync');
          return { ...mkRoom('user-b', epoch), hostSeq: 0, hostPubkey: pubkey };
        }
      });
      hConnHostKey.controller.handleStatusChange('connected');
      hConnHostKey.setStatus('reconnecting');
      hConnHostKey.controller.handleStatusChange('reconnecting');
      hConnHostKey.setStatus('connected');
      hConnHostKey.controller.handleStatusChange('connected');
      await flush();
      assert.equal(hConnHostKey.controller.isAuthorityVerified(), false);
      assert.equal(hConnHostKey.stats().heartbeatCalls, 0);
      assert.equal(hConnHostKey.stats().requestStateCount, 0);
      await advanceBy(100);
      assert.equal(hConnHostKey.controller.isAuthorityVerified(), true);
      assert.equal(hConnHostKey.stats().heartbeatCalls, 1);
      assert.equal(hConnHostKey.stats().requestStateCount, 1);
      hConnHostKey.controller.dispose();
    });
  });

  console.log('\n7d. ISS-07A.3 Stale Host-Claim Completion, Deferred Sync Handshake & Terminal Cleanup');

  const EXPECTED_SECTION_7D_TESTS = 7;
  let section7dCompleted = 0;
  let suiteCompleted = false;
  process.once('beforeExit', () => {
    if (!suiteCompleted) {
      console.error('FAIL: UX remediation test suite drained event loop before reaching completion summary');
      process.exit(1);
    }
  });

  await checkAsync('Stale attemptHostClaim resolution across disconnect+reconnect never invalidates new reconcile, snapshot, recovery budget, or claimInFlight', async () => {
    await withFakeClock(async ({ advanceBy, flush, scheduledDelays, pendingCount }) => {
      // Subcase A: stale connGen=0 claim resolving while connGen=2 reconcileRoomInternal("connected") is in flight
      const claimGate1 = deferred<HarnessRoom>();
      const getGate2 = deferred<HarnessRoom>();
      let getCall = 0;
      const hInFlight = createHarness({
        userId: 'user-b',
        clientId: 'cid-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: () => claimGate1.promise,
        onGetRoom: () => {
          getCall += 1;
          return getGate2.promise;
        }
      });

      const staleClaimP = hInFlight.controller.attemptHostClaim();
      await flush();
      // Disconnect (connGen=1) -> reconnect (connGen=2), starting new reconcileRoomInternal('connected')
      hInFlight.setStatus('reconnecting');
      hInFlight.controller.handleStatusChange('reconnecting');
      hInFlight.setStatus('connected');
      hInFlight.controller.handleStatusChange('connected');
      await flush();
      assert.equal(getCall, 1);
      assert.equal(hInFlight.controller.isRecoveryPending(), true);

      // Resolve obsolete connGen=0 claim while connGen=2 reconcile is awaiting getRoom()
      claimGate1.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      assert.equal(await staleClaimP, null);
      await flush();

      // Must NOT apply obsolete snapshot, register keys, announce host, or abort connGen=2 reconcile
      assert.equal(hInFlight.controller.getRoom().hostId, 'user-a');
      assert.equal(hInFlight.controller.getRoom().hostEpoch, 1);
      assert.equal(hInFlight.controller.isAuthorityVerified(), false);
      assert.equal(hInFlight.registerKeyCalls.length, 0);
      assert.equal(hInFlight.stats().notifyCount, 0);
      assert.equal(hInFlight.controller.isRecoveryPending(), true);

      // New connGen=2 getRoom() still succeeds cleanly without becoming obsolete
      getGate2.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      assert.equal(await hInFlight.controller.reconcileRoom('connected'), true);
      assert.equal(hInFlight.controller.getRoom().hostId, 'user-b');
      assert.equal(hInFlight.controller.getRoom().hostEpoch, 2);
      assert.equal(hInFlight.controller.isAuthorityVerified(), true);
      assert.equal(hInFlight.controller.isHost(), true);
      assert.equal(hInFlight.registerKeyCalls.length, 1);
      assert.equal(hInFlight.stats().notifyCount, 1);
      assert.equal(hInFlight.stats().heartbeatCalls, 1);
      assert.equal(hInFlight.stats().requestStateCount, 1);
      hInFlight.controller.dispose();

      // Subcase B: stale connGen=0 claim resolving while connGen=2 has armed recoveryTimer preserves timer & budget
      scheduledDelays.length = 0;
      const claimGateTimer = deferred<HarnessRoom>();
      let timerGetCall = 0;
      const hTimer = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 100,
        maxRetryDelayMs: 800,
        maxRecoveryAttempts: 4,
        random: () => 1.0,
        onClaimHost: () => claimGateTimer.promise,
        onGetRoom: async () => {
          timerGetCall += 1;
          if (timerGetCall <= 2) throw new Error('503 transient outage');
          return { ...mkRoom('user-c', 3), hostSeq: 1, hostPubkey: 'pk-c-3' };
        }
      });
      const timerClaimP = hTimer.controller.attemptHostClaim();
      hTimer.setStatus('reconnecting');
      hTimer.controller.handleStatusChange('reconnecting');
      hTimer.setStatus('connected');
      hTimer.controller.handleStatusChange('connected');
      await flush(); // get #1 fails -> schedules 100ms
      await advanceBy(100); // get #2 fails -> schedules 200ms (budget=2 used)
      assert.deepEqual(scheduledDelays, [100, 200]);
      assert.equal(pendingCount(), 1);

      // Resolve old connGen=0 claim while 200ms timer is armed: timer & budget MUST survive untouched
      claimGateTimer.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      assert.equal(await timerClaimP, null);
      assert.equal(pendingCount(), 1);
      assert.equal(hTimer.controller.getRoom().hostEpoch, 1);
      assert.equal(hTimer.controller.isRecoveryPending(), true);
      assert.deepEqual(scheduledDelays, [100, 200]);

      await advanceBy(200);
      assert.equal(pendingCount(), 0);
      assert.equal(hTimer.controller.getRoom().hostId, 'user-c');
      assert.equal(hTimer.controller.getRoom().hostEpoch, 3);
      assert.equal(hTimer.controller.isAuthorityVerified(), true);
      assert.equal(hTimer.stats().heartbeatCalls, 1);
      assert.equal(hTimer.stats().requestStateCount, 1);
      hTimer.controller.dispose();

      // Subcase C: late valid claim commits after connGen=2 already reconciled epoch 1 -> triggers fresh reconcile
      const lateGate = deferred<HarnessRoom>();
      let lateGetCalls = 0;
      const hLateCommit = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: () => lateGate.promise,
        onGetRoom: async () => {
          lateGetCalls += 1;
          if (lateGetCalls === 1) return { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' };
          return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
        }
      });
      const lateP = hLateCommit.controller.attemptHostClaim();
      hLateCommit.setStatus('reconnecting');
      hLateCommit.controller.handleStatusChange('reconnecting');
      hLateCommit.setStatus('connected');
      hLateCommit.controller.handleStatusChange('connected');
      await flush();
      assert.equal(lateGetCalls, 1);
      assert.equal(hLateCommit.controller.isAuthorityVerified(), true);
      assert.equal(hLateCommit.controller.isHost(), false);

      // Late server-side claim resolves -> connGen=2 reconciles server state through getRoom(), not obsolete snapshot
      lateGate.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      assert.equal(await lateP, null);
      await flush();
      assert.equal(lateGetCalls, 2);
      assert.equal(hLateCommit.controller.isAuthorityVerified(), true);
      assert.equal(hLateCommit.controller.isHost(), true);
      assert.equal(hLateCommit.controller.getRoom().hostEpoch, 2);
      assert.equal(hLateCommit.registerKeyCalls.length, 1);
      assert.equal(hLateCommit.stats().notifyCount, 1);
      hLateCommit.controller.dispose();

      // Subcase D: stale claimGate1 resolving while connGen=2 has a newer active claimInFlight cannot clear or duplicate claimInFlight
      const oldClaimD = deferred<HarnessRoom>();
      const newClaimD = deferred<HarnessRoom>();
      let claimDCalls = 0;
      const hClaimId = createHarness({
        userId: 'user-b',
        clientId: 'cid-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: () => {
          claimDCalls += 1;
          return claimDCalls === 1 ? oldClaimD.promise : newClaimD.promise;
        },
        onGetRoom: async () => ({ ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' })
      });
      const pOldD = hClaimId.controller.attemptHostClaim();
      hClaimId.setStatus('reconnecting');
      hClaimId.controller.handleStatusChange('reconnecting');
      hClaimId.setStatus('connected');
      hClaimId.controller.handleStatusChange('connected');
      await flush();
      // Satisfy presence -> tick #1 sets hostMissing=1; tick #2 starts connGen=2 claimInFlight (#2) without awaiting newClaimD
      hClaimId.controller.handlePresenceChange([mkPeer('user-b', 'cid-b', 1000)]);
      hClaimId.setPeers([mkPeer('user-b', 'cid-b', 1000)]);
      await hClaimId.controller.tickMonitor();
      const tickP = hClaimId.controller.tickMonitor();
      await flush();
      assert.equal(claimDCalls, 2);

      // Old claim resolves while new claimInFlight (#2) is still pending: neither immediate getRoom nor duplicate claimHost runs
      oldClaimD.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      assert.equal(await pOldD, null);
      await flush();
      assert.equal(hClaimId.stats().getRoomCalls, 1);
      assert.equal(hClaimId.controller.getRoom().hostEpoch, 1);

      const pDedupD = hClaimId.controller.attemptHostClaim();
      assert.equal(claimDCalls, 2); // new claimInFlight was NOT cleared by old finally block

      newClaimD.resolve({ ...mkRoom('user-b', 3), hostSeq: 0, hostPubkey: null });
      await Promise.all([tickP, pDedupD]);
      assert.equal(hClaimId.controller.getRoom().hostEpoch, 3);
      assert.equal(hClaimId.controller.isHost(), true);
      hClaimId.controller.dispose();
    });
    section7dCompleted += 1;
  });

  await checkAsync('Late stale claim signals trigger bounded post-settlement convergence across active reconcile, active claim, superseded ops, multiple claims, and disconnect/dispose', async () => {
    await withFakeClock(async ({ advanceBy, flush, pendingCount }) => {
      // Case A: stale connGen=0 claim (epoch 2) resolves while connGen=2 reconcile is awaiting heartbeat on epoch 1
      const staleGateA = deferred<HarnessRoom>();
      const hbGateA = deferred<void>();
      let getNumA = 0;
      let hbNumA = 0;
      const hA = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: () => staleGateA.promise,
        onGetRoom: async () => {
          getNumA += 1;
          if (getNumA === 1) return { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' };
          return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
        },
        onHeartbeat: () => {
          hbNumA += 1;
          if (hbNumA === 1) return hbGateA.promise;
          return Promise.resolve();
        }
      });
      const oldClaimA = hA.controller.attemptHostClaim();
      hA.setStatus('reconnecting');
      hA.controller.handleStatusChange('reconnecting');
      hA.setStatus('connected');
      hA.controller.handleStatusChange('connected');
      await flush();
      assert.equal(getNumA, 1);
      assert.equal(hbNumA, 1); // awaiting hbGateA inside finishDeferredConnectSync

      staleGateA.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      assert.equal(await oldClaimA, null);
      await flush();
      // Must NOT interrupt active epoch-1 reconcile or mutate snapshot yet
      assert.equal(getNumA, 1);
      assert.equal(hA.controller.getRoom().hostEpoch, 1);
      assert.equal(hA.controller.isRecoveryPending(), true);

      // Once heartbeat finishes, post-settlement convergence fetches epoch 2 and verifies host key cleanly
      hbGateA.resolve();
      await flush();
      assert.equal(getNumA, 2);
      assert.equal(hA.controller.getRoom().hostId, 'user-b');
      assert.equal(hA.controller.getRoom().hostEpoch, 2);
      assert.equal(hA.controller.isHost(), true);
      assert.equal(hA.controller.isAuthorityVerified(), true);
      assert.equal(hA.stats().requestStateCount, 1);
      assert.equal(hA.stats().notifyCount, 1);
      assert.equal(hA.controller.isRecoveryPending(), false);
      hA.controller.dispose();

      // Case B: stale connGen=0 claim (epoch 2) resolves while connGen=2 claimInFlight rejects 'Current host is still active' -> converges cleanly
      const oldGateB = deferred<HarnessRoom>();
      const newGateB = deferred<HarnessRoom>();
      let cB = 0;
      let gB = 0;
      const hB = createHarness({
        userId: 'user-b',
        clientId: 'cid-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: () => {
          cB += 1;
          return cB === 1 ? oldGateB.promise : newGateB.promise;
        },
        onGetRoom: async () => {
          gB += 1;
          if (gB === 1) return { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' };
          return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
        }
      });
      const oldClaimB = hB.controller.attemptHostClaim();
      hB.setStatus('reconnecting');
      hB.controller.handleStatusChange('reconnecting');
      hB.setStatus('connected');
      hB.controller.handleStatusChange('connected');
      await flush();
      hB.controller.handlePresenceChange([mkPeer('user-b', 'cid-b', 1000)]);
      hB.setPeers([mkPeer('user-b', 'cid-b', 1000)]);
      await hB.controller.tickMonitor();
      const tickPB = hB.controller.tickMonitor(); // starts newGateB
      await flush();
      assert.equal(cB, 2);

      // Old claim commits epoch 2 while newGateB is pending
      oldGateB.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      assert.equal(await oldClaimB, null);
      await flush();
      assert.equal(gB, 1); // still waiting on newGateB

      // New claim fails 'Current host is still active' (e.g. own heartbeat kept server active): convergence fetches epoch 2!
      newGateB.reject(new Error('Current host is still active'));
      await tickPB;
      await flush();
      assert.equal(gB, 2);
      assert.equal(hB.controller.getRoom().hostEpoch, 2);
      assert.equal(hB.controller.isHost(), true);
      assert.equal(hB.controller.isAuthorityVerified(), true);
      hB.controller.dispose();

      // Case C: superseded reconcile taskA settling while taskB is active cannot prematurely flush/clear queued convergence
      const oldClaimC = deferred<HarnessRoom>();
      const getAGate = deferred<HarnessRoom>();
      const getBGate = deferred<HarnessRoom>();
      let gC = 0;
      const hC = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: () => oldClaimC.promise,
        onGetRoom: () => {
          gC += 1;
          if (gC === 1) return getAGate.promise;
          if (gC === 2) return getBGate.promise;
          return Promise.resolve({ ...mkRoom('user-c', 2), hostSeq: 1, hostPubkey: 'pk-c-2' });
        }
      });
      const oldClaimCP = hC.controller.attemptHostClaim();
      hC.setStatus('reconnecting');
      hC.controller.handleStatusChange('reconnecting');
      hC.setStatus('connected');
      hC.controller.handleStatusChange('connected'); // starts taskA (gC=1)
      await flush();
      const hostEventP = hC.controller.handleHostEvent(); // supersedes taskA with taskB (gC=2)
      await flush();
      assert.equal(gC, 2);

      // Signal stale claim epoch 2 while taskA & taskB are running
      oldClaimC.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      assert.equal(await oldClaimCP, null);

      // Obsolete taskA resolves stale epoch 1 FIRST -> must NOT trigger extra getRoom while taskB is active
      getAGate.resolve({ ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' });
      await flush();
      assert.equal(gC, 2);

      // TaskB fails/resolves epoch 1 -> post-settlement runs gC=3 and adopts epoch 2 cleanly!
      getBGate.resolve({ ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' });
      await hostEventP;
      await flush();
      assert.equal(gC, 3);
      assert.equal(hC.controller.getRoom().hostId, 'user-c');
      assert.equal(hC.controller.getRoom().hostEpoch, 2);
      assert.equal(hC.controller.isAuthorityVerified(), true);
      hC.controller.dispose();

      // Case D: multiple stale claim completions coalesce to highest signaled epoch and run single post-settlement getRoom
      const gate1 = deferred<HarnessRoom>();
      const gate2 = deferred<HarnessRoom>();
      const gate3 = deferred<HarnessRoom>();
      const hbFinalGate = deferred<void>();
      let gCoal = 0;
      let hbCoal = 0;
      const hCoal = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: (idx) => (idx === 1 ? gate1.promise : idx === 2 ? gate2.promise : gate3.promise),
        onGetRoom: async () => {
          gCoal += 1;
          if (gCoal <= 3) return { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' };
          return { ...mkRoom('user-d', 4), hostSeq: 2, hostPubkey: 'pk-d-4' };
        },
        onHeartbeat: () => {
          hbCoal += 1;
          return hbCoal === 3 ? hbFinalGate.promise : Promise.resolve();
        }
      });
      const pc1 = hCoal.controller.attemptHostClaim(); // connGen 0
      hCoal.setStatus('reconnecting');
      hCoal.controller.handleStatusChange('reconnecting');
      hCoal.setStatus('connected');
      hCoal.controller.handleStatusChange('connected'); // connGen 2 -> gCoal=1, hbCoal=1
      await flush();
      const pc2 = hCoal.controller.attemptHostClaim(); // connGen 2
      hCoal.setStatus('reconnecting');
      hCoal.controller.handleStatusChange('reconnecting');
      hCoal.setStatus('connected');
      hCoal.controller.handleStatusChange('connected'); // connGen 4 -> gCoal=2, hbCoal=2
      await flush();
      const pc3 = hCoal.controller.attemptHostClaim(); // connGen 4
      hCoal.setStatus('reconnecting');
      hCoal.controller.handleStatusChange('reconnecting');
      hCoal.setStatus('connected');
      hCoal.controller.handleStatusChange('connected'); // connGen 6 -> gCoal=3, hbCoal=3 (held on hbFinalGate)
      await flush();
      assert.equal(gCoal, 3);

      // Signal increasing then smaller epochs (2 -> 4 -> 3) while connGen=6 is awaiting hbFinalGate
      gate1.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      gate2.resolve({ ...mkRoom('user-c', 4), hostSeq: 0, hostPubkey: null });
      gate3.resolve({ ...mkRoom('user-b', 3), hostSeq: 0, hostPubkey: null });
      await Promise.all([pc1, pc2, pc3]);
      assert.equal(gCoal, 3);

      // Settling hbFinalGate triggers ONE coalesced post-settlement getRoom fetching epoch 4
      hbFinalGate.resolve();
      await flush();
      assert.equal(gCoal, 4);
      assert.equal(hCoal.controller.getRoom().hostEpoch, 4);
      assert.equal(hCoal.controller.getRoom().hostId, 'user-d');
      assert.equal(hCoal.controller.isAuthorityVerified(), true);
      hCoal.controller.dispose();

      // Case E: disconnect and dispose cancel queued post-settlement convergence cleanly
      const oldGateE = deferred<HarnessRoom>();
      const hbGateE = deferred<void>();
      let gE = 0;
      const hE = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: () => oldGateE.promise,
        onGetRoom: async () => {
          gE += 1;
          return { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' };
        },
        onHeartbeat: () => hbGateE.promise
      });
      const oldClaimE = hE.controller.attemptHostClaim();
      hE.setStatus('reconnecting');
      hE.controller.handleStatusChange('reconnecting');
      hE.setStatus('connected');
      hE.controller.handleStatusChange('connected');
      await flush();
      oldGateE.resolve({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null });
      await oldClaimE;
      // Disconnect before hbGateE resolves -> must cancel queued convergence
      hE.setStatus('offline');
      hE.controller.handleStatusChange('offline');
      hbGateE.resolve();
      await flush();
      assert.equal(gE, 1);
      assert.equal(hE.controller.isRecoveryPending(), false);
      assert.equal(pendingCount(), 0);
      hE.controller.dispose();
    });
    section7dCompleted += 1;
  });

  await checkAsync('Stale attemptHostClaim rejections (claimHost & registerHostPubKey) do not mutate or expire newer connection', async () => {
    await withFakeClock(async ({ advanceBy, flush, pendingCount }) => {
      // Case A: stale claimHost() rejects with Room not found or expired after disconnect+reconnect
      const oldRejectGate = deferred<HarnessRoom>();
      let cIdx = 0;
      const hRejClaim = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 100,
        maxRetryDelayMs: 400,
        maxRecoveryAttempts: 3,
        random: () => 1.0,
        onClaimHost: () => {
          cIdx += 1;
          return oldRejectGate.promise;
        },
        onGetRoom: async () => {
          throw new Error('503 transient reconnect');
        }
      });
      const pRej1 = hRejClaim.controller.attemptHostClaim();
      hRejClaim.setStatus('reconnecting');
      hRejClaim.controller.handleStatusChange('reconnecting');
      hRejClaim.setStatus('connected');
      hRejClaim.controller.handleStatusChange('connected');
      await flush();
      assert.equal(pendingCount(), 1);

      oldRejectGate.reject(new Error('Room not found or expired'));
      assert.equal(await pRej1, null);
      await flush();
      assert.equal(hRejClaim.expiredErrors.length, 0);
      assert.equal(pendingCount(), 1);
      assert.equal(hRejClaim.controller.isRecoveryPending(), true);
      hRejClaim.controller.dispose();

      // Case B: stale post-claim registerHostPubKey() rejects with Room not found or expired after disconnect+reconnect
      const oldRegGate = deferred<HarnessRoom>();
      let reconnectGet = 0;
      const hRejReg = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
        onRegisterHostPubKey: (_rid, pubkey, epoch) => {
          if (reconnectGet === 0) return oldRegGate.promise;
          return Promise.resolve({ ...mkRoom('user-b', epoch), hostSeq: 0, hostPubkey: pubkey });
        },
        onGetRoom: async () => {
          reconnectGet += 1;
          return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
        }
      });
      const pPostReg = hRejReg.controller.attemptHostClaim();
      await flush(); // claimHost resolved for epoch 2, now awaiting oldRegGate
      hRejReg.setStatus('reconnecting');
      hRejReg.controller.handleStatusChange('reconnecting');
      hRejReg.setStatus('connected');
      hRejReg.controller.handleStatusChange('connected');
      await hRejReg.controller.reconcileRoom('connected');
      assert.equal(hRejReg.controller.isAuthorityVerified(), true);
      assert.equal(hRejReg.controller.isHost(), true);

      // Late rejection on connGen=0 registerHostPubKey MUST NOT revoke connGen=2 verified authority or fire expiry
      oldRegGate.reject(new Error('Room not found or expired'));
      assert.equal(await pPostReg, null);
      await flush();
      assert.equal(hRejReg.controller.isAuthorityVerified(), true);
      assert.equal(hRejReg.controller.isHost(), true);
      assert.equal(hRejReg.expiredErrors.length, 0);
      hRejReg.controller.dispose();
    });
    section7dCompleted += 1;
  });

  await checkAsync('finishDeferredConnectSync preserves pending state request across concurrent host events, reversed completion order, heartbeat rejection, and disconnect/disposal', async () => {
    await withFakeClock(async ({ flush }) => {
      // Subcase A: concurrent handleHostEvent during heartbeat completes deferred requestState exactly once (hbGate1 finishes first)
      const hbGate1 = deferred<void>();
      const hbGate2 = deferred<void>();
      let getNum = 0;
      let hbNum = 0;
      const hDeferred = createHarness({
        userId: 'user-c',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onGetRoom: async () => {
          getNum += 1;
          if (getNum === 1) return { ...mkRoom('user-b', 2), hostSeq: 2, hostPubkey: 'pk-b-2' };
          return { ...mkRoom('user-d', 3), hostSeq: 5, hostPubkey: 'pk-d-3' };
        },
        onHeartbeat: () => {
          hbNum += 1;
          return hbNum === 1 ? hbGate1.promise : hbGate2.promise;
        }
      });

      hDeferred.setStatus('connected');
      hDeferred.controller.handleStatusChange('connected');
      await flush();
      assert.equal(hbNum, 1);
      assert.equal(hDeferred.stats().requestStateCount, 0);

      // Superseding host event arrives while reconcile #1 is awaiting heartbeat #1
      const hostP = hDeferred.controller.handleHostEvent();
      await flush();
      assert.equal(getNum, 2);
      assert.equal(hbNum, 2);
      assert.equal(hDeferred.stats().requestStateCount, 0);

      // Obsolete heartbeat #1 finishes first -> MUST NOT emit requestState or clear pendingConnectSync
      hbGate1.resolve();
      await flush();
      assert.equal(hDeferred.stats().requestStateCount, 0);

      // Superseding heartbeat #2 finishes -> completes deferred requestState exactly once!
      hbGate2.resolve();
      assert.equal(await hostP, true);
      assert.equal(hDeferred.stats().requestStateCount, 1);
      assert.equal(hDeferred.controller.getRoom().hostEpoch, 3);

      // Subsequent host event does not re-emit deferred requestState
      assert.equal(await hDeferred.controller.handleHostEvent(), true);
      assert.equal(hDeferred.stats().requestStateCount, 1);
      hDeferred.controller.dispose();

      // Subcase B: reversed completion order (superseding hbGate2 resolves BEFORE obsolete hbGate1 rejects/resolves) -> strictly once!
      const revHb1 = deferred<void>();
      const revHb2 = deferred<void>();
      let revGet = 0;
      let revHbNum = 0;
      const hRev = createHarness({
        userId: 'user-c',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onGetRoom: async () => {
          revGet += 1;
          if (revGet === 1) return { ...mkRoom('user-b', 2), hostSeq: 2, hostPubkey: 'pk-b-2' };
          return { ...mkRoom('user-d', 3), hostSeq: 5, hostPubkey: 'pk-d-3' };
        },
        onHeartbeat: () => {
          revHbNum += 1;
          return revHbNum === 1 ? revHb1.promise : revHb2.promise;
        }
      });
      hRev.setStatus('connected');
      hRev.controller.handleStatusChange('connected');
      await flush();
      const revHostP = hRev.controller.handleHostEvent();
      await flush();
      revHb2.resolve();
      assert.equal(await revHostP, true);
      assert.equal(hRev.stats().requestStateCount, 1);
      revHb1.resolve();
      await flush();
      assert.equal(hRev.stats().requestStateCount, 1);
      hRev.controller.dispose();

      // Subcase C: heartbeat rejection mid-handoff (both obsolete reject and active reject) still dispatches exactly once
      const errHb1 = deferred<void>();
      let errHbCalls = 0;
      let errGetCalls = 0;
      const hHbErr = createHarness({
        userId: 'user-c',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onGetRoom: async () => {
          errGetCalls += 1;
          return { ...mkRoom('user-b', 1 + errGetCalls), hostSeq: 1, hostPubkey: `pk-${errGetCalls}` };
        },
        onHeartbeat: () => {
          errHbCalls += 1;
          if (errHbCalls === 1) return errHb1.promise;
          return Promise.reject(new Error('heartbeat HTTP 503 non-fatal'));
        }
      });
      hHbErr.setStatus('connected');
      hHbErr.controller.handleStatusChange('connected');
      await flush();
      const hostErrP = hHbErr.controller.handleHostEvent();
      await flush();
      errHb1.reject(new Error('old heartbeat failed'));
      await flush();
      assert.equal(await hostErrP, true);
      assert.equal(hHbErr.controller.isAuthorityVerified(), true);
      assert.equal(hHbErr.stats().requestStateCount, 1);
      hHbErr.controller.dispose();

      // Subcase D: disconnect and dispose mid-heartbeat both suppress onRequestState
      const hbDiscGate = deferred<void>();
      const hDiscHb = createHarness({
        userId: 'user-c',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onGetRoom: async () => ({ ...mkRoom('user-b', 2), hostSeq: 2, hostPubkey: 'pk-b-2' }),
        onHeartbeat: () => hbDiscGate.promise
      });
      hDiscHb.setStatus('connected');
      hDiscHb.controller.handleStatusChange('connected');
      await flush();
      hDiscHb.setStatus('reconnecting');
      hDiscHb.controller.handleStatusChange('reconnecting');
      hbDiscGate.resolve();
      await flush();
      assert.equal(hDiscHb.stats().requestStateCount, 0);
      hDiscHb.controller.dispose();

      const hbDispGate = deferred<void>();
      const hDispHb = createHarness({
        userId: 'user-c',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onGetRoom: async () => ({ ...mkRoom('user-b', 2), hostSeq: 2, hostPubkey: 'pk-b-2' }),
        onHeartbeat: () => hbDispGate.promise
      });
      hDispHb.setStatus('connected');
      hDispHb.controller.handleStatusChange('connected');
      await flush();
      hDispHb.controller.dispose();
      hbDispGate.resolve();
      await flush();
      assert.equal(hDispHb.stats().requestStateCount, 0);
    });
    section7dCompleted += 1;
  });

  await checkAsync('Terminal claim errors (expired and permanent_auth) fail closed, clear pendingConnectSync, and emit zero retries', async () => {
    await withFakeClock(async ({ advanceBy, flush, pendingCount }) => {
      // Case A: post-claim registerHostPubKey fails with expired while pendingConnectSync was armed
      let postExpGet = 0;
      const hPostExp = createHarness({
        userId: 'user-b',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 50,
        maxRecoveryAttempts: 3,
        onGetRoom: async () => {
          postExpGet += 1;
          if (postExpGet === 1) return Promise.reject(new Error('503 transient'));
          return { ...mkRoom('user-c', 2), hostSeq: 0, hostPubkey: 'pk-c-2' };
        },
        onClaimHost: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
        onRegisterHostPubKey: async () => {
          throw new Error('Room not found or expired');
        }
      });
      hPostExp.setStatus('connected');
      hPostExp.controller.handleStatusChange('connected'); // arms pendingConnectSync & 50ms retry
      await flush();
      assert.equal(pendingCount(), 1);
      await hPostExp.controller.attemptHostClaim();
      assert.equal(hPostExp.controller.isAuthorityVerified(), false);
      assert.equal(hPostExp.controller.isHost(), false);
      assert.equal(hPostExp.controller.canControl(), false);
      assert.equal(hPostExp.controller.isRecoveryPending(), false);
      assert.equal(pendingCount(), 0);
      assert.deepEqual(hPostExp.expiredErrors, ['This room has expired.']);
      await advanceBy(5_000);
      assert.equal(postExpGet, 1);

      // Follow-up host event reconciles valid epoch 2 cleanly and confirms stale pendingConnectSync was cleared
      assert.equal(await hPostExp.controller.handleHostEvent(), true);
      assert.equal(hPostExp.stats().requestStateCount, 0);
      hPostExp.controller.dispose();

      // Case B: direct claimHost() rejection with permanent_auth ('Not a member of this room') clears authority & pendingConnectSync without onRoomExpired
      let authGet = 0;
      const hPermClaim = createHarness({
        userId: 'user-b',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 50,
        onGetRoom: async () => {
          authGet += 1;
          if (authGet === 1) return Promise.reject(new Error('503 transient'));
          return { ...mkRoom('user-c', 2), hostSeq: 0, hostPubkey: 'pk-c-2' };
        },
        onClaimHost: async () => {
          throw Object.assign(new Error('Not a member of this room'), { status: 403 });
        }
      });
      hPermClaim.setStatus('connected');
      hPermClaim.controller.handleStatusChange('connected');
      await flush();
      assert.equal(pendingCount(), 1);
      await hPermClaim.controller.attemptHostClaim();
      assert.equal(hPermClaim.controller.isAuthorityVerified(), false);
      assert.equal(hPermClaim.controller.canControl(), false);
      assert.equal(pendingCount(), 0);
      assert.equal(hPermClaim.expiredErrors.length, 0);
      await advanceBy(5_000);
      assert.equal(authGet, 1);
      // Follow-up host event must NOT emit stale deferred requestState
      assert.equal(await hPermClaim.controller.handleHostEvent(), true);
      assert.equal(hPermClaim.stats().requestStateCount, 0);
      hPermClaim.controller.dispose();

      // Case C: post-claim registerHostPubKey permanent_auth (403) also clears pendingConnectSync without expiry callback
      let postAuthGet = 0;
      const hPostAuth = createHarness({
        userId: 'user-b',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 50,
        onGetRoom: async () => {
          postAuthGet += 1;
          if (postAuthGet === 1) return Promise.reject(new Error('503 transient'));
          return { ...mkRoom('user-c', 2), hostSeq: 0, hostPubkey: 'pk-c-2' };
        },
        onClaimHost: async () => ({ ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null }),
        onRegisterHostPubKey: async () => {
          throw Object.assign(new Error('JWT expired'), { status: 401 });
        }
      });
      hPostAuth.setStatus('connected');
      hPostAuth.controller.handleStatusChange('connected');
      await flush();
      assert.equal(pendingCount(), 1);
      await hPostAuth.controller.attemptHostClaim();
      assert.equal(hPostAuth.controller.isAuthorityVerified(), false);
      assert.equal(pendingCount(), 0);
      assert.equal(hPostAuth.expiredErrors.length, 0);
      assert.equal(await hPostAuth.controller.handleHostEvent(), true);
      assert.equal(hPostAuth.stats().requestStateCount, 0);
      hPostAuth.controller.dispose();

      // Case D: non-terminal 'Current host is still active' leaves verified guest authority intact
      const hStillActive = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        onClaimHost: async () => {
          throw new Error('Current host is still active');
        }
      });
      await hStillActive.controller.attemptHostClaim();
      assert.equal(hStillActive.controller.isAuthorityVerified(), true);
      assert.equal(hStillActive.expiredErrors.length, 0);
      assert.equal(pendingCount(), 0);
      hStillActive.controller.dispose();
    });
    section7dCompleted += 1;
  });

  await checkAsync('Reconcile-mode final-retry ownership_mismatch performs one bounded read-only probe and adopts silent competing host', async () => {
    await withFakeClock(async ({ advanceBy, flush, scheduledDelays, pendingCount }) => {
      // Subcase A: silent competing claim (user-c epoch 3) caught by final read-only probe
      let gSilent = 0;
      let rSilent = 0;
      const hSilent = createHarness({
        userId: 'user-b',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: 'pk-b-2', hostOnly: true },
        retryDelayMs: 100,
        maxRetryDelayMs: 800,
        maxRecoveryAttempts: 4,
        random: () => 1.0,
        onGetRoom: async () => {
          gSilent += 1;
          if (gSilent <= 4) throw new Error('503 transient getRoom outage');
          if (gSilent === 5) return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null, hostOnly: true };
          return { ...mkRoom('user-c', 3), hostSeq: 4, hostPubkey: 'pk-c-3', hostOnly: true };
        },
        onRegisterHostPubKey: async () => {
          rSilent += 1;
          throw new Error('Only the current host can register a host key');
        }
      });
      hSilent.setStatus('connected');
      hSilent.controller.handleStatusChange('connected');
      await flush();
      await advanceBy(100 + 200 + 400);
      assert.equal(gSilent, 4);
      assert.equal(rSilent, 0);
      await advanceBy(800);
      assert.deepEqual(scheduledDelays, [100, 200, 400, 800]);
      assert.equal(gSilent, 6);
      assert.equal(rSilent, 1); // single registerHostPubKey failure on retry #4; zero extra registration attempts
      assert.equal(hSilent.controller.getRoom().hostId, 'user-c');
      assert.equal(hSilent.controller.getRoom().hostEpoch, 3);
      assert.equal(hSilent.controller.isAuthorityVerified(), true);
      assert.equal(hSilent.controller.isHost(), false);
      assert.equal(hSilent.controller.canControl(), false);
      assert.equal(hSilent.stats().notifyCount, 0);
      assert.equal(hSilent.stats().requestStateCount, 1);
      assert.equal(hSilent.controller.isRecoveryPending(), false);
      assert.equal(pendingCount(), 0);
      hSilent.controller.dispose();

      // Subcase B: self advanced to higher epoch (epoch 3) on final probe -> adopts epoch fail-closed without calling registerHostPubKey or looping
      let gSelfAdv = 0;
      let rSelfAdv = 0;
      const hSelfAdv = createHarness({
        userId: 'user-b',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' },
        retryDelayMs: 100,
        maxRetryDelayMs: 800,
        maxRecoveryAttempts: 4,
        random: () => 1.0,
        onGetRoom: async () => {
          gSelfAdv += 1;
          if (gSelfAdv <= 5) return { ...mkRoom('user-b', 2), hostSeq: 0, hostPubkey: null };
          return { ...mkRoom('user-b', 3), hostSeq: 0, hostPubkey: null };
        },
        onRegisterHostPubKey: async () => {
          rSelfAdv += 1;
          throw new Error('Stale host epoch; key registration rejected');
        }
      });
      hSelfAdv.setStatus('connected');
      hSelfAdv.controller.handleStatusChange('connected');
      await flush();
      await advanceBy(100 + 200 + 400 + 800);
      assert.equal(gSelfAdv, 6);
      assert.equal(rSelfAdv, 5);
      assert.equal(hSelfAdv.controller.getRoom().hostEpoch, 3);
      assert.equal(hSelfAdv.controller.isAuthorityVerified(), false);
      assert.equal(hSelfAdv.controller.isHost(), false);
      assert.equal(hSelfAdv.controller.isRecoveryPending(), false);
      await advanceBy(10_000);
      assert.equal(gSelfAdv, 6);
      assert.equal(rSelfAdv, 5);
      hSelfAdv.controller.dispose();
    });
    section7dCompleted += 1;
  });

  await checkAsync('Stale lower-epoch getRoom read never adopts stale state and recovers or terminates pendingConnectSync cleanly', async () => {
    await withFakeClock(async ({ advanceBy, flush, scheduledDelays, pendingCount }) => {
      // Subcase A: stale epoch 1 read during reconnect retries and converges cleanly once fresh epoch 3 arrives
      let gLag = 0;
      const hLag = createHarness({
        userId: 'user-b',
        initialStatus: 'connected',
        initialRoom: { ...mkRoom('user-c', 2), hostSeq: 1, hostPubkey: 'pk-c-2' },
        retryDelayMs: 100,
        maxRetryDelayMs: 800,
        maxRecoveryAttempts: 4,
        random: () => 1.0,
        onGetRoom: async () => {
          gLag += 1;
          if (gLag === 1) return { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' };
          return { ...mkRoom('user-d', 3), hostSeq: 2, hostPubkey: 'pk-d-3' };
        }
      });
      hLag.controller.handleStatusChange('connected');
      hLag.setStatus('reconnecting');
      hLag.controller.handleStatusChange('reconnecting');
      hLag.setStatus('connected');
      hLag.controller.handleStatusChange('connected');
      await flush();
      assert.equal(gLag, 1);
      assert.equal(hLag.controller.getRoom().hostEpoch, 2); // never regressed to epoch 1
      assert.equal(hLag.controller.getRoom().hostId, 'user-c');
      assert.equal(hLag.controller.isAuthorityVerified(), false);
      assert.equal(hLag.controller.isRecoveryPending(), true);
      assert.equal(pendingCount(), 1);

      await advanceBy(100);
      assert.equal(gLag, 2);
      assert.equal(hLag.controller.getRoom().hostEpoch, 3);
      assert.equal(hLag.controller.getRoom().hostId, 'user-d');
      assert.equal(hLag.controller.isAuthorityVerified(), true);
      assert.equal(hLag.stats().requestStateCount, 1);
      assert.equal(pendingCount(), 0);
      hLag.controller.dispose();

      // Subcase B: persistent stale epoch 1 reads exhaust cleanly and terminate pendingConnectSync
      scheduledDelays.length = 0;
      let gPersist = 0;
      const hPersist = createHarness({
        userId: 'user-b',
        initialStatus: 'reconnecting',
        initialRoom: { ...mkRoom('user-c', 2), hostSeq: 1, hostPubkey: 'pk-c-2' },
        retryDelayMs: 100,
        maxRetryDelayMs: 800,
        maxRecoveryAttempts: 4,
        random: () => 1.0,
        onGetRoom: async () => {
          gPersist += 1;
          if (gPersist <= 5) return { ...mkRoom('user-a', 1), hostSeq: 0, hostPubkey: 'pk-a-1' };
          return { ...mkRoom('user-c', 2), hostSeq: 1, hostPubkey: 'pk-c-2' };
        }
      });
      hPersist.setStatus('connected');
      hPersist.controller.handleStatusChange('connected');
      await flush();
      await advanceBy(100 + 200 + 400 + 800);
      assert.deepEqual(scheduledDelays, [100, 200, 400, 800]);
      assert.equal(gPersist, 5);
      assert.equal(hPersist.controller.isRecoveryPending(), false);
      assert.equal(pendingCount(), 0);
      assert.equal(hPersist.controller.isAuthorityVerified(), false);
      // Later external host event reconciles epoch 2 cleanly and confirms stale pendingConnectSync was cleared
      assert.equal(await hPersist.controller.handleHostEvent(), true);
      assert.equal(hPersist.stats().requestStateCount, 0);
      hPersist.controller.dispose();
    });
    section7dCompleted += 1;
  });

  check('Section 7d completed all regression checks', () => {
    assert.equal(section7dCompleted, EXPECTED_SECTION_7D_TESTS);
  });

  console.log('\n7e. ISS-07 / D5 Bounded Host Presence Selection & Reconnect Convergence');

  let section7eCompleted = 0;
  const EXPECTED_SECTION_7E_TESTS = 5;

  const mkPresencePeer = (clientId: string, userId: string, joinedAt: number): Peer => ({
    clientId,
    userId,
    nickname: userId,
    avatar: '🌸',
    joinedAt
  });

  const withMockWebRtcGlobals = async (fn: (stats: { getDisplayCalls: () => number }) => Promise<void>) => {
    const prevWindow = (globalThis as any).window;
    const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const prevPc = (globalThis as any).RTCPeerConnection;
    const prevMs = (globalThis as any).MediaStream;
    let displayCalls = 0;

    class ScopedTrack {
      id = 't-' + Math.random().toString(36).slice(2);
      enabled = true;
      readyState = 'live';
      muted = false;
      contentHint = '';
      private ls: Record<string, Function[]> = {};
      constructor(public kind: 'video' | 'audio') {}
      addEventListener(e: string, f: Function) { (this.ls[e] ??= []).push(f); }
      removeEventListener(e: string, f: Function) { this.ls[e] = (this.ls[e] || []).filter((x) => x !== f); }
      stop() { this.readyState = 'ended'; (this.ls['ended'] || []).forEach((f) => f()); }
      getSettings() { return { displaySurface: 'browser' }; }
    }
    class ScopedStream {
      id = 's-' + Math.random().toString(36).slice(2);
      constructor(private tracks: ScopedTrack[] = []) {}
      getTracks() { return [...this.tracks]; }
      getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
      getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
      addEventListener() {}
      removeEventListener() {}
    }
    class ScopedPc {
      connectionState: RTCPeerConnectionState = 'connected';
      iceConnectionState: RTCIceConnectionState = 'connected';
      signalingState: RTCSignalingState = 'stable';
      onicecandidate: any = null;
      onnegotiationneeded: any = null;
      ontrack: any = null;
      onconnectionstatechange: any = null;
      oniceconnectionstatechange: any = null;
      onicegatheringstatechange: any = null;
      localDescription: any = null;
      remoteDescription: any = null;
      senders: any[] = [];
      iceRestartCalls = 0;
      addTrack(track: any) { const s = { track, getParameters: () => ({ encodings: [{}] }), setParameters: async () => {} }; this.senders.push(s); return s; }
      removeTrack(s: any) { this.senders = this.senders.filter((x) => x !== s); }
      async getStats() { return new Map(); }
      async createOffer(opts?: any) { return { type: 'offer', sdp: opts?.iceRestart ? 'ice-restart' : 'offer' }; }
      async createAnswer() { return { type: 'answer', sdp: 'answer' }; }
      async setLocalDescription(d?: any) {
        const chosen = d || (this.remoteDescription?.type === 'offer' ? { type: 'answer', sdp: 'answer' } : { type: 'offer', sdp: 'local' });
        this.localDescription = chosen;
        this.signalingState = chosen.type === 'offer' ? 'have-local-offer' : 'stable';
      }
      async setRemoteDescription(d: any) { this.remoteDescription = d; this.signalingState = d?.type === 'offer' ? 'have-remote-offer' : 'stable'; }
      async addIceCandidate() {}
      restartIce() { this.iceRestartCalls++; }
      close() { this.connectionState = 'closed'; this.iceConnectionState = 'closed'; }
    }

    (globalThis as any).window = { isSecureContext: true };
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          async getDisplayMedia() {
            displayCalls++;
            return new ScopedStream([new ScopedTrack('video'), new ScopedTrack('audio')]);
          },
          async getUserMedia() {
            return new ScopedStream([new ScopedTrack('audio')]);
          }
        }
      },
      configurable: true
    });
    (globalThis as any).RTCPeerConnection = ScopedPc;
    (globalThis as any).MediaStream = ScopedStream;

    try {
      await fn({ getDisplayCalls: () => displayCalls });
    } finally {
      (globalThis as any).window = prevWindow;
      if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
      else delete (globalThis as any).navigator;
      (globalThis as any).RTCPeerConnection = prevPc;
      (globalThis as any).MediaStream = prevMs;
    }
  };

  check('resolveAuthoritativeHostClientId selects newest host across ascending Presence, ties deterministically, and fails closed on invalid inputs', () => {
    const oldPeer = mkPresencePeer('cid-old', 'user-host', 1000);
    const newPeer = mkPresencePeer('cid-new', 'user-host', 2000);
    const viewerPeer = mkPresencePeer('cid-viewer', 'user-viewer', 500);

    // 1. Ascending Presence order (old before new, as BaseTransport.setPeers sorts) picks newest
    const ascRes = resolveAuthoritativeHostClientId({
      peers: [viewerPeer, oldPeer, newPeer],
      hostId: 'user-host',
      authorityVerified: true
    });
    assert.deepEqual(ascRes, { clientId: 'cid-new', reason: 'resolved', candidateCount: 2 });

    // Reversed order produces identical winner
    const descRes = resolveAuthoritativeHostClientId({
      peers: [newPeer, oldPeer, viewerPeer],
      hostId: 'user-host',
      authorityVerified: true
    });
    assert.deepEqual(descRes, { clientId: 'cid-new', reason: 'resolved', candidateCount: 2 });

    // 2. Equal joinedAt tie breaks deterministically regardless of array order
    const tieA = mkPresencePeer('cid-alpha', 'user-host', 5000);
    const tieB = mkPresencePeer('cid-zeta', 'user-host', 5000);
    const tie1 = resolveAuthoritativeHostClientId({ peers: [tieA, tieB], hostId: 'user-host', authorityVerified: true });
    const tie2 = resolveAuthoritativeHostClientId({ peers: [tieB, tieA], hostId: 'user-host', authorityVerified: true });
    assert.equal(tie1.reason, 'resolved');
    assert.equal(tie1.clientId, 'cid-zeta');
    assert.equal(tie2.clientId, tie1.clientId);

    // 3. Absent host fails closed
    const absent = resolveAuthoritativeHostClientId({ peers: [viewerPeer], hostId: 'user-host', authorityVerified: true });
    assert.equal(absent.clientId, null);
    assert.equal(absent.reason, 'host-not-present');

    // 4. Unverified authority fails closed even with valid host present
    const unverified = resolveAuthoritativeHostClientId({ peers: [newPeer, viewerPeer], hostId: 'user-host', authorityVerified: false });
    assert.equal(unverified.clientId, null);
    assert.equal(unverified.reason, 'unverified-authority');

    // 5a. Empty / whitespace hostId fails closed
    assert.equal(resolveAuthoritativeHostClientId({ peers: [newPeer], hostId: '', authorityVerified: true }).reason, 'missing-host-id');
    assert.equal(resolveAuthoritativeHostClientId({ peers: [newPeer], hostId: '   ', authorityVerified: true }).reason, 'missing-host-id');

    // 5b. Multiple candidates with missing/malformed timestamps fail closed
    const badTs = { clientId: 'cid-bad', userId: 'user-host', nickname: 'H', avatar: '', joinedAt: Number.NaN } as Peer;
    const missingTs = { clientId: 'cid-missing', userId: 'user-host', nickname: 'H', avatar: '' } as unknown as Peer;
    assert.equal(resolveAuthoritativeHostClientId({ peers: [oldPeer, badTs], hostId: 'user-host', authorityVerified: true }).reason, 'malformed-host-presence');
    assert.equal(resolveAuthoritativeHostClientId({ peers: [oldPeer, missingTs], hostId: 'user-host', authorityVerified: true }).reason, 'ambiguous-host-presence');
    assert.equal(resolveAuthoritativeHostClientId({ peers: [missingTs, { ...missingTs, clientId: 'cid-missing-2' }], hostId: 'user-host', authorityVerified: true }).reason, 'ambiguous-host-presence');

    // 5c. Malformed host clientId or negative joinedAt fails closed
    assert.equal(resolveAuthoritativeHostClientId({ peers: [{ ...newPeer, clientId: '' }], hostId: 'user-host', authorityVerified: true }).reason, 'malformed-host-presence');
    assert.equal(resolveAuthoritativeHostClientId({ peers: [{ ...newPeer, joinedAt: -10 }], hostId: 'user-host', authorityVerified: true }).reason, 'malformed-host-presence');

    // 5d. Inconsistent Presence (conflicting userId for same clientId, or myClientId claimed by other user) fails closed
    const conflictA = mkPresencePeer('cid-dup', 'user-host', 100);
    const conflictB = mkPresencePeer('cid-dup', 'user-other', 200);
    assert.equal(resolveAuthoritativeHostClientId({ peers: [conflictA, conflictB], hostId: 'user-host', authorityVerified: true }).reason, 'inconsistent-presence');
    assert.equal(
      resolveAuthoritativeHostClientId({
        peers: [mkPresencePeer('my-cid', 'user-host', 100)],
        hostId: 'user-host',
        authorityVerified: true,
        currentUserId: 'user-viewer',
        myClientId: 'my-cid'
      }).reason,
      'inconsistent-presence'
    );
    section7eCompleted += 1;
  });

  await checkAsync('wireRoomSessionRuntime + LocalTransport resolves refreshed host while stale host Presence remains visible', async () => {
    await withMockWebRtcGlobals(async () => {
      const kp = await realGenerateHostKeyHandle('room-d5-refresh');
      const room: HarnessRoom = {
        id: 'room-d5-refresh',
        hostId: 'u-host',
        hostEpoch: 1,
        hostSeq: 0,
        hostPubkey: kp.publicKeyStr,
        hostOnly: true,
        playback: { op: 'pause', time: 0, playing: false, seq: 0, at: 1000 },
        expiresAt: Date.now() + 60_000
      };
      const mkMockApi = (r: HarnessRoom) => ({
        getRoom: async () => r,
        claimHost: async () => r,
        heartbeat: async () => {},
        getHostKeyHandle: async () => kp,
        generateHostKeyHandle: async () => kp,
        registerHostPubKey: async () => r,
        updatePlayback: async () => r
      });

      const oldHostT = new LocalTransport(room.id);
      const viewerT = new LocalTransport(room.id);
      const newHostT = new LocalTransport(room.id);

      const mkRuntime = (t: InstanceType<typeof LocalTransport>, uid: string, nick: string, media?: InstanceType<typeof MediaManager>) => {
        const roomRef = { current: room as HarnessRoom | null };
        const peersRef = { current: [] as Peer[] };
        const hostOnlyRef = { current: true };
        return wireRoomSessionRuntime({
          roomId: room.id,
          userId: uid,
          initialRoom: room,
          initialAuthorityVerified: true,
          initialBaselineSeq: 0,
          profile: { nickname: nick, avatar: '🌸' },
          transport: t,
          media,
          roomRef,
          peersRef,
          hostOnlyRef,
          isDisposed: () => false,
          onRoomUpdated: () => {},
          onHostOnlyUpdated: () => {},
          onAuthorityChange: () => {},
          onPeersUpdated: () => {},
          onStatusUpdated: () => {},
          onSourceUpdated: () => {},
          onSyncStatusUpdated: () => {},
          onRoomExpired: () => {},
          roomApi: mkMockApi(room),
          monitorIntervalMs: 60_000,
          authorityTiming: { initialRequestDelayMs: 10, retryDelayMs: 10, maxRecoveryAttempts: 2 }
        });
      };

      const oldRt = mkRuntime(oldHostT, 'u-host', 'HostOld');
      const viewerRt = mkRuntime(viewerT, 'u-viewer', 'Viewer');
      const newRt = mkRuntime(newHostT, 'u-host', 'HostNew');

      oldHostT.join({ userId: 'u-host', nickname: 'HostOld', avatar: '🌸', joinedAt: 1000 });
      viewerT.join({ userId: 'u-viewer', nickname: 'Viewer', avatar: '🦊', joinedAt: 1500 });
      await new Promise((r) => setTimeout(r, 15));
      newHostT.join({ userId: 'u-host', nickname: 'HostNew', avatar: '🌸', joinedAt: 2000 });
      await new Promise((r) => setTimeout(r, 25));

      // Even though oldHostT (joinedAt=1000) precedes newHostT (joinedAt=2000) in ascending peers list,
      // newHostT MUST win host resolution and oldHostT MUST be denied.
      let oldDenied = false;
      try {
        await oldRt.media.start('screen');
      } catch (e) {
        oldDenied = e instanceof MediaError && e.code === 'denied';
      }
      assert.equal(oldDenied, true);

      await newRt.media.start('screen');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(newRt.media.isLocal('screen'), true);
      assert.equal(viewerRt.media.remoteSharer(), newHostT.clientId);

      // Even if old tab spoofs mm manually, viewer keeps newHostT as authoritative sharer
      oldHostT.send('mm', { streams: { 'spoof-old-stream': 'screen' } });
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(viewerRt.media.remoteSharer(), newHostT.clientId);

      oldRt.cleanup();
      viewerRt.cleanup();
      newRt.cleanup();
    });
    section7eCompleted += 1;
  });

  await checkAsync('wireRoomSessionRuntime integrates authority verification + mock LiveTransport reconnect recovery end-to-end', async () => {
    await withMockWebRtcGlobals(async ({ getDisplayCalls }) => {
      const kp = await realGenerateHostKeyHandle('room-d5-live');
      const room: HarnessRoom = {
        id: 'room-d5-live',
        hostId: 'u-host',
        hostEpoch: 1,
        hostSeq: 0,
        hostPubkey: kp.publicKeyStr,
        hostOnly: true,
        playback: { op: 'pause', time: 0, playing: false, seq: 0, at: 1000 },
        expiresAt: Date.now() + 60_000
      };

      class LiveHub {
        peers: Peer[] = [];
        members = new Set<MockLiveTransport>();
        relay(from: MockLiveTransport, event: string, data: any) {
          if (from.status !== 'connected') return;
          for (const m of this.members) {
            if (m !== from && m.status === 'connected') m.deliver(event, data, from.clientId);
          }
        }
        syncPresence() {
          for (const m of this.members) m.deliverPeers(this.peers);
        }
      }

      class MockLiveTransport extends BaseTransport {
        sent: Array<{ event: string; data: any }> = [];
        constructor(private hub: LiveHub) {
          super();
          hub.members.add(this);
        }
        join(meta: Omit<Peer, 'clientId'>) {
          this.setStatus('connected');
          this.hub.peers = [...this.hub.peers.filter((p) => p.clientId !== this.clientId), { ...meta, clientId: this.clientId }];
          this.hub.syncPresence();
        }
        leave() {
          this.hub.members.delete(this);
          this.hub.peers = this.hub.peers.filter((p) => p.clientId !== this.clientId);
          this.setStatus('offline');
        }
        setConnStatus(s: ConnStatus) { this.setStatus(s); }
        deliver(event: string, data: any, from: string) { this.emit(event, data, from); }
        deliverPeers(list: Peer[]) { this.setPeers(list); }
        send(event: string, data: any) {
          if (this.status !== 'connected') return;
          this.sent.push({ event, data });
          this.hub.relay(this, event, data);
        }
      }

      const hub = new LiveHub();
      const hostT = new MockLiveTransport(hub);
      const viewerT = new MockLiveTransport(hub);

      const mkApi = () => ({
        getRoom: async () => room,
        claimHost: async () => room,
        heartbeat: async () => {},
        getHostKeyHandle: async () => kp,
        generateHostKeyHandle: async () => kp,
        registerHostPubKey: async () => room,
        updatePlayback: async () => room
      });

      const hostRt = wireRoomSessionRuntime({
        roomId: room.id,
        userId: 'u-host',
        initialRoom: room,
        initialAuthorityVerified: true,
        initialBaselineSeq: 0,
        profile: { nickname: 'Host', avatar: '🌸' },
        transport: hostT,
        media: new MediaManager(hostT, { iceServers: [] }, undefined, { disconnectGraceMs: 25, maxRecoveryAttempts: 2 }),
        roomRef: { current: room },
        peersRef: { current: [] },
        hostOnlyRef: { current: true },
        isDisposed: () => false,
        onRoomUpdated: () => {},
        onHostOnlyUpdated: () => {},
        onAuthorityChange: () => {},
        onPeersUpdated: () => {},
        onStatusUpdated: () => {},
        onSourceUpdated: () => {},
        onSyncStatusUpdated: () => {},
        onRoomExpired: () => {},
        roomApi: mkApi(),
        monitorIntervalMs: 60_000,
        authorityTiming: { initialRequestDelayMs: 10, retryDelayMs: 10, maxRecoveryAttempts: 2 }
      });

      const viewerRt = wireRoomSessionRuntime({
        roomId: room.id,
        userId: 'u-viewer',
        initialRoom: room,
        initialAuthorityVerified: false, // simulates viewer still reconciling authority while mm arrives!
        initialBaselineSeq: 0,
        profile: { nickname: 'Viewer', avatar: '🦊' },
        transport: viewerT,
        media: new MediaManager(viewerT, { iceServers: [] }, undefined, { disconnectGraceMs: 25, maxRecoveryAttempts: 2 }),
        roomRef: { current: room },
        peersRef: { current: [] },
        hostOnlyRef: { current: true },
        isDisposed: () => false,
        onRoomUpdated: () => {},
        onHostOnlyUpdated: () => {},
        onAuthorityChange: () => {},
        onPeersUpdated: () => {},
        onStatusUpdated: () => {},
        onSourceUpdated: () => {},
        onSyncStatusUpdated: () => {},
        onRoomExpired: () => {},
        roomApi: mkApi(),
        monitorIntervalMs: 60_000,
        authorityTiming: { initialRequestDelayMs: 10, retryDelayMs: 10, maxRecoveryAttempts: 2 }
      });

      hostT.join({ userId: 'u-host', nickname: 'Host', avatar: '🌸', joinedAt: 100 });
      viewerT.join({ userId: 'u-viewer', nickname: 'Viewer', avatar: '🦊', joinedAt: 200 });

      // Host shares screen while viewer authority is still unverified -> viewer must fail closed until verified
      await hostRt.media.start('screen');
      assert.equal(getDisplayCalls(), 1);
      assert.equal(viewerRt.media.remoteSharer(), null);

      // Viewer finishes authority verification -> handleAuthorityUpdate() converges announced screen immediately
      await viewerRt.authority.reconcileRoom('connected');
      assert.equal(viewerRt.authority.isAuthorityVerified(), true);
      assert.equal(viewerRt.media.remoteSharer(), hostT.clientId);

      // Now simulate transport interruption & WebRTC degradation with unchanged peerIds
      const hostPc = (hostRt.media as any).pcs.get(viewerT.clientId).pc;
      hostT.sent = [];
      viewerT.sent = [];
      hostT.setConnStatus('reconnecting');
      viewerT.setConnStatus('reconnecting');
      hostPc.connectionState = 'failed';
      hostPc.onconnectionstatechange?.();
      assert.equal(hostT.sent.length, 0); // no offers sent while disconnected

      hostT.setConnStatus('connected');
      viewerT.setConnStatus('connected');
      await hostRt.authority.reconcileRoom('connected');
      await viewerRt.authority.reconcileRoom('connected');
      await new Promise((r) => setTimeout(r, 20));

      const hostOffersAfterReconnect = hostT.sent.filter((m) => m.event === 'rtc' && m.data?.to === viewerT.clientId && m.data?.description?.type === 'offer');
      assert.ok(hostOffersAfterReconnect.length >= 1);
      assert.equal(getDisplayCalls(), 1); // never re-captured screen

      hostRt.cleanup();
      viewerRt.cleanup();
    });
    section7eCompleted += 1;
  });

  await checkAsync('wireRoomSessionRuntime keeps new host stream across old-tab departure and fails closed when host is absent', async () => {
    await withMockWebRtcGlobals(async () => {
      const kp = await realGenerateHostKeyHandle('room-d5-depart');
      const room: HarnessRoom = {
        id: 'room-d5-depart',
        hostId: 'u-host',
        hostEpoch: 1,
        hostSeq: 0,
        hostPubkey: kp.publicKeyStr,
        hostOnly: true,
        playback: { op: 'pause', time: 0, playing: false, seq: 0, at: 1000 },
        expiresAt: Date.now() + 60_000
      };
      const mkMockApi = () => ({
        getRoom: async () => room,
        claimHost: async () => room,
        heartbeat: async () => {},
        getHostKeyHandle: async () => kp,
        generateHostKeyHandle: async () => kp,
        registerHostPubKey: async () => room,
        updatePlayback: async () => room
      });

      const oldT = new LocalTransport(room.id);
      const newT = new LocalTransport(room.id);
      const viewerT = new LocalTransport(room.id);

      const mkRt = (t: InstanceType<typeof LocalTransport>, uid: string) => wireRoomSessionRuntime({
        roomId: room.id,
        userId: uid,
        initialRoom: room,
        initialAuthorityVerified: true,
        initialBaselineSeq: 0,
        profile: { nickname: uid, avatar: '🌸' },
        transport: t,
        roomRef: { current: room },
        peersRef: { current: [] },
        hostOnlyRef: { current: true },
        isDisposed: () => false,
        onRoomUpdated: () => {},
        onHostOnlyUpdated: () => {},
        onAuthorityChange: () => {},
        onPeersUpdated: () => {},
        onStatusUpdated: () => {},
        onSourceUpdated: () => {},
        onSyncStatusUpdated: () => {},
        onRoomExpired: () => {},
        roomApi: mkMockApi(),
        monitorIntervalMs: 60_000,
        authorityTiming: { initialRequestDelayMs: 10, retryDelayMs: 10, maxRecoveryAttempts: 2 }
      });

      const oldRt = mkRt(oldT, 'u-host');
      const viewerRt = mkRt(viewerT, 'u-viewer');
      const newRt = mkRt(newT, 'u-host');

      oldT.join({ userId: 'u-host', nickname: 'Old', avatar: '🌸', joinedAt: 100 });
      viewerT.join({ userId: 'u-viewer', nickname: 'V', avatar: '🦊', joinedAt: 150 });
      await new Promise((r) => setTimeout(r, 15));
      newT.join({ userId: 'u-host', nickname: 'New', avatar: '🌸', joinedAt: 200 });
      await new Promise((r) => setTimeout(r, 20));

      await newRt.media.start('screen');
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(viewerRt.media.remoteSharer(), newT.clientId);

      // Stale host tab leaves Presence: viewer must preserve newT's screen share
      oldRt.cleanup();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(newRt.media.isLocal('screen'), true);
      assert.equal(viewerRt.media.remoteSharer(), newT.clientId);

      // Authoritative host leaves Presence: viewer must fail closed and reject start('screen')
      newRt.cleanup();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(viewerRt.media.remoteSharer(), null);
      let viewerDenied = false;
      try {
        await viewerRt.media.start('screen');
      } catch (e) {
        viewerDenied = e instanceof MediaError && e.code === 'denied';
      }
      assert.equal(viewerDenied, true);

      viewerRt.cleanup();
    });
    section7eCompleted += 1;
  });

  await checkAsync('D5.1 (m1): applyServerRoomSnapshot updates authorityVerified before onRoomUpdated triggers handleAuthorityUpdate', async () => {
    await withMockWebRtcGlobals(async () => {
      const kpA = await realGenerateHostKeyHandle('room-d51-m1');
      const kpB = await realGenerateHostKeyHandle('room-d51-m1-b');
      const initialRoom: HarnessRoom = {
        id: 'room-d51-m1',
        hostId: 'u-host-a',
        hostEpoch: 1,
        hostSeq: 0,
        hostPubkey: kpA.publicKeyStr,
        hostOnly: true,
        playback: { op: 'pause', time: 0, playing: false, seq: 0, at: 1000 },
        expiresAt: Date.now() + 60_000
      };
      const claimedRoom: HarnessRoom = {
        id: 'room-d51-m1',
        hostId: 'u-guest-b',
        hostEpoch: 2,
        hostSeq: 0,
        hostPubkey: null,
        hostOnly: true,
        playback: { op: 'pause', time: 0, playing: false, seq: 0, at: 1000 },
        expiresAt: Date.now() + 60_000
      };

      const transportB = new LocalTransport(initialRoom.id);
      const customMediaB = new MediaManager(transportB, { iceServers: [] });
      const roomRef = { current: initialRoom as HarnessRoom | null };
      const peersRef = { current: [] as Peer[] };
      const hostOnlyRef = { current: true };
      const observations: Array<{ source: string; hostId: string | undefined; verified: boolean }> = [];
      let rt!: ReturnType<typeof wireRoomSessionRuntime>;

      const origHandleUpdate = customMediaB.handleAuthorityUpdate.bind(customMediaB);
      customMediaB.handleAuthorityUpdate = () => {
        if (rt) {
          observations.push({
            source: 'handleAuthorityUpdate',
            hostId: rt.authority.getRoom()?.hostId,
            verified: rt.authority.isAuthorityVerified()
          });
        }
        origHandleUpdate();
      };

      rt = wireRoomSessionRuntime({
        roomId: initialRoom.id,
        userId: 'u-guest-b',
        initialRoom,
        initialAuthorityVerified: true,
        initialBaselineSeq: 0,
        profile: { nickname: 'GuestB', avatar: '🦊' },
        transport: transportB,
        media: customMediaB,
        roomRef,
        peersRef,
        hostOnlyRef,
        isDisposed: () => false,
        onRoomUpdated: (r) => {
          if (rt) observations.push({ source: 'onRoomUpdated', hostId: r.hostId, verified: rt.authority.isAuthorityVerified() });
        },
        onHostOnlyUpdated: () => {},
        onAuthorityChange: (v) => {
          observations.push({ source: 'onAuthorityChange', hostId: rt?.authority.getRoom()?.hostId, verified: v });
        },
        onPeersUpdated: () => {},
        onStatusUpdated: () => {},
        onSourceUpdated: () => {},
        onSyncStatusUpdated: () => {},
        onRoomExpired: () => {},
        roomApi: {
          getRoom: async () => claimedRoom,
          claimHost: async () => claimedRoom,
          heartbeat: async () => {},
          getHostKeyHandle: async () => kpB,
          generateHostKeyHandle: async () => kpB,
          registerHostPubKey: async () => { throw new Error('register failed'); },
          updatePlayback: async () => claimedRoom
        },
        monitorIntervalMs: 60_000,
        authorityTiming: { initialRequestDelayMs: 10, retryDelayMs: 10, maxRecoveryAttempts: 2 }
      });

      transportB.join({ userId: 'u-guest-b', nickname: 'GuestB', avatar: '🦊', joinedAt: 100 });
      await new Promise((r) => setTimeout(r, 15));
      observations.length = 0;

      // Claim succeeds -> applyServerRoomSnapshot(claimedRoom, false) BEFORE registerHostPubKey fails
      await rt.authority.attemptHostClaim();

      assert.ok(observations.some((o) => o.source === 'onRoomUpdated' && o.hostId === 'u-guest-b'));
      assert.equal(
        observations.some((o) => o.hostId === 'u-guest-b' && o.verified === true),
        false,
        'Media/room callbacks must never observe verified=true alongside an unverified newly claimed hostId'
      );

      rt.cleanup();
    });
    section7eCompleted += 1;
  });

  check('Section 7e completed all D5 regression checks', () => {
    assert.equal(section7eCompleted, EXPECTED_SECTION_7E_TESTS);
  });

  console.log('\n8. Screen-Share Timing Race & Authority Readiness Regression Checks');

  check('resolveHostScreenShareReadiness fails closed unless key verified, connected, Presence synced, and client is host', () => {
    const hostPeer: Peer = { clientId: 'cid-h1', userId: 'u-host', nickname: 'Host', avatar: '🌸', joinedAt: 100 };
    const newerHostPeer: Peer = { clientId: 'cid-h2', userId: 'u-host', nickname: 'Host2', avatar: '🌸', joinedAt: 200 };
    const guestPeer: Peer = { clientId: 'cid-g1', userId: 'u-guest', nickname: 'Guest', avatar: '🦊', joinedAt: 150 };

    // 1. Connecting -> disabled even with peers present
    assert.equal(
      resolveHostScreenShareReadiness({
        isHost: true,
        hostPubkey: 'pk-1',
        status: 'connecting',
        presenceSynced: false,
        peers: [hostPeer],
        hostId: 'u-host',
        authorityVerified: true,
        currentUserId: 'u-host',
        myClientId: 'cid-h1'
      }).reason,
      'not-connected'
    );

    // 2. Connected, before Presence sync -> disabled even with stale peers
    assert.equal(
      resolveHostScreenShareReadiness({
        isHost: true,
        hostPubkey: 'pk-1',
        status: 'connected',
        presenceSynced: false,
        peers: [hostPeer],
        hostId: 'u-host',
        authorityVerified: true,
        currentUserId: 'u-host',
        myClientId: 'cid-h1'
      }).reason,
      'presence-pending'
    );

    // 3. Connected + synced, host absent from Presence -> disabled
    assert.equal(
      resolveHostScreenShareReadiness({
        isHost: true,
        hostPubkey: 'pk-1',
        status: 'connected',
        presenceSynced: true,
        peers: [guestPeer],
        hostId: 'u-host',
        authorityVerified: true,
        currentUserId: 'u-host',
        myClientId: 'cid-h1'
      }).reason,
      'host-not-present'
    );

    // 4. Connected + synced, newer tab is authoritative host -> older tab disabled
    assert.equal(
      resolveHostScreenShareReadiness({
        isHost: true,
        hostPubkey: 'pk-1',
        status: 'connected',
        presenceSynced: true,
        peers: [hostPeer, newerHostPeer],
        hostId: 'u-host',
        authorityVerified: true,
        currentUserId: 'u-host',
        myClientId: 'cid-h1'
      }).reason,
      'host-client-mismatch'
    );

    // 5. Missing hostPubkey or unverified authority or non-host -> disabled
    assert.equal(
      resolveHostScreenShareReadiness({
        isHost: true,
        hostPubkey: null,
        status: 'connected',
        presenceSynced: true,
        peers: [hostPeer],
        hostId: 'u-host',
        authorityVerified: true,
        currentUserId: 'u-host',
        myClientId: 'cid-h1'
      }).reason,
      'not-host'
    );
    assert.equal(
      resolveHostScreenShareReadiness({
        isHost: false,
        hostPubkey: 'pk-1',
        status: 'connected',
        presenceSynced: true,
        peers: [guestPeer, hostPeer],
        hostId: 'u-host',
        authorityVerified: true,
        currentUserId: 'u-guest',
        myClientId: 'cid-g1'
      }).reason,
      'not-host'
    );

    // 6. All 4 checks hold -> ready
    const readyRes = resolveHostScreenShareReadiness({
      isHost: true,
      hostPubkey: 'pk-1',
      status: 'connected',
      presenceSynced: true,
      peers: [guestPeer, hostPeer],
      hostId: 'u-host',
      authorityVerified: true,
      currentUserId: 'u-host',
      myClientId: 'cid-h1'
    });
    assert.deepEqual(readyRes, { ready: true, authoritativeHostClientId: 'cid-h1', reason: 'resolved' });
  });

  check('Stage UI renders disabled Share Screen during Connecting/Presence sync and Host Verification Needed on key error', () => {
    const noopSync = {
      state: { source: null, playing: false, time: 0 },
      attach() {}, onReady() {}, resume() {},
      play: async () => {}, pause: async () => {}, seek: async () => {},
      currentTime: () => 0
    } as any;
    const baseProps = {
      stageRef: { current: null },
      sync: noopSync,
      source: null,
      localFile: null,
      canControl: true,
      syncStatus: 'idle' as const,
      isFs: false,
      fsSupported: false,
      onFs() {},
      viewMode: 'video' as const,
      onViewMode() {},
      screenStream: null,
      screenOwner: null,
      sharerName: 'Host',
      isHost: true,
      isRoomOwner: true,
      hostName: 'Host',
      screenStatus: 'idle' as const,
      hasScreenAudio: false,
      screenAudioWarning: null,
      onStartScreen() {},
      onStopScreen() {},
      floats: [],
      fx: [],
      toasts: [],
      unread: 0,
      countdown: null,
      theater: false,
      onPickLocal() {}
    };

    const extractStageBtn = (html: string) => html.match(/<button[^>]*data-stage-share-btn="true"[^>]*>/)?.[0] ?? '';

    const connectingHtml = renderToStaticMarkup(
      React.createElement(Stage, { ...baseProps, canShareScreen: false, connStatus: 'connecting', presenceSynced: false })
    );
    assert.ok(connectingHtml.includes('Connecting to Room…'));
    assert.ok(extractStageBtn(connectingHtml).includes('disabled=""'));
    assert.ok(!connectingHtml.includes('Waiting for Host&#x27;s Screen Stream'));

    const syncingPresenceHtml = renderToStaticMarkup(
      React.createElement(Stage, { ...baseProps, canShareScreen: false, connStatus: 'connected', presenceSynced: false })
    );
    assert.ok(syncingPresenceHtml.includes('Syncing Host Presence…'));
    assert.ok(extractStageBtn(syncingPresenceHtml).includes('disabled=""'));

    const readyHtml = renderToStaticMarkup(
      React.createElement(Stage, { ...baseProps, canShareScreen: true, connStatus: 'connected', presenceSynced: true })
    );
    assert.ok(readyHtml.includes('Start Watching Anime Together'));
    const readyStageBtn = extractStageBtn(readyHtml);
    assert.ok(readyStageBtn.length > 0 && !readyStageBtn.includes('disabled'));

    const keyFailHtml = renderToStaticMarkup(
      React.createElement(Stage, {
        ...baseProps,
        isHost: false,
        canShareScreen: false,
        hostAuthPending: true,
        hostKeyError: '[security] Host public key registration verification failed',
        connStatus: 'connected',
        presenceSynced: true,
        onRetryHostAuthority() {}
      })
    );
    assert.ok(keyFailHtml.includes('Host Verification Needed'));
    assert.ok(keyFailHtml.includes('Retry Verification'));
    assert.ok(extractStageBtn(keyFailHtml).includes('disabled=""'));

    const guestHtml = renderToStaticMarkup(
      React.createElement(Stage, {
        ...baseProps,
        isHost: false,
        isRoomOwner: false,
        canShareScreen: false,
        canControl: false,
        connStatus: 'connected',
        presenceSynced: true
      })
    );
    assert.ok(guestHtml.includes('Waiting for Host'));
    assert.ok(!guestHtml.includes('Share Screen'));
  });

  await checkAsync('wireRoomSessionRuntime gates presenceSynced & authority across connect, delayed Presence, and reconnect', async () => {
    await withMockWebRtcGlobals(async ({ getDisplayCalls }) => {
      const kp = await realGenerateHostKeyHandle('room-stage-gating');
      const room: HarnessRoom = {
        id: 'room-stage-gating',
        hostId: 'u-host',
        hostEpoch: 1,
        hostSeq: 0,
        hostPubkey: kp.publicKeyStr,
        hostOnly: true,
        playback: { op: 'pause', time: 0, playing: false, seq: 0, at: 1000 },
        expiresAt: Date.now() + 60_000
      };

      class StagedTransport extends BaseTransport {
        peersList: Peer[] = [];
        join() { this.status = 'connecting'; }
        leave() { this.setStatus('offline'); }
        send() {}
        emitStatus(s: ConnStatus) { this.setStatus(s); }
        emitPresence(list: Peer[]) { this.peersList = list; this.setPeers(list); }
      }

      const hostT = new StagedTransport();
      const guestT = new StagedTransport();
      const roomRef = { current: room as HarnessRoom | null };
      const peersRef = { current: [] as Peer[] };
      const hostOnlyRef = { current: true };
      const presenceStates: boolean[] = [];
      let shouldFailReg = false;

      const rt = wireRoomSessionRuntime({
        roomId: room.id,
        userId: 'u-host',
        initialRoom: room,
        initialAuthorityVerified: true,
        initialBaselineSeq: 0,
        profile: { nickname: 'Host', avatar: '🌸' },
        transport: hostT,
        roomRef,
        peersRef,
        hostOnlyRef,
        isDisposed: () => false,
        onRoomUpdated: () => {},
        onHostOnlyUpdated: () => {},
        onAuthorityChange: () => {},
        onPresenceSynced: (s) => presenceStates.push(s),
        onPeersUpdated: () => {},
        onStatusUpdated: () => {},
        onSourceUpdated: () => {},
        onSyncStatusUpdated: () => {},
        onRoomExpired: () => {},
        roomApi: {
          getRoom: async () => (shouldFailReg ? { ...room, hostPubkey: null } : room),
          claimHost: async () => room,
          heartbeat: async () => {},
          getHostKeyHandle: async () => kp,
          generateHostKeyHandle: async () => kp,
          registerHostPubKey: async () => {
            if (shouldFailReg) throw new Error('Simulated register_host_pubkey error');
            return room;
          },
          updatePlayback: async () => room
        },
        monitorIntervalMs: 60_000,
        authorityTiming: { initialRequestDelayMs: 10, retryDelayMs: 10, maxRecoveryAttempts: 1 }
      });

      // 1. Connecting state: readiness false & MediaManager denies start('screen')
      assert.equal(rt.authority.isPresenceSynced(), false);
      assert.equal(
        resolveHostScreenShareReadiness({
          isHost: rt.authority.isHost(),
          hostPubkey: roomRef.current?.hostPubkey,
          status: hostT.status,
          presenceSynced: rt.authority.isPresenceSynced(),
          peers: peersRef.current,
          hostId: room.hostId,
          authorityVerified: rt.authority.isAuthorityVerified(),
          currentUserId: 'u-host',
          myClientId: hostT.clientId
        }).ready,
        false
      );
      let deniedConnecting = false;
      try { await rt.media.start('screen'); } catch (e) { deniedConnecting = e instanceof MediaError && e.code === 'denied'; }
      assert.equal(deniedConnecting, true);

      // 2. Connected BEFORE Presence sync: STILL not ready and MediaManager STILL fails closed
      hostT.emitStatus('connected');
      assert.equal(rt.authority.isPresenceSynced(), false);
      let deniedNoPresence = false;
      try { await rt.media.start('screen'); } catch (e) { deniedNoPresence = e instanceof MediaError && e.code === 'denied'; }
      assert.equal(deniedNoPresence, true);

      // 3. Guest-only Presence sync (without host self): STILL not ready
      hostT.emitPresence([{ clientId: guestT.clientId, userId: 'u-guest', nickname: 'Guest', avatar: '🦊', joinedAt: 150 }]);
      assert.equal(rt.authority.isPresenceSynced(), false);

      // 4. Host Presence synced: readiness becomes true and start('screen') succeeds
      const hostPeer: Peer = { clientId: hostT.clientId, userId: 'u-host', nickname: 'Host', avatar: '🌸', joinedAt: 200 };
      hostT.emitPresence([hostPeer]);
      assert.equal(rt.authority.isPresenceSynced(), true);
      assert.equal(
        resolveHostScreenShareReadiness({
          isHost: rt.authority.isHost(),
          hostPubkey: roomRef.current?.hostPubkey,
          status: hostT.status,
          presenceSynced: rt.authority.isPresenceSynced(),
          peers: peersRef.current,
          hostId: room.hostId,
          authorityVerified: rt.authority.isAuthorityVerified(),
          currentUserId: 'u-host',
          myClientId: hostT.clientId
        }).ready,
        true
      );
      await rt.media.start('screen');
      assert.equal(getDisplayCalls(), 1);
      rt.media.stop('screen');

      // 5. Reconnect invalidates authority + presenceSynced, and only recovers once BOTH reconcile & fresh Presence complete
      hostT.emitStatus('reconnecting');
      assert.equal(rt.authority.isPresenceSynced(), false);
      assert.equal(rt.authority.isAuthorityVerified(), false);

      hostT.emitStatus('connected');
      await rt.authority.reconcileRoom('connected');
      // Reconciled, but fresh Presence hasn't synced yet -> STILL false
      assert.equal(rt.authority.isAuthorityVerified(), true);
      assert.equal(rt.authority.isPresenceSynced(), false);
      assert.equal(
        resolveHostScreenShareReadiness({
          isHost: rt.authority.isHost(),
          hostPubkey: roomRef.current?.hostPubkey,
          status: hostT.status,
          presenceSynced: rt.authority.isPresenceSynced(),
          peers: peersRef.current,
          hostId: room.hostId,
          authorityVerified: rt.authority.isAuthorityVerified(),
          currentUserId: 'u-host',
          myClientId: hostT.clientId
        }).ready,
        false
      );

      // Fresh Presence arrives -> recovered
      hostT.emitPresence([hostPeer]);
      assert.equal(rt.authority.isPresenceSynced(), true);
      assert.equal(
        resolveHostScreenShareReadiness({
          isHost: rt.authority.isHost(),
          hostPubkey: roomRef.current?.hostPubkey,
          status: hostT.status,
          presenceSynced: rt.authority.isPresenceSynced(),
          peers: peersRef.current,
          hostId: room.hostId,
          authorityVerified: rt.authority.isAuthorityVerified(),
          currentUserId: 'u-host',
          myClientId: hostT.clientId
        }).ready,
        true
      );

      // 6. Reconnect with failing host-key registration remains fail-closed
      shouldFailReg = true;
      hostT.emitStatus('reconnecting');
      hostT.emitStatus('connected');
      hostT.emitPresence([hostPeer]);
      await rt.authority.reconcileRoom('connected');
      assert.equal(rt.authority.isAuthorityVerified(), false);
      assert.equal(rt.authority.isHost(), false);
      let deniedFailedKey = false;
      try { await rt.media.start('screen'); } catch (e) { deniedFailedKey = e instanceof MediaError && e.code === 'denied'; }
      assert.equal(deniedFailedKey, true);
      assert.ok(presenceStates.includes(false) && presenceStates.includes(true));

      rt.cleanup();
    });
  });

  suiteCompleted = true;
  console.log(`\n--- UX REMEDIATION TEST SUMMARY: ${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} ---`);
  process.exit(failed ? 1 : 0);
}

void run();
