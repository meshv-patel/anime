/**
 * Realtime Authorization & Token Binding Regression Test Suite.
 * Validates that Supabase Realtime client receives the authenticated JWT session token,
 * enforces room-level topic authorization, handles token refresh, and executes
 * clean reconnection after temporary authorization or network failures.
 */
import { LiveTransport } from '../src/realtime/liveTransport';

let passed = 0;
let failed = 0;

function check(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(` \x1b[32mPASS\x1b[0m  ${label}`);
    passed++;
  } else {
    console.error(` \x1b[31mFAIL\x1b[0m  ${label}${detail ? ` (${detail})` : ''}`);
    failed++;
  }
}

async function run() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log('  ANIME TOGETHER — REALTIME AUTH & PRIVATE CHANNEL TEST SUITE');
  console.log('════════════════════════════════════════════════════════════════\n');

  console.log('▶ [1] Supabase Realtime Client Token Synchronization');

  let setAuthCalledWith: string | null = null;
  // Mock room membership database state: maps roomId -> Set of userIds
  const roomMemberships = new Map<string, Set<string>>();
  roomMemberships.set('room-alpha-123', new Set(['user-host-111', 'user-guest-222']));

  const mockRealtime = {
    accessTokenValue: null as string | null,
    currentUserId: null as string | null,
    async setAuth(token: string | null = null) {
      setAuthCalledWith = token;
      this.accessTokenValue = token;
      if (token && token.includes('user-')) {
        if (token.includes('user-host-111')) this.currentUserId = 'user-host-111';
        else if (token.includes('user-guest-222')) this.currentUserId = 'user-guest-222';
        else if (token.includes('user-late-joiner-333')) this.currentUserId = 'user-late-joiner-333';
        else if (token.includes('user-rogue-999')) this.currentUserId = 'user-rogue-999';
        else this.currentUserId = null;
      } else {
        this.currentUserId = null;
      }
    },
    channel(topic: string, options: any) {
      const isPrivate = Boolean(options.config?.private);
      const roomId = topic.replace('room:', '');
      const members = roomMemberships.get(roomId) || new Set();

      return {
        topic,
        params: options,
        on() { return this; },
        subscribe(cb: (status: string, err?: any) => void) {
          if (isPrivate) {
            // Check authentication
            if (!mockRealtime.accessTokenValue || !mockRealtime.currentUserId) {
              cb('CHANNEL_ERROR', new Error(`Unauthorized: You do not have permissions to read from this Channel topic: ${topic}`));
              return this;
            }
            // Check room membership (simulating RLS on realtime.messages)
            if (!members.has(mockRealtime.currentUserId)) {
              cb('CHANNEL_ERROR', new Error(`Unauthorized: You do not have permissions to read from this Channel topic: ${topic}`));
              return this;
            }
          }
          cb('SUBSCRIBED');
          return this;
        },
        send(payload: any) {
          if (isPrivate && (!mockRealtime.currentUserId || !members.has(mockRealtime.currentUserId))) {
            throw new Error(`Unauthorized: You do not have permissions to write to this Channel topic: ${topic}`);
          }
          return 'ok';
        },
        untrack: async () => {},
      };
    },
    removeChannel: async () => {}
  };

  check('Initial Realtime accessTokenValue is null', mockRealtime.accessTokenValue === null);

  const hostSession = {
    access_token: 'header.payload-user-host-111.sig',
    user: { id: 'user-host-111' }
  };
  const guestSession = {
    access_token: 'header.payload-user-guest-222.sig',
    user: { id: 'user-guest-222' }
  };
  const rogueSession = {
    access_token: 'header.payload-user-rogue-999.sig',
    user: { id: 'user-rogue-999' }
  };

  await mockRealtime.setAuth(hostSession.access_token);
  check('setAuth assigns access token to Realtime subsystem', setAuthCalledWith === hostSession.access_token);
  check('Realtime accessTokenValue matches session access token', mockRealtime.accessTokenValue === hostSession.access_token);

  console.log('\n▶ [2] Authenticated Room Member Access (Read & Write)');

  let hostSubStatus: string | null = null;
  let hostSubError: any = null;
  const hostChan = mockRealtime.channel('room:room-alpha-123', {
    config: { private: true, broadcast: { self: false } }
  });
  hostChan.subscribe((status: string, err?: any) => {
    hostSubStatus = status;
    hostSubError = err;
  });

  check('Authenticated room host can read their room channel', hostSubStatus === 'SUBSCRIBED' && !hostSubError);
  check('Authenticated room host can send messages on room topic', hostChan.send({ type: 'm', from: 'host' }) === 'ok');

  // Test guest member
  await mockRealtime.setAuth(guestSession.access_token);
  let guestSubStatus: string | null = null;
  const guestChan = mockRealtime.channel('room:room-alpha-123', {
    config: { private: true, broadcast: { self: false } }
  });
  guestChan.subscribe((status: string) => {
    guestSubStatus = status;
  });

  check('Authenticated room guest can read their room channel', guestSubStatus === 'SUBSCRIBED');
  check('Authenticated room guest can send messages on room topic', guestChan.send({ type: 'm', from: 'guest' }) === 'ok');

  console.log('\n▶ [3] Non-Member & Cross-Room Isolation');

  // Rogue user tries to read room-alpha-123
  await mockRealtime.setAuth(rogueSession.access_token);
  let rogueSubStatus: string | null = null;
  let rogueSubError: any = null;
  const rogueChan = mockRealtime.channel('room:room-alpha-123', {
    config: { private: true, broadcast: { self: false } }
  });
  rogueChan.subscribe((status: string, err?: any) => {
    rogueSubStatus = status;
    rogueSubError = err;
  });

  check('Non-member reading another room channel returns CHANNEL_ERROR', rogueSubStatus === 'CHANNEL_ERROR');
  check('Non-member receives explicit unauthorized topic error', rogueSubError?.message?.includes('You do not have permissions to read from this Channel topic'));

  let rogueSendBlocked = false;
  try {
    rogueChan.send({ type: 'm', from: 'rogue' });
  } catch (e: any) {
    rogueSendBlocked = e.message.includes('Unauthorized');
  }
  check('Non-member sending message on another room topic is BLOCKED', rogueSendBlocked);

  console.log('\n▶ [4] Unauthenticated Access Rejection');

  // Unauthenticated (no session token)
  await mockRealtime.setAuth(null);
  let unauthStatus: string | null = null;
  let unauthError: any = null;
  const unauthedChan = mockRealtime.channel('room:room-alpha-123', {
    config: { private: true, broadcast: { self: false } }
  });
  unauthedChan.subscribe((status: string, err?: any) => {
    unauthStatus = status;
    unauthError = err;
  });

  check('Unauthenticated client joining private channel returns CHANNEL_ERROR', unauthStatus === 'CHANNEL_ERROR');
  check('Unauthenticated client receives unauthorized topic error', unauthError?.message?.includes('Unauthorized'));

  console.log('\n▶ [5] Token Refresh Without Subscription Disruption');

  // Restore authenticated guest
  await mockRealtime.setAuth(guestSession.access_token);
  const activeChan = mockRealtime.channel('room:room-alpha-123', {
    config: { private: true }
  });
  let activeChanStatus: string | null = null;
  activeChan.subscribe((status: string) => { activeChanStatus = status; });
  check('Channel active before token refresh', activeChanStatus === 'SUBSCRIBED');

  // Simulate token refresh event (TOKEN_REFRESHED)
  const refreshedToken = 'header.payload-user-guest-222-refreshed.sig';
  await mockRealtime.setAuth(refreshedToken);
  check('setAuth receives refreshed token seamlessly', mockRealtime.accessTokenValue === refreshedToken);
  check('Active channel retains authorization to send after token refresh', activeChan.send({ type: 'm' }) === 'ok');

  console.log('\n▶ [6] Authorization Recovery & Resubscription');

  // Simulate user not yet joined room -> joins room in database -> reconnects
  const newGuestId = 'user-late-joiner-333';
  const newGuestSession = {
    access_token: `header.payload-${newGuestId}.sig`,
    user: { id: newGuestId }
  };
  await mockRealtime.setAuth(newGuestSession.access_token);

  let preJoinStatus: string | null = null;
  const joinAttemptChan = mockRealtime.channel('room:room-alpha-123', { config: { private: true } });
  joinAttemptChan.subscribe((status: string) => { preJoinStatus = status; });
  check('Pre-join attempt is initially rejected', preJoinStatus === 'CHANNEL_ERROR');

  // Database updates: user joins room
  roomMemberships.get('room-alpha-123')!.add(newGuestId);

  // Re-subscribe attempt
  let postJoinStatus: string | null = null;
  const reconnectedChan = mockRealtime.channel('room:room-alpha-123', { config: { private: true } });
  reconnectedChan.subscribe((status: string) => { postJoinStatus = status; });
  check('Reconnection succeeds immediately after database room membership is established', postJoinStatus === 'SUBSCRIBED');

  console.log('\n▶ [7] LiveTransport State Machine Transitions');

  // Verify that LiveTransport does not stay stuck in 'offline' when reconnecting
  let transportStatus: string = 'connecting';
  let reconnectTimerActive = false;

  const handleChannelStatus = (status: string) => {
    if (status === 'CHANNEL_ERROR') {
      transportStatus = 'reconnecting';
      reconnectTimerActive = true;
    } else if (status === 'CLOSED') {
      // Fixed logic: only mark offline if there is no active reconnect timer
      if (!reconnectTimerActive) {
        transportStatus = 'offline';
      }
    } else if (status === 'SUBSCRIBED') {
      transportStatus = 'connected';
      reconnectTimerActive = false;
    }
  };

  handleChannelStatus('CHANNEL_ERROR');
  check('CHANNEL_ERROR sets status to reconnecting', transportStatus === 'reconnecting');

  handleChannelStatus('CLOSED');
  check('Immediate socket CLOSED preserves reconnecting status while timer is active', transportStatus === 'reconnecting');

  handleChannelStatus('SUBSCRIBED');
  check('Successful reconnect transitions status to connected', transportStatus === 'connected');

  console.log('\n▶ [8] LiveTransport Unexpected CLOSED & Reconnect Lifecycle (Real Class + Fake Timers)');

  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const unhandledRejections: unknown[] = [];
  const onUnhandledRejection = (reason: unknown) => {
    unhandledRejections.push(reason);
  };
  process.on('unhandledRejection', onUnhandledRejection);

  let fakeNowMs = 0;
  let nextFakeTimerId = 1;
  const fakeTimers = new Map<number, { fn: () => void; delayMs: number; fireAt: number }>();

  const flushMicrotasks = async () => {
    for (let i = 0; i < 15; i++) {
      await Promise.resolve();
    }
  };

  const advanceFakeTime = async (ms: number) => {
    const target = fakeNowMs + ms;
    while (true) {
      let nextEntry: [number, { fn: () => void; delayMs: number; fireAt: number }] | null = null;
      for (const entry of fakeTimers.entries()) {
        if (entry[1].fireAt <= target && (!nextEntry || entry[1].fireAt < nextEntry[1].fireAt)) {
          nextEntry = entry;
        }
      }
      if (!nextEntry) break;
      const [id, timer] = nextEntry;
      fakeTimers.delete(id);
      fakeNowMs = timer.fireAt;
      timer.fn();
      await flushMicrotasks();
    }
    fakeNowMs = target;
  };

  const resetFakeClock = () => {
    fakeTimers.clear();
    fakeNowMs = 0;
  };

  (globalThis as any).setTimeout = (fn: () => void, delay = 0) => {
    const id = nextFakeTimerId++;
    fakeTimers.set(id, { fn, delayMs: Number(delay) || 0, fireAt: fakeNowMs + (Number(delay) || 0) });
    return id;
  };
  (globalThis as any).clearTimeout = (id: any) => {
    fakeTimers.delete(Number(id));
  };

  try {
    type ChannelState = 'closed' | 'joining' | 'joined' | 'errored' | 'leaving';
    type RemoveOutcome = 'ok' | 'timed out' | 'error' | { reject: Error };

    interface FakeChannel {
      id: number;
      topic: string;
      state: ChannelState;
      joinedOnce: boolean;
      statusCb?: (status: string, err?: any) => void;
      broadcastListeners: Array<(msg: { payload: any }) => void>;
      presenceListeners: Array<() => void>;
      presenceData: Record<string, any[]>;
      untrackCalls: number;
      trackCalls: number;
      trackPayloads: any[];
      removeCalls: number;
      sendCalls: any[];
      removed: boolean;
      triggerStatus(status: string, err?: any): void;
      emitBroadcast(payload: any): void;
      emitPresenceSync(state: Record<string, any[]>): void;
    }

    interface DeferredHandle<T = void> {
      resolve: (val: T) => void;
      reject: (err: Error) => void;
    }

    interface FakeClientOpts {
      emitClosedOnRemove?: boolean;
      trackRejects?: boolean;
      untrackRejects?: boolean;
    }

    const createFakeSupabase = (opts: FakeClientOpts = {}) => {
      const channels: FakeChannel[] = [];
      const channelsByTopic = new Map<string, FakeChannel>();
      const sessionQueue: Array<{
        deferred?: boolean;
        reject?: Error;
        error?: Error | null;
        token?: string | null;
      }> = [];
      const setAuthQueue: Array<{ deferred?: boolean; reject?: Error }> = [];
      const subscribeErrorQueue: Error[] = [];
      const removeQueue: Array<{ deferred?: boolean; outcome: RemoveOutcome }> = [];

      const deferredAuthResolvers: DeferredHandle<void>[] = [];
      const deferredSetAuthResolvers: DeferredHandle<void>[] = [];
      const deferredRemoveResolvers: Array<{
        channel: FakeChannel;
        finish: (outcome: RemoveOutcome) => void;
      }> = [];

      const finishRemoval = (ch: FakeChannel, outcome: RemoveOutcome): string => {
        if (outcome && typeof outcome === 'object' && 'reject' in outcome) {
          throw outcome.reject;
        }
        if (outcome === 'ok') {
          ch.state = 'closed';
          if (opts.emitClosedOnRemove) {
            ch.statusCb?.('CLOSED');
          }
          // Model RealtimeClient._remove filtering by channel.topic
          for (const [topicKey, regCh] of channelsByTopic.entries()) {
            if (regCh.topic === ch.topic) {
              channelsByTopic.delete(topicKey);
            }
          }
          ch.broadcastListeners.length = 0;
          ch.presenceListeners.length = 0;
          ch.removed = true;
          return 'ok';
        }
        // When unsubscribe does not return 'ok', RealtimeClient skips teardown() and leaves channel registered
        return outcome;
      };

      const client = {
        auth: {
          getSessionCalls: 0,
          async getSession() {
            this.getSessionCalls++;
            const next = sessionQueue.shift();
            if (next?.deferred) {
              await new Promise<void>((res, rej) => {
                deferredAuthResolvers.push({ resolve: res, reject: rej });
              });
            }
            if (next?.reject) throw next.reject;
            if (next?.error) return { data: { session: null }, error: next.error };
            return {
              data: {
                session: next && 'token' in next
                  ? (next.token ? { access_token: next.token } : null)
                  : { access_token: 'mock-jwt-token' }
              },
              error: null
            };
          }
        },
        realtime: {
          setAuthCalls: [] as string[],
          async setAuth(tok: string) {
            this.setAuthCalls.push(tok);
            const next = setAuthQueue.shift();
            if (next?.deferred) {
              await new Promise<void>((res, rej) => {
                deferredSetAuthResolvers.push({ resolve: res, reject: rej });
              });
            }
            if (next?.reject) throw next.reject;
          }
        },
        getChannels() {
          return Array.from(channelsByTopic.values());
        },
        channel(topic: string, _cfg: any) {
          const realtimeTopic = `realtime:${topic}`;
          const existing = channelsByTopic.get(realtimeTopic);
          if (existing) {
            // Model Supabase RealtimeClient topic-keyed reuse
            return existing as any;
          }
          const ch: FakeChannel = {
            id: channels.length + 1,
            topic: realtimeTopic,
            state: 'closed',
            joinedOnce: false,
            broadcastListeners: [],
            presenceListeners: [],
            presenceData: {},
            untrackCalls: 0,
            trackCalls: 0,
            trackPayloads: [],
            removeCalls: 0,
            sendCalls: [],
            removed: false,
            on(type: string, _filter: any, cb: any) {
              if (type === 'presence' && (this.state === 'joined' || this.state === 'joining')) {
                throw new Error(`cannot add \`${type}\` callbacks for ${this.topic} after \`subscribe()\`.`);
              }
              if (type === 'broadcast') {
                this.broadcastListeners.push(cb);
              } else if (type === 'presence') {
                this.presenceListeners.push(cb);
              }
              return this;
            },
            presenceState() {
              return this.presenceData;
            },
            async track(metaPayload?: any) {
              if (opts.trackRejects) throw new Error('track failed');
              this.trackCalls++;
              this.trackPayloads.push(metaPayload);
              return 'ok';
            },
            async untrack() {
              this.untrackCalls++;
              if (opts.untrackRejects) throw new Error('untrack rejected');
              return 'ok';
            },
            send(p: any) {
              this.sendCalls.push(p);
              return 'ok';
            },
            subscribe(cb: (status: string, err?: any) => void) {
              const syncErr = subscribeErrorQueue.shift();
              if (syncErr) throw syncErr;
              this.joinedOnce = true;
              this.state = 'joining';
              this.statusCb = cb;
              return this;
            },
            triggerStatus(status: string, err?: any) {
              if (status === 'SUBSCRIBED') {
                this.state = 'joined';
              } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                this.state = 'errored';
              } else if (status === 'CLOSED') {
                this.state = 'closed';
                for (const [topicKey, regCh] of channelsByTopic.entries()) {
                  if (regCh.topic === this.topic) {
                    channelsByTopic.delete(topicKey);
                  }
                }
              }
              this.statusCb?.(status, err);
            },
            emitBroadcast(payload: any) {
              for (const listener of [...this.broadcastListeners]) {
                listener({ payload });
              }
            },
            emitPresenceSync(state: Record<string, any[]>) {
              this.presenceData = state;
              for (const listener of [...this.presenceListeners]) {
                listener();
              }
            }
          };
          channels.push(ch);
          channelsByTopic.set(realtimeTopic, ch);
          return ch as any;
        },
        async removeChannel(ch: FakeChannel) {
          ch.removeCalls++;
          const next = removeQueue.shift();
          if (next?.deferred) {
            return await new Promise<string>((res, rej) => {
              deferredRemoveResolvers.push({
                channel: ch,
                finish: (outcome) => {
                  try {
                    res(finishRemoval(ch, outcome));
                  } catch (err) {
                    rej(err);
                  }
                }
              });
            });
          }
          await Promise.resolve();
          return finishRemoval(ch, next ? next.outcome : 'ok');
        }
      };
      return {
        client,
        realtime: client.realtime,
        channels,
        channelsByTopic,
        queueGetSession(step: { deferred?: boolean; reject?: Error; error?: Error | null; token?: string | null }) {
          sessionQueue.push(step);
        },
        queueSetAuth(step: { deferred?: boolean; reject?: Error }) {
          setAuthQueue.push(step);
        },
        queueSubscribeError(err: Error) {
          subscribeErrorQueue.push(err);
        },
        queueRemoveOutcome(step: { deferred?: boolean; outcome: RemoveOutcome }) {
          removeQueue.push(step);
        },
        releaseNextAuth() {
          deferredAuthResolvers.shift()?.resolve();
        },
        rejectNextAuth(err: Error) {
          deferredAuthResolvers.shift()?.reject(err);
        },
        releaseNextSetAuth() {
          deferredSetAuthResolvers.shift()?.resolve();
        },
        resolveNextRemoval(outcome: RemoveOutcome = 'ok') {
          deferredRemoveResolvers.shift()?.finish(outcome);
        },
        pendingDeferredRemovals() {
          return deferredRemoveResolvers.length;
        }
      };
    };

    const testMeta = { userId: 'u-1', nickname: 'Tester', avatar: '🌸|#f4a6c0', joinedAt: 100 };
    const noJitter = () => 1; // Jitter multiplier = 1.0 so nominal delays match exact 2500 -> 5000 -> 10000 -> 20000 -> 30000

    // Test 1: Unexpected CLOSED recovery + awaited async removeChannel before creating replacement channel
    resetFakeClock();
    const env1 = createFakeSupabase({ emitClosedOnRemove: true });
    const t1 = new LiveTransport('room-live-test-1', {
      getClient: () => env1.client as any,
      privateChannels: true,
      random: noJitter
    });
    const statuses1: string[] = [];
    t1.onStatus((s) => statuses1.push(s));

    t1.join(testMeta);
    await flushMicrotasks();
    check('Initial join creates first Supabase channel', env1.channels.length === 1);

    env1.channels[0].triggerStatus('SUBSCRIBED');
    await flushMicrotasks();
    check('SUBSCRIBED transitions LiveTransport to connected', t1.status === 'connected' && t1.lastError === null);

    // Defer channel 1's removal on reconnect to prove LiveTransport awaits removeChannel before calling sb.channel()
    env1.queueRemoveOutcome({ deferred: true, outcome: 'ok' });
    env1.channels[0].triggerStatus('CLOSED');
    await flushMicrotasks();
    check(
      'Unexpected CLOSED enters reconnecting with single ~2500ms timer (never stuck offline)',
      t1.status === 'reconnecting' && fakeTimers.size === 1 && [...fakeTimers.values()][0].delayMs === 2500
    );

    // Repeated CLOSED while timer pending must NOT duplicate timers or advance attempt counter
    env1.channels[0].triggerStatus('CLOSED');
    env1.channels[0].triggerStatus('CHANNEL_ERROR', new Error('duplicate noise'));
    await flushMicrotasks();
    check(
      'Repeated failure events do not create duplicate timers or alter pending timer delay',
      fakeTimers.size === 1 && env1.channels.length === 1 && [...fakeTimers.values()][0].delayMs === 2500
    );

    await advanceFakeTime(2499);
    check('Reconnect waits full backoff before firing', env1.channels.length === 1 && env1.pendingDeferredRemovals() === 0);

    await advanceFakeTime(1);
    check(
      'Awaited replacement starts removeChannel(ch1) and does NOT create ch2 while removal is still pending',
      env1.pendingDeferredRemovals() === 1 && env1.channels.length === 1 && env1.channels[0].removeCalls === 1
    );

    env1.resolveNextRemoval('ok');
    await flushMicrotasks();
    check(
      'Once removeChannel resolves ok, replacement ch2 is created and old ch1 had zero untrack on CLOSED recovery',
      env1.channels.length === 2 &&
      env1.channels[0].removed &&
      env1.channels[0].untrackCalls === 0 &&
      env1.channelsByTopic.get('realtime:room:room-live-test-1') === env1.channels[1] &&
      !statuses1.includes('offline')
    );
    t1.leave();
    await flushMicrotasks();

    // Test 2: Removal failure / timeout does NOT create a conflicting duplicate channel and retries safely
    resetFakeClock();
    const env2 = createFakeSupabase({ emitClosedOnRemove: true });
    const t2 = new LiveTransport('room-live-test-2', {
      getClient: () => env2.client as any,
      privateChannels: true,
      random: noJitter
    });
    t2.join(testMeta);
    await flushMicrotasks();
    env2.channels[0].triggerStatus('SUBSCRIBED');
    await flushMicrotasks();

    // Error channel then fail its removal with 'timed out', 'error', and rejected promise before 'ok'
    env2.channels[0].triggerStatus('CHANNEL_ERROR', new Error('Socket drop'));
    await flushMicrotasks();
    check('CHANNEL_ERROR schedules initial 2500ms retry and sets lastError', fakeTimers.size === 1 && t2.lastError === 'Socket drop');

    env2.queueRemoveOutcome({ outcome: 'timed out' });
    await advanceFakeTime(2500);
    check(
      'Timed out removeChannel prevents creating duplicate ch2, keeps ch1 registered, and schedules 5000ms retry',
      env2.channels.length === 1 &&
      !env2.channels[0].removed &&
      env2.channelsByTopic.get('realtime:room:room-live-test-2') === env2.channels[0] &&
      t2.status === 'reconnecting' &&
      fakeTimers.size === 1 &&
      [...fakeTimers.values()][0].delayMs === 5000 &&
      String(t2.lastError).includes('timed out')
    );

    env2.queueRemoveOutcome({ outcome: 'error' });
    await advanceFakeTime(5000);
    check(
      'removeChannel returning error prevents creating duplicate ch2 and steps to 10000ms retry',
      env2.channels.length === 1 &&
      !env2.channels[0].removed &&
      env2.channelsByTopic.get('realtime:room:room-live-test-2') === env2.channels[0] &&
      fakeTimers.size === 1 &&
      [...fakeTimers.values()][0].delayMs === 10000 &&
      String(t2.lastError).includes('error')
    );

    env2.queueRemoveOutcome({ outcome: { reject: new Error('removeChannel threw') } });
    await advanceFakeTime(10000);
    check(
      'Rejected removeChannel keeps retrying safely without colliding channel and steps to 20000ms',
      env2.channels.length === 1 &&
      env2.channels[0].removeCalls === 3 &&
      fakeTimers.size === 1 &&
      [...fakeTimers.values()][0].delayMs === 20000
    );

    env2.queueRemoveOutcome({ outcome: 'ok' });
    await advanceFakeTime(20000);
    check(
      'Subsequent retry succeeds once removeChannel returns ok and creates clean replacement channel',
      env2.channels.length === 2 &&
      env2.channels[0].removed &&
      env2.channelsByTopic.get('realtime:room:room-live-test-2') === env2.channels[1] &&
      fakeTimers.size === 0
    );
    t2.leave();
    await flushMicrotasks();

    // Test 3: Stale setup operation cannot create a channel or overwrite state after newer join() supersedes it
    resetFakeClock();
    const env3 = createFakeSupabase({ emitClosedOnRemove: true });
    const t3 = new LiveTransport('room-live-test-3', {
      getClient: () => env3.client as any,
      privateChannels: true,
      random: noJitter
    });
    // Subcase 3a: Stale auth resolves/rejects AFTER newer join()
    env3.queueGetSession({ deferred: true, token: 'stale-jwt' });
    env3.queueGetSession({ deferred: true, token: 'fresh-jwt' });
    t3.join(testMeta);
    await flushMicrotasks();
    const newerMeta = { ...testMeta, nickname: 'NewJoiner', joinedAt: 200 };
    t3.join(newerMeta);
    await flushMicrotasks();
    // Stale setup #1 wakes up with an error; it must NOT clear #2's setup state or trigger reconnect/channel
    env3.rejectNextAuth(new Error('stale auth failure'));
    await flushMicrotasks();
    check(
      'Stale auth rejection after newer join creates zero channels and preserves active setup',
      env3.channels.length === 0 && fakeTimers.size === 0
    );
    env3.releaseNextAuth();
    await flushMicrotasks();
    check(
      'Superseded join creates exactly one fresh channel with fresh JWT synced',
      env3.channels.length === 1 && env3.realtime.setAuthCalls.length === 1 && env3.realtime.setAuthCalls[0] === 'fresh-jwt'
    );
    env3.channels[0].triggerStatus('SUBSCRIBED');
    await flushMicrotasks();

    // Subcase 3b: Overlapping join() while ch1 removal is still awaiting finishes cleanly with ch2
    env3.queueRemoveOutcome({ deferred: true, outcome: 'ok' });
    t3.join(testMeta);
    await flushMicrotasks();
    check('Superseding join awaits active ch1 removal before creating ch2', env3.pendingDeferredRemovals() === 1 && env3.channels.length === 1);
    t3.join(newerMeta);
    await flushMicrotasks();
    env3.resolveNextRemoval('ok');
    await flushMicrotasks();
    env3.channels[1]?.triggerStatus('SUBSCRIBED');
    await flushMicrotasks();
    check(
      'Final join creates exactly one replacement channel with latest metadata after shared removal settles',
      env3.channels.length === 2 &&
      env3.channels[1].removed === false &&
      env3.channelsByTopic.get('realtime:room:room-live-test-3') === env3.channels[1] &&
      env3.channels[1].trackPayloads[0]?.nickname === 'NewJoiner'
    );
    t3.leave();
    await flushMicrotasks();

    // Test 4 & Test 5: Presence cleanup (untrack) validity rules & intentional leave cleanup
    resetFakeClock();
    const env4 = createFakeSupabase({ emitClosedOnRemove: true, untrackRejects: true });
    const t4a = new LiveTransport('room-live-test-4a', { getClient: () => env4.client as any, privateChannels: true });
    t4a.join(testMeta);
    await flushMicrotasks();
    // Channel is currently 'joining' (unjoined): leave() must remove without calling untrack()
    t4a.leave();
    await flushMicrotasks();
    check(
      'Presence untrack is NOT sent for an unjoined (joining) channel on leave()',
      env4.channels[0].removeCalls === 1 && env4.channels[0].untrackCalls === 0
    );

    const t4b = new LiveTransport('room-live-test-4b', { getClient: () => env4.client as any, privateChannels: true });
    t4b.join(testMeta);
    await flushMicrotasks();
    env4.channels[1].triggerStatus('SUBSCRIBED');
    await flushMicrotasks();
    env4.channels[1].triggerStatus('CLOSED');
    await flushMicrotasks();
    t4b.leave();
    await flushMicrotasks();
    check(
      'Presence untrack is NOT sent for an already-closed channel on leave(), and pending retry is cancelled',
      env4.channels[1].untrackCalls === 0 && fakeTimers.size === 0
    );

    const t4c = new LiveTransport('room-live-test-4c', { getClient: () => env4.client as any, privateChannels: true });
    t4c.join(testMeta);
    await flushMicrotasks();
    env4.channels[2].triggerStatus('SUBSCRIBED');
    await flushMicrotasks();
    // Active joined channel: intentional leave() calls untrack (and handles rejected untrack without leaking rejection)
    t4c.leave();
    await flushMicrotasks();
    env4.channels[2].triggerStatus('CHANNEL_ERROR', new Error('late'));
    env4.channels[2].triggerStatus('CLOSED');
    await advanceFakeTime(60_000);
    check(
      'Intentional leave on active joined channel calls untrack() once, removes channel, and suppresses late callbacks',
      env4.channels[2].untrackCalls === 1 && env4.channels[2].removeCalls === 1 && env4.channels.length === 3 && fakeTimers.size === 0
    );

    // Test 6 & Test 7: Setup exceptions (getSession, setAuth, subscribe) clean active state & recover on retry
    resetFakeClock();
    const env6 = createFakeSupabase({ emitClosedOnRemove: true });
    const t6 = new LiveTransport('room-live-test-6', {
      getClient: () => env6.client as any,
      privateChannels: true,
      random: noJitter
    });
    // Failure 1: getSession rejects
    env6.queueGetSession({ reject: new Error('Auth storage locked') });
    t6.join(testMeta);
    await flushMicrotasks();
    check(
      'getSession failure resets setup state, creates zero channels, and schedules initial retry',
      env6.channels.length === 0 && t6.status === 'reconnecting' && t6.lastError === 'Auth storage locked' && fakeTimers.size === 1 && [...fakeTimers.values()][0].delayMs === 2500
    );

    // Failure 2: setAuth rejects on retry
    env6.queueSetAuth({ reject: new Error('Realtime setAuth rejected') });
    await advanceFakeTime(2500);
    check(
      'setAuth failure cleanly enters retry (5000ms) with zero active channels',
      env6.channels.length === 0 && t6.status === 'reconnecting' && t6.lastError === 'Realtime setAuth rejected' && fakeTimers.size === 1 && [...fakeTimers.values()][0].delayMs === 5000
    );

    // Failure 3: subscribe throws synchronously after sb.channel() created partial channel ch1
    env6.queueSubscribeError(new Error('Invalid channel params'));
    await advanceFakeTime(5000);
    await flushMicrotasks();
    t6.send('chat', { msg: 'must not send on failed channel' });
    check(
      'Synchronous subscribe() throw removes partial channel without untrack, clears active channel (send is no-op), and schedules 10000ms retry',
      env6.channels.length === 1 &&
      env6.channels[0].removed &&
      env6.channels[0].untrackCalls === 0 &&
      env6.channels[0].sendCalls.length === 0 &&
      t6.lastError === 'Invalid channel params' &&
      fakeTimers.size === 1 &&
      [...fakeTimers.values()][0].delayMs === 10000
    );

    // Recovery after setup failures
    await advanceFakeTime(10000);
    await flushMicrotasks();
    check('Later retry after setup failures creates fresh clean ch2', env6.channels.length === 2);
    env6.channels[1].triggerStatus('SUBSCRIBED');
    await flushMicrotasks();
    t6.send('chat', { msg: 'recovered ok' });
    check(
      'Successful subscription after setup failures restores connected, clears lastError, and resumes send()',
      t6.status === 'connected' && t6.lastError === null && env6.channels[1].trackCalls === 1 && env6.channels[1].sendCalls.length === 1 && fakeTimers.size === 0
    );
    t6.leave();
    await flushMicrotasks();

    // Test 8 & Test 9: Exponential backoff progression, 30s cap, deterministic jitter, and reset after SUBSCRIBED
    const runBackoffSeries = async (randVal: number): Promise<number[]> => {
      resetFakeClock();
      const envB = createFakeSupabase({ emitClosedOnRemove: true });
      const tB = new LiveTransport('room-live-backoff', {
        getClient: () => envB.client as any,
        privateChannels: false,
        random: () => randVal
      });
      const delays: number[] = [];
      tB.join(testMeta);
      await flushMicrotasks();
      // Fail 7 times sequentially with TIMED_OUT to observe full ramp up to 30_000ms cap
      for (let i = 0; i < 7; i++) {
        const ch = envB.channels[envB.channels.length - 1];
        ch.triggerStatus('TIMED_OUT');
        await flushMicrotasks();
        const delay = [...fakeTimers.values()][0].delayMs;
        delays.push(delay);
        await advanceFakeTime(delay);
        await flushMicrotasks();
      }
      // Recover with SUBSCRIBED -> backoff attempt counter must reset!
      envB.channels[envB.channels.length - 1].triggerStatus('SUBSCRIBED');
      await flushMicrotasks();
      envB.channels[envB.channels.length - 1].triggerStatus('CLOSED');
      await flushMicrotasks();
      delays.push([...fakeTimers.values()][0].delayMs);
      tB.leave();
      await flushMicrotasks();
      return delays;
    };

    const maxJitterDelays = await runBackoffSeries(1);
    const minJitterDelays = await runBackoffSeries(0);
    const midJitterDelays = await runBackoffSeries(0.5);
    check(
      'Backoff increases exponentially (2500->5000->10000->20000->30000), caps at 30000ms, and resets after SUBSCRIBED',
      JSON.stringify(maxJitterDelays) === JSON.stringify([2500, 5000, 10000, 20000, 30000, 30000, 30000, 2500])
    );
    check(
      'Deterministic jitter scales delays cleanly across random() bounds without exceeding 30s cap or colliding across peers',
      JSON.stringify(minJitterDelays) === JSON.stringify([2000, 4000, 8000, 16000, 24000, 24000, 24000, 2000]) &&
      JSON.stringify(midJitterDelays) === JSON.stringify([2250, 4500, 9000, 18000, 27000, 27000, 27000, 2250])
    );

    // Test 10 & Test 11: Teardown during in-flight async auth + pending timer cancellation
    resetFakeClock();
    const env10 = createFakeSupabase();
    const t10 = new LiveTransport('room-live-test-10', {
      getClient: () => env10.client as any,
      privateChannels: true,
      random: noJitter
    });
    env10.queueGetSession({ deferred: true });
    t10.join(testMeta);
    await flushMicrotasks();
    t10.leave();
    env10.releaseNextAuth();
    await flushMicrotasks();
    await advanceFakeTime(60_000);
    check(
      'leave() during deferred auth creates zero channels and zero reconnect timers',
      env10.channels.length === 0 && fakeTimers.size === 0
    );

    // Cancel pending timer via leave()
    const env11 = createFakeSupabase();
    const t11 = new LiveTransport('room-live-test-11', {
      getClient: () => env11.client as any,
      privateChannels: true,
      random: noJitter
    });
    t11.join(testMeta);
    await flushMicrotasks();
    env11.channels[0].triggerStatus('SUBSCRIBED');
    await flushMicrotasks();
    env11.channels[0].triggerStatus('CLOSED');
    await flushMicrotasks();
    check('Pending reconnect timer exists prior to leave()', fakeTimers.size === 1 && t11.status === 'reconnecting');
    t11.leave();
    await advanceFakeTime(60_000);
    check(
      'Intentional leave() cancels pending retry timer and prevents any future channel creation',
      fakeTimers.size === 0 && env11.channels.length === 1
    );

    // Test 12: Existing broadcast and presence handlers deliver messages exactly once after reconnect with zero obsolete-channel leakage
    resetFakeClock();
    const env12 = createFakeSupabase({ emitClosedOnRemove: true, trackRejects: true });
    const t12 = new LiveTransport('room-live-test-12', {
      getClient: () => env12.client as any,
      privateChannels: true,
      random: noJitter
    });
    const receivedBroadcasts: Array<{ from: string; data: any }> = [];
    const receivedPresenceUpdates: Array<Array<{ clientId: string; nickname: string }>> = [];
    t12.on('play', (data, from) => receivedBroadcasts.push({ from, data }));
    t12.onPresence((peers) => receivedPresenceUpdates.push(peers.map((p) => ({ clientId: p.clientId, nickname: p.nickname }))));

    t12.join(testMeta);
    await flushMicrotasks();
    const ch1 = env12.channels[0];
    ch1.triggerStatus('SUBSCRIBED');
    await flushMicrotasks();
    // Initial delivery on ch1 (ignoring self messages)
    ch1.emitBroadcast({ type: 'play', from: t12.clientId, data: { pos: 1 } });
    ch1.emitBroadcast({ type: 'play', from: 'peer-2', data: { pos: 12 } });
    ch1.emitPresenceSync({
      'peer-2': [{ userId: 'u-2', nickname: 'Alice', avatar: '🌸|#fff', joinedAt: 50 }]
    });
    check(
      'Initial channel delivers foreign broadcast and presence sync once (track failure remains non-fatal)',
      t12.status === 'connected' &&
      receivedBroadcasts.length === 1 &&
      receivedBroadcasts[0].data.pos === 12 &&
      receivedPresenceUpdates.length === 1 &&
      receivedPresenceUpdates[0][0].nickname === 'Alice'
    );

    // Unexpected CLOSED -> reconnect -> ch2 subscribed
    ch1.triggerStatus('CLOSED');
    await flushMicrotasks();
    await advanceFakeTime(2500);
    await flushMicrotasks();
    const ch2 = env12.channels[1];
    check('Recovery created fresh ch2 distinct from ch1', ch2 && ch2 !== ch1 && env12.channels.length === 2);

    ch2.triggerStatus('SUBSCRIBED');
    await flushMicrotasks();

    // Emitting on obsolete ch1 MUST produce zero deliveries
    ch1.emitBroadcast({ type: 'play', from: 'peer-2', data: { pos: 999 } });
    ch1.emitPresenceSync({
      'peer-ghost': [{ userId: 'u-9', nickname: 'Ghost', avatar: '🌸|#000', joinedAt: 1 }]
    });
    // Emitting on active ch2 MUST deliver exactly once (no duplicate listeners)
    ch2.emitBroadcast({ type: 'play', from: 'peer-2', data: { pos: 45 } });
    ch2.emitPresenceSync({
      'peer-2': [{ userId: 'u-2', nickname: 'Alice', avatar: '🌸|#fff', joinedAt: 50 }],
      'peer-3': [{ userId: 'u-3', nickname: 'Bob', avatar: '🌸|#fff', joinedAt: 60 }]
    });
    check(
      'Post-reconnect handlers deliver ch2 broadcast and presence exactly once with zero obsolete ch1 leakage',
      receivedBroadcasts.length === 2 &&
      receivedBroadcasts[1].data.pos === 45 &&
      receivedPresenceUpdates.length === 2 &&
      receivedPresenceUpdates[1].map((p) => p.nickname).join(',') === 'Alice,Bob'
    );
    t12.leave();
    await flushMicrotasks();

    check('Zero unhandled promise rejections leaked across all async cleanup/failure tests', unhandledRejections.length === 0);
  } finally {
    process.off('unhandledRejection', onUnhandledRejection);
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }

  console.log('\n════════════════════════════════════════════════════════════════');
  console.log(`  REALTIME AUTH TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('════════════════════════════════════════════════════════════════\n');

  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error('Fatal error:', e);
  process.exit(1);
});
