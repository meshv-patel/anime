import { useCallback, useEffect, useRef, useState } from 'react';
import { iceConfig } from '../lib/env';
import {
  generateHostKeyHandle,
  signPlaybackPayload,
  verifyPlaybackSignature,
  initSequenceBaseline,
  loadStoredSeq,
} from '../lib/security';
import type { ConnStatus, MediaSource, Peer, Profile, RoomInfo } from '../lib/types';
import { MediaManager } from '../media/mediaManager';
import { createTransport } from '../realtime/createTransport';
import * as api from '../realtime/roomApi';
import type { Transport } from '../realtime/transport';
import { SyncService, type SyncStatus } from '../services/syncService';
import { addHistory } from '../lib/storage';

export interface Session { transport: Transport; sync: SyncService; media: MediaManager; userId: string }

export interface HostTransferParams {
  roomId: string;
  currentUserId: string;
  targetUserId: string;
  getExpectedPublicKey: (roomId: string) => Promise<string | null>;
  clearHostKeyPair: (roomId: string, expectedPublicKeyStr?: string) => Promise<boolean | void>;
  transferHostRpc: (roomId: string, targetUserId: string) => Promise<RoomInfo>;
  isLocalScreenSharing: () => boolean;
  stopLocalScreen: () => void;
  onRoomUpdated: (room: RoomInfo) => void;
  notifyRoomHostChanged: () => void;
  onCleanupDiagnostic?: (warnings: string[]) => void;
}

export interface HostTransferResult {
  room: RoomInfo;
  cleanupErrors: string[];
}

/**
 * Execute host transfer cleanly: RPC commitment runs first so a failed transfer preserves
 * keys and host state, while post-RPC cleanup/notifications run independently without
 * misreporting a successful server transfer as failed.
 */
export async function performHostTransfer(params: HostTransferParams): Promise<HostTransferResult> {
  let expectedPub: string | null = null;
  const cleanupErrors: string[] = [];

  try {
    expectedPub = (await params.getExpectedPublicKey(params.roomId))?.trim() || null;
  } catch (e) {
    const msg = `Could not inspect prior host signing key before transfer: ${(e as Error)?.message ?? String(e)}`;
    console.warn('[security]', msg);
    cleanupErrors.push(msg);
  }

  // Server ownership commitment: let RPC failure propagate untouched
  const updatedRoom = await params.transferHostRpc(params.roomId, params.targetUserId);
  params.onRoomUpdated(updatedRoom);

  if (updatedRoom.hostId !== params.currentUserId) {
    if (!expectedPub) {
      const msg = 'Skipped local host key cleanup because prior public key identity could not be verified.';
      console.warn('[security]', msg);
      cleanupErrors.push(msg);
    } else {
      try {
        await params.clearHostKeyPair(params.roomId, expectedPub);
      } catch (e) {
        const msg = `Local host key cleanup failed after transfer: ${(e as Error)?.message ?? String(e)}`;
        console.warn('[security]', msg);
        cleanupErrors.push(msg);
      }
    }

    let screenStopAttempted = false;
    try {
      if (!screenStopAttempted && params.isLocalScreenSharing()) {
        screenStopAttempted = true;
        params.stopLocalScreen();
      }
    } catch (e) {
      const msg = `Could not stop previous local screen capture after transfer: ${(e as Error)?.message ?? String(e)}`;
      console.warn('[media]', msg);
      cleanupErrors.push(msg);
    }
  }

  try {
    params.notifyRoomHostChanged();
  } catch (e) {
    const msg = `Could not broadcast host change notification after transfer: ${(e as Error)?.message ?? String(e)}`;
    console.warn('[realtime]', msg);
    cleanupErrors.push(msg);
  }

  if (cleanupErrors.length > 0) {
    params.onCleanupDiagnostic?.(cleanupErrors);
  }

  return { room: updatedRoom, cleanupErrors };
}

/** Resolve the authoritative sequence baseline scoped to the room's current host epoch. */
export function resolveEpochSequenceBaseline(room: RoomInfo): number {
  if (typeof room.hostSeq === 'number' && Number.isFinite(room.hostSeq)) {
    return Math.max(0, Math.floor(room.hostSeq));
  }
  if (
    typeof room.playbackState?.seq === 'number' &&
    Number.isFinite(room.playbackState.seq) &&
    (room.playbackState.epoch === undefined || room.playbackState.epoch === room.hostEpoch)
  ) {
    return Math.max(0, Math.floor(room.playbackState.seq));
  }
  return 0;
}

export interface HostKeyHandleLike {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyStr: string;
}

export type ConnectionLifecyclePhase =
  | 'awaiting_initial_connect'
  | 'connected'
  | 'disconnected_after_join';

export type AuthorityErrorKind = 'expired' | 'permanent_auth' | 'ownership_mismatch' | 'transient';

const DEFAULT_RECOVERY_BASE_MS = 1000;
const DEFAULT_RECOVERY_MAX_MS = 8_000;
const DEFAULT_MAX_RECOVERY_ATTEMPTS = 4;
const DEFAULT_INITIAL_REQUEST_DELAY_MS = 600;
const RECOVERY_JITTER_MIN = 0.8;

/**
 * Classify RPC/security errors using the codebase's backend SQL/API/Auth error semantics
 * (`roomApi.ts`, `supabase/migrations/20261122_security_remediation.sql`, `roomUi.ts`)
 * so permanent failures stop immediately without an unbounded retry loop.
 */
export function classifyAuthorityError(err: unknown): AuthorityErrorKind {
  const status = typeof (err as any)?.status === 'number' ? (err as any).status : undefined;
  const code = typeof (err as any)?.code === 'string' ? (err as any).code.toUpperCase() : '';
  const msg = (
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : String((err as any)?.message ?? '')
  ).trim();

  if (
    status === 404 ||
    /\broom not found\b|\b(?:this )?room(?: or member)?(?: has)? expired\b|\bnot a member of this room or room expired\b/i.test(msg)
  ) {
    return 'expired';
  }

  if (/\bstale host epoch\b|\bonly the(?: current)? host can register a host key\b/i.test(msg)) {
    return 'ownership_mismatch';
  }

  if (
    status === 401 ||
    status === 403 ||
    code === '42501' ||
    code === 'PGRST301' ||
    code === 'PGRST302' ||
    /\bnot signed in\b|\bnot a member of this room\b|\brow-level security\b|\bpermission denied\b/i.test(msg) ||
    /\bjwt expired\b|\b(?:auth )?session(?: has)? expired\b|\btoken(?: has)? expired\b/i.test(msg) ||
    /\bvalid positive (?:host )?epoch\b|\bpublic key must not be empty\b|\binvalid host epoch\b|\bweb crypto api .* not available\b/i.test(msg)
  ) {
    return 'permanent_auth';
  }

  return 'transient';
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): ReturnType<typeof setTimeout> {
  if (typeof (timer as any)?.unref === 'function') {
    (timer as any).unref();
  }
  return timer;
}

async function syncAuthoritativeHostKey(params: {
  roomId: string;
  userId: string;
  room: RoomInfo;
  getHostKeyHandle: (roomId: string) => Promise<HostKeyHandleLike | null>;
  generateHostKeyHandle: (roomId: string) => Promise<HostKeyHandleLike>;
  registerHostPubKey: (roomId: string, pubkey: string, epoch: number) => Promise<RoomInfo>;
  isStale: () => boolean;
}): Promise<{ room: RoomInfo; registeredNewKey: boolean } | null> {
  const { roomId, userId, room, isStale } = params;
  if (room.hostId !== userId) {
    return { room, registeredNewKey: false };
  }
  const epoch = room.hostEpoch;
  if (typeof epoch !== 'number' || !Number.isInteger(epoch) || epoch <= 0) {
    throw new Error(`[security] Host authority missing valid positive epoch (${epoch})`);
  }

  let keyHandle = await params.getHostKeyHandle(roomId);
  if (isStale()) return null;

  if (!keyHandle) {
    keyHandle = await params.generateHostKeyHandle(roomId);
    if (isStale()) return null;
  }

  if (room.hostPubkey === keyHandle.publicKeyStr) {
    return { room, registeredNewKey: false };
  }

  const registered = await params.registerHostPubKey(roomId, keyHandle.publicKeyStr, epoch);
  if (isStale()) return null;

  if (
    registered.hostId !== userId ||
    registered.hostEpoch !== epoch ||
    registered.hostPubkey !== keyHandle.publicKeyStr
  ) {
    throw new Error('[security] Host public key registration verification failed');
  }

  return { room: registered, registeredNewKey: true };
}

export interface RoomAuthorityDeps {
  roomId: string;
  userId: string;
  initialRoom: RoomInfo;
  initialAuthorityVerified?: boolean;
  initialBaseline?: { epoch: number; seq: number };
  getClientId: () => string;
  getStatus: () => ConnStatus;
  getPeers: () => Peer[];
  getRoomApi: {
    getRoom: (roomId: string) => Promise<RoomInfo>;
    claimHost: (roomId: string) => Promise<RoomInfo>;
    heartbeat: (roomId: string) => Promise<void>;
    getHostKeyHandle: (roomId: string) => Promise<HostKeyHandleLike | null>;
    generateHostKeyHandle: (roomId: string) => Promise<HostKeyHandleLike>;
    registerHostPubKey: (roomId: string, pubkey: string, epoch: number) => Promise<RoomInfo>;
  };
  initSequenceBaseline: (roomId: string, epoch: number, baselineSeq: number) => Promise<void>;
  onRoomUpdated: (room: RoomInfo) => void;
  onHostOnlyUpdated: (hostOnly: boolean) => void;
  onAuthorityChange?: (verified: boolean) => void;
  onPresenceSynced?: (synced: boolean) => void;
  onRequestState: () => void;
  onNotifyHostChanged: () => void;
  onRoomExpired?: (message: string) => void;
  now?: () => number;
  initialRequestDelayMs?: number;
  retryDelayMs?: number;
  maxRetryDelayMs?: number;
  maxRecoveryAttempts?: number;
  random?: () => number;
}

export interface RoomAuthorityController {
  getRoom: () => RoomInfo;
  getLifecyclePhase: () => ConnectionLifecyclePhase;
  isAuthorityVerified: () => boolean;
  isPresenceSynced: () => boolean;
  isHost: () => boolean;
  canControl: () => boolean;
  getHostMissingCount: () => number;
  isRecoveryPending: () => boolean;
  applyAuthoritativeRoom: (room: RoomInfo) => void;
  applyLiveHostOnly: (hostOnly: boolean) => void;
  handleStatusChange: (status: ConnStatus) => void;
  handlePresenceChange: (peers: Peer[]) => void;
  handleHostEvent: () => Promise<boolean>;
  reconcileRoom: (reason?: 'connected' | 'host') => Promise<boolean>;
  attemptHostClaim: () => Promise<RoomInfo | null>;
  tickMonitor: () => Promise<void>;
  dispose: () => void;
}

/**
 * Coordinates authoritative room/host state across initial join, automatic host takeover,
 * presence monitoring, bounded failure recovery, and ISS-06 transport reconnections.
 */
export function createRoomAuthorityController(deps: RoomAuthorityDeps): RoomAuthorityController {
  let currentRoom: RoomInfo = deps.initialRoom;
  const initialStatus = deps.getStatus();
  let connLifecycle: ConnectionLifecyclePhase =
    initialStatus === 'connected'
      ? 'connected'
      : initialStatus === 'reconnecting' || initialStatus === 'offline'
        ? 'disconnected_after_join'
        : 'awaiting_initial_connect';
  let authorityVerified =
    connLifecycle === 'disconnected_after_join' ? false : (deps.initialAuthorityVerified ?? true);
  let lastStatus: ConnStatus = initialStatus;
  let hasFreshPresence = false;
  let hostMissing = 0;
  let disposed = false;

  let connGen = 0;
  let syncGen = 0;
  let recoveryGen = 0;

  let pendingConnectSync = false;
  let pendingInitialStateRequest = false;
  let initialRequestTimer: ReturnType<typeof setTimeout> | null = null;
  let activeConnectReconcile: Promise<boolean> | null = null;
  let activeReconcileTask: Promise<boolean> | null = null;
  let activeKeyRecovery: Promise<boolean> | null = null;
  let claimInFlight: Promise<RoomInfo | null> | null = null;
  let pendingEpochConvergence: { connGen: number; targetEpoch: number } | null = null;

  let announcedHostEpoch =
    deps.initialRoom.hostId === deps.userId && deps.initialRoom.hostPubkey
      ? (deps.initialRoom.hostEpoch ?? 1)
      : 0;
  let pendingHostAnnouncementEpoch: number | null =
    deps.initialRoom.hostId === deps.userId && !deps.initialRoom.hostPubkey
      ? (deps.initialRoom.hostEpoch ?? 1)
      : null;

  let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  let recoveryTarget: { mode: 'reconcile'; epoch: null } | { mode: 'host_key'; epoch: number } | null = null;
  // Single monotonic budget per logical recovery episode; never reset merely by switching target mode.
  let recoveryBudgetUsed = 0;
  let recoveryExhausted = false;

  const initializedBaselines = new Map<number, number>();
  if (deps.initialBaseline && deps.initialBaseline.epoch > 0) {
    initializedBaselines.set(deps.initialBaseline.epoch, Math.max(0, deps.initialBaseline.seq));
  }

  const maxRecoveryAttempts =
    typeof deps.maxRecoveryAttempts === 'number' && Number.isInteger(deps.maxRecoveryAttempts) && deps.maxRecoveryAttempts >= 0
      ? deps.maxRecoveryAttempts
      : DEFAULT_MAX_RECOVERY_ATTEMPTS;
  const baseRetryDelayMs =
    typeof deps.retryDelayMs === 'number' && Number.isFinite(deps.retryDelayMs) && deps.retryDelayMs > 0
      ? deps.retryDelayMs
      : DEFAULT_RECOVERY_BASE_MS;
  const maxRetryDelayMs =
    typeof deps.maxRetryDelayMs === 'number' && Number.isFinite(deps.maxRetryDelayMs) && deps.maxRetryDelayMs >= baseRetryDelayMs
      ? deps.maxRetryDelayMs
      : Math.max(baseRetryDelayMs, DEFAULT_RECOVERY_MAX_MS);
  const initialRequestDelayMs =
    typeof deps.initialRequestDelayMs === 'number' && Number.isFinite(deps.initialRequestDelayMs) && deps.initialRequestDelayMs >= 0
      ? deps.initialRequestDelayMs
      : DEFAULT_INITIAL_REQUEST_DELAY_MS;

  const setAuthorityVerified = (verified: boolean) => {
    if (authorityVerified === verified) return;
    authorityVerified = verified;
    deps.onAuthorityChange?.(verified);
  };

  const setFreshPresence = (synced: boolean) => {
    if (hasFreshPresence === synced) return;
    hasFreshPresence = synced;
    deps.onPresenceSynced?.(synced);
  };

  const clearInitialRequestTimer = () => {
    if (initialRequestTimer) {
      clearTimeout(initialRequestTimer);
      initialRequestTimer = null;
    }
  };

  const cancelRecovery = (opts: { resetEpisode?: boolean } = {}) => {
    ++recoveryGen;
    if (recoveryTimer) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }
    recoveryTarget = null;
    if (opts.resetEpisode) {
      recoveryBudgetUsed = 0;
      recoveryExhausted = false;
    }
  };

  /** Halt verification, pending syncs, and retries on terminal room expiry or auth failures. */
  const haltAuthorityForTerminalError = (kind: 'expired' | 'permanent_auth') => {
    setAuthorityVerified(false);
    pendingConnectSync = false;
    pendingInitialStateRequest = false;
    pendingEpochConvergence = null;
    clearInitialRequestTimer();
    recoveryExhausted = true;
    cancelRecovery({ resetEpisode: false });
    if (kind === 'expired') {
      deps.onRoomExpired?.('This room has expired.');
    }
  };

  const flushInitialStateRequest = () => {
    if (disposed || !pendingInitialStateRequest) return;
    if (deps.getStatus() !== 'connected' || !authorityVerified) return;
    pendingInitialStateRequest = false;
    clearInitialRequestTimer();
    deps.onRequestState();
  };

  const armInitialStateRequest = () => {
    clearInitialRequestTimer();
    if (disposed || deps.getStatus() !== 'connected' || !authorityVerified) return;
    if (hasFreshPresence) {
      pendingInitialStateRequest = false;
      deps.onRequestState();
      return;
    }
    pendingInitialStateRequest = true;
    const expectedConnGen = connGen;
    const timerHandle = unrefTimer(
      setTimeout(() => {
        if (initialRequestTimer === timerHandle) {
          initialRequestTimer = null;
        }
        if (disposed || expectedConnGen !== connGen) return;
        flushInitialStateRequest();
      }, initialRequestDelayMs)
    );
    initialRequestTimer = timerHandle;
  };

  const ensureEpochBaseline = async (room: RoomInfo, isStale: () => boolean): Promise<boolean> => {
    const epoch = room.hostEpoch;
    if (typeof epoch !== 'number' || !Number.isInteger(epoch) || epoch <= 0) {
      throw new Error(`[security] Cannot initialize baseline: invalid host epoch (${epoch})`);
    }
    const targetSeq = resolveEpochSequenceBaseline(room);
    const prevSeq = initializedBaselines.get(epoch);
    if (prevSeq !== undefined && prevSeq >= targetSeq) {
      return !isStale();
    }
    await deps.initSequenceBaseline(deps.roomId, epoch, targetSeq);
    if (isStale()) return false;
    initializedBaselines.set(epoch, Math.max(initializedBaselines.get(epoch) ?? 0, targetSeq));
    return true;
  };

  const maybeNotifyHostChanged = (room: RoomInfo, forceNotifyForEpoch: boolean) => {
    const epoch = room.hostEpoch ?? 1;
    if (
      disposed ||
      deps.getStatus() !== 'connected' ||
      !authorityVerified ||
      room.hostId !== deps.userId ||
      !room.hostPubkey
    ) {
      return;
    }
    const needsAnnouncement = forceNotifyForEpoch || pendingHostAnnouncementEpoch === epoch;
    if (!needsAnnouncement || announcedHostEpoch >= epoch) {
      if (pendingHostAnnouncementEpoch === epoch && announcedHostEpoch >= epoch) {
        pendingHostAnnouncementEpoch = null;
      }
      return;
    }
    announcedHostEpoch = epoch;
    pendingHostAnnouncementEpoch = null;
    deps.onNotifyHostChanged();
  };

  const applyServerRoomSnapshot = (
    room: RoomInfo,
    verified: boolean,
    opts: { preserveClaimInFlight?: boolean } = {}
  ): boolean => {
    const prevEpoch = currentRoom.hostEpoch ?? 1;
    const nextEpoch = room.hostEpoch ?? 1;
    if (nextEpoch < prevEpoch) return false;
    const ownerOrEpochChanged = room.hostId !== currentRoom.hostId || nextEpoch > prevEpoch;

    currentRoom = room;
    if (room.hostId === deps.userId) {
      hostMissing = 0;
    }
    if (room.hostId !== deps.userId) {
      pendingHostAnnouncementEpoch = null;
    } else if (pendingHostAnnouncementEpoch !== null && nextEpoch > pendingHostAnnouncementEpoch) {
      pendingHostAnnouncementEpoch = null;
    }

    if (ownerOrEpochChanged) {
      if (!opts.preserveClaimInFlight) {
        claimInFlight = null;
      }
      // A genuinely new server owner or higher epoch begins a clean recovery episode.
      cancelRecovery({ resetEpisode: true });
    }

    const canVerify = verified && deps.getStatus() === 'connected';
    setAuthorityVerified(canVerify);

    deps.onRoomUpdated(room);
    if (typeof room.hostOnly === 'boolean') {
      deps.onHostOnlyUpdated(room.hostOnly);
    }
    return true;
  };

  const computeRetryDelayMs = (attemptIdx: number): number => {
    const expDelay = Math.min(maxRetryDelayMs, baseRetryDelayMs * Math.pow(2, Math.min(attemptIdx, 30)));
    const rawRand = deps.random ? deps.random() : Math.random();
    const rand = Number.isFinite(rawRand) ? Math.min(1, Math.max(0, rawRand)) : 0.5;
    return Math.max(1, Math.round(expDelay * (RECOVERY_JITTER_MIN + (1 - RECOVERY_JITTER_MIN) * rand)));
  };

  const finishDeferredConnectSync = async (isObsolete: () => boolean): Promise<boolean> => {
    if (!pendingConnectSync || isObsolete() || deps.getStatus() !== 'connected') {
      return true;
    }
    try {
      await deps.getRoomApi.heartbeat(deps.roomId);
    } catch {
      // Heartbeat errors must not discard verified room authority
    }
    if (!pendingConnectSync || isObsolete() || deps.getStatus() !== 'connected') {
      return false;
    }
    pendingConnectSync = false;
    pendingInitialStateRequest = false;
    clearInitialRequestTimer();
    deps.onRequestState();
    return true;
  };

  const scheduleRecovery = (mode: 'reconcile' | 'host_key', epoch: number | null) => {
    if (disposed || deps.getStatus() !== 'connected' || recoveryExhausted) {
      return;
    }
    if (currentRoom.hostId === deps.userId && mode === 'host_key' && (currentRoom.hostEpoch ?? 1) !== epoch) {
      return;
    }
    if (mode === 'reconcile' && activeConnectReconcile) {
      return;
    }
    if (mode === 'host_key' && activeKeyRecovery && recoveryTarget?.mode === 'host_key' && recoveryTarget.epoch === epoch) {
      return;
    }
    if (
      recoveryTimer &&
      recoveryTarget &&
      recoveryTarget.mode === mode &&
      recoveryTarget.epoch === epoch
    ) {
      return;
    }

    if (recoveryTimer) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }

    if (recoveryBudgetUsed >= maxRecoveryAttempts) {
      recoveryExhausted = true;
      recoveryTarget = null;
      pendingConnectSync = false;
      ++recoveryGen;
      return;
    }

    const delayMs = computeRetryDelayMs(recoveryBudgetUsed);
    recoveryBudgetUsed += 1;
    const expectedConnGen = connGen;
    const expectedRecoveryGen = ++recoveryGen;
    recoveryTarget =
      mode === 'host_key'
        ? { mode: 'host_key', epoch: epoch as number }
        : { mode: 'reconcile', epoch: null };

    const timerHandle = unrefTimer(
      setTimeout(() => {
        if (recoveryTimer === timerHandle) {
          recoveryTimer = null;
        }
        if (
          disposed ||
          expectedConnGen !== connGen ||
          expectedRecoveryGen !== recoveryGen ||
          deps.getStatus() !== 'connected'
        ) {
          return;
        }
        if (mode === 'reconcile') {
          void reconcileRoomInternal(pendingConnectSync ? 'connected' : 'host');
        } else if (epoch !== null) {
          void recoverHostKey(epoch, expectedConnGen, expectedRecoveryGen);
        }
      }, delayMs)
    );
    recoveryTimer = timerHandle;
  };

  const recoverHostKey = (
    targetEpoch: number,
    expectedConnGen = connGen,
    expectedRecoveryGen = recoveryGen
  ): Promise<boolean> => {
    if (
      disposed ||
      expectedConnGen !== connGen ||
      deps.getStatus() !== 'connected' ||
      currentRoom.hostId !== deps.userId ||
      (currentRoom.hostEpoch ?? 1) !== targetEpoch
    ) {
      return Promise.resolve(false);
    }
    if (authorityVerified && currentRoom.hostPubkey) {
      return Promise.resolve(true);
    }
    if (activeKeyRecovery) {
      return activeKeyRecovery;
    }

    const mySyncGen = syncGen;
    const isObsolete = () =>
      disposed ||
      connGen !== expectedConnGen ||
      syncGen !== mySyncGen ||
      expectedRecoveryGen !== recoveryGen ||
      deps.getStatus() !== 'connected' ||
      currentRoom.hostId !== deps.userId ||
      (currentRoom.hostEpoch ?? 1) !== targetEpoch;

    let task!: Promise<boolean>;
    task = (async (): Promise<boolean> => {
      try {
        const snapshot = currentRoom;
        if (!(await ensureEpochBaseline(snapshot, isObsolete))) {
          return false;
        }

        const synced = await syncAuthoritativeHostKey({
          roomId: deps.roomId,
          userId: deps.userId,
          room: snapshot,
          getHostKeyHandle: deps.getRoomApi.getHostKeyHandle,
          generateHostKeyHandle: deps.getRoomApi.generateHostKeyHandle,
          registerHostPubKey: deps.getRoomApi.registerHostPubKey,
          isStale: isObsolete
        });
        if (!synced || isObsolete()) {
          return false;
        }

        if (!(await ensureEpochBaseline(synced.room, isObsolete))) {
          return false;
        }

        if (!applyServerRoomSnapshot(synced.room, true)) {
          return false;
        }

        // Capture recoveryGen after resetting the episode so our own cancelRecovery()
        // does not mark post-commit heartbeat / deferred sync obsolete, while any later
        // supersede (dispose, disconnect, handleHostEvent, higher epoch) still aborts.
        cancelRecovery({ resetEpisode: true });
        const postCommitRecoveryGen = recoveryGen;
        const isPostCommitObsolete = () =>
          disposed ||
          connGen !== expectedConnGen ||
          syncGen !== mySyncGen ||
          postCommitRecoveryGen !== recoveryGen ||
          deps.getStatus() !== 'connected' ||
          currentRoom.hostId !== deps.userId ||
          (currentRoom.hostEpoch ?? 1) !== targetEpoch;

        maybeNotifyHostChanged(synced.room, synced.registeredNewKey);

        if (pendingConnectSync) {
          await finishDeferredConnectSync(isPostCommitObsolete);
        } else if (!isPostCommitObsolete()) {
          try {
            await deps.getRoomApi.heartbeat(deps.roomId);
          } catch {
            // Heartbeat errors must not discard verified room authority
          }
          if (!isPostCommitObsolete()) {
            flushInitialStateRequest();
          }
        }

        return true;
      } catch (err) {
        if (
          disposed ||
          connGen !== expectedConnGen ||
          syncGen !== mySyncGen ||
          expectedRecoveryGen !== recoveryGen ||
          currentRoom.hostId !== deps.userId ||
          (currentRoom.hostEpoch ?? 1) !== targetEpoch
        ) {
          return false;
        }

        if (activeKeyRecovery === task) {
          activeKeyRecovery = null;
        }

        setAuthorityVerified(false);
        const kind = classifyAuthorityError(err);
        if (kind === 'expired' || kind === 'permanent_auth') {
          haltAuthorityForTerminalError(kind);
          return false;
        }
        if (kind === 'ownership_mismatch') {
          // Even on the final permitted retry, reconcile authoritative server state so we
          // discover and adopt any newer owner/epoch without emitting false host claims.
          void reconcileRoomInternal(pendingConnectSync ? 'connected' : 'host', {
            fromOwnershipMismatch: true
          });
          return false;
        }

        scheduleRecovery('host_key', targetEpoch);
        return false;
      } finally {
        if (activeKeyRecovery === task) {
          activeKeyRecovery = null;
        }
        flushPendingEpochConvergence(expectedConnGen);
      }
    })();

    activeKeyRecovery = task;
    return task;
  };

  /**
   * Run at most one bounded, post-settlement authoritative getRoom() check on the active
   * connection when a late claim completion observed a higher server epoch while another
   * current-generation operation was in flight.
   */
  const flushPendingEpochConvergence = (expectedConnGen = connGen) => {
    const queued = pendingEpochConvergence;
    if (
      !queued ||
      disposed ||
      expectedConnGen !== connGen ||
      queued.connGen !== connGen ||
      deps.getStatus() !== 'connected'
    ) {
      return;
    }
    if (
      activeConnectReconcile !== null ||
      activeReconcileTask !== null ||
      activeKeyRecovery !== null ||
      claimInFlight !== null ||
      recoveryTimer !== null
    ) {
      return;
    }
    pendingEpochConvergence = null;
    if (queued.targetEpoch <= (currentRoom.hostEpoch ?? 1)) {
      return;
    }
    void reconcileRoomInternal('host');
  };

  const queueOrRunEpochConvergence = (targetEpoch: number) => {
    if (disposed || deps.getStatus() !== 'connected') {
      return;
    }
    if (targetEpoch <= (currentRoom.hostEpoch ?? 1)) {
      return;
    }
    if (!pendingEpochConvergence || pendingEpochConvergence.connGen !== connGen) {
      pendingEpochConvergence = { connGen, targetEpoch };
    } else if (targetEpoch > pendingEpochConvergence.targetEpoch) {
      pendingEpochConvergence.targetEpoch = targetEpoch;
    }
    flushPendingEpochConvergence(connGen);
  };

  const reconcileRoomInternal = (
    reason: 'connected' | 'host' = 'host',
    opts: { fromOwnershipMismatch?: boolean } = {}
  ): Promise<boolean> => {
    if (disposed) return Promise.resolve(false);
    if (reason === 'connected') {
      pendingConnectSync = true;
      if (!opts.fromOwnershipMismatch && activeConnectReconcile) {
        return activeConnectReconcile;
      }
    }

    const myConnGen = connGen;
    const gen = ++syncGen;
    if (reason === 'host' || opts.fromOwnershipMismatch) {
      activeConnectReconcile = null;
    }
    const isObsolete = () => disposed || myConnGen !== connGen || gen !== syncGen;
    const isRoomSuperseded = (expectedEpoch: number) =>
      disposed ||
      myConnGen !== connGen ||
      currentRoom.hostId !== deps.userId ||
      (currentRoom.hostEpoch ?? 1) !== expectedEpoch;

    let task!: Promise<boolean>;
    task = (async (): Promise<boolean> => {
      let fetched: RoomInfo | null = null;
      try {
        fetched = await deps.getRoomApi.getRoom(deps.roomId);
        if (isObsolete()) return false;

        const nowTs = deps.now ? deps.now() : Date.now();
        if (Number.isFinite(fetched.expiresAt) && nowTs > fetched.expiresAt) {
          applyServerRoomSnapshot(fetched, false);
          pendingConnectSync = false;
          recoveryExhausted = true;
          cancelRecovery({ resetEpisode: false });
          deps.onRoomExpired?.('This room has expired.');
          return false;
        }

        if (typeof fetched.hostEpoch !== 'number' || !Number.isInteger(fetched.hostEpoch) || fetched.hostEpoch <= 0) {
          throw new Error(`[security] Host authority missing valid positive epoch (${fetched.hostEpoch})`);
        }
        if (fetched.hostEpoch < (currentRoom.hostEpoch ?? 1)) {
          // Treat stale lower-epoch reads (e.g. lagging replica) as a transient error so we
          // never adopt stale state yet preserve/bound pendingConnectSync under active recovery.
          const staleEpoch = fetched.hostEpoch;
          fetched = null;
          throw new Error(`[security] Stale room snapshot epoch (${staleEpoch} < ${currentRoom.hostEpoch ?? 1})`);
        }

        if (!(await ensureEpochBaseline(fetched, isObsolete))) {
          return false;
        }

        if (fetched.hostId === deps.userId) {
          if (!applyServerRoomSnapshot(fetched, false, { preserveClaimInFlight: true })) {
            return false;
          }
          if (pendingHostAnnouncementEpoch === null && !fetched.hostPubkey) {
            pendingHostAnnouncementEpoch = fetched.hostEpoch;
          }
          if (deps.getStatus() !== 'connected' || myConnGen !== connGen) {
            return false;
          }

          const synced = await syncAuthoritativeHostKey({
            roomId: deps.roomId,
            userId: deps.userId,
            room: fetched,
            getHostKeyHandle: deps.getRoomApi.getHostKeyHandle,
            generateHostKeyHandle: deps.getRoomApi.generateHostKeyHandle,
            registerHostPubKey: deps.getRoomApi.registerHostPubKey,
            isStale: () => isRoomSuperseded(fetched!.hostEpoch!) || deps.getStatus() !== 'connected'
          });
          if (!synced || isRoomSuperseded(fetched.hostEpoch) || deps.getStatus() !== 'connected') {
            return false;
          }

          if (!(await ensureEpochBaseline(synced.room, isObsolete))) {
            return false;
          }

          if (!applyServerRoomSnapshot(synced.room, true)) {
            return false;
          }

          cancelRecovery({ resetEpisode: true });
          maybeNotifyHostChanged(synced.room, synced.registeredNewKey);
        } else {
          if (!applyServerRoomSnapshot(fetched, true)) {
            return false;
          }
          cancelRecovery({ resetEpisode: true });
        }

        if (!(await finishDeferredConnectSync(isObsolete))) {
          return false;
        }

        return true;
      } catch (err) {
        if (isObsolete()) return false;

        console.warn('[security] Authoritative room reconciliation failed', err);
        hostMissing = 0;
        setAuthorityVerified(false);
        const kind = classifyAuthorityError(err);

        if (activeConnectReconcile === task) {
          activeConnectReconcile = null;
        }

        if (kind === 'expired' || kind === 'permanent_auth') {
          haltAuthorityForTerminalError(kind);
          return false;
        }

        if (fetched && fetched.hostId === deps.userId && fetched.hostEpoch && kind !== 'ownership_mismatch') {
          scheduleRecovery('host_key', fetched.hostEpoch);
          return false;
        }

        if (kind === 'ownership_mismatch' && recoveryBudgetUsed >= maxRecoveryAttempts) {
          // Budget is already exhausted on this reconcile retry: perform a single bounded
          // read-only getRoom() convergence probe without another registerHostPubKey attempt
          // or retry-budget reset so a silent takeover cannot leave the client stranded.
          const hadPendingConnectSync = pendingConnectSync;
          recoveryExhausted = true;
          recoveryTarget = null;
          pendingConnectSync = false;
          ++recoveryGen;
          try {
            const probed = await deps.getRoomApi.getRoom(deps.roomId);
            if (isObsolete() || deps.getStatus() !== 'connected') {
              return false;
            }
            const probeNow = deps.now ? deps.now() : Date.now();
            if (Number.isFinite(probed.expiresAt) && probeNow > probed.expiresAt) {
              applyServerRoomSnapshot(probed, false);
              haltAuthorityForTerminalError('expired');
              return false;
            }
            if (typeof probed.hostEpoch !== 'number' || !Number.isInteger(probed.hostEpoch) || probed.hostEpoch <= 0) {
              return false;
            }
            if (probed.hostEpoch < (currentRoom.hostEpoch ?? 1)) {
              return false;
            }
            if (!(await ensureEpochBaseline(probed, isObsolete))) {
              return false;
            }
            if (probed.hostId !== deps.userId) {
              if (!applyServerRoomSnapshot(probed, true)) {
                return false;
              }
              cancelRecovery({ resetEpisode: true });
              if (hadPendingConnectSync) {
                pendingConnectSync = true;
                if (!(await finishDeferredConnectSync(isObsolete))) {
                  return false;
                }
              }
              return true;
            }
            if (probed.hostEpoch > (fetched?.hostEpoch ?? 0)) {
              applyServerRoomSnapshot(probed, false);
              recoveryExhausted = true;
              cancelRecovery({ resetEpisode: false });
            }
          } catch {
            // Bounded final probe failed: stay fail-closed with zero additional retries.
          }
          return false;
        }

        scheduleRecovery('reconcile', null);
        return false;
      } finally {
        if (activeConnectReconcile === task) {
          activeConnectReconcile = null;
        }
        if (activeReconcileTask === task) {
          activeReconcileTask = null;
        }
        flushPendingEpochConvergence(myConnGen);
      }
    })();

    activeReconcileTask = task;
    if (reason === 'connected') {
      activeConnectReconcile = task;
    }
    return task;
  };

  const reconcileRoom = (reason: 'connected' | 'host' = 'host'): Promise<boolean> =>
    reconcileRoomInternal(reason);

  const attemptHostClaim = (): Promise<RoomInfo | null> => {
    if (disposed) return Promise.resolve(null);
    if (claimInFlight) return claimInFlight;

    const myConnGen = connGen;

    const task = (async (): Promise<RoomInfo | null> => {
      let claimed: RoomInfo | null = null;
      try {
        claimed = await deps.getRoomApi.claimHost(deps.roomId);
        if (disposed) return null;

        if (typeof claimed.hostEpoch !== 'number' || !Number.isInteger(claimed.hostEpoch) || claimed.hostEpoch <= 0) {
          throw new Error(`[security] Claimed room missing valid positive epoch (${claimed.hostEpoch})`);
        }

        // Reject stale claim completion BEFORE touching syncGen, currentRoom, or recovery state.
        if (myConnGen !== connGen || deps.getStatus() !== 'connected') {
          if (deps.getStatus() === 'connected') {
            queueOrRunEpochConvergence(claimed.hostEpoch);
          }
          return null;
        }

        if (claimed.hostEpoch < (currentRoom.hostEpoch ?? 1)) {
          return null;
        }

        const claimedEpoch = claimed.hostEpoch;
        const claimSyncGen = ++syncGen;

        if (claimed.hostId !== deps.userId) {
          const isClaimObsolete = () =>
            disposed || myConnGen !== connGen || syncGen !== claimSyncGen;
          if (!(await ensureEpochBaseline(claimed, isClaimObsolete))) return null;
          applyServerRoomSnapshot(claimed, deps.getStatus() === 'connected');
          cancelRecovery({ resetEpisode: true });
          return null;
        }

        if (!applyServerRoomSnapshot(claimed, false, { preserveClaimInFlight: true })) {
          return null;
        }
        pendingHostAnnouncementEpoch = claimedEpoch;
        cancelRecovery({ resetEpisode: true });

        const isClaimStillLive = () =>
          disposed ||
          myConnGen !== connGen ||
          deps.getStatus() !== 'connected' ||
          currentRoom.hostId !== deps.userId ||
          (currentRoom.hostEpoch ?? 1) !== claimedEpoch;

        if (isClaimStillLive()) {
          return null;
        }

        if (!(await ensureEpochBaseline(claimed, isClaimStillLive))) {
          return null;
        }

        const synced = await syncAuthoritativeHostKey({
          roomId: deps.roomId,
          userId: deps.userId,
          room: claimed,
          getHostKeyHandle: deps.getRoomApi.getHostKeyHandle,
          generateHostKeyHandle: deps.getRoomApi.generateHostKeyHandle,
          registerHostPubKey: deps.getRoomApi.registerHostPubKey,
          isStale: isClaimStillLive
        });
        if (!synced || isClaimStillLive()) {
          return null;
        }

        if (!(await ensureEpochBaseline(synced.room, isClaimStillLive))) {
          return null;
        }

        if (!applyServerRoomSnapshot(synced.room, true, { preserveClaimInFlight: true })) {
          return null;
        }

        cancelRecovery({ resetEpisode: true });
        maybeNotifyHostChanged(synced.room, true);
        return synced.room;
      } catch (err) {
        if (disposed || myConnGen !== connGen || deps.getStatus() !== 'connected') {
          return null;
        }

        const kind = classifyAuthorityError(err);
        if (
          claimed?.hostId === deps.userId &&
          currentRoom.hostId === deps.userId &&
          (currentRoom.hostEpoch ?? 1) === claimed.hostEpoch
        ) {
          console.warn('[security] Failed to finalize host takeover key registration', err);
          setAuthorityVerified(false);
          if (kind === 'expired' || kind === 'permanent_auth') {
            haltAuthorityForTerminalError(kind);
          } else if (kind === 'ownership_mismatch') {
            void reconcileRoomInternal('host', { fromOwnershipMismatch: true });
          } else {
            scheduleRecovery('host_key', claimed.hostEpoch);
          }
        } else if (kind === 'expired' || kind === 'permanent_auth') {
          haltAuthorityForTerminalError(kind);
        }
        return null;
      }
    })().finally(() => {
      if (claimInFlight === task) {
        claimInFlight = null;
      }
      flushPendingEpochConvergence(myConnGen);
    });

    claimInFlight = task;
    return task;
  };

  return {
    getRoom: () => currentRoom,
    getLifecyclePhase: () => connLifecycle,
    isAuthorityVerified: () => authorityVerified,
    isPresenceSynced: () => hasFreshPresence,
    isHost: () => authorityVerified && currentRoom.hostId === deps.userId,
    canControl: () => authorityVerified && (!currentRoom.hostOnly || currentRoom.hostId === deps.userId),
    getHostMissingCount: () => hostMissing,
    isRecoveryPending: () =>
      recoveryTimer !== null ||
      activeConnectReconcile !== null ||
      activeReconcileTask !== null ||
      activeKeyRecovery !== null ||
      pendingEpochConvergence !== null,
    applyAuthoritativeRoom: (room: RoomInfo) => {
      if (disposed) return;
      ++syncGen;
      pendingConnectSync = false;
      activeConnectReconcile = null;
      activeReconcileTask = null;
      applyServerRoomSnapshot(room, deps.getStatus() === 'connected');
      if (deps.getStatus() === 'connected') {
        cancelRecovery({ resetEpisode: true });
        flushPendingEpochConvergence(connGen);
      }
    },
    applyLiveHostOnly: (hostOnly: boolean) => {
      if (disposed) return;
      currentRoom = { ...currentRoom, hostOnly };
      deps.onRoomUpdated(currentRoom);
      deps.onHostOnlyUpdated(hostOnly);
    },
    handleStatusChange: (status: ConnStatus) => {
      if (disposed) return;
      if (status !== 'connected') {
        hostMissing = 0;
        setFreshPresence(false);
        pendingInitialStateRequest = false;
        clearInitialRequestTimer();
        if (status === 'connecting' && connLifecycle === 'awaiting_initial_connect') {
          lastStatus = status;
          return;
        }
        connLifecycle = 'disconnected_after_join';
        ++connGen;
        ++syncGen;
        activeConnectReconcile = null;
        activeReconcileTask = null;
        activeKeyRecovery = null;
        claimInFlight = null;
        pendingConnectSync = false;
        pendingEpochConvergence = null;
        cancelRecovery({ resetEpisode: true });
        setAuthorityVerified(false);
        lastStatus = status;
        return;
      }

      if (lastStatus === 'connected' && connLifecycle === 'connected') {
        return;
      }
      lastStatus = 'connected';

      if (connLifecycle === 'awaiting_initial_connect') {
        connLifecycle = 'connected';
        if (!authorityVerified && currentRoom.hostId === deps.userId) {
          cancelRecovery({ resetEpisode: true });
          scheduleRecovery('host_key', currentRoom.hostEpoch ?? 1);
          return;
        }
        armInitialStateRequest();
        return;
      }

      connLifecycle = 'connected';
      cancelRecovery({ resetEpisode: true });
      void reconcileRoomInternal('connected');
    },
    handlePresenceChange: (peers: Peer[]) => {
      if (disposed) return;
      const clientId = deps.getClientId();
      const synced = deps.getStatus() === 'connected' && peers.some((p) => p.clientId === clientId);
      setFreshPresence(synced);
      if (synced) {
        flushInitialStateRequest();
      }
    },
    handleHostEvent: () => {
      if (disposed) return Promise.resolve(false);
      return reconcileRoomInternal('host');
    },
    reconcileRoom,
    attemptHostClaim,
    tickMonitor: async () => {
      if (disposed) return;
      const nowTs = deps.now ? deps.now() : Date.now();
      if (nowTs > currentRoom.expiresAt) {
        pendingConnectSync = false;
        cancelRecovery({ resetEpisode: false });
        recoveryExhausted = true;
        deps.onRoomExpired?.('This room has expired.');
        return;
      }

      // Never keep refreshing server room_members.last_seen while authority is unverified
      // (e.g. broken post-claim host key registration or unresolved reconnect reconciliation),
      // so the server's 30s claim_host liveness timeout cannot be masked indefinitely.
      if (authorityVerified) {
        void deps.getRoomApi.heartbeat(deps.roomId).catch(() => {});
      }

      if (
        deps.getStatus() !== 'connected' ||
        !authorityVerified ||
        activeConnectReconcile !== null ||
        activeReconcileTask !== null ||
        activeKeyRecovery !== null ||
        pendingEpochConvergence !== null ||
        !hasFreshPresence
      ) {
        hostMissing = 0;
        return;
      }

      if (currentRoom.hostId === deps.userId) {
        hostMissing = 0;
        return;
      }

      const list = deps.getPeers();
      const myClientId = deps.getClientId();
      if (!list.some((p) => p.clientId === myClientId)) {
        hostMissing = 0;
        return;
      }

      const hostHere = list.some((p) => p.userId === currentRoom.hostId);
      if (hostHere) {
        hostMissing = 0;
        return;
      }

      hostMissing += 1;
      if (hostMissing >= 2 && list[0]?.clientId === myClientId && !claimInFlight) {
        hostMissing = 0;
        await attemptHostClaim();
      }
    },
    dispose: () => {
      disposed = true;
      ++connGen;
      ++syncGen;
      pendingConnectSync = false;
      pendingInitialStateRequest = false;
      clearInitialRequestTimer();
      cancelRecovery({ resetEpisode: true });
      activeConnectReconcile = null;
      activeReconcileTask = null;
      activeKeyRecovery = null;
      claimInFlight = null;
      pendingEpochConvergence = null;
      hostMissing = 0;
      setFreshPresence(false);
    }
  };
}

export interface ResolveAuthoritativeHostClientParams {
  peers: Peer[];
  hostId: string | null | undefined;
  authorityVerified: boolean;
  currentUserId?: string;
  myClientId?: string;
}

export type HostClientResolutionReason =
  | 'resolved'
  | 'unverified-authority'
  | 'missing-host-id'
  | 'invalid-peers'
  | 'inconsistent-presence'
  | 'malformed-host-presence'
  | 'host-not-present'
  | 'ambiguous-host-presence';

export interface AuthoritativeHostClientResolution {
  clientId: string | null;
  reason: HostClientResolutionReason;
  candidateCount: number;
}

function isValidJoinedAt(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function compareCodeUnitsDesc(a: string, b: string): number {
  if (a === b) return 0;
  return b < a ? -1 : 1;
}

/**
 * Resolve the single authoritative host clientId from Presence without trusting ascending
 * host-takeover sort order. Selects the newest host Presence entry (or deterministic tiebreak)
 * and fails closed whenever authority or Presence is unverified, missing, malformed, or ambiguous.
 */
export function resolveAuthoritativeHostClientId(
  params: ResolveAuthoritativeHostClientParams
): AuthoritativeHostClientResolution {
  if (!params.authorityVerified) {
    return { clientId: null, reason: 'unverified-authority', candidateCount: 0 };
  }
  const hostId = typeof params.hostId === 'string' ? params.hostId.trim() : '';
  if (!hostId) {
    return { clientId: null, reason: 'missing-host-id', candidateCount: 0 };
  }
  if (!Array.isArray(params.peers)) {
    return { clientId: null, reason: 'invalid-peers', candidateCount: 0 };
  }

  const seenClientUsers = new Map<string, string>();
  const hostCandidatesByClientId = new Map<string, Peer>();

  for (const peer of params.peers) {
    if (!peer || typeof peer !== 'object') {
      return { clientId: null, reason: 'inconsistent-presence', candidateCount: 0 };
    }
    const peerUserId = typeof peer.userId === 'string' ? peer.userId.trim() : '';
    const peerClientId = typeof peer.clientId === 'string' ? peer.clientId.trim() : '';

    if (peerClientId) {
      if (!peerUserId) {
        return { clientId: null, reason: 'inconsistent-presence', candidateCount: 0 };
      }
      const prevUser = seenClientUsers.get(peerClientId);
      if (prevUser !== undefined && prevUser !== peerUserId) {
        return { clientId: null, reason: 'inconsistent-presence', candidateCount: 0 };
      }
      seenClientUsers.set(peerClientId, peerUserId);

      if (
        params.myClientId &&
        params.currentUserId &&
        peerClientId === params.myClientId &&
        peerUserId !== params.currentUserId
      ) {
        return { clientId: null, reason: 'inconsistent-presence', candidateCount: 0 };
      }
    }

    if (peerUserId === hostId) {
      if (!peerClientId || peerClientId !== peer.clientId) {
        return { clientId: null, reason: 'malformed-host-presence', candidateCount: 0 };
      }
      if (peer.joinedAt !== undefined && !isValidJoinedAt(peer.joinedAt)) {
        return { clientId: null, reason: 'malformed-host-presence', candidateCount: 0 };
      }
      const existing = hostCandidatesByClientId.get(peerClientId);
      if (!existing) {
        hostCandidatesByClientId.set(peerClientId, peer);
      } else {
        // Deduplicate repeated clientId entries deterministically
        const existingValid = isValidJoinedAt(existing.joinedAt);
        const nextValid = isValidJoinedAt(peer.joinedAt);
        if (!existingValid && nextValid) {
          hostCandidatesByClientId.set(peerClientId, peer);
        } else if (existingValid && nextValid && peer.joinedAt > existing.joinedAt) {
          hostCandidatesByClientId.set(peerClientId, peer);
        }
      }
    }
  }

  const candidates = [...hostCandidatesByClientId.values()];
  if (candidates.length === 0) {
    return { clientId: null, reason: 'host-not-present', candidateCount: 0 };
  }

  if (candidates.length === 1) {
    return { clientId: candidates[0].clientId, reason: 'resolved', candidateCount: 1 };
  }

  // Multiple host tabs/rejoin entries: fail closed unless every candidate has a valid timestamp.
  if (candidates.some((c) => !isValidJoinedAt(c.joinedAt))) {
    return { clientId: null, reason: 'ambiguous-host-presence', candidateCount: candidates.length };
  }

  candidates.sort((a, b) => {
    if (b.joinedAt !== a.joinedAt) return b.joinedAt - a.joinedAt;
    return compareCodeUnitsDesc(a.clientId, b.clientId);
  });

  return { clientId: candidates[0].clientId, reason: 'resolved', candidateCount: candidates.length };
}

export interface WireRoomSessionParams {
  roomId: string;
  userId: string;
  initialRoom: RoomInfo;
  initialAuthorityVerified: boolean;
  initialBaselineSeq: number;
  profile: Profile;
  transport: Transport;
  media?: MediaManager;
  roomRef: { current: RoomInfo | null };
  peersRef: { current: Peer[] };
  hostOnlyRef: { current: boolean };
  isDisposed: () => boolean;
  onRoomUpdated: (room: RoomInfo) => void;
  onHostOnlyUpdated: (hostOnly: boolean) => void;
  onAuthorityChange: (verified: boolean) => void;
  onPresenceSynced?: (synced: boolean) => void;
  onPeersUpdated: (peers: Peer[]) => void;
  onStatusUpdated: (status: ConnStatus) => void;
  onSourceUpdated: (source: MediaSource | null) => void;
  onSyncStatusUpdated: (status: SyncStatus) => void;
  onRoomExpired: (message: string) => void;
  roomApi?: {
    getRoom: (roomId: string) => Promise<RoomInfo>;
    claimHost: (roomId: string) => Promise<RoomInfo>;
    heartbeat: (roomId: string) => Promise<void>;
    getHostKeyHandle: (roomId: string) => Promise<HostKeyHandleLike | null>;
    generateHostKeyHandle: (roomId: string) => Promise<HostKeyHandleLike>;
    registerHostPubKey: (roomId: string, pubkey: string, epoch: number) => Promise<RoomInfo>;
    getHostKeyPair?: typeof api.getHostKeyPair;
    updatePlayback?: typeof api.updatePlayback;
  };
  initSeqBaseline?: typeof initSequenceBaseline;
  recordHistory?: typeof addHistory;
  monitorIntervalMs?: number;
  authorityTiming?: Pick<
    RoomAuthorityDeps,
    'initialRequestDelayMs' | 'retryDelayMs' | 'maxRetryDelayMs' | 'maxRecoveryAttempts' | 'random' | 'now'
  >;
}

/**
 * Bind transport, authority controller, SyncService, MediaManager, and heartbeat/host-monitor loop
 * cleanly outside React effect boilerplate so lifecycle interactions are directly testable.
 */
export function wireRoomSessionRuntime(params: WireRoomSessionParams): {
  authority: RoomAuthorityController;
  sync: SyncService;
  media: MediaManager;
  cleanup: () => void;
} {
  const {
    roomId,
    userId,
    initialRoom,
    initialAuthorityVerified,
    initialBaselineSeq,
    profile,
    transport,
    roomRef,
    peersRef,
    hostOnlyRef,
    isDisposed
  } = params;
  const roomApi = params.roomApi ?? api;
  const generateHostKeyHandleFn = params.roomApi?.generateHostKeyHandle ?? generateHostKeyHandle;
  const getHostKeyPairFn = roomApi.getHostKeyPair ?? api.getHostKeyPair;
  const updatePlaybackFn = roomApi.updatePlayback ?? api.updatePlayback;
  const initSeqBaselineFn = params.initSeqBaseline ?? initSequenceBaseline;
  const recordHistoryFn = params.recordHistory ?? addHistory;

  let sync!: SyncService;
  let media: MediaManager | undefined;
  const authority = createRoomAuthorityController({
    roomId,
    userId,
    initialRoom,
    initialAuthorityVerified,
    initialBaseline: initialRoom.hostEpoch ? { epoch: initialRoom.hostEpoch, seq: initialBaselineSeq } : undefined,
    getClientId: () => transport.clientId,
    getStatus: () => transport.status,
    getPeers: () => peersRef.current,
    getRoomApi: {
      getRoom: roomApi.getRoom,
      claimHost: roomApi.claimHost,
      heartbeat: roomApi.heartbeat,
      getHostKeyHandle: roomApi.getHostKeyHandle,
      generateHostKeyHandle: generateHostKeyHandleFn,
      registerHostPubKey: roomApi.registerHostPubKey
    },
    initSequenceBaseline: initSeqBaselineFn,
    onRoomUpdated: (r) => {
      if (isDisposed()) return;
      roomRef.current = r;
      params.onRoomUpdated(r);
      media?.handleAuthorityUpdate?.();
    },
    onHostOnlyUpdated: (v) => {
      if (isDisposed()) return;
      hostOnlyRef.current = v;
      params.onHostOnlyUpdated(v);
    },
    onAuthorityChange: (verified) => {
      if (isDisposed()) return;
      params.onAuthorityChange(verified);
      media?.handleAuthorityUpdate?.();
    },
    onPresenceSynced: (synced) => {
      if (isDisposed()) return;
      params.onPresenceSynced?.(synced);
    },
    onRequestState: () => sync.requestState(),
    onNotifyHostChanged: () => transport.send('host', {}),
    onRoomExpired: (msg) => {
      if (!isDisposed()) params.onRoomExpired(msg);
    },
    ...params.authorityTiming
  });

  const isHostNow = () => authority.isHost();
  sync = new SyncService(transport, {
    canControl: () => authority.canControl(),
    isAuthorized: async (from, auth, payload) => {
      if (!authority.isAuthorityVerified()) return false;
      if (!hostOnlyRef.current) {
        return peersRef.current.some((p) => p.clientId === from);
      }
      const currentRoom = authority.getRoom();
      const hostPubkey = currentRoom?.hostPubkey;
      const currentHostId = currentRoom?.hostId;
      const currentEpoch = currentRoom?.hostEpoch || 1;
      if (hostPubkey && currentHostId && auth && typeof auth === 'object') {
        const valid = await verifyPlaybackSignature(
          hostPubkey,
          payload as any,
          auth,
          { expectedRoomId: roomId, expectedHostId: currentHostId, expectedEpoch: currentEpoch }
        );
        if (valid) return true;
      }
      return false;
    },
    isHost: isHostNow,
    getHostOnly: () => hostOnlyRef.current,
    getRoomId: () => roomId,
    getHostId: () => authority.getRoom().hostId || '',
    getHostEpoch: () => authority.getRoom().hostEpoch || 1,
    getHostSeq: () => authority.getRoom().hostSeq || 0,
    signPayload: async (payload) => {
      if (!isHostNow()) return null;
      const activeRoom = authority.getRoom();
      const keyHandle = await roomApi.getHostKeyHandle(roomId);
      if (keyHandle) {
        return signPlaybackPayload(keyHandle.privateKey, {
          ...payload,
          roomId,
          hostId: activeRoom?.hostId || '',
          epoch: activeRoom?.hostEpoch || 1
        } as any);
      }
      const kp = getHostKeyPairFn(roomId);
      if (!kp) return null;
      return signPlaybackPayload(kp.privateKeyJwk, {
        ...payload,
        roomId,
        hostId: activeRoom?.hostId || '',
        epoch: activeRoom?.hostEpoch || 1
      } as any);
    },
    onSource: (s) => {
      params.onSourceUpdated(s);
      if (s) recordHistoryFn({ title: s.title, url: s.kind === 'local' ? undefined : s.url, at: Date.now() });
      if (isHostNow()) {
        void updatePlaybackFn(roomId, 'source', 0, false, s).catch(() => {});
      }
    },
    onHostOnly: (v) => authority.applyLiveHostOnly(v),
    onStatus: params.onSyncStatusUpdated
  });

  const getHostClientId = () =>
    resolveAuthoritativeHostClientId({
      peers: peersRef.current,
      hostId: authority.getRoom()?.hostId,
      authorityVerified: authority.isAuthorityVerified(),
      currentUserId: userId,
      myClientId: transport.clientId
    }).clientId;
  media = params.media ?? new MediaManager(transport, iceConfig(), getHostClientId);
  if (params.media) {
    media.setHostResolver?.(getHostClientId);
  }

  const offs = [
    transport.onPresence((list) => {
      peersRef.current = list;
      params.onPeersUpdated(list);
      authority.handlePresenceChange(list);
      media?.setPeers(list.filter((p) => p.clientId !== transport.clientId).map((p) => p.clientId));
    }),
    transport.onStatus((s) => {
      params.onStatusUpdated(s);
      authority.handleStatusChange(s);
    }),
    transport.on('host', () => void authority.handleHostEvent())
  ];

  sync.start();
  transport.join({ userId, nickname: profile.nickname, avatar: profile.avatar, joinedAt: Date.now() });

  const timer = setInterval(() => {
    void authority.tickMonitor();
  }, params.monitorIntervalMs ?? 10_000);
  if (typeof (timer as any)?.unref === 'function') {
    (timer as any).unref();
  }

  const cleanup = () => {
    clearInterval(timer);
    authority.dispose();
    offs.forEach((o) => o());
    sync.stop();
    media.closeAll();
    transport.leave();
  };

  return { authority, sync, media, cleanup };
}

// Serialize initial host key setup across React StrictMode remounts so concurrent
// mounts do not generate or register competing ECDSA keypairs on the same room epoch.
const initialHostKeySyncs = new Map<string, Promise<{ room: RoomInfo; registeredNewKey: boolean } | null>>();

function syncInitialHostKeyCoalesced(params: {
  roomId: string;
  userId: string;
  room: RoomInfo;
  getHostKeyHandle: (roomId: string) => Promise<HostKeyHandleLike | null>;
  generateHostKeyHandle: (roomId: string) => Promise<HostKeyHandleLike>;
  registerHostPubKey: (roomId: string, pubkey: string, epoch: number) => Promise<RoomInfo>;
  isStale: () => boolean;
}): Promise<{ room: RoomInfo; registeredNewKey: boolean } | null> {
  const key = `${params.roomId}:${params.userId}:${params.room.hostEpoch ?? 1}`;
  const existing = initialHostKeySyncs.get(key);
  if (existing) {
    return existing;
  }
  const task = syncAuthoritativeHostKey({
    ...params,
    // Never abort a shared initial key registration mid-flight on StrictMode cleanup;
    // the caller inspects its own `isStale()` / `disposed` flag after awaiting.
    isStale: () => false
  }).finally(() => {
    if (initialHostKeySyncs.get(key) === task) {
      initialHostKeySyncs.delete(key);
    }
  });
  initialHostKeySyncs.set(key, task);
  return task;
}

/**
 * Determine whether the current client is fully ready to initiate host screen sharing.
 * UI controls must remain disabled until host key verification, live transport connection,
 * Realtime Presence synchronization, and authoritative host-client resolution all hold.
 */
export function resolveHostScreenShareReadiness(params: {
  isHost: boolean;
  hostPubkey?: string | null;
  status: ConnStatus;
  presenceSynced: boolean;
  peers: Peer[];
  hostId: string | null | undefined;
  authorityVerified: boolean;
  currentUserId?: string;
  myClientId?: string;
}): { ready: boolean; authoritativeHostClientId: string | null; reason: HostClientResolutionReason | 'not-host' | 'not-connected' | 'presence-pending' | 'host-client-mismatch' } {
  if (!params.isHost || !params.hostPubkey) {
    return { ready: false, authoritativeHostClientId: null, reason: 'not-host' };
  }
  if (params.status !== 'connected') {
    return { ready: false, authoritativeHostClientId: null, reason: 'not-connected' };
  }
  if (!params.presenceSynced) {
    return { ready: false, authoritativeHostClientId: null, reason: 'presence-pending' };
  }
  const resolution = resolveAuthoritativeHostClientId({
    peers: params.peers,
    hostId: params.hostId,
    authorityVerified: params.authorityVerified,
    currentUserId: params.currentUserId,
    myClientId: params.myClientId
  });
  if (!resolution.clientId) {
    return { ready: false, authoritativeHostClientId: null, reason: resolution.reason };
  }
  if (!params.myClientId || resolution.clientId !== params.myClientId) {
    return { ready: false, authoritativeHostClientId: resolution.clientId, reason: 'host-client-mismatch' };
  }
  return { ready: true, authoritativeHostClientId: resolution.clientId, reason: 'resolved' };
}

/** Central lifecycle owner: join → transport → sync → media → heartbeat/host-monitor → cleanup. One subscription per room. */
export function useRoomSession(roomId: string, profile: Profile) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [source, setSource] = useState<MediaSource | null>(null);
  const [hostOnly, setHostOnlyState] = useState(false);
  const [authorityVerified, setAuthorityVerified] = useState(true);
  const [presenceSynced, setPresenceSynced] = useState(false);
  const [hostKeyError, setHostKeyError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');

  const roomRef = useRef<RoomInfo | null>(null);
  const peersRef = useRef<Peer[]>([]);
  const hostOnlyRef = useRef(false);
  const authorityRef = useRef<RoomAuthorityController | null>(null);
  const transferCleanupWarningsRef = useRef<string[]>([]);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    setPresenceSynced(false);
    (async () => {
      try {
        const userId = await api.ensureUser();
        let info = await api.joinRoom(roomId, profileRef.current.nickname);
        if (disposed) return;

        if (typeof info.hostEpoch !== 'number' || !Number.isInteger(info.hostEpoch) || info.hostEpoch <= 0) {
          throw new Error(`[security] Room initialization failed: invalid host epoch (${info.hostEpoch})`);
        }

        const baselineSeq = resolveEpochSequenceBaseline(info);
        await initSequenceBaseline(roomId, info.hostEpoch, baselineSeq);
        if (disposed) return;

        let initialAuthorityVerified = true;
        let initialHostKeyErr: string | null = null;
        // If this client is the room host, ensure non-extractable asymmetric ECDSA key handle is registered
        if (info.hostId === userId) {
          try {
            const synced = await syncInitialHostKeyCoalesced({
              roomId,
              userId,
              room: info,
              getHostKeyHandle: api.getHostKeyHandle,
              generateHostKeyHandle: generateHostKeyHandle,
              registerHostPubKey: api.registerHostPubKey,
              isStale: () => disposed
            });
            if (disposed) return;
            if (synced) {
              info = synced.room;
            }
          } catch (e) {
            initialAuthorityVerified = false;
            initialHostKeyErr = e instanceof Error && e.message.trim() ? e.message.trim() : 'Could not verify host signing key';
            console.warn('[security] Could not register host public key', e);
          }
        }

        roomRef.current = info;
        setRoom(info);
        setAuthorityVerified(initialAuthorityVerified);
        setHostKeyError(initialAuthorityVerified ? null : initialHostKeyErr);
        if (typeof info.hostOnly === 'boolean') {
          hostOnlyRef.current = info.hostOnly;
          setHostOnlyState(info.hostOnly);
        }

        const transport = createTransport(roomId);
        const runtime = wireRoomSessionRuntime({
          roomId,
          userId,
          initialRoom: info,
          initialAuthorityVerified,
          initialBaselineSeq: baselineSeq,
          profile: profileRef.current,
          transport,
          roomRef,
          peersRef,
          hostOnlyRef,
          isDisposed: () => disposed,
          onRoomUpdated: setRoom,
          onHostOnlyUpdated: setHostOnlyState,
          onAuthorityChange: (verified) => {
            setAuthorityVerified(verified);
            if (verified) setHostKeyError(null);
          },
          onPresenceSynced: setPresenceSynced,
          onPeersUpdated: setPeers,
          onStatusUpdated: setStatus,
          onSourceUpdated: setSource,
          onSyncStatusUpdated: setSyncStatus,
          onRoomExpired: (msg) => {
            setError(msg);
            setPhase('error');
          }
        });
        authorityRef.current = runtime.authority;
        setSession({ transport, sync: runtime.sync, media: runtime.media, userId });
        setPhase('ready');

        cleanup = () => {
          runtime.cleanup();
          if (authorityRef.current === runtime.authority) authorityRef.current = null;
        };
      } catch (e) {
        if (!disposed) { setError((e as Error).message || 'Could not join the room.'); setPhase('error'); }
      }
    })();
    return () => { disposed = true; cleanup(); };
  }, [roomId]);

  const isRoomOwner = !!session && room?.hostId === session.userId;
  const isHost = authorityVerified && isRoomOwner;
  const hostAuthPending = isRoomOwner && !authorityVerified;
  const canControl = authorityVerified && (!hostOnly || isHost);
  const screenShareReadiness = resolveHostScreenShareReadiness({
    isHost,
    hostPubkey: room?.hostPubkey,
    status,
    presenceSynced,
    peers,
    hostId: room?.hostId,
    authorityVerified,
    currentUserId: session?.userId,
    myClientId: session?.transport.clientId
  });
  const canShareScreen = screenShareReadiness.ready;

  const retryHostAuthority = useCallback(() => {
    setHostKeyError(null);
    if (authorityRef.current) {
      void authorityRef.current.reconcileRoom('host');
    }
  }, []);

  const setHostOnly = useCallback(async (v: boolean) => {
    if (!session || !isHost) return;
    try {
      const nr = await api.setHostOnly(roomId, v);
      authorityRef.current?.applyAuthoritativeRoom(nr);
      session.sync.sendState();
      session.transport.send('host', {});
    } catch (e) {
      console.error('[security] Failed to update host-only mode', e);
    }
  }, [session, isHost, roomId]);

  const transferHost = useCallback(async (peer: Peer) => {
    if (!session || !isHost) return;
    transferCleanupWarningsRef.current = [];
    await performHostTransfer({
      roomId,
      currentUserId: session.userId,
      targetUserId: peer.userId,
      getExpectedPublicKey: (id) => api.resolveExpectedHostPublicKey(id, roomRef.current?.hostPubkey),
      clearHostKeyPair: api.clearHostKeyPair,
      transferHostRpc: api.transferHost,
      isLocalScreenSharing: () => session.media.isLocal('screen'),
      stopLocalScreen: () => session.media.stop('screen'),
      onRoomUpdated: (nr) => {
        authorityRef.current?.applyAuthoritativeRoom(nr);
      },
      notifyRoomHostChanged: () => session.transport.send('host', {}),
      onCleanupDiagnostic: (warnings) => {
        transferCleanupWarningsRef.current = warnings;
      }
    });
  }, [session, isHost, roomId]);

  const getDiagnostics = useCallback(async () => {
    const peerDiags = session ? await session.media.getDiagnostics() : [];
    const currentEpoch = roomRef.current?.hostEpoch ?? 1;
    const currentSeq = session?.sync ? (session.sync as any).lastSeq ?? 0 : 0;
    const storedSeq = loadStoredSeq(roomId, currentEpoch);
    const hostKey = await api.getHostKeyHandle(roomId);

    return {
      roomId,
      userId: session?.userId ?? '',
      clientId: session?.transport.clientId ?? '',
      isHost,
      hostId: roomRef.current?.hostId ?? '',
      hostEpoch: currentEpoch,
      hostSeq: roomRef.current?.hostSeq ?? 0,
      clientLastSeq: currentSeq,
      storedSeqBaseline: storedSeq,
      hasPrivateKey: Boolean(hostKey?.privateKey),
      hasHostPubkey: Boolean(roomRef.current?.hostPubkey),
      hostPubkeyFingerprint: roomRef.current?.hostPubkey
        ? `${roomRef.current.hostPubkey.slice(0, 8)}...${roomRef.current.hostPubkey.slice(-8)}`
        : null,
      hasHostTokenHash: false, // SEC-02: token fallback removed; field kept for diagnostics compatibility
      hostOnly: hostOnlyRef.current,
      syncStatus,
      connectionStatus: status,
      peerCount: peers.length,
      peers: peers.map((p) => ({
        clientId: p.clientId,
        userId: p.userId,
        nickname: p.nickname,
        isHost: p.userId === roomRef.current?.hostId
      })),
      lastMediaError: session?.media.lastError?.message ?? null,
      lastTransportError: (session?.transport as any)?.lastError ?? null,
      lastHostTransferCleanupWarnings: transferCleanupWarningsRef.current,
      webrtcPeers: peerDiags,
      timestamp: new Date().toISOString()
    };
  }, [session, roomId, isHost, syncStatus, status, peers]);

  return {
    phase,
    error,
    room,
    session,
    peers,
    status,
    source,
    hostOnly,
    syncStatus,
    isHost,
    isRoomOwner,
    hostAuthPending,
    hostKeyError,
    presenceSynced,
    canShareScreen,
    canControl,
    retryHostAuthority,
    setHostOnly,
    transferHost,
    getDiagnostics
  };
}
