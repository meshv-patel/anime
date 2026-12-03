import type { RealtimeChannel } from '@supabase/supabase-js';
import { BaseTransport, sanitizeMeta, type PeerMeta } from './transport';
import { getSupabase } from './supabase';
import { env } from '../lib/env';
import type { Peer } from '../lib/types';

/** Optional dependencies/timing overrides for deterministic unit testing while defaulting to live browser config. */
export interface LiveTransportDeps {
  getClient?: () => ReturnType<typeof getSupabase>;
  privateChannels?: boolean;
  reconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  random?: () => number;
}

const DEFAULT_RECONNECT_DELAY_MS = 2500;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;
const JITTER_MIN_RATIO = 0.8;

/** Supabase Realtime: Broadcast for events/signaling, Presence for participants. One channel per room. */
export class LiveTransport extends BaseTransport {
  readonly mode = 'live' as const;
  private channel?: RealtimeChannel;
  private hasSubscribedCurrentChannel = false;
  private pendingRemoval: {
    channel: RealtimeChannel;
    promise: Promise<{ ok: boolean; error?: string }> | null;
  } | null = null;
  private meta?: PeerMeta;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private isLeaving = false;
  private isSettingUp = false;
  private sessionToken = 0;
  private setupToken = 0;
  private reconnectAttempt = 0;
  lastError: string | null = null;

  constructor(private roomId: string, private deps?: LiveTransportDeps) { super(); }

  private getClient() {
    return this.deps?.getClient ? this.deps.getClient() : getSupabase();
  }

  private get usePrivateChannels(): boolean {
    return this.deps?.privateChannels ?? env.privateChannels;
  }

  private get baseReconnectDelayMs(): number {
    const base = this.deps?.reconnectDelayMs ?? DEFAULT_RECONNECT_DELAY_MS;
    return Number.isFinite(base) && base > 0 ? base : DEFAULT_RECONNECT_DELAY_MS;
  }

  private get maxReconnectDelayMs(): number {
    const base = this.baseReconnectDelayMs;
    const max = this.deps?.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_DELAY_MS;
    if (!Number.isFinite(max) || max <= 0) return Math.max(base, DEFAULT_MAX_RECONNECT_DELAY_MS);
    return Math.max(base, max);
  }

  private computeReconnectDelayMs(): number {
    const expDelay = Math.min(
      this.maxReconnectDelayMs,
      this.baseReconnectDelayMs * Math.pow(2, Math.min(this.reconnectAttempt, 30))
    );
    const rawRand = this.deps?.random ? this.deps.random() : Math.random();
    const rand = Number.isFinite(rawRand) ? Math.min(1, Math.max(0, rawRand)) : 0.5;
    const jittered = expDelay * (JITTER_MIN_RATIO + (1 - JITTER_MIN_RATIO) * rand);
    return Math.max(1, Math.round(jittered));
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  private canUntrack(ch: RealtimeChannel): boolean {
    if (typeof ch.untrack !== 'function') return false;
    const channelState = ch as unknown as { state?: string; joinedOnce?: boolean };
    if (channelState.joinedOnce === false) return false;
    if (typeof channelState.state === 'string' && channelState.state !== 'joined') return false;
    return this.hasSubscribedCurrentChannel;
  }

  private detachChannel(
    ch: RealtimeChannel,
    sb?: ReturnType<typeof getSupabase>,
    opts: { untrack?: boolean } = {}
  ): Promise<{ ok: boolean; error?: string }> {
    if (this.pendingRemoval && this.pendingRemoval.channel === ch && this.pendingRemoval.promise) {
      return this.pendingRemoval.promise;
    }

    if (opts.untrack) {
      try {
        void Promise.resolve(ch.untrack?.()).catch(() => {});
      } catch {}
    }

    const removalPromise = (async (): Promise<{ ok: boolean; error?: string }> => {
      try {
        const client = sb ?? this.getClient();
        const result = await Promise.resolve(client.removeChannel(ch));
        if (result === 'ok') {
          if (this.pendingRemoval?.channel === ch) {
            this.pendingRemoval = null;
          }
          return { ok: true };
        }
        const reason =
          typeof result === 'string' && result.trim()
            ? `Realtime channel removal failed (${result})`
            : 'Realtime channel removal failed';
        if (this.pendingRemoval?.channel === ch) {
          this.pendingRemoval.promise = null;
        }
        return { ok: false, error: reason };
      } catch (err: any) {
        const reason = err?.message || (err ? String(err) : 'Realtime channel removal failed');
        if (this.pendingRemoval?.channel === ch) {
          this.pendingRemoval.promise = null;
        }
        return { ok: false, error: reason };
      }
    })();

    this.pendingRemoval = { channel: ch, promise: removalPromise };
    return removalPromise;
  }

  private async flushPendingRemoval(
    sb: ReturnType<typeof getSupabase>,
    sessionToken: number,
    setupToken: number
  ): Promise<{ ok: boolean; cancelled: boolean; error?: string }> {
    if (!this.pendingRemoval) {
      return { ok: true, cancelled: false };
    }

    const result = this.pendingRemoval.promise
      ? await this.pendingRemoval.promise
      : await this.detachChannel(this.pendingRemoval.channel, sb, { untrack: false });

    if (this.isLeaving || this.sessionToken !== sessionToken || this.setupToken !== setupToken) {
      return { ok: false, cancelled: true };
    }

    if (!result.ok || this.pendingRemoval) {
      return { ok: false, cancelled: false, error: result.error || 'Previous Realtime channel removal did not complete' };
    }

    return { ok: true, cancelled: false };
  }

  join(meta: PeerMeta) {
    this.isLeaving = false;
    this.meta = meta;
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.isSettingUp = false;
    const token = ++this.sessionToken;
    ++this.setupToken;
    const stale = this.channel;
    const shouldUntrack = stale ? this.canUntrack(stale) : false;
    this.channel = undefined;
    this.hasSubscribedCurrentChannel = false;
    if (stale) {
      void this.detachChannel(stale, undefined, { untrack: shouldUntrack });
    }
    void this.setupChannel(meta, token);
  }

  private async setupChannel(meta: PeerMeta, sessionToken: number) {
    if (this.isLeaving || this.sessionToken !== sessionToken) return;
    const setupToken = ++this.setupToken;
    this.isSettingUp = true;

    let sb: ReturnType<typeof getSupabase> | undefined;
    let createdChannel: RealtimeChannel | undefined;

    try {
      sb = this.getClient();

      // Clear active channel ownership before awaiting removal so stale close/error callbacks are ignored.
      const previous = this.channel;
      if (previous) {
        this.channel = undefined;
        this.hasSubscribedCurrentChannel = false;
        if (this.pendingRemoval && this.pendingRemoval.channel !== previous) {
          const older = await this.flushPendingRemoval(sb, sessionToken, setupToken);
          if (older.cancelled) return;
          if (!older.ok) {
            throw new Error(older.error || 'Previous Realtime channel removal failed');
          }
        }
        if (!this.pendingRemoval) {
          this.pendingRemoval = { channel: previous, promise: null };
        }
      }

      const removal = await this.flushPendingRemoval(sb, sessionToken, setupToken);
      if (removal.cancelled) {
        return;
      }
      if (!removal.ok) {
        throw new Error(removal.error || 'Previous Realtime channel removal failed');
      }

      // Ensure realtime socket is authenticated with the session access token before channel join
      if (this.usePrivateChannels) {
        const sessionRes = await sb.auth.getSession();
        if (sessionRes?.error) {
          throw sessionRes.error;
        }
        if (this.isLeaving || this.sessionToken !== sessionToken || this.setupToken !== setupToken) {
          return;
        }
        const token = sessionRes?.data?.session?.access_token;
        if (token) {
          await sb.realtime.setAuth(token);
        }
      }
      if (this.isLeaving || this.sessionToken !== sessionToken || this.setupToken !== setupToken) {
        return;
      }

      const ch = sb.channel(`room:${this.roomId}`, {
        config: { private: this.usePrivateChannels, broadcast: { self: false }, presence: { key: this.clientId } }
      });
      createdChannel = ch;

      ch.on('broadcast', { event: 'm' }, ({ payload }) => {
        if (this.isLeaving || this.sessionToken !== sessionToken || this.channel !== ch) return;
        if (!payload || typeof payload.type !== 'string' || typeof payload.from !== 'string' || payload.from === this.clientId) return;
        this.emit(payload.type, payload.data, payload.from);
      });

      ch.on('presence', { event: 'sync' }, () => {
        if (this.isLeaving || this.sessionToken !== sessionToken || this.channel !== ch) return;
        const out: Peer[] = [];
        for (const [key, arr] of Object.entries(ch.presenceState())) {
          const m = sanitizeMeta((arr as any[])[0]);
          if (m) out.push({ clientId: key, ...m });
        }
        this.setPeers(out);
      });

      if (this.isLeaving || this.sessionToken !== sessionToken || this.setupToken !== setupToken) {
        void this.detachChannel(ch, sb, { untrack: false });
        return;
      }

      this.channel = ch;
      this.hasSubscribedCurrentChannel = false;
      // Clear setup flag right before subscribing so sync status callbacks can schedule reconnects safely
      this.isSettingUp = false;

      ch.subscribe(async (status, err) => {
        if (this.isLeaving || this.sessionToken !== sessionToken || this.channel !== ch) return;
        if (status === 'SUBSCRIBED') {
          this.hasSubscribedCurrentChannel = true;
          this.reconnectAttempt = 0;
          this.lastError = null;
          this.clearReconnectTimer();
          this.setStatus('connected');
          try {
            await ch.track(meta);
          } catch {
            // Non-fatal if channel disconnects while presence track settles
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.hasSubscribedCurrentChannel = false;
          const errMsg = err?.message || (err ? String(err) : status);
          this.lastError = errMsg;
          console.warn(`[transport] Supabase channel ${status}:`, errMsg);
          this.setStatus('reconnecting');
          this.scheduleReconnect();
        } else if (status === 'CLOSED') {
          this.hasSubscribedCurrentChannel = false;
          // Unexpected CLOSED without prior teardown must recover through the same reconnect path
          if (!this.reconnectTimer && !this.isSettingUp) {
            this.lastError = err?.message || (err ? String(err) : 'Realtime channel closed');
          }
          this.setStatus('reconnecting');
          this.scheduleReconnect();
        }
      });
    } catch (err: any) {
      if (this.setupToken === setupToken) {
        this.isSettingUp = false;
      }
      const ownsCurrentSetup = !this.isLeaving && this.sessionToken === sessionToken && this.setupToken === setupToken;
      if (createdChannel && this.channel === createdChannel) {
        this.channel = undefined;
        this.hasSubscribedCurrentChannel = false;
      }
      if (createdChannel && ownsCurrentSetup && sb) {
        void this.detachChannel(createdChannel, sb, { untrack: false });
      }
      if (!ownsCurrentSetup) return;
      const errMsg = err?.message || (err ? String(err) : 'Realtime setup failed');
      this.lastError = errMsg;
      console.warn('[transport] Supabase channel setup failed:', errMsg);
      this.setStatus('reconnecting');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.isLeaving || !this.meta || this.reconnectTimer || this.isSettingUp) return;
    const expectedSession = this.sessionToken;
    const delayMs = this.computeReconnectDelayMs();
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (this.isLeaving || !this.meta || this.sessionToken !== expectedSession) return;
      void this.setupChannel(this.meta, expectedSession);
    }, delayMs);
  }

  leave() {
    this.isLeaving = true;
    ++this.sessionToken;
    ++this.setupToken;
    this.isSettingUp = false;
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    const ch = this.channel;
    const shouldUntrack = ch ? this.canUntrack(ch) : false;
    this.channel = undefined;
    this.hasSubscribedCurrentChannel = false;
    this.meta = undefined;
    if (ch) {
      void this.detachChannel(ch, undefined, { untrack: shouldUntrack });
    } else if (this.pendingRemoval && !this.pendingRemoval.promise) {
      void this.detachChannel(this.pendingRemoval.channel, undefined, { untrack: false });
    }
  }

  send(type: string, data?: unknown) {
    if (!this.channel || this.status !== 'connected') return;
    void this.channel.send({ type: 'broadcast', event: 'm', payload: { from: this.clientId, type, data } });
  }
}
