/**
 * Screen Sharing & WebRTC Watch Experience Test Suite.
 * Validates the primary playback experience: host screen sharing with audio,
 * guest stream reception, missing audio warnings, simultaneous voice chat,
 * clean teardown, host disconnect, and error handling.
 */

import { LocalTransport } from '../src/realtime/localTransport';
import { BaseTransport } from '../src/realtime/transport';
import type { ConnStatus, Peer } from '../src/lib/types';
import { MediaManager, MediaError, type MediaKind } from '../src/media/mediaManager';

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Setup browser/WebRTC mocks in Node
class MockTrack {
  id = 'track-' + Math.random().toString(36).slice(2);
  enabled = true;
  readyState = 'live';
  muted = false;
  displaySurface = 'browser';
  contentHint = '';
  private listeners: Record<string, Function[]> = {};

  constructor(public kind: 'video' | 'audio') {}

  addEventListener(event: string, fn: Function) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(fn);
  }
  removeEventListener(event: string, fn: Function) {
    this.listeners[event] = (this.listeners[event] || []).filter((l) => l !== fn);
  }
  stop() {
    this.readyState = 'ended';
    (this.listeners['ended'] || []).forEach((fn) => fn());
  }
  mute() {
    this.muted = true;
    (this.listeners['mute'] || []).forEach((fn) => fn());
  }
  unmute() {
    this.muted = false;
    (this.listeners['unmute'] || []).forEach((fn) => fn());
  }
  getSettings() {
    return { displaySurface: this.displaySurface };
  }
}

class MockMediaStream {
  id = 'stream-' + Math.random().toString(36).slice(2);
  private tracks: MockTrack[] = [];
  private listeners: Record<string, Function[]> = {};

  constructor(tracks: MockTrack[] = []) {
    this.tracks = tracks;
  }

  getTracks() { return [...this.tracks]; }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
  addTrack(t: MockTrack) {
    this.tracks.push(t);
    (this.listeners['addtrack'] || []).forEach((fn) => fn({ track: t }));
  }
  removeTrack(t: MockTrack) {
    this.tracks = this.tracks.filter((x) => x !== t);
    (this.listeners['removetrack'] || []).forEach((fn) => fn({ track: t }));
  }
  addEventListener(event: string, fn: Function) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(fn);
  }
  removeEventListener(event: string, fn: Function) {
    this.listeners[event] = (this.listeners[event] || []).filter((l) => l !== fn);
  }
}

let mockDisplayAudioIncluded = true;
let mockDisplayMediaShouldFail = false;
let mockDisplayFailTier1 = false;
let mockDisplaySurfaceType = 'browser';
let mockDisplayConstraintsHistory: any[] = [];
let mockDisplayCaptureCalls = 0;
let mockUserMediaCalls = 0;

const mockMediaDevices = {
  async getDisplayMedia(constraints?: any) {
    mockDisplayCaptureCalls++;
    mockDisplayConstraintsHistory.push(constraints);
    if (mockDisplayMediaShouldFail) {
      const err = new Error('Permission denied');
      err.name = 'NotAllowedError';
      throw err;
    }
    if (mockDisplayFailTier1 && constraints?.systemAudio) {
      const err = new Error('Invalid constraint');
      err.name = 'TypeError';
      throw err;
    }
    const vTrack = new MockTrack('video');
    vTrack.displaySurface = mockDisplaySurfaceType;
    const tracks: MockTrack[] = [vTrack];
    if (mockDisplayAudioIncluded) {
      tracks.push(new MockTrack('audio'));
    }
    return new MockMediaStream(tracks) as any;
  },
  async getUserMedia(constraints?: any) {
    mockUserMediaCalls++;
    const tracks: MockTrack[] = [];
    if (constraints.audio) tracks.push(new MockTrack('audio'));
    if (constraints.video) tracks.push(new MockTrack('video'));
    return new MockMediaStream(tracks) as any;
  }
};

class MockSender {
  params: any = { encodings: [{}] };
  constructor(public track: any) {}
  getParameters() { return JSON.parse(JSON.stringify(this.params)); }
  async setParameters(p: any) { this.params = p; }
}

let createdMockPcs: MockRTCPeerConnection[] = [];
let nextCreateOfferOverride: ((pc: MockRTCPeerConnection, opts?: any) => Promise<any>) | null = null;
let nextPcInitialConnectionStateQueue: RTCPeerConnectionState[] = [];

class MockRTCPeerConnection {
  connectionState: RTCPeerConnectionState = 'connected';
  iceConnectionState: RTCIceConnectionState = 'connected';
  signalingState: RTCSignalingState = 'stable';
  onicecandidate: ((e: any) => void) | null = null;
  onnegotiationneeded: (() => void) | null = null;
  ontrack: ((e: any) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  onicegatheringstatechange: (() => void) | null = null;
  localDescription: any = null;
  remoteDescription: any = null;
  senders: Array<any> = [];
  iceRestartCalls = 0;
  createOfferOptions: Array<any> = [];
  setLocalDescriptionCalls: Array<any> = [];
  closeCalls = 0;

  constructor(_cfg?: RTCConfiguration) {
    if (nextPcInitialConnectionStateQueue.length > 0) {
      this.connectionState = nextPcInitialConnectionStateQueue.shift()!;
    }
    createdMockPcs.push(this);
  }

  addTrack(track: any, stream: any) {
    const sender = new MockSender(track);
    this.senders.push(sender);
    return sender;
  }
  removeTrack(sender: any) {
    this.senders = this.senders.filter((s) => s !== sender);
  }
  async getStats() {
    const map = new Map<string, any>();
    map.set('inbound-video', {
      type: 'inbound-rtp',
      kind: 'video',
      framesDecoded: 120,
      framesDropped: 2,
      framesReceived: 122,
      frameWidth: 1920,
      frameHeight: 1080,
      framesPerSecond: 30,
      jitter: 0.005,
      jitterBufferDelay: 0.05,
      jitterBufferEmittedCount: 120,
      packetsLost: 1,
      bytesReceived: 1000000,
      timestamp: 1000
    });
    map.set('outbound-video', {
      type: 'outbound-rtp',
      kind: 'video',
      framesSent: 122,
      frameWidth: 1920,
      frameHeight: 1080,
      framesPerSecond: 30,
      bytesSent: 1000000,
      qualityLimitationReason: 'none',
      timestamp: 1000
    });
    return map;
  }
  async createOffer(opts?: any) {
    this.createOfferOptions.push(opts ?? {});
    if (nextCreateOfferOverride) {
      const fn = nextCreateOfferOverride;
      return fn(this, opts);
    }
    return { type: 'offer', sdp: opts?.iceRestart ? 'mock-offer-ice-restart' : 'mock-offer' };
  }
  async createAnswer() { return { type: 'answer', sdp: 'mock-answer' }; }
  async setLocalDescription(desc?: any) {
    const chosen = desc || (this.remoteDescription?.type === 'offer' ? { type: 'answer', sdp: 'mock-answer' } : { type: 'offer', sdp: 'mock-local' });
    this.setLocalDescriptionCalls.push(chosen);
    this.localDescription = chosen;
    this.signalingState = chosen.type === 'offer' ? 'have-local-offer' : 'stable';
  }
  async setRemoteDescription(desc: any) {
    this.remoteDescription = desc;
    this.signalingState = desc?.type === 'offer' ? 'have-remote-offer' : 'stable';
  }
  async addIceCandidate(cand: any) {}
  restartIce() { this.iceRestartCalls++; }
  close() {
    this.connectionState = 'closed';
    this.iceConnectionState = 'closed';
    this.closeCalls++;
  }
  emitConnectionState(state: RTCPeerConnectionState) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
  emitIceConnectionState(state: RTCIceConnectionState) {
    this.iceConnectionState = state;
    this.oniceconnectionstatechange?.();
  }
  emitTrack(stream: any) {
    this.ontrack?.({ streams: [stream] });
  }
}

// Attach mocks to global environment
(globalThis as any).window = { isSecureContext: true };
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaDevices: mockMediaDevices },
  configurable: true
});
(globalThis as any).RTCPeerConnection = MockRTCPeerConnection;
(globalThis as any).MediaStream = MockMediaStream;

async function run() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log('  ANIME TOGETHER — SCREEN SHARING PRIMARY WATCH EXPERIENCE TESTS');
  console.log('════════════════════════════════════════════════════════════════\n');

  const roomId = 'room-screen-test-999';
  const hostTransport = new LocalTransport(roomId);
  const guestTransport = new LocalTransport(roomId);

  const dummyIce: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  const hostMedia = new MediaManager(hostTransport, dummyIce);
  const guestMedia = new MediaManager(guestTransport, dummyIce);

  hostTransport.join({ userId: 'host-uid', nickname: 'HostSenpai', avatar: '🌸|#f4a6c0', joinedAt: 1000 });
  guestTransport.join({ userId: 'guest-uid', nickname: 'GuestKohai', avatar: '🦊|#ffb86b', joinedAt: 2000 });

  hostMedia.setPeers([guestTransport.clientId]);
  guestMedia.setPeers([hostTransport.clientId]);

  await sleep(50);

  console.log('▶ [1] Host Starts Screen Sharing (Video + Audio Captured)');
  mockDisplayAudioIncluded = true;
  mockDisplayMediaShouldFail = false;

  await hostMedia.start('screen');

  check('Host isLocal("screen") is true after starting share', hostMedia.isLocal('screen'));
  check('Host screen has video tracks', hostMedia.local.screen!.getVideoTracks().length === 1);
  check('Host screen has audio track when tab audio is shared', hostMedia.local.screen!.getAudioTracks().length === 1);
  check('Host hasScreenAudio() returns true', hostMedia.hasScreenAudio());
  check('Host screenAudioWarning is null when audio is present', hostMedia.screenAudioWarning === null);

  const hostState = hostMedia.getScreenState();
  check('Host getScreenState() reports "sharing"', hostState.state === 'sharing');
  check('Host getScreenState() identifies local sharing', hostState.isLocal === true);
  check('Host getScreenState() reports audio active', hostState.hasAudio === true);

  console.log('\n▶ [2] Guest Stream Reception & Remote Sharer Discovery');
  await sleep(100);

  check('Guest discovers Host as remoteSharer()', guestMedia.remoteSharer() === hostTransport.clientId);
  const guestStateBeforeTrack = guestMedia.getScreenState();
  check('Guest getScreenState() reports "connecting" or "sharing"', guestStateBeforeTrack.state === 'connecting' || guestStateBeforeTrack.state === 'sharing');

  // Simulate WebRTC track delivery to guest's peer connection
  const guestStream = new MockMediaStream([new MockTrack('video'), new MockTrack('audio')]);
  guestStream.id = hostMedia.local.screen!.id;
  (guestMedia as any).assign(hostTransport.clientId, guestStream);

  await sleep(50);

  const guestStateAfterTrack = guestMedia.getScreenState();
  check('Guest getScreenState() reports "sharing" after track assignment', guestStateAfterTrack.state === 'sharing');
  check('Guest identifies Host as remote sharer ID', guestStateAfterTrack.sharerId === hostTransport.clientId);
  check('Guest detects audio track on remote stream', guestMedia.hasScreenAudio(hostTransport.clientId));

  console.log('\n▶ [3] Missing Audio Warning & Instructions');
  // Stop existing screen and test sharing without audio
  hostMedia.stop('screen');
  mockDisplayAudioIncluded = false;

  await hostMedia.start('screen');
  check('Host is sharing video without audio', hostMedia.isLocal('screen') && !hostMedia.hasScreenAudio());
  check('Host receives helpful audio warning to select Browser Tab', typeof hostMedia.screenAudioWarning === 'string' && hostMedia.screenAudioWarning.toLowerCase().includes('browser tab'));

  console.log('\n▶ [4] Simultaneous Voice Chat & Screen Share');
  // Host and Guest both enable mic while screen share is active
  await hostMedia.start('mic');
  await guestMedia.start('mic');

  check('Host has both local screen and local mic active', hostMedia.isLocal('screen') && hostMedia.isLocal('mic'));
  check('Guest has local mic active', guestMedia.isLocal('mic'));

  // Simulate delivery of mic tracks and new screen stream
  const newScreenStream = new MockMediaStream([new MockTrack('video')]);
  newScreenStream.id = hostMedia.local.screen!.id;
  (guestMedia as any).assign(hostTransport.clientId, newScreenStream);

  const hostMicStream = new MockMediaStream([new MockTrack('audio')]);
  hostMicStream.id = hostMedia.local.mic!.id;
  const guestMicStream = new MockMediaStream([new MockTrack('audio')]);
  guestMicStream.id = guestMedia.local.mic!.id;
  (guestMedia as any).assign(hostTransport.clientId, hostMicStream);
  (hostMedia as any).assign(guestTransport.clientId, guestMicStream);

  await sleep(50);

  const guestRemoteMedia = guestMedia.remote.get(hostTransport.clientId);
  check('Guest has remote mic from host', Boolean(guestRemoteMedia?.mic));
  check('Guest has remote screen from host alongside mic', Boolean(guestRemoteMedia?.screen));

  console.log('\n▶ [5] Screen Sharing Stops Cleanly');
  hostMedia.stop('screen');

  check('Host isLocal("screen") is false after stopping', !hostMedia.isLocal('screen'));
  check('Host mic remains active after screen share stops', hostMedia.isLocal('mic'));

  await sleep(100);

  const guestRemoteAfterStop = guestMedia.remote.get(hostTransport.clientId);
  check('Guest remote screen is removed', !guestRemoteAfterStop?.screen);
  check('Guest remote mic is preserved after screen share ends', Boolean(guestRemoteAfterStop?.mic));
  check('Guest getScreenState() reports "ended" or "idle"', guestMedia.getScreenState().state === 'ended' || guestMedia.getScreenState().state === 'idle');

  console.log('\n▶ [6] Host Disconnects While Sharing');
  // Start screen again, then host drops connection
  await hostMedia.start('screen');
  await sleep(50);
  check('Host re-started screen share', hostMedia.isLocal('screen'));

  // Host closes media and leaves
  hostMedia.closeAll();
  hostTransport.leave();
  guestMedia.setPeers([]);

  await sleep(50);

  check('Guest drops host peer connection cleanly', guestMedia.remoteSharer() === null);
  check('Guest getScreenState() transitions cleanly when host departs', guestMedia.getScreenState().state === 'ended' || guestMedia.getScreenState().state === 'idle');

  console.log('\n▶ [7] Error Handling & Picker Cancellation');
  mockDisplayMediaShouldFail = true;
  let caughtError: any = null;
  try {
    await hostMedia.start('screen');
  } catch (e: any) {
    caughtError = e;
  }

  check('Picker cancellation or denial throws MediaError', caughtError instanceof MediaError);
  check('Error message explains cancellation gracefully', caughtError?.message?.includes('cancelled') || caughtError?.message?.includes('denied'));
  check('Host lastScreenState marks "failed"', hostMedia.lastScreenState === 'failed');

  // Clean up initial pair
  guestMedia.closeAll();
  guestTransport.leave();

  console.log('\n▶ [8] Multi-Participant Late Joining');
  mockDisplayMediaShouldFail = false;
  mockDisplayAudioIncluded = true;

  const lateRoomId = 'room-late-join-777';
  const lateHostTrans = new LocalTransport(lateRoomId);
  const lateGuestATrans = new LocalTransport(lateRoomId);

  const lateHostMedia = new MediaManager(lateHostTrans, dummyIce, () => lateHostTrans.clientId);
  const lateGuestAMedia = new MediaManager(lateGuestATrans, dummyIce, () => lateHostTrans.clientId);

  lateHostTrans.join({ userId: 'host-uid', nickname: 'Host', avatar: '🌸|#fff', joinedAt: 100 });
  lateGuestATrans.join({ userId: 'guest-a-uid', nickname: 'GuestA', avatar: '🦊|#fff', joinedAt: 200 });

  lateHostMedia.setPeers([lateGuestATrans.clientId]);
  lateGuestAMedia.setPeers([lateHostTrans.clientId]);
  await sleep(30);

  // Host starts sharing to Guest A
  await lateHostMedia.start('screen');
  await sleep(50);
  check('Late test: Host is sharing screen', lateHostMedia.isLocal('screen'));
  check('Late test: Guest A sees Host as remoteSharer', lateGuestAMedia.remoteSharer() === lateHostTrans.clientId);

  // Now Guest B joins late
  const lateGuestBTrans = new LocalTransport(lateRoomId);
  const lateGuestBMedia = new MediaManager(lateGuestBTrans, dummyIce, () => lateHostTrans.clientId);
  lateGuestBTrans.join({ userId: 'guest-b-uid', nickname: 'GuestB', avatar: '🐼|#fff', joinedAt: 300 });

  // Host presence updates with Guest B
  lateHostMedia.setPeers([lateGuestATrans.clientId, lateGuestBTrans.clientId]);
  lateGuestBMedia.setPeers([lateHostTrans.clientId, lateGuestATrans.clientId]);
  await sleep(80);

  // Verify Host announced to Guest B and registered senders for Guest B
  check('Late test: Guest B automatically detects Host as remoteSharer without Host restarting', lateGuestBMedia.remoteSharer() === lateHostTrans.clientId);
  check('Late test: Guest B screen state is connecting or sharing', lateGuestBMedia.getScreenState().state === 'connecting' || lateGuestBMedia.getScreenState().state === 'sharing');

  // Simulate delivery of screen stream to Guest B
  const lateGuestBStream = new MockMediaStream([new MockTrack('video'), new MockTrack('audio')]);
  lateGuestBStream.id = lateHostMedia.local.screen!.id;
  (lateGuestBMedia as any).assign(lateHostTrans.clientId, lateGuestBStream);
  await sleep(30);

  check('Late test: Guest B successfully transitioned to sharing state', lateGuestBMedia.getScreenState().state === 'sharing');
  check('Late test: Guest B has audio track on received stream', lateGuestBMedia.hasScreenAudio(lateHostTrans.clientId));

  lateHostMedia.closeAll(); lateHostTrans.leave();
  lateGuestAMedia.closeAll(); lateGuestATrans.leave();
  lateGuestBMedia.closeAll(); lateGuestBTrans.leave();

  console.log('\n▶ [9] Security & Anti-Spoofing: Host Screen-Share Authorization');
  const secRoomId = 'room-sec-screenshare-888';
  const secHostTrans = new LocalTransport(secRoomId);
  const secGuestTrans = new LocalTransport(secRoomId);

  const secHostMedia = new MediaManager(secHostTrans, dummyIce, () => secHostTrans.clientId);
  const secGuestMedia = new MediaManager(secGuestTrans, dummyIce, () => secHostTrans.clientId);

  secHostTrans.join({ userId: 'sec-host', nickname: 'LegitHost', avatar: '👑|#fff', joinedAt: 100 });
  secGuestTrans.join({ userId: 'sec-guest', nickname: 'AttackerGuest', avatar: '🥷|#fff', joinedAt: 200 });

  secHostMedia.setPeers([secGuestTrans.clientId]);
  secGuestMedia.setPeers([secHostTrans.clientId]);
  await sleep(30);

  // 1. Guest attempts to call start('screen') directly
  let guestStartErr: any = null;
  try {
    await secGuestMedia.start('screen');
  } catch (e) {
    guestStartErr = e;
  }
  check('Unauthorized guest calling start("screen") is BLOCKED', guestStartErr instanceof MediaError && guestStartErr.code === 'denied');
  check('Unauthorized guest local screen remains inactive', !secGuestMedia.isLocal('screen'));

  // 2. Guest attempts to spoof an mm announcement packet claiming to be the screen sharer
  secGuestTrans.send('mm', { streams: { 'rogue-stream-id': 'screen' } });
  await sleep(50);

  check('Host ignores rogue mm screen announcement from non-host', secHostMedia.remoteSharer() === null);
  check('Host lastScreenState remains idle', secHostMedia.getScreenState().state === 'idle');

  // 3. Host legitimately starts screen share
  await secHostMedia.start('screen');
  await sleep(50);
  check('Legitimate host screen share is accepted by guest', secGuestMedia.remoteSharer() === secHostTrans.clientId);

  // 4. Guest again attempts to spoof an mm announcement to override the host screen
  secGuestTrans.send('mm', { streams: { 'rogue-stream-2': 'screen' } });
  await sleep(50);
  check('Host remains the authoritative remoteSharer despite spoof attempt', secGuestMedia.remoteSharer() === secHostTrans.clientId);

  secHostMedia.closeAll(); secHostTrans.leave();
  secGuestMedia.closeAll(); secGuestTrans.leave();

  console.log('\n▶ [10] Audio Track Ending Mid-Sharing (Video Continues, Audio Transitions to Ended)');
  mockDisplayMediaShouldFail = false;
  mockDisplayAudioIncluded = true;
  mockDisplayFailTier1 = false;

  const testTrans1 = new LocalTransport('room-audio-ended-test');
  const testTrans2 = new LocalTransport('room-audio-ended-test');
  const testMediaHost = new MediaManager(testTrans1, dummyIce, () => testTrans1.clientId);
  const testMediaGuest = new MediaManager(testTrans2, dummyIce, () => testTrans1.clientId);

  testTrans1.join({ userId: 'u1', nickname: 'Host', avatar: '🌸|#fff', joinedAt: 100 });
  testTrans2.join({ userId: 'u2', nickname: 'Guest', avatar: '🦊|#fff', joinedAt: 200 });
  testMediaHost.setPeers([testTrans2.clientId]);
  testMediaGuest.setPeers([testTrans1.clientId]);
  await sleep(30);

  await testMediaHost.start('screen');
  check('Audio-ended test: Host started sharing with audio', testMediaHost.hasScreenAudio());
  check('Audio-ended test: Initial audioStatus is "active"', testMediaHost.getScreenState().audioStatus === 'active');

  const hostAudioTrack = testMediaHost.local.screen!.getAudioTracks()[0];
  const hostVideoTrack = testMediaHost.local.screen!.getVideoTracks()[0];
  check('Audio-ended test: Audio track exists', Boolean(hostAudioTrack));

  // Simulate audio track ending during share (e.g. user unshared tab audio)
  hostAudioTrack.stop();
  await sleep(30);

  check('Audio-ended test: Video track is still live after audio track ended', hostVideoTrack.readyState === 'live');
  check('Audio-ended test: Screen share is still active (video continues)', testMediaHost.isLocal('screen'));
  check('Audio-ended test: hasScreenAudio() is now false', !testMediaHost.hasScreenAudio());
  check('Audio-ended test: audioStatus transitioned to "ended"', testMediaHost.getScreenState().audioStatus === 'ended');
  check('Audio-ended test: Warning informs host that audio track ended', typeof testMediaHost.screenAudioWarning === 'string' && testMediaHost.screenAudioWarning.includes('ended'));

  testMediaHost.closeAll(); testTrans1.leave();
  testMediaGuest.closeAll(); testTrans2.leave();

  console.log('\n▶ [11] Repeated Start/Stop Screen Sharing (No Duplicate Audio Senders)');
  const repTrans1 = new LocalTransport('room-repeat-share-test');
  const repTrans2 = new LocalTransport('room-repeat-share-test');
  const repMediaHost = new MediaManager(repTrans1, dummyIce, () => repTrans1.clientId);
  const repMediaGuest = new MediaManager(repTrans2, dummyIce, () => repTrans1.clientId);

  repTrans1.join({ userId: 'r1', nickname: 'Host', avatar: '🌸|#fff', joinedAt: 100 });
  repTrans2.join({ userId: 'r2', nickname: 'Guest', avatar: '🦊|#fff', joinedAt: 200 });
  repMediaHost.setPeers([repTrans2.clientId]);
  repMediaGuest.setPeers([repTrans1.clientId]);
  await sleep(30);

  // Cycle 1
  await repMediaHost.start('screen');
  await sleep(20);
  repMediaHost.stop('screen');

  // Cycle 2
  await repMediaHost.start('screen');
  await sleep(20);
  repMediaHost.stop('screen');

  // Cycle 3
  await repMediaHost.start('screen');
  await sleep(20);

  const pcSenders = (repMediaHost as any).pcs.get(repTrans2.clientId)?.senders.get('screen') ?? [];
  check('Repeat test: Screen is currently sharing', repMediaHost.isLocal('screen'));
  check('Repeat test: Exactly 2 senders registered for peer (1 video, 1 audio; no duplicates)', pcSenders.length === 2);
  check('Repeat test: Host screen has exactly 1 audio track and 1 video track', repMediaHost.local.screen!.getAudioTracks().length === 1 && repMediaHost.local.screen!.getVideoTracks().length === 1);

  repMediaHost.closeAll(); repTrans1.leave();
  repMediaGuest.closeAll(); repTrans2.leave();

  console.log('\n▶ [12] Safari-Style Video-Only Capture (Tier-1 Fallback, Friendly Warning)');
  mockDisplayFailTier1 = true;
  mockDisplayAudioIncluded = false;
  mockDisplaySurfaceType = 'window';

  const safariTrans1 = new LocalTransport('room-safari-test');
  const safariMediaHost = new MediaManager(safariTrans1, dummyIce, () => safariTrans1.clientId);
  safariTrans1.join({ userId: 'safari-host', nickname: 'SafariHost', avatar: '🍎|#fff', joinedAt: 100 });

  await safariMediaHost.start('screen');
  check('Safari test: Screen share succeeded via progressive fallback', safariMediaHost.isLocal('screen'));
  check('Safari test: Video track captured', safariMediaHost.local.screen!.getVideoTracks().length === 1);
  check('Safari test: Audio track is not present (as in Safari/WebKit)', safariMediaHost.local.screen!.getAudioTracks().length === 0);
  check('Safari test: hasScreenAudio() is false', !safariMediaHost.hasScreenAudio());
  check('Safari test: audioStatus reports "missing"', safariMediaHost.getScreenState().audioStatus === 'missing');
  check('Safari test: Warning advises sharing browser tab in Chrome or Brave', safariMediaHost.screenAudioWarning === 'Your browser or selected sharing source did not provide audio. Try sharing a browser tab in Chrome or Brave.');

  safariMediaHost.closeAll(); safariTrans1.leave();
  mockDisplayFailTier1 = false;
  mockDisplayAudioIncluded = true;
  mockDisplaySurfaceType = 'browser';

  console.log('\n▶ [13] Chromium-Style Tab Audio Capture (Stereo Audio Hints & displaySurface)');
  mockDisplayConstraintsHistory = [];
  const chromeTrans1 = new LocalTransport('room-chrome-test');
  const chromeMediaHost = new MediaManager(chromeTrans1, dummyIce, () => chromeTrans1.clientId);
  chromeTrans1.join({ userId: 'chrome-host', nickname: 'ChromeHost', avatar: '💻|#fff', joinedAt: 100 });

  await chromeMediaHost.start('screen');
  const lastConstraints = mockDisplayConstraintsHistory[mockDisplayConstraintsHistory.length - 1];

  check('Chrome test: Initial getDisplayMedia constraints requested systemAudio: "include"', lastConstraints?.systemAudio === 'include');
  check('Chrome test: selfBrowserSurface: "exclude" hint provided', lastConstraints?.selfBrowserSurface === 'exclude');
  check('Chrome test: surfaceSwitching: "include" hint provided', lastConstraints?.surfaceSwitching === 'include');
  check('Chrome test: audio constraints requested stereo/high-fidelity audio', lastConstraints?.audio?.echoCancellation === false);
  check('Chrome test: Screen sharing is active with audio', chromeMediaHost.hasScreenAudio());
  check('Chrome test: screenAudioWarning is null', chromeMediaHost.screenAudioWarning === null);

  chromeMediaHost.closeAll(); chromeTrans1.leave();

  console.log('\n▶ [14] Audio Status & Diagnostics Telemetry (getScreenAudioDiagnostics)');
  const diagTrans1 = new LocalTransport('room-diag-test');
  const diagTrans2 = new LocalTransport('room-diag-test');
  const diagMediaHost = new MediaManager(diagTrans1, dummyIce, () => diagTrans1.clientId);
  const diagMediaGuest = new MediaManager(diagTrans2, dummyIce, () => diagTrans1.clientId);

  diagTrans1.join({ userId: 'dh', nickname: 'Host', avatar: '🌸|#fff', joinedAt: 100 });
  diagTrans2.join({ userId: 'dg', nickname: 'Guest', avatar: '🦊|#fff', joinedAt: 200 });
  diagMediaHost.setPeers([diagTrans2.clientId]);
  diagMediaGuest.setPeers([diagTrans1.clientId]);
  await sleep(30);

  await diagMediaHost.start('screen');
  const diag = diagMediaHost.getScreenAudioDiagnostics();

  check('Diagnostics: Detects browser string', typeof diag.browser === 'string');
  check('Diagnostics: displaySurface is "browser"', diag.displaySurface === 'browser');
  check('Diagnostics: hasAudioTrack is true', diag.hasAudioTrack === true);
  check('Diagnostics: audioStatus is "active"', diag.audioStatus === 'active');
  check('Diagnostics: videoTracksCount is 1', diag.videoTracksCount === 1);
  check('Diagnostics: audioTracksCount is 1', diag.audioTracksCount === 1);
  check('Diagnostics: addedToPeers is true', diag.addedToPeers === true);
  check('Diagnostics: Event log records screen events', diag.eventsLog.length > 0);
  check('Diagnostics: Event log contains "capture-requested" and "audio-captured"', diag.eventsLog.some((e) => e.type === 'capture-requested') && diag.eventsLog.some((e) => e.type === 'audio-captured'));

  diagMediaHost.closeAll(); diagTrans1.leave();
  diagMediaGuest.closeAll(); diagTrans2.leave();

  console.log('\n▶ [15] Strict RTCRtpSender Isolation: Independent Microphone, Screen Audio, and Video');
  const isoTrans1 = new LocalTransport('room-iso-test');
  const isoTrans2 = new LocalTransport('room-iso-test');
  const isoMediaHost = new MediaManager(isoTrans1, dummyIce, () => isoTrans1.clientId);
  const isoMediaGuest = new MediaManager(isoTrans2, dummyIce, () => isoTrans1.clientId);

  isoTrans1.join({ userId: 'h-iso', nickname: 'Host', avatar: '🌸|#fff', joinedAt: 100 });
  isoTrans2.join({ userId: 'g-iso', nickname: 'Guest', avatar: '🦊|#fff', joinedAt: 200 });
  isoMediaHost.setPeers([isoTrans2.clientId]);
  isoMediaGuest.setPeers([isoTrans1.clientId]);
  await sleep(30);

  const getPc = (m: MediaManager, peerId: string) => (m as any).pcs.get(peerId);

  // 1. Start microphone alone
  await isoMediaHost.start('mic');
  const hostMicTrack = isoMediaHost.local.mic!.getAudioTracks()[0];
  const st1 = getPc(isoMediaHost, isoTrans2.clientId);
  const micSenders = st1.senders.get('mic') ?? [];

  check('Isolation: Mic is local active', isoMediaHost.isLocal('mic'));
  check('Isolation: Mic sender allocated under "mic"', micSenders.length === 1);
  check('Isolation: Mic sender track matches mic audio track', micSenders[0].trackId === hostMicTrack.id);
  check('Isolation: Mic sender mediaType is "audio"', micSenders[0].mediaType === 'audio');

  // 2. Start screen sharing with video + audio while mic is already active
  await isoMediaHost.start('screen');
  const hostScreenVidTrack = isoMediaHost.local.screen!.getVideoTracks()[0];
  const hostScreenAudTrack = isoMediaHost.local.screen!.getAudioTracks()[0];
  const screenSenders = st1.senders.get('screen') ?? [];
  const micSendersAfterScreenStart = st1.senders.get('mic') ?? [];

  check('Isolation: Screen is local active with video & audio', isoMediaHost.isLocal('screen') && isoMediaHost.hasScreenAudio());
  check('Isolation: Screen senders allocated under "screen" (1 video, 1 audio)', screenSenders.length === 2);
  check('Isolation: Mic sender was NOT removed when screen share started', micSendersAfterScreenStart.length === 1 && micSendersAfterScreenStart[0].trackId === hostMicTrack.id);
  check('Isolation: PC total senders includes both mic and screen (total 3)', st1.pc.senders.length === 3);

  // 3. Start webcam (cam) while both mic and screen are active
  await isoMediaHost.start('cam');
  const camSenders = st1.senders.get('cam') ?? [];
  check('Isolation: Cam sender allocated under "cam"', camSenders.length === 1);
  check('Isolation: Cam start did NOT disturb mic sender', st1.senders.get('mic')?.length === 1);
  check('Isolation: Cam start did NOT disturb screen senders', st1.senders.get('screen')?.length === 2);
  check('Isolation: PC total senders is now 4 (1 mic audio, 1 screen audio, 1 screen video, 1 cam video)', st1.pc.senders.length === 4);

  // 4. Stop screen sharing: must remove only screen senders (video & audio), keeping mic and cam
  isoMediaHost.stop('screen');
  check('Isolation: Screen share is stopped', !isoMediaHost.isLocal('screen'));
  check('Isolation: Screen senders deleted from senders map', !st1.senders.has('screen'));
  check('Isolation: Stopping screen sharing PRESERVED mic sender', st1.senders.get('mic')?.length === 1 && st1.senders.get('mic')[0].trackId === hostMicTrack.id);
  check('Isolation: Stopping screen sharing PRESERVED cam sender', st1.senders.get('cam')?.length === 1);
  check('Isolation: PC total senders reduced from 4 to 2 (only screen tracks removed)', st1.pc.senders.length === 2);

  // 5. Restart screen sharing: must not create duplicate senders
  await isoMediaHost.start('screen');
  check('Isolation: Screen re-started', isoMediaHost.isLocal('screen'));
  check('Isolation: Screen senders count is exactly 2 (no duplicates)', st1.senders.get('screen')?.length === 2);
  check('Isolation: Mic sender remains exactly 1 (no duplicates)', st1.senders.get('mic')?.length === 1);
  check('Isolation: Cam sender remains exactly 1 (no duplicates)', st1.senders.get('cam')?.length === 1);
  check('Isolation: Total senders on PC is 4', st1.pc.senders.length === 4);

  // 6. Stop microphone: must remove only mic sender, keeping screen (video + audio) and cam
  isoMediaHost.stop('mic');
  check('Isolation: Mic stopped', !isoMediaHost.isLocal('mic'));
  check('Isolation: Mic senders deleted from senders map', !st1.senders.has('mic'));
  check('Isolation: Stopping mic PRESERVED screen senders (both video and audio intact)', st1.senders.get('screen')?.length === 2);
  check('Isolation: Stopping mic PRESERVED cam sender', st1.senders.get('cam')?.length === 1);
  check('Isolation: PC total senders reduced to 3 (only mic track removed)', st1.pc.senders.length === 3);

  // 7. Restart microphone: must re-add mic sender cleanly without touching screen
  await isoMediaHost.start('mic');
  check('Isolation: Mic re-started', isoMediaHost.isLocal('mic'));
  check('Isolation: Mic senders count is exactly 1', st1.senders.get('mic')?.length === 1);
  check('Isolation: Screen senders remain exactly 2', st1.senders.get('screen')?.length === 2);
  check('Isolation: Cam sender remains exactly 1', st1.senders.get('cam')?.length === 1);
  check('Isolation: Total senders on PC restored to 4', st1.pc.senders.length === 4);

  // 8. Test audio mute and transmissionState
  const newScreenAudioTrack = isoMediaHost.local.screen!.getAudioTracks()[0];
  newScreenAudioTrack.mute();
  check('Status test: Screen audioStatus is "muted" when track is muted', isoMediaHost.getScreenState().audioStatus === 'muted');
  check('Status test: hasScreenAudio() is false when track is muted', !isoMediaHost.hasScreenAudio());

  newScreenAudioTrack.unmute();
  check('Status test: Screen audioStatus returns to "active" when unmuted', isoMediaHost.getScreenState().audioStatus === 'active');
  check('Status test: hasScreenAudio() returns true when unmuted', isoMediaHost.hasScreenAudio());

  isoMediaHost.closeAll(); isoTrans1.leave();
  isoMediaGuest.closeAll(); isoTrans2.leave();

  console.log('\n▶ [16] WebRTC Screen-Share Streaming Optimization & Inbound/Outbound Diagnostics');
  const optTrans1 = new LocalTransport('room-opt-test');
  const optTrans2 = new LocalTransport('room-opt-test');
  const optMediaHost = new MediaManager(optTrans1, dummyIce, () => optTrans1.clientId);
  const optMediaGuest = new MediaManager(optTrans2, dummyIce, () => optTrans1.clientId);

  optTrans1.join({ userId: 'h-opt', nickname: 'Host', avatar: '🌸|#fff', joinedAt: 100 });
  optTrans2.join({ userId: 'g-opt', nickname: 'Guest', avatar: '🦊|#fff', joinedAt: 200 });
  optMediaHost.setPeers([optTrans2.clientId]);
  optMediaGuest.setPeers([optTrans1.clientId]);
  await sleep(30);

  mockDisplayConstraintsHistory = [];
  await optMediaHost.start('screen');
  const hostScreenVid = optMediaHost.local.screen!.getVideoTracks()[0];
  const lastScreenConstraints = mockDisplayConstraintsHistory[mockDisplayConstraintsHistory.length - 1];

  check('Optimization: Screen capture caps resolution to 1080p ideal / 1440p max in Tier 1',
    lastScreenConstraints?.video?.width?.ideal === 1920 &&
    lastScreenConstraints?.video?.width?.max === 2560 &&
    lastScreenConstraints?.video?.height?.ideal === 1080 &&
    lastScreenConstraints?.video?.height?.max === 1440
  );
  check('Optimization: Screen capture caps framerate to 30 fps max',
    lastScreenConstraints?.video?.frameRate?.max === 30
  );
  check('Optimization: Video track sets contentHint to "motion"',
    hostScreenVid.contentHint === 'motion'
  );

  const optSt1 = getPc(optMediaHost, optTrans2.clientId);
  const screenSenderEntries = optSt1.senders.get('screen') ?? [];
  const screenVidSender = screenSenderEntries.find((s: any) => s.mediaType === 'video');
  check('Optimization: Screen video sender has adaptive maxBitrate configured',
    screenVidSender?.sender?.params?.encodings?.[0]?.maxBitrate >= 3_000_000 &&
    screenVidSender?.sender?.params?.encodings?.[0]?.maxBitrate <= 4_500_000
  );
  check('Optimization: Screen video sender specifies maintain-framerate degradation preference',
    screenVidSender?.sender?.params?.degradationPreference === 'maintain-framerate'
  );

  const diagHost = await optMediaHost.getDiagnostics();
  check('Diagnostics: getDiagnostics() inspects RTP stats without throwing', diagHost.length === 1);
  check('Diagnostics: Populates inboundVideo telemetry', !!diagHost[0].inboundVideo && diagHost[0].inboundVideo.framesDecoded === 120);
  check('Diagnostics: Populates outboundVideo telemetry', !!diagHost[0].outboundVideo && diagHost[0].outboundVideo.framesSent === 122);
  check('Diagnostics: Tracks frame dimensions and framerate in RTP stats', diagHost[0].inboundVideo?.framesPerSecond === 30 && diagHost[0].inboundVideo?.frameWidth === 1920);

  optMediaHost.closeAll(); optTrans1.leave();
  optMediaGuest.closeAll(); optTrans2.leave();

  // ── D5 Regression Suite: Transport Reconnect & Bounded WebRTC Recovery ──
  const flushMicrotasks = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await sleep(10);
  };

  class RecoveryHub {
    members = new Set<RecoveryTransport>();
    setStatusForAll(s: ConnStatus) {
      for (const m of this.members) m.setConnectionStatus(s);
    }
    broadcastPeers(list: Peer[]) {
      for (const m of this.members) {
        if (m.status === 'connected') m.pushPeers(list);
      }
    }
    relay(from: RecoveryTransport, event: string, data: any) {
      if (from.status !== 'connected') {
        from.droppedSends.push({ event, data });
        return;
      }
      for (const m of this.members) {
        if (m !== from && m.status === 'connected') {
          m.deliver(event, data, from.clientId);
        }
      }
    }
  }

  class RecoveryTransport extends BaseTransport {
    sentMessages: Array<{ event: string; data: any }> = [];
    droppedSends: Array<{ event: string; data: any }> = [];
    constructor(private hub: RecoveryHub) {
      super();
      hub.members.add(this);
    }
    setConnectionStatus(s: ConnStatus) {
      this.setStatus(s);
    }
    pushPeers(list: Peer[]) {
      this.setPeers(list);
    }
    deliver(event: string, data: any, from: string) {
      this.emit(event, data, from);
    }
    join(meta: Omit<Peer, 'clientId'>) {
      this.setStatus('connected');
      this.emit('joined', { ...meta, clientId: this.clientId });
    }
    leave() {
      this.hub.members.delete(this);
      this.setStatus('offline');
    }
    send(event: string, data: any) {
      if (this.status !== 'connected') {
        this.droppedSends.push({ event, data });
        return;
      }
      this.sentMessages.push({ event, data });
      this.hub.relay(this, event, data);
    }
    clearLogs() {
      this.sentMessages = [];
      this.droppedSends = [];
    }
  }

  console.log('\n▶ [17] D5 Recovery: Transport Reconnect Triggers Recovery With Unchanged peerIds');
  {
    mockDisplayMediaShouldFail = false;
    mockDisplayAudioIncluded = true;
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostPeer: Peer = { clientId: hostT.clientId, userId: 'u-host', nickname: 'Host', avatar: '🌸', joinedAt: 100 };
    const guestPeer: Peer = { clientId: guestT.clientId, userId: 'u-guest', nickname: 'Guest', avatar: '🦊', joinedAt: 200 };
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 25, maxRecoveryAttempts: 2 });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 25, maxRecoveryAttempts: 2 });
    hostT.join(hostPeer);
    guestT.join(guestPeer);
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);

    const captureBase = mockDisplayCaptureCalls;
    await hostM.start('screen');
    check('[17] Host started sharing and acquired 1 capture', mockDisplayCaptureCalls === captureBase + 1);
    const hostPc = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    const guestPc = (guestM as any).pcs.get(hostT.clientId)?.pc as MockRTCPeerConnection | undefined;
    check('[17] Initial guest screen announced before drop', guestM.remoteSharer() === hostT.clientId);

    // Drop transport and mark WebRTC peer disconnected/failed while peerIds NEVER change
    hostT.clearLogs(); guestT.clearLogs();
    hub.setStatusForAll('reconnecting');
    hostPc.connectionState = 'disconnected';
    if (guestPc) guestPc.connectionState = 'disconnected';

    // Re-deliver unchanged peers and reconnect transport
    hub.setStatusForAll('connected');
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await flushMicrotasks();

    const mmSent = hostT.sentMessages.filter((m) => m.event === 'mm');
    const iceRestartOffers = hostT.sentMessages.filter(
      (m) => m.event === 'rtc' && m.data?.to === guestT.clientId && m.data?.description?.type === 'offer'
    );
    check('[17] Reconnect re-announces host media even with unchanged peerIds', mmSent.length >= 1);
    check('[17] Reconnect triggers ICE-restart offer for degraded peer', iceRestartOffers.length >= 1 && hostPc.iceRestartCalls >= 1);
    check('[17] Reconnect did NOT re-acquire display capture', mockDisplayCaptureCalls === captureBase + 1);

    hostM.closeAll(); guestM.closeAll();
    hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [18] D5 Recovery: Disconnected Transport Drops Are Skipped; Reconnect Emits Fresh Offer');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 25, maxRecoveryAttempts: 2 });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 25, maxRecoveryAttempts: 2 });
    hostT.join({ userId: 'u-host', nickname: 'Host', avatar: '🌸', joinedAt: 100 });
    guestT.join({ userId: 'u-guest', nickname: 'Guest', avatar: '🦊', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    const hostPc = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;

    hostT.clearLogs();
    hostT.setConnectionStatus('reconnecting');
    hostPc.emitConnectionState('failed');
    await flushMicrotasks();

    check('[18] While transport disconnected, no failed offer dropped into offline void', hostT.droppedSends.length === 0 && hostPc.iceRestartCalls === 0);
    check('[18] Recovery attempts NOT burned while transport offline', (hostM as any).pcs.get(guestT.clientId).recoveryAttempts === 0);

    hostT.setConnectionStatus('connected');
    await flushMicrotasks();
    const offersSent = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[18] Once transport returns connected, fresh ICE-restart offer transmits', offersSent.length === 1 && offersSent[0].data.description.sdp === 'mock-offer-ice-restart');
    check('[18] Recovery attempt increments cleanly once online', (hostM as any).pcs.get(guestT.clientId).recoveryAttempts === 1);

    hostM.closeAll(); guestM.closeAll();
    hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [19] D5 Recovery & Fail-Closed Authority: Only Authorized Host Re-Announces or Starts Screen');
  {
    const hub = new RecoveryHub();
    let verifiedHostId: string | null = null;
    const peerAT = new RecoveryTransport(hub);
    const peerBT = new RecoveryTransport(hub);
    const peerAM = new MediaManager(peerAT, dummyIce, () => verifiedHostId, { disconnectGraceMs: 25 });
    const peerBM = new MediaManager(peerBT, dummyIce, () => verifiedHostId, { disconnectGraceMs: 25 });
    peerAT.join({ userId: 'u-a', nickname: 'A', avatar: 'A', joinedAt: 100 });
    peerBT.join({ userId: 'u-b', nickname: 'B', avatar: 'B', joinedAt: 200 });
    peerAM.setPeers([peerBT.clientId]);
    peerBM.setPeers([peerAT.clientId]);

    // Fail closed when host resolver returns null (unverified/absent/ambiguous host)
    let deniedUnverified = false;
    try { await peerAM.start('screen'); } catch (e) { deniedUnverified = e instanceof MediaError && e.code === 'denied'; }
    check('[19] Fail-closed: start("screen") throws denied when getHostClientId returns null', deniedUnverified);

    // Spoofed screen mm received while verifiedHostId is null must remain fail-closed
    peerAT.send('mm', { streams: { 'spoof-stream-id': 'screen' } });
    await flushMicrotasks();
    check('[19] Fail-closed: viewer remoteSharer() rejects screen when host is null', peerBM.remoteSharer() === null && peerBM.getScreenState().state === 'idle');

    // Now verify peerB as authoritative host; peerA cannot spoof screen, peerB re-announces on reconnect
    verifiedHostId = peerBT.clientId;
    peerBM.handleAuthorityUpdate();
    peerAM.handleAuthorityUpdate();
    await flushMicrotasks();
    check('[19] Prior spoofed screen from non-host peerA remains rejected after verification', peerBM.remoteSharer() === null);

    await peerBM.start('screen');
    await flushMicrotasks();
    check('[19] Authorized host share becomes visible to viewer', peerAM.remoteSharer() === peerBT.clientId);

    peerAT.clearLogs(); peerBT.clearLogs();
    peerBT.setConnectionStatus('reconnecting');
    peerBT.setConnectionStatus('connected');
    await flushMicrotasks();
    const hostScreenAnnounces = peerBT.sentMessages.filter(
      (m) => m.event === 'mm' && Object.values(m.data?.streams || {}).includes('screen')
    );
    check('[19] Authorized host re-announces screen on reconnect', hostScreenAnnounces.length >= 1);

    // Non-host peerA reconnecting must not announce any screen
    peerAT.setConnectionStatus('reconnecting');
    peerAT.setConnectionStatus('connected');
    await flushMicrotasks();
    const nonHostScreenAnnounces = peerAT.sentMessages.filter(
      (m) => m.event === 'mm' && Object.values(m.data?.streams || {}).includes('screen')
    );
    check('[19] Unauthorized non-host reconnect emits zero screen announcements', nonHostScreenAnnounces.length === 0);

    peerAM.closeAll(); peerBM.closeAll();
    peerAT.leave(); peerBT.leave();
  }

  console.log('\n▶ [20] D5 Recovery: Viewer Sends Bounded recover:"offer" & Host Responds With Fresh Offer');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 25, recoverRequestCooldownMs: 200 });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 25, recoverRequestCooldownMs: 200 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');

    // Simulate viewer having an existing stream whose PC fails before transport reconnects
    const gState = (guestM as any).createPc(hostT.clientId);
    const gPc = gState.pc as MockRTCPeerConnection;

    hostT.clearLogs(); guestT.clearLogs();
    gPc.connectionState = 'failed';
    guestT.setConnectionStatus('reconnecting');
    guestT.setConnectionStatus('connected');
    await flushMicrotasks();

    const recoverReqs = guestT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.to === hostT.clientId && m.data?.recover === 'offer');
    const hostFreshOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.to === guestT.clientId && m.data?.description?.type === 'offer');
    check('[20] Reconnecting unhealthy viewer requests recover:"offer" from host', recoverReqs.length === 1);
    check('[20] Host responds to recover:"offer" with fresh WebRTC offer', hostFreshOffers.length === 1);

    // Rate-limit / cooldown guard prevents recover flood
    hostT.clearLogs();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: true });
    await flushMicrotasks();
    const spamOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[20] Rapid duplicate recover:"offer" signals are throttled by cooldown', spamOffers.length === 0);

    // Deliver synthetic track back onto recovered viewer PC -> returns to sharing
    const curGuestPc = (guestM as any).pcs.get(hostT.clientId).pc as MockRTCPeerConnection;
    curGuestPc.emitConnectionState('connected');
    const hostScreenStreamId = hostM.local.screen!.id;
    const recoveredStream = new MockMediaStream([new MockTrack('video'), new MockTrack('audio')]);
    recoveredStream.id = hostScreenStreamId;
    curGuestPc.emitTrack(recoveredStream);
    check('[20] Viewer transitions back to sharing once recovered stream arrives', guestM.getScreenState().state === 'sharing' && guestM.getScreenState().hasAudio);

    // Once host stops sharing, late recover:"offer" must NOT bounce recover:"offer" back or initiate empty offer
    hostM.stop('screen');
    await flushMicrotasks();
    hostT.clearLogs();
    await sleep(210); // pass recoverRequestCooldownMs cleanly
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: true });
    await flushMicrotasks();
    const bounceSignals = hostT.sentMessages.filter((m) => m.event === 'rtc');
    check('[20] Stopped host ignores late recover:"offer" with zero ping-pong rtc offers', bounceSignals.length === 0);

    hostM.closeAll(); guestM.closeAll();
    hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [21] D5 Recovery: Persistent vs Transient "disconnected" Grace Window (Deterministic Fake Clock)');
  {
    const withFakeTimers = async (
      fn: (ctl: {
        advanceBy: (ms: number) => Promise<void>;
        now: () => number;
        pendingCount: () => number;
      }) => Promise<void>
    ) => {
      const origSetTimeout = globalThis.setTimeout;
      const origClearTimeout = globalThis.clearTimeout;
      const origDateNow = Date.now;
      let fakeNow = 10_000;
      let nextId = 1;
      const timers = new Map<number, { fn: () => void; fireAt: number }>();

      const flush = async () => {
        for (let i = 0; i < 12; i++) await Promise.resolve();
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
        const id = nextId++;
        timers.set(id, { fn: cb, fireAt: fakeNow + d });
        return id;
      };
      (globalThis as any).clearTimeout = (id: unknown) => {
        timers.delete(Number(id));
      };

      try {
        await fn({ advanceBy, now: () => fakeNow, pendingCount: () => timers.size });
      } finally {
        Date.now = origDateNow;
        globalThis.setTimeout = origSetTimeout;
        globalThis.clearTimeout = origClearTimeout;
      }
    };

    await withFakeTimers(async ({ advanceBy, now, pendingCount }) => {
      const hub = new RecoveryHub();
      const hostT = new RecoveryTransport(hub);
      const guestT = new RecoveryTransport(hub);
      const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
        disconnectGraceMs: 4000,
        maxRecoveryAttempts: 2,
        now
      });
      const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
        disconnectGraceMs: 4000,
        now
      });
      hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
      guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
      hostM.setPeers([guestT.clientId]);
      guestM.setPeers([hostT.clientId]);
      await hostM.start('screen');
      const hostPc = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;

      // Transient disconnect heals at 3999ms (< 4000ms) -> zero recovery churn
      hostT.clearLogs();
      const pcBeforeTransient = (hostM as any).pcs.get(guestT.clientId).pc;
      hostPc.emitConnectionState('disconnected');
      await advanceBy(3999);
      check('[21] Grace timer still pending just before 4000ms deadline without restarting', hostPc.iceRestartCalls === 0 && pendingCount() >= 1);
      hostPc.emitConnectionState('connected');
      await advanceBy(10_000);
      check('[21] Transient disconnected -> connected within grace emits zero ICE restarts', hostPc.iceRestartCalls === 0 && (hostM as any).pcs.get(guestT.clientId).pc === pcBeforeTransient && pendingCount() === 0);

      // Persistent disconnect past 4000ms boundary -> triggers Stage 1 recovery at exact deadline
      hostPc.emitConnectionState('disconnected');
      await advanceBy(3999);
      check('[21] Persistent disconnected has not fired at 3999ms', hostPc.iceRestartCalls === 0);
      await advanceBy(1);
      const offersAfterGrace = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
      check('[21] Persistent disconnected fires ICE restart offer cleanly at 4000ms grace deadline', hostPc.iceRestartCalls === 1 && offersAfterGrace.length === 1);

      hostM.closeAll(); guestM.closeAll();
      hostT.leave(); guestT.leave();
    });
  }

  console.log('\n▶ [22] D5 Recovery: Stage 2 Clean PC Replacement Without Re-Capture or Duplicate Senders');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 25, maxRecoveryAttempts: 2 });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 25, maxRecoveryAttempts: 2 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);

    const capBefore = mockDisplayCaptureCalls;
    await hostM.start('screen');
    const pc1 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    // End the audio track before PC replacement -> live-only filter should preserve video without dead audio track
    const endedAudioTrack = hostM.local.screen!.getAudioTracks()[0];
    endedAudioTrack.stop();

    pc1.emitConnectionState('failed'); // Stage 1 ICE restart (attempts 0 -> 1)
    await flushMicrotasks();
    check('[22] Stage 1 keeps pc1 and tries ICE restart first', (hostM as any).pcs.get(guestT.clientId).pc === pc1 && pc1.iceRestartCalls === 1);

    pc1.emitConnectionState('failed'); // Stage 2 replace PC (attempts 1 -> 2)
    await flushMicrotasks();
    const pc2 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    const screenSenders = ((hostM as any).pcs.get(guestT.clientId).senders.get('screen') ?? []) as any[];
    check('[22] Stage 2 creates clean replacement pc2 and closes old pc1', pc2 !== pc1 && pc1.closeCalls === 1);
    check('[22] Old pc1 handlers are nulled on replacement', pc1.onconnectionstatechange === null && pc1.oniceconnectionstatechange === null && pc1.onicegatheringstatechange === null && pc1.ontrack === null && pc1.onicecandidate === null && pc1.onnegotiationneeded === null);
    check('[22] Replacement pc2 attaches only live screen tracks with zero duplicate senders', pc2.senders.length === 1 && screenSenders.length === 1 && screenSenders[0].mediaType === 'video');
    check('[22] Replacement never calls getDisplayMedia again', mockDisplayCaptureCalls === capBefore + 1);

    // Test closed PC recovery directly
    pc2.emitConnectionState('connected'); // reset attempts -> 0 once connected!
    pc2.close();
    pc2.emitConnectionState('closed');
    await flushMicrotasks();
    const pc3 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    check('[22] Closed PC immediately recovers via replacement pc3 after prior connect reset', pc3 !== pc2 && pc3.senders.length === 1);

    // Check viewer getScreenState reports 'failed' when PC is failed/closed
    const gStateObj = (guestM as any).createPc(hostT.clientId);
    gStateObj.pc.connectionState = 'closed';
    check('[22] Viewer getScreenState() surfaces "failed" on closed sharer PC', guestM.getScreenState().state === 'failed');

    hostM.closeAll(); guestM.closeAll();
    hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [23] D5 Recovery: Bounded Retry Cap Stops Runaway Failures & Duplicate Connected Events');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 20, maxRecoveryAttempts: 2 });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 20, maxRecoveryAttempts: 2 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');

    const startPcCount = createdMockPcs.length;
    const pcA = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    pcA.emitConnectionState('failed'); // attempt 1: ICE restart
    await flushMicrotasks();
    pcA.emitConnectionState('failed'); // attempt 2: PC replace -> pcB (attempts=2)
    await flushMicrotasks();
    const pcB = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    const pcCountAfterStage2 = createdMockPcs.length;

    // 3rd, 4th, 5th failures must stop completely (bounded at maxRecoveryAttempts=2)
    hostT.clearLogs();
    pcB.emitConnectionState('failed');
    pcB.emitIceConnectionState('failed');
    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await flushMicrotasks();
    const extraOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[23] Recovery stops after maxRecoveryAttempts=2 with zero infinite rebuilds or offers', (hostM as any).pcs.get(guestT.clientId).pc === pcB && createdMockPcs.length === pcCountAfterStage2 && extraOffers.length === 0);

    // Connecting again resets recoveryAttempts -> 0 cleanly
    pcB.emitConnectionState('connected');
    check('[23] Returning to connected resets recoveryAttempts to 0', (hostM as any).pcs.get(guestT.clientId).recoveryAttempts === 0);

    // Duplicate 'connected' status events on already-connected transport must be ignored
    hostT.clearLogs();
    hostT.setConnectionStatus('connected');
    hostT.setConnectionStatus('connected');
    check('[23] Consecutive duplicate "connected" status transitions emit zero redundant announce/offers', hostT.sentMessages.length === 0);

    hostM.closeAll(); guestM.closeAll();
    hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [24] D5 Teardown Hygiene & Healthy Peer Preservation');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const healthyT = new RecoveryTransport(hub);
    const brokenT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { disconnectGraceMs: 30, maxRecoveryAttempts: 2 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    healthyT.join({ userId: 'u-1', nickname: 'Healthy', avatar: '1', joinedAt: 200 });
    brokenT.join({ userId: 'u-2', nickname: 'Broken', avatar: '2', joinedAt: 300 });
    hostM.setPeers([healthyT.clientId, brokenT.clientId]);
    await hostM.start('screen');

    const healthyPcBefore = (hostM as any).pcs.get(healthyT.clientId).pc as MockRTCPeerConnection;
    const brokenPc = (hostM as any).pcs.get(brokenT.clientId).pc as MockRTCPeerConnection;

    // Broken peer fails and recovers while healthy peer stays connected
    hostT.clearLogs();
    brokenPc.emitConnectionState('failed');
    await flushMicrotasks();
    brokenPc.emitConnectionState('failed');
    await flushMicrotasks();
    const healthyOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.to === healthyT.clientId);
    check('[24] Healthy peer PC stays identical and untouched when broken peer recovers', (hostM as any).pcs.get(healthyT.clientId).pc === healthyPcBefore && healthyPcBefore.iceRestartCalls === 0 && healthyOffers.length === 0);

    // Healthy peer stays untouched across transport reconnect too
    hostT.clearLogs();
    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await flushMicrotasks();
    const healthyOffersReconnect = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.to === healthyT.clientId);
    check('[24] Healthy peer PC stays intact across transport reconnect', (hostM as any).pcs.get(healthyT.clientId).pc === healthyPcBefore && healthyOffersReconnect.length === 0);

    // dropPeer cancels an armed pending disconnect grace timer & clears all 6 handlers
    const tempT = new RecoveryTransport(hub);
    tempT.join({ userId: 'u-3', nickname: 'Temp', avatar: '3', joinedAt: 400 });
    hostM.setPeers([healthyT.clientId, brokenT.clientId, tempT.clientId]);
    const tempSt = (hostM as any).pcs.get(tempT.clientId);
    const tempPc = tempSt.pc as MockRTCPeerConnection;
    tempPc.emitConnectionState('disconnected');
    check('[24] Armed disconnect timer exists prior to dropPeer', tempSt.disconnectTimer !== null);
    hostT.clearLogs();
    hostM.setPeers([healthyT.clientId]); // drops brokenT and tempT while tempT's timer is armed
    await sleep(50);
    const droppedOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && (m.data?.to === brokenT.clientId || m.data?.to === tempT.clientId));
    check('[24] dropPeer clears pending grace timer and all 6 PC handlers', tempSt.disconnectTimer === null && tempPc.onconnectionstatechange === null && tempPc.oniceconnectionstatechange === null && tempPc.onicegatheringstatechange === null && droppedOffers.length === 0);
    tempT.leave();

    // Stale async createOffer guard: drop peer before async offer resolves -> zero leak
    let resolveDeferredOffer!: (v: any) => void;
    nextCreateOfferOverride = () => new Promise((res) => { resolveDeferredOffer = res; });
    healthyPcBefore.emitConnectionState('failed');
    hostM.setPeers([]); // drops healthy peer while async offer is in-flight!
    nextCreateOfferOverride = null;
    hostT.clearLogs();
    resolveDeferredOffer({ type: 'offer', sdp: 'stale-offer' });
    await flushMicrotasks();
    check('[24] Stale in-flight createOffer resolution after dropPeer emits zero rtc signals', hostT.sentMessages.length === 0);

    // closeAll prevents any subsequent transport or authority reactivity
    hostM.closeAll();
    hostT.clearLogs();
    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    hostM.handleAuthorityUpdate();
    await flushMicrotasks();
    check('[24] Post-closeAll transport/authority events create zero PCs and zero sends', (hostM as any).pcs.size === 0 && hostT.sentMessages.length === 0);

    hostT.leave(); healthyT.leave(); brokenT.leave();
  }

  console.log('\n▶ [25] D5 Convergence: Pre-Authority mm Announcement Remains Fail-Closed Until Verified');
  {
    const hub = new RecoveryHub();
    let verified = false;
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const guestM = new MediaManager(guestT, dummyIce, () => (verified ? hostT.clientId : null), { disconnectGraceMs: 25 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    guestM.setPeers([hostT.clientId]);

    hostT.send('mm', { streams: { 'pre-auth-screen': 'screen' } });
    await flushMicrotasks();
    check('[25] Before authority verifies, incoming screen mm stays fail-closed (null sharer, idle)', guestM.remoteSharer() === null && guestM.getScreenState().state === 'idle');

    verified = true;
    guestM.handleAuthorityUpdate();
    check('[25] Once authority verifies, buffered screen mm converges cleanly to connecting/remoteSharer', guestM.remoteSharer() === hostT.clientId && guestM.getScreenState().state === 'connecting');

    guestM.closeAll();
    hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [26] D5.1 (M1): Concurrent iceConnectionState + connectionState Failures Share One Recovery Lock');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const peerAT = new RecoveryTransport(hub);
    const peerBT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { maxRecoveryAttempts: 2 });
    const peerAM = new MediaManager(peerAT, dummyIce, () => hostT.clientId);
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    peerAT.join({ userId: 'u-a', nickname: 'PeerA', avatar: 'A', joinedAt: 200 });
    peerBT.join({ userId: 'u-b', nickname: 'PeerB', avatar: 'B', joinedAt: 300 });
    hostM.setPeers([peerAT.clientId, peerBT.clientId]);
    peerAM.setPeers([hostT.clientId]);
    await hostM.start('screen');

    const pcA = (hostM as any).pcs.get(peerAT.clientId).pc as MockRTCPeerConnection;
    const pcB = (hostM as any).pcs.get(peerBT.clientId).pc as MockRTCPeerConnection;
    const offerWaiters = new Map<MockRTCPeerConnection, (v: any) => void>();
    nextCreateOfferOverride = (pc, opts) => new Promise((res) => { offerWaiters.set(pc, () => res({ type: 'offer', sdp: opts?.iceRestart ? 'mock-offer-ice-restart' : 'mock-offer' })); });

    hostT.clearLogs();
    // Fire both ICE failure and connection failure back-to-back synchronously without yielding
    pcA.emitIceConnectionState('failed');
    pcA.emitConnectionState('failed');

    const lockAfterSyncCalls = (hostM as any).pcs.get(peerAT.clientId).recoveryPromise;
    check('[26] Concurrent failed callbacks converge on a single Stage 1 createOffer without premature Stage 2 replacement',
      Boolean(lockAfterSyncCalls) &&
      (hostM as any).pcs.get(peerAT.clientId).pc === pcA &&
      (hostM as any).pcs.get(peerAT.clientId).recoveryAttempts === 1 &&
      pcA.createOfferOptions.length === 1 &&
      pcA.closeCalls === 0
    );

    // Unrelated peerB can still recover concurrently while peerA holds its lock
    pcB.emitConnectionState('failed');
    check('[26] PeerA recovery lock does not block unrelated PeerB recovery',
      (hostM as any).pcs.get(peerBT.clientId).recoveryAttempts === 1 &&
      pcB.createOfferOptions.length === 1
    );

    nextCreateOfferOverride = null;
    offerWaiters.get(pcA)?.(null);
    offerWaiters.get(pcB)?.(null);
    await lockAfterSyncCalls;
    await flushMicrotasks();

    const offersA = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.to === peerAT.clientId && m.data?.description?.type === 'offer');
    check('[26] After lock settles, Stage 1 emits one offer, keeps pcA, and releases lock cleanly',
      offersA.length === 1 &&
      (hostM as any).pcs.get(peerAT.clientId).pc === pcA &&
      (hostM as any).pcs.get(peerAT.clientId).recoveryPromise === null
    );

    // Later independent failure after previous recovery finished escalates cleanly to Stage 2
    pcA.emitConnectionState('failed');
    await flushMicrotasks();
    const pcA2 = (hostM as any).pcs.get(peerAT.clientId).pc as MockRTCPeerConnection;
    check('[26] Subsequent independent failure after settlement runs Stage 2 PC replacement cleanly',
      pcA2 !== pcA &&
      pcA.closeCalls === 1 &&
      (hostM as any).pcs.get(peerAT.clientId).recoveryAttempts === 2 &&
      (hostM as any).pcs.get(peerAT.clientId).recoveryPromise === null
    );

    hostM.closeAll(); peerAM.closeAll();
    hostT.leave(); peerAT.leave(); peerBT.leave();
  }

  console.log('\n▶ [27] D5.1 (M2): Polite-Peer Offer Collision During renegotiateWithIceRestart Preserves PC');
  {
    const hub = new RecoveryHub();
    const politeT = new RecoveryTransport(hub);
    const impoliteT = new RecoveryTransport(hub);
    // Guarantee deterministic polite (smaller clientId) vs impolite peer order
    const lowId = politeT.clientId < impoliteT.clientId ? politeT : impoliteT;
    const highId = politeT.clientId < impoliteT.clientId ? impoliteT : politeT;
    const pM = new MediaManager(lowId, dummyIce, undefined, { maxRecoveryAttempts: 2 });
    const iM = new MediaManager(highId, dummyIce);
    lowId.join({ userId: 'u-p', nickname: 'Polite', avatar: 'P', joinedAt: 100 });
    highId.join({ userId: 'u-i', nickname: 'Impolite', avatar: 'I', joinedAt: 200 });
    pM.setPeers([highId.clientId]);
    iM.setPeers([lowId.clientId]);

    await pM.start('mic');
    const politeSt = (pM as any).pcs.get(highId.clientId);
    const politePc = politeSt.pc as MockRTCPeerConnection;
    check('[27] Setup peer is strictly polite', politeSt.polite === true);

    let resolvePoliteOffer!: (v: any) => void;
    nextCreateOfferOverride = () => new Promise((res) => { resolvePoliteOffer = res; });

    lowId.clearLogs(); highId.clearLogs();
    politePc.emitConnectionState('failed'); // starts Stage 1 renegotiateWithIceRestart, pauses at createOffer
    await Promise.resolve();
    check('[27] Stage 1 holds makingOffer while ICE restart createOffer is pending', politeSt.makingOffer === true);

    // Impolite remote sends colliding offer while polite createOffer is in-flight
    highId.send('rtc', { to: lowId.clientId, description: { type: 'offer', sdp: 'impolite-winning-offer' } });
    await flushMicrotasks();

    const answerSentByPolite = lowId.sentMessages.filter(
      (m) => m.event === 'rtc' && m.data?.to === highId.clientId && m.data?.description?.type === 'answer'
    );
    check('[27] Polite peer accepts winning incoming offer and emits answer',
      answerSentByPolite.length === 1 && politePc.remoteDescription?.sdp === 'impolite-winning-offer'
    );

    // Now stale ICE restart createOffer resolves
    nextCreateOfferOverride = null;
    resolvePoliteOffer({ type: 'offer', sdp: 'stale-ice-restart-offer' });
    await flushMicrotasks();

    const staleLocalDescApplied = politePc.setLocalDescriptionCalls.some((d) => d?.sdp === 'stale-ice-restart-offer');
    const conflictingOfferSent = lowId.sentMessages.filter(
      (m) => m.event === 'rtc' && m.data?.description?.type === 'offer'
    );
    check('[27] Polite collision aborts stale offer without overwriting localDescription, sending duplicate offer, or replacing PC',
      !staleLocalDescApplied &&
      conflictingOfferSent.length === 0 &&
      (pM as any).pcs.get(highId.clientId).pc === politePc &&
      politePc.closeCalls === 0 &&
      politeSt.makingOffer === false
    );

    pM.closeAll(); iM.closeAll();
    lowId.leave(); highId.leave();
  }

  console.log('\n▶ [28] D5.1: Rejected createOffer Escalates to Bounded Stage 2 Replacement');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { maxRecoveryAttempts: 2 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    const capBase = mockDisplayCaptureCalls;
    await hostM.start('screen');

    const pc1 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    nextCreateOfferOverride = async () => {
      nextCreateOfferOverride = null;
      throw new Error('Synthetic createOffer failure');
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await flushMicrotasks();
    const pc2 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    const replacementOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[28] Genuine createOffer rejection escalates to Stage 2 replacement cleanly without re-capture',
      pc2 !== pc1 &&
      pc1.closeCalls === 1 &&
      (hostM as any).pcs.get(guestT.clientId).recoveryAttempts === 2 &&
      pc2.senders.length === 2 &&
      replacementOffers.length === 1 &&
      mockDisplayCaptureCalls === capBase + 1
    );

    hostM.closeAll(); hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [29] D5.1: Transport Disconnect During Pending ICE-Restart Offer Aborts Stale Async Work');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { maxRecoveryAttempts: 2 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    await hostM.start('screen');

    const pc1 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    let resolvePendingOffer!: (v: any) => void;
    nextCreateOfferOverride = () => new Promise((res) => { resolvePendingOffer = res; });

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();
    const callsBeforeDisconnect = pc1.setLocalDescriptionCalls.length;

    // Disconnect transport mid-flight while createOffer is still pending, then resolve stale offer
    nextCreateOfferOverride = null;
    hostT.setConnectionStatus('reconnecting');
    resolvePendingOffer({ type: 'offer', sdp: 'stale-mid-disconnect-offer' });
    await flushMicrotasks();

    check('[29] Stale ICE-restart offer resolving after transport disconnect sends zero signals, skips setLocalDescription, and releases makingOffer',
      pc1.setLocalDescriptionCalls.length === callsBeforeDisconnect &&
      hostT.sentMessages.filter((m) => m.event === 'rtc').length === 0 &&
      hostT.droppedSends.length === 0 &&
      (hostM as any).pcs.get(guestT.clientId).makingOffer === false &&
      (hostM as any).pcs.get(guestT.clientId).recoveryPromise === null
    );

    hostM.closeAll(); hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [30] D5.1 (M3): First recover:"offer" Accepted When now()=0 and Subsequent Burst Throttled');
  {
    let fakeNow = 0;
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 750,
      now: () => fakeNow
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    await hostM.start('screen');

    hostT.clearLogs();
    // First request at now() = 0 (< 750ms) MUST be accepted!
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushMicrotasks();
    const firstOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[30] Initial recover:"offer" accepted at fakeNow=0', firstOffers.length === 1);

    // Second request within cooldown window (fakeNow=250) MUST be throttled
    hostT.clearLogs();
    fakeNow = 250;
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushMicrotasks();
    check('[30] Duplicate recover:"offer" within 750ms window throttled', hostT.sentMessages.filter((m) => m.event === 'rtc').length === 0);

    // After cooldown expires (fakeNow=800), next request accepted cleanly
    fakeNow = 800;
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushMicrotasks();
    check('[30] Subsequent recover:"offer" accepted once cooldown elapsed', hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1);

    // Backward clock anomaly (fakeNow < previous timestamp) must not permanently lock out recovery
    fakeNow = 100;
    hostT.clearLogs();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushMicrotasks();
    check('[30] Backward clock shift does not cause permanent cooldown lockout', hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1);

    hostM.closeAll(); hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [31] D5.1 (M4): Viewer With Active Local Mic Recovers Missing Remote Screen on Reconnect');
  {
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const viewerT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { recoverRequestCooldownMs: 50 });
    const viewerM = new MediaManager(viewerT, dummyIce, () => hostT.clientId, { recoverRequestCooldownMs: 50 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    viewerT.join({ userId: 'u-v', nickname: 'Viewer', avatar: 'V', joinedAt: 200 });
    hostM.setPeers([viewerT.clientId]);
    viewerM.setPeers([hostT.clientId]);

    // Viewer enables active local microphone first; healthy PC exists between Viewer & Host
    await viewerM.start('mic');
    await flushMicrotasks();
    const viewerPcBefore = (viewerM as any).pcs.get(hostT.clientId).pc as MockRTCPeerConnection;

    // While viewer is offline, host starts screen sharing -> viewer gets mm upon reconnect or authority,
    // OR misses screen offer while offline. Simulate missed screen offer: deliver host mm while viewer has healthy mic PC and no remote screen.
    viewerT.setConnectionStatus('reconnecting');
    await hostM.start('screen'); // host mm & tracks run while viewer is offline!
    await flushMicrotasks();
    check('[31] Viewer missing remote screen while offline', viewerM.remoteSharer() === null && !viewerM.remote.get(hostT.clientId)?.screen);

    // Deliver host current mm and reconnect viewer while host remains online
    hostT.send('mm', { streams: { [hostM.local.screen!.id]: 'screen' } });
    // Note above mm dropped by RecoveryHub only to offline viewer, so deliver mm when viewer returns online + simulate offer still lost:
    viewerT.clearLogs(); hostT.clearLogs();
    viewerT.setConnectionStatus('connected');
    // Host re-announces or viewer already holds host screen announcement before/around reconnect:
    viewerT.deliver('mm', { streams: { [hostM.local.screen!.id]: 'screen' } }, hostT.clientId);
    viewerT.setConnectionStatus('reconnecting');
    viewerT.setConnectionStatus('connected');
    await flushMicrotasks();

    const recoverReq = viewerT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.to === hostT.clientId && m.data?.recover === 'offer');
    const hostOffer = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.to === viewerT.clientId && m.data?.description?.type === 'offer');
    const viewerAnswer = viewerT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.to === hostT.clientId && m.data?.description?.type === 'answer');
    const hostPcState = (hostM as any).pcs.get(viewerT.clientId).pc as MockRTCPeerConnection;
    check('[31] Viewer with active local mic requests recover:"offer" when remote screen is missing on reconnect', recoverReq.length >= 1);
    check('[31] Healthy viewer PC is NOT unnecessarily recreated during mic+screen recovery', (viewerM as any).pcs.get(hostT.clientId).pc === viewerPcBefore);
    check('[31] Host responds with fresh offer and viewer completes full answer exchange back to stable state',
      hostOffer.length >= 1 &&
      viewerAnswer.length >= 1 &&
      hostPcState.remoteDescription?.type === 'answer' &&
      hostPcState.signalingState === 'stable'
    );

    hostM.closeAll(); viewerM.closeAll();
    hostT.leave(); viewerT.leave();
  }

  const flushPromises = async (ticks = 16) => {
    for (let i = 0; i < ticks; i++) await Promise.resolve();
  };

  console.log('\n▶ [32] D5.2/D5.3 (M1-R): recover:"offer" During Active Stage 1 Coalesces Without Racing or Stuck makingOffer');
  {
    // Part A: Stage 1 resolves successfully while recover:"offer" arrives mid-flight
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const st = (hostM as any).pcs.get(guestT.clientId);
    const pc1 = st.pc as MockRTCPeerConnection;
    let createOfferCalls = 0;
    let resolveStage1Offer!: (v: any) => void;
    nextCreateOfferOverride = () => {
      createOfferCalls++;
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveStage1Offer = res; });
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();
    check('[32A] Stage 1 holds recoveryPromise and makingOffer while createOffer is in-flight',
      createOfferCalls === 1 && st.makingOffer === true && st.recoveryPromise !== null
    );

    // Peer sends recover:"offer" while Stage 1 createOffer is still pending
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await Promise.resolve();
    check('[32A] Incoming recover:"offer" does not start overlapping createOffer while Stage 1 lock is held',
      createOfferCalls === 1 && st.makingOffer === true
    );

    resolveStage1Offer({ type: 'offer', sdp: 'stage1-coalesced-offer' });
    await flushPromises();

    const emittedOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[32A] Coalesced recover:"offer" after Stage 1 emission skips duplicate offer/PC replacement and releases makingOffer',
      emittedOffers.length === 1 &&
      emittedOffers[0]?.data?.description?.sdp === 'stage1-coalesced-offer' &&
      (hostM as any).pcs.get(guestT.clientId).pc === pc1 &&
      pc1.closeCalls === 0 &&
      st.makingOffer === false &&
      st.recoveryPromise === null &&
      (hostM as any).pendingRecoverSignals.size === 0
    );

    // Verify subsequent negotiation (onnegotiationneeded) succeeds cleanly
    hostT.clearLogs();
    await pc1.onnegotiationneeded?.();
    await flushPromises();
    const followUpOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[32A] Subsequent negotiation is unblocked and clears makingOffer',
      followUpOffers.length === 1 && st.makingOffer === false
    );

    hostM.closeAll(); guestM.closeAll(); hostT.leave(); guestT.leave();
  }
  {
    // Part B: Stage 1 createOffer rejects while recover:"offer" (resetPeer:false) arrives mid-flight
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const pc1 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    let rejectStage1Offer!: (err: any) => void;
    nextCreateOfferOverride = () => {
      nextCreateOfferOverride = null;
      return new Promise((_res, rej) => { rejectStage1Offer = rej; });
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await Promise.resolve();

    rejectStage1Offer(new Error('Synthetic Stage 1 failure'));
    await flushPromises();

    const st2 = (hostM as any).pcs.get(guestT.clientId);
    const pc2 = st2.pc as MockRTCPeerConnection;
    const offers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[32B] Rejected Stage 1 escalates to pc2 once, skips stale deferred replace, and clears makingOffer',
      pc2 !== pc1 &&
      pc1.closeCalls === 1 &&
      pc2.closeCalls === 0 &&
      offers.length === 1 &&
      st2.makingOffer === false &&
      st2.recoveryPromise === null &&
      (hostM as any).pendingRecoverSignals.size === 0
    );

    hostT.clearLogs();
    await pc2.onnegotiationneeded?.();
    await flushPromises();
    const followUp = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[32B] Subsequent negotiation on replacement pc2 succeeds with makingOffer === false',
      followUp.length === 1 && st2.makingOffer === false
    );

    hostM.closeAll(); guestM.closeAll(); hostT.leave(); guestT.leave();
  }
  {
    // Part C: Multiple queued recover:"offer" bursts with mixed resetPeer orders coalesce cleanly
    // Case C1: false -> true -> false (latest seq wins and OR-merged resetPeer:true triggers exactly one replacement)
    const hub1 = new RecoveryHub();
    const hostT1 = new RecoveryTransport(hub1);
    const guestT1 = new RecoveryTransport(hub1);
    const hostM1 = new MediaManager(hostT1, dummyIce, () => hostT1.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM1 = new MediaManager(guestT1, dummyIce, () => hostT1.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT1.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT1.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM1.setPeers([guestT1.clientId]);
    guestM1.setPeers([hostT1.clientId]);
    await hostM1.start('screen');
    await flushPromises();

    const pc1 = (hostM1 as any).pcs.get(guestT1.clientId).pc as MockRTCPeerConnection;
    let createOfferCalls1 = 0;
    let resolveStage1Offer1!: (v: any) => void;
    nextCreateOfferOverride = () => {
      createOfferCalls1++;
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveStage1Offer1 = res; });
    };

    hostT1.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();
    guestT1.send('rtc', { to: hostT1.clientId, recover: 'offer', resetPeer: false });
    guestT1.send('rtc', { to: hostT1.clientId, recover: 'offer', resetPeer: true });
    guestT1.send('rtc', { to: hostT1.clientId, recover: 'offer', resetPeer: false });
    await Promise.resolve();
    check('[32C] Multiple queued signals do not overlap in-flight createOffer', createOfferCalls1 === 1);

    resolveStage1Offer1({ type: 'offer', sdp: 'stage1-before-mixed-reset-1' });
    await flushPromises();

    const st1After = (hostM1 as any).pcs.get(guestT1.clientId);
    const pc2 = st1After.pc as MockRTCPeerConnection;
    const offers1 = hostT1.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[32C] false -> true -> false burst performs one serialized PC replacement and clears pendingRecoverSignals',
      pc2 !== pc1 &&
      pc1.closeCalls === 1 &&
      pc2.closeCalls === 0 &&
      offers1.length === 2 &&
      st1After.makingOffer === false &&
      st1After.recoveryPromise === null &&
      (hostM1 as any).pendingRecoverSignals.size === 0
    );
    hostM1.closeAll(); guestM1.closeAll(); hostT1.leave(); guestT1.leave();

    // Case C2: true -> false (initial resetPeer:true preserved across subsequent resetPeer:false)
    const hub2 = new RecoveryHub();
    const hostT2 = new RecoveryTransport(hub2);
    const guestT2 = new RecoveryTransport(hub2);
    const hostM2 = new MediaManager(hostT2, dummyIce, () => hostT2.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM2 = new MediaManager(guestT2, dummyIce, () => hostT2.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT2.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT2.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM2.setPeers([guestT2.clientId]);
    guestM2.setPeers([hostT2.clientId]);
    await hostM2.start('screen');
    await flushPromises();

    const pcA = (hostM2 as any).pcs.get(guestT2.clientId).pc as MockRTCPeerConnection;
    let resolveStage1Offer2!: (v: any) => void;
    nextCreateOfferOverride = () => {
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveStage1Offer2 = res; });
    };

    hostT2.clearLogs();
    pcA.emitConnectionState('failed');
    await Promise.resolve();
    guestT2.send('rtc', { to: hostT2.clientId, recover: 'offer', resetPeer: true });
    guestT2.send('rtc', { to: hostT2.clientId, recover: 'offer', resetPeer: false });
    await Promise.resolve();

    resolveStage1Offer2({ type: 'offer', sdp: 'stage1-before-mixed-reset-2' });
    await flushPromises();

    const st2After = (hostM2 as any).pcs.get(guestT2.clientId);
    const pcB = st2After.pc as MockRTCPeerConnection;
    const offers2 = hostT2.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[32C] true -> false burst preserves resetPeer:true and executes one replacement without double-reset',
      pcB !== pcA &&
      pcA.closeCalls === 1 &&
      pcB.closeCalls === 0 &&
      offers2.length === 2 &&
      st2After.makingOffer === false &&
      st2After.recoveryPromise === null &&
      (hostM2 as any).pendingRecoverSignals.size === 0
    );
    hostM2.closeAll(); guestM2.closeAll(); hostT2.leave(); guestT2.leave();
  }

  console.log('\n▶ [33] D5.2/D5.3 (M2-R & F2): Fast Transport Reconnect Flap Mid-createOffer, Both Settlement Orders, Rejection & Outcome Preservation');
  {
    // Part A: Old epoch resolves before new epoch completes
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const st = (hostM as any).pcs.get(guestT.clientId);
    const pc1 = st.pc as MockRTCPeerConnection;
    let resolveEpoch1Offer!: (v: any) => void;
    let resolveEpoch2Offer!: (v: any) => void;
    let offerSeq = 0;
    nextCreateOfferOverride = () => {
      offerSeq++;
      if (offerSeq === 1) {
        return new Promise((res) => { resolveEpoch1Offer = res; });
      }
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveEpoch2Offer = res; });
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();
    const lock1 = st.recoveryPromise;
    check('[33A] Epoch 1 Stage 1 recovery active and awaiting createOffer #1',
      offerSeq === 1 && lock1 !== null && st.recoveryAttempts === 1 && st.makingOffer === true
    );

    // Fast reconnecting -> connected flap while createOffer #1 is STILL pending
    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await Promise.resolve();
    const lock2 = st.recoveryPromise;
    const epoch2 = (hostM as any).transportEpoch;
    check('[33A] New epoch acquires fresh lock2 without escalating before new offer completes',
      offerSeq === 2 &&
      lock2 !== null &&
      lock2 !== lock1 &&
      st.recoveryEpoch === epoch2 &&
      st.recoveryAttempts === 1 &&
      st.pc === pc1 &&
      pc1.closeCalls === 0
    );

    // Resolve stale epoch-1 offer BEFORE epoch-2 finishes
    resolveEpoch1Offer({ type: 'offer', sdp: 'stale-epoch1-offer' });
    await flushPromises();

    const staleSdpApplied = pc1.setLocalDescriptionCalls.some((d) => d?.sdp === 'stale-epoch1-offer');
    const sentWhileEpoch2Pending = hostT.sentMessages.filter((m) => m.event === 'rtc');
    check('[33A] Stale epoch-1 offer aborts without Stage 2 replacement and does NOT clear active lock2',
      !staleSdpApplied &&
      sentWhileEpoch2Pending.length === 0 &&
      st.pc === pc1 &&
      pc1.closeCalls === 0 &&
      st.recoveryPromise === lock2 &&
      st.makingOffer === true
    );

    // Complete epoch-2 offer cleanly
    resolveEpoch2Offer({ type: 'offer', sdp: 'fresh-epoch2-offer' });
    await flushPromises();

    const freshOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[33A] New epoch completes ICE-restart recovery cleanly with single fresh offer and released locks',
      st.pc === pc1 &&
      pc1.closeCalls === 0 &&
      freshOffers.length === 1 &&
      freshOffers[0]?.data?.description?.sdp === 'fresh-epoch2-offer' &&
      st.recoveryPromise === null &&
      st.recoveryEpoch === null &&
      st.makingOffer === false &&
      st.recoveryAttempts === 1
    );

    hostM.closeAll(); hostT.leave(); guestT.leave();
  }
  {
    // Part B1 (F2): Reverse settlement order — settle NEW epoch 2 completely BEFORE resolving stale epoch 1;
    // proves stale resolution cannot overwrite lastOfferOutcome='sent' / lastOfferEpoch=epoch2
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const st = (hostM as any).pcs.get(guestT.clientId);
    const pc1 = st.pc as MockRTCPeerConnection;
    let resolveEpoch1Offer!: (v: any) => void;
    let resolveEpoch2Offer!: (v: any) => void;
    let seq = 0;
    nextCreateOfferOverride = () => {
      seq++;
      if (seq === 1) return new Promise((res) => { resolveEpoch1Offer = res; });
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveEpoch2Offer = res; });
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();

    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await Promise.resolve();
    const epoch2 = (hostM as any).transportEpoch;
    const lock2 = st.recoveryPromise as Promise<void>;

    // Resolve NEW epoch 2 FIRST and await its full completion before settling epoch 1
    resolveEpoch2Offer({ type: 'offer', sdp: 'epoch2-winning-offer' });
    await lock2;
    await flushPromises(4);

    check('[33B-1] Epoch 2 fully settled with lastOfferOutcome="sent" and lastOfferEpoch=epoch2 before stale epoch 1 settles',
      st.lastOfferOutcome === 'sent' &&
      st.lastOfferEpoch === epoch2 &&
      st.recoveryPromise === null &&
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.sdp === 'epoch2-winning-offer').length === 1
    );

    // NOW resolve stale epoch 1 afterward: must fail if recordOutcome lacked epoch guard!
    resolveEpoch1Offer({ type: 'offer', sdp: 'late-stale-epoch1-offer' });
    await flushPromises();

    check('[33B-1] Stale epoch-1 resolution after epoch-2 completion preserves lastOfferOutcome="sent" and epoch2',
      st.lastOfferOutcome === 'sent' &&
      st.lastOfferEpoch === epoch2 &&
      st.pc === pc1 &&
      pc1.closeCalls === 0 &&
      st.makingOffer === false &&
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1
    );

    hostM.closeAll(); guestM.closeAll(); hostT.leave(); guestT.leave();
  }
  {
    // Part B2 (F2): Stale epoch-1 REJECTION after epoch-2 full completion preserves 'sent'/epoch2
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const st = (hostM as any).pcs.get(guestT.clientId);
    const pc1 = st.pc as MockRTCPeerConnection;
    let rejectEpoch1Offer!: (err: any) => void;
    let resolveEpoch2Offer!: (v: any) => void;
    let seq = 0;
    nextCreateOfferOverride = () => {
      seq++;
      if (seq === 1) return new Promise((_res, rej) => { rejectEpoch1Offer = rej; });
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveEpoch2Offer = res; });
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();

    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await Promise.resolve();
    const epoch2 = (hostM as any).transportEpoch;
    const lock2 = st.recoveryPromise as Promise<void>;

    resolveEpoch2Offer({ type: 'offer', sdp: 'epoch2-winning-before-stale-reject' });
    await lock2;
    await flushPromises(4);

    check('[33B-2] Epoch 2 fully settled before stale epoch-1 rejection occurs',
      st.lastOfferOutcome === 'sent' &&
      st.lastOfferEpoch === epoch2 &&
      st.recoveryPromise === null
    );

    rejectEpoch1Offer(new Error('Late stale epoch-1 rejection after epoch-2 sent'));
    await flushPromises();

    check('[33B-2] Stale epoch-1 rejection after epoch-2 completion preserves lastOfferOutcome="sent" and epoch2',
      st.lastOfferOutcome === 'sent' &&
      st.lastOfferEpoch === epoch2 &&
      st.pc === pc1 &&
      pc1.closeCalls === 0 &&
      st.makingOffer === false &&
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1
    );

    hostM.closeAll(); guestM.closeAll(); hostT.leave(); guestT.leave();
  }
  {
    // Part B3 (F2): Deterministic interleaving where stale epoch-1 settles strictly AFTER epoch 2 records 'sent'
    // and BEFORE coalesced recover:"offer" evaluates duplicate-offer suppression (fails without F2 epoch guard!)
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const origSend = hostT.send.bind(hostT);
    let resolveEpoch1Offer!: (v: any) => void;
    let resolveEpoch2Offer!: (v: any) => void;
    let triggeredStaleAfterEpoch2Send = false;
    hostT.send = (event: string, data: any) => {
      origSend(event, data);
      if (
        !triggeredStaleAfterEpoch2Send &&
        event === 'rtc' &&
        data?.description?.sdp === 'epoch2-interleaved-offer'
      ) {
        // Fires inside recordOutcome's turn right before return recordOutcome('sent'),
        // scheduling resolveEpoch1Offer's continuation after recordOutcome('sent') and BEFORE lock2 releases handleRecoverOfferSignal!
        triggeredStaleAfterEpoch2Send = true;
        resolveEpoch1Offer({ type: 'offer', sdp: 'stale-epoch1-after-send' });
      }
    };

    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const st = (hostM as any).pcs.get(guestT.clientId);
    const pc1 = st.pc as MockRTCPeerConnection;
    let seq = 0;
    nextCreateOfferOverride = () => {
      seq++;
      if (seq === 1) return new Promise((res) => { resolveEpoch1Offer = res; });
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveEpoch2Offer = res; });
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();

    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await Promise.resolve();
    const epoch2 = (hostM as any).transportEpoch;

    // Queue recover:"offer" on epoch 2 lock
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await Promise.resolve();

    resolveEpoch2Offer({ type: 'offer', sdp: 'epoch2-interleaved-offer' });
    await flushPromises();

    const offers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[33B-3] Interleaved stale resolution after epoch-2 send preserves lastOfferOutcome="sent" and deduplicates recover:"offer"',
      triggeredStaleAfterEpoch2Send &&
      st.lastOfferOutcome === 'sent' &&
      st.lastOfferEpoch === epoch2 &&
      offers.length === 1 &&
      offers[0]?.data?.description?.sdp === 'epoch2-interleaved-offer' &&
      st.pc === pc1 &&
      pc1.closeCalls === 0 &&
      st.makingOffer === false &&
      st.recoveryPromise === null
    );

    hostM.closeAll(); guestM.closeAll(); hostT.leave(); guestT.leave();
  }
  {
    // Part C: Old epoch createOffer rejects AFTER reconnect -> treated as aborted (no Stage 2 replacement, lock2 preserved)
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const st = (hostM as any).pcs.get(guestT.clientId);
    const pc1 = st.pc as MockRTCPeerConnection;
    let rejectEpoch1Offer!: (err: any) => void;
    let resolveEpoch2Offer!: (v: any) => void;
    let seq = 0;
    nextCreateOfferOverride = () => {
      seq++;
      if (seq === 1) return new Promise((_res, rej) => { rejectEpoch1Offer = rej; });
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveEpoch2Offer = res; });
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed');
    await Promise.resolve();

    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await Promise.resolve();
    const lock2 = st.recoveryPromise;

    rejectEpoch1Offer(new Error('Stale epoch-1 rejection after reconnect'));
    await flushPromises();

    check('[33C] Stale epoch-1 rejection after reconnect aborts cleanly without Stage 2 replacement and preserves active lock2',
      st.pc === pc1 &&
      pc1.closeCalls === 0 &&
      st.recoveryPromise === lock2 &&
      st.makingOffer === true &&
      hostT.sentMessages.filter((m) => m.event === 'rtc').length === 0
    );

    resolveEpoch2Offer({ type: 'offer', sdp: 'fresh-epoch2-after-stale-reject' });
    await flushPromises();

    const offers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[33C] New epoch finishes cleanly after stale rejection',
      st.pc === pc1 &&
      pc1.closeCalls === 0 &&
      offers.length === 1 &&
      offers[0]?.data?.description?.sdp === 'fresh-epoch2-after-stale-reject' &&
      st.makingOffer === false &&
      st.recoveryPromise === null
    );

    hostM.closeAll(); hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [34] D5.3 (F1): Interrupted Stage 2 Replacement Initial Offer Recovers on Reconnect Without Unbounded Churn');
  {
    // Part A: Replacement pc2 starts with connectionState:'new', its initial createOffer is interrupted by reconnect flap
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const pc1 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    // Stage 1 completes cleanly (attempts 0 -> 1)
    pc1.emitConnectionState('failed');
    await flushPromises();
    check('[34A] Stage 1 leaves recoveryAttempts=1 on pc1 prior to Stage 2',
      (hostM as any).pcs.get(guestT.clientId).pc === pc1 &&
      (hostM as any).pcs.get(guestT.clientId).recoveryAttempts === 1
    );

    // Prepare Stage 2 replacement mock with initial connectionState:'new' and deferred initial + retry createOffer
    nextPcInitialConnectionStateQueue.push('new');
    let resolveInitialPc2Offer!: (v: any) => void;
    let resolveEpoch2Pc2Offer!: (v: any) => void;
    let pc2OfferSeq = 0;
    nextCreateOfferOverride = () => {
      pc2OfferSeq++;
      if (pc2OfferSeq === 1) return new Promise((res) => { resolveInitialPc2Offer = res; });
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolveEpoch2Pc2Offer = res; });
    };

    hostT.clearLogs();
    pc1.emitConnectionState('failed'); // Stage 2 creates pc2 with connectionState:'new' & attempts=2
    await Promise.resolve();
    const st2 = (hostM as any).pcs.get(guestT.clientId);
    const pc2 = st2.pc as MockRTCPeerConnection;
    check('[34A] Stage 2 creates replacement pc2 with initial connectionState === "new" and recoveryAttempts === 2',
      pc2 !== pc1 &&
      pc1.closeCalls === 1 &&
      pc2.connectionState === 'new' &&
      st2.recoveryAttempts === 2 &&
      pc2OfferSeq === 1 &&
      st2.makingOffer === true
    );

    // Transport disconnects and reconnects before pc2's initial createOffer resolves
    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await Promise.resolve();

    check('[34A] New connected epoch retries initial offer on existing pc2 instead of destroying pc2 or skipping retry',
      pc2OfferSeq === 2 &&
      (hostM as any).pcs.get(guestT.clientId).pc === pc2 &&
      pc2.closeCalls === 0
    );

    // Resolve stale initial createOffer first -> must not send stale offer or destroy pc2
    resolveInitialPc2Offer({ type: 'offer', sdp: 'stale-pc2-initial-offer' });
    await flushPromises();
    check('[34A] Stale interrupted pc2 initial offer emits zero signals and leaves pc2 intact',
      !pc2.setLocalDescriptionCalls.some((d) => d?.sdp === 'stale-pc2-initial-offer') &&
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 0 &&
      (hostM as any).pcs.get(guestT.clientId).pc === pc2 &&
      pc2.closeCalls === 0
    );

    // Resolve new-epoch initial offer retry -> pc2 sends valid offer and completes answer handshake
    resolveEpoch2Pc2Offer({ type: 'offer', sdp: 'fresh-pc2-epoch2-offer' });
    await flushPromises();
    const validPc2Offers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[34A] Valid new-epoch retry sends offer on pc2 cleanly without extra PC churn',
      validPc2Offers.length === 1 &&
      validPc2Offers[0]?.data?.description?.sdp === 'fresh-pc2-epoch2-offer' &&
      (hostM as any).pcs.get(guestT.clientId).pc === pc2 &&
      pc2.closeCalls === 0 &&
      st2.makingOffer === false &&
      st2.recoveryPromise === null &&
      st2.recoveryAttempts === 2
    );

    // Subsequent failure after initial offer completed must remain bounded at maxRecoveryAttempts=2
    const pcCountAfterRetry = createdMockPcs.length;
    hostT.clearLogs();
    pc2.emitConnectionState('failed');
    pc2.emitIceConnectionState('failed');
    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await flushPromises();
    const extraOffers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[34A] After Stage 2 initial offer succeeds, further failures stay bounded at maxRecoveryAttempts=2',
      (hostM as any).pcs.get(guestT.clientId).pc === pc2 &&
      createdMockPcs.length === pcCountAfterRetry &&
      pc2.closeCalls === 0 &&
      extraOffers.length === 0
    );

    nextCreateOfferOverride = null;
    nextPcInitialConnectionStateQueue = [];
    hostM.closeAll(); guestM.closeAll(); hostT.leave(); guestT.leave();
  }
  {
    // Part B: Repeated transport flaps interrupting pc2's initial offer remain bounded by maxRecoveryAttempts
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const pc1 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    pc1.emitConnectionState('failed');
    await flushPromises();

    nextPcInitialConnectionStateQueue.push('new');
    const pendingRejects: Array<(err: any) => void> = [];
    let offerCalls = 0;
    nextCreateOfferOverride = () => {
      offerCalls++;
      return new Promise((_res, rej) => { pendingRejects.push(rej); });
    };

    pc1.emitConnectionState('failed'); // pc2 initial offer (#1)
    await Promise.resolve();
    const pc2 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;

    // 3 consecutive flaps while each initial offer remains unresolved -> capped at initial + 2 retries = 3 calls
    for (let i = 0; i < 3; i++) {
      hostT.setConnectionStatus('reconnecting');
      hostT.setConnectionStatus('connected');
      await Promise.resolve();
    }
    check('[34B] Repeated flaps interrupting pc2 initial offer remain strictly bounded (initial + maxRecoveryAttempts retries)',
      offerCalls === 3 &&
      (hostM as any).pcs.get(guestT.clientId).pc === pc2 &&
      pc2.closeCalls === 0
    );

    // Reject all stalled stale offers cleanly -> no unhandled rejections, no PC replacement, makingOffer clears
    nextCreateOfferOverride = null;
    while (pendingRejects.length) {
      pendingRejects.shift()!(new Error('Aborted stale initial offer'));
    }
    await flushPromises();
    check('[34B] Settling aborted initial offers releases makingOffer without creating pc3',
      (hostM as any).pcs.get(guestT.clientId).pc === pc2 &&
      pc2.closeCalls === 0 &&
      (hostM as any).pcs.get(guestT.clientId).makingOffer === false &&
      (hostM as any).pcs.get(guestT.clientId).recoveryPromise === null
    );

    nextPcInitialConnectionStateQueue = [];
    hostM.closeAll(); hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [35] D5.3 (F3): Recovery-Request Cooldown Resets Across Transport Reconnect (Fake Clock)');
  {
    let fakeNow = 10_000;
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 750,
      now: () => fakeNow
    });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 750,
      now: () => fakeNow
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    // T=10000: First request in epoch 0 accepted
    hostT.clearLogs();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushPromises();
    check('[35] Initial recover:"offer" accepted in epoch 0',
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1
    );

    // T=10200 (within 750ms in same epoch): Duplicate throttled even after duplicate 'connected' status
    fakeNow = 10_200;
    hostT.clearLogs();
    hostT.setConnectionStatus('connected'); // duplicate status in same epoch must not clear cooldown
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushPromises();
    check('[35] Duplicate recover:"offer" within 750ms in same epoch remains throttled',
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 0
    );

    // T=10400 (still < 750ms since T=10000): Transport disconnects and reconnects -> new epoch!
    fakeNow = 10_400;
    hostT.setConnectionStatus('reconnecting');
    hostT.setConnectionStatus('connected');
    await flushPromises();
    hostT.clearLogs();

    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushPromises();
    check('[35] Legitimate recover:"offer" in new epoch before 750ms wall-clock window is accepted',
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1
    );

    // T=10550 (150ms into new epoch): Duplicate within same new epoch is again throttled!
    fakeNow = 10_550;
    hostT.clearLogs();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushPromises();
    check('[35] Repeated recover:"offer" within same new epoch cooldown remains throttled',
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 0
    );

    // T=11200 (800ms >= 750ms): Accepted once cooldown expires in new epoch
    fakeNow = 11_200;
    hostT.clearLogs();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushPromises();
    check('[35] recover:"offer" accepted once cooldown expires in new epoch',
      hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1
    );

    hostM.closeAll(); guestM.closeAll(); hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [36] D5.3 (F4): Failed recover:"offer" Escalates Cleanly Without Infinite Recursion; Collision & Abort Stay Preserved');
  {
    // Part A: Genuine createOffer rejection during recover:"offer" on healthy-looking PC escalates ONCE via bounded fallback
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    const guestM = new MediaManager(guestT, dummyIce, () => hostT.clientId, {
      recoverRequestCooldownMs: 0,
      maxRecoveryAttempts: 2
    });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    guestM.setPeers([hostT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const pc1 = (hostM as any).pcs.get(guestT.clientId).pc as MockRTCPeerConnection;
    check('[36A] Original PC starts healthy and stable', pc1.connectionState === 'connected' && pc1.signalingState === 'stable');

    nextCreateOfferOverride = async () => {
      nextCreateOfferOverride = null;
      throw new Error('Synthetic createOffer failure on recover:offer');
    };

    hostT.clearLogs();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushPromises();

    const st2 = (hostM as any).pcs.get(guestT.clientId);
    const pc2 = st2.pc as MockRTCPeerConnection;
    const offers = hostT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer');
    check('[36A] Genuine createOffer rejection on recover:"offer" performs one bounded fallback replacement and emits offer',
      pc2 !== pc1 &&
      pc1.closeCalls === 1 &&
      pc2.closeCalls === 0 &&
      offers.length === 1 &&
      pc2.signalingState === 'stable' &&
      st2.makingOffer === false &&
      st2.recoveryPromise === null &&
      st2.recoveryAttempts === 2
    );

    // Now pc2 is at recoveryAttempts === 2: another createOffer rejection must stay bounded and NOT replace pc2 endlessly
    nextCreateOfferOverride = async () => {
      nextCreateOfferOverride = null;
      throw new Error('Exhausted PC createOffer failure');
    };
    hostT.clearLogs();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await flushPromises();
    check('[36A] Fallback remains bounded once replacement PC hits maxRecoveryAttempts=2',
      (hostM as any).pcs.get(guestT.clientId).pc === pc2 &&
      pc2.closeCalls === 0 &&
      st2.makingOffer === false &&
      st2.recoveryPromise === null
    );

    nextCreateOfferOverride = null;
    hostM.closeAll(); guestM.closeAll(); hostT.leave(); guestT.leave();
  }
  {
    // Part B: Collision outcome during recover:"offer" preserves healthy PC (no replacement)
    const hub = new RecoveryHub();
    const tA = new RecoveryTransport(hub);
    const tB = new RecoveryTransport(hub);
    const lowT = tA.clientId < tB.clientId ? tA : tB;
    const highT = tA.clientId < tB.clientId ? tB : tA;
    const pM = new MediaManager(lowT, dummyIce, () => lowT.clientId, { recoverRequestCooldownMs: 0 });
    const gM = new MediaManager(highT, dummyIce, () => lowT.clientId, { recoverRequestCooldownMs: 0 });
    lowT.join({ userId: 'u-p', nickname: 'Polite', avatar: 'P', joinedAt: 100 });
    highT.join({ userId: 'u-i', nickname: 'Impolite', avatar: 'I', joinedAt: 200 });
    pM.setPeers([highT.clientId]);
    gM.setPeers([lowT.clientId]);
    await pM.start('screen');
    await flushPromises();

    const pSt = (pM as any).pcs.get(highT.clientId);
    const pPc = pSt.pc as MockRTCPeerConnection;
    let resolvePoliteOffer!: (v: any) => void;
    nextCreateOfferOverride = () => {
      nextCreateOfferOverride = null;
      return new Promise((res) => { resolvePoliteOffer = res; });
    };

    lowT.clearLogs();
    highT.send('rtc', { to: lowT.clientId, recover: 'offer', resetPeer: false });
    await Promise.resolve();
    highT.send('rtc', { to: lowT.clientId, description: { type: 'offer', sdp: 'impolite-winning-offer' } });
    await flushPromises();

    resolvePoliteOffer({ type: 'offer', sdp: 'stale-recover-offer-after-collision' });
    await flushPromises();

    check('[36B] Collision outcome on recover:"offer" preserves existing PC without destructive replacement',
      (pM as any).pcs.get(highT.clientId).pc === pPc &&
      pPc.closeCalls === 0 &&
      pSt.makingOffer === false &&
      pSt.recoveryPromise === null
    );

    nextCreateOfferOverride = null;
    pM.closeAll(); gM.closeAll(); lowT.leave(); highT.leave();
  }
  {
    // Part C: Stale epoch abort during recover:"offer" rejects -> treated as aborted (preserves existing PC)
    const hub = new RecoveryHub();
    const hostT = new RecoveryTransport(hub);
    const guestT = new RecoveryTransport(hub);
    const hostM = new MediaManager(hostT, dummyIce, () => hostT.clientId, { recoverRequestCooldownMs: 0 });
    hostT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
    guestT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
    hostM.setPeers([guestT.clientId]);
    await hostM.start('screen');
    await flushPromises();

    const st = (hostM as any).pcs.get(guestT.clientId);
    const pc1 = st.pc as MockRTCPeerConnection;
    let rejectStaleOffer!: (err: any) => void;
    nextCreateOfferOverride = () => {
      nextCreateOfferOverride = null;
      return new Promise((_res, rej) => { rejectStaleOffer = rej; });
    };

    hostT.clearLogs();
    guestT.send('rtc', { to: hostT.clientId, recover: 'offer', resetPeer: false });
    await Promise.resolve();

    hostT.setConnectionStatus('reconnecting');
    rejectStaleOffer(new Error('Rejection after epoch change'));
    await flushPromises();

    check('[36C] Stale-epoch createOffer rejection on recover:"offer" aborts cleanly without replacing PC',
      (hostM as any).pcs.get(guestT.clientId).pc === pc1 &&
      pc1.closeCalls === 0 &&
      st.makingOffer === false &&
      st.recoveryPromise === null &&
      hostT.sentMessages.filter((m) => m.event === 'rtc').length === 0
    );

    nextCreateOfferOverride = null;
    hostM.closeAll(); hostT.leave(); guestT.leave();
  }

  console.log('\n▶ [37] D5.3.1 (F1 Collision): Initial-Offer Collision Recovers on Subsequent Disconnect Within Bounded Budget');
  {
    const withFakeTimers = async (
      fn: (ctl: { advanceBy: (ms: number) => Promise<void>; now: () => number }) => Promise<void>
    ) => {
      const origSetTimeout = globalThis.setTimeout;
      const origClearTimeout = globalThis.clearTimeout;
      let fakeNow = 50_000;
      let nextId = 1;
      const timers = new Map<number, { fn: () => void; fireAt: number }>();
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
          await flushPromises();
        }
        fakeNow = target;
      };
      (globalThis as any).setTimeout = (cb: () => void, delay = 0) => {
        const id = nextId++;
        timers.set(id, { fn: cb, fireAt: fakeNow + Math.max(0, Number(delay) || 0) });
        return id;
      };
      (globalThis as any).clearTimeout = (id: unknown) => {
        timers.delete(Number(id));
      };
      try {
        await fn({ advanceBy, now: () => fakeNow });
      } finally {
        globalThis.setTimeout = origSetTimeout;
        globalThis.clearTimeout = origClearTimeout;
      }
    };

    // Part A: Polite Stage 2 replacement initial offer collides with remote offer,
    // remote answer completes cleanly, then genuine disconnect recovers once and stays bounded
    await withFakeTimers(async ({ advanceBy, now }) => {
      const hub = new RecoveryHub();
      const tA = new RecoveryTransport(hub);
      const tB = new RecoveryTransport(hub);
      const lowT = tA.clientId < tB.clientId ? tA : tB;
      const highT = tA.clientId < tB.clientId ? tB : tA;
      const hostM = new MediaManager(lowT, dummyIce, () => lowT.clientId, {
        disconnectGraceMs: 4000,
        recoverRequestCooldownMs: 0,
        maxRecoveryAttempts: 2,
        now
      });
      const guestM = new MediaManager(highT, dummyIce, () => lowT.clientId, {
        disconnectGraceMs: 4000,
        recoverRequestCooldownMs: 0,
        maxRecoveryAttempts: 2,
        now
      });
      lowT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
      highT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
      hostM.setPeers([highT.clientId]);
      guestM.setPeers([lowT.clientId]);
      await hostM.start('screen');
      await flushPromises();

      const pc1 = (hostM as any).pcs.get(highT.clientId).pc as MockRTCPeerConnection;
      pc1.emitConnectionState('failed'); // Stage 1 completes cleanly (attempts = 1)
      await flushPromises();

      nextPcInitialConnectionStateQueue.push('new');
      let resolveInitialPc2Offer!: (v: any) => void;
      nextCreateOfferOverride = () => {
        nextCreateOfferOverride = null;
        return new Promise((res) => { resolveInitialPc2Offer = res; });
      };

      lowT.clearLogs();
      pc1.emitConnectionState('failed'); // Stage 2 creates pc2 ('new', attempts=2) with pending initial offer
      await Promise.resolve();
      const st2 = (hostM as any).pcs.get(highT.clientId);
      const pc2 = st2.pc as MockRTCPeerConnection;
      check('[37A] Stage 2 creates polite replacement pc2 in initial "new" state',
        pc2 !== pc1 && pc1.closeCalls === 1 && pc2.connectionState === 'new' && st2.polite === true
      );

      // Incoming remote offer triggers collision during pc2's initial createOffer
      highT.send('rtc', { to: lowT.clientId, description: { type: 'offer', sdp: 'guest-colliding-offer' } });
      await flushPromises();
      const answersToGuest = lowT.sentMessages.filter(
        (m) => m.event === 'rtc' && m.data?.to === highT.clientId && m.data?.description?.type === 'answer'
      );
      check('[37A] Polite pc2 answers colliding incoming offer without replacing pc2',
        answersToGuest.length === 1 &&
        pc2.remoteDescription?.sdp === 'guest-colliding-offer' &&
        pc2.signalingState === 'stable' &&
        pc2.closeCalls === 0
      );

      // Initial offer resolves into collision -> no competing offer sent
      resolveInitialPc2Offer({ type: 'offer', sdp: 'aborted-by-collision-pc2-offer' });
      await flushPromises();
      check('[37A] Collided initial offer emits no offer and keeps pc2 intact',
        lowT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 0 &&
        (hostM as any).pcs.get(highT.clientId).pc === pc2 &&
        pc2.closeCalls === 0
      );

      // Guest offer failed to connect ICE cleanly and transitions to 'disconnected' (not yet 'failed')
      lowT.clearLogs();
      pc2.emitConnectionState('disconnected');
      await advanceBy(3999);
      check('[37A] Disconnect grace timer waits full 4000ms before retrying collided initial offer',
        lowT.sentMessages.filter((m) => m.event === 'rtc').length === 0
      );

      await advanceBy(1);
      const retryOffers = lowT.sentMessages.filter(
        (m) => m.event === 'rtc' && m.data?.to === highT.clientId && m.data?.description?.type === 'offer'
      );
      check('[37A] After grace deadline, pc2 performs one bounded recovery offer without creating pc3',
        retryOffers.length === 1 &&
        retryOffers[0]?.data?.description?.sdp === 'mock-offer-ice-restart' &&
        pc2.signalingState === 'stable' &&
        (hostM as any).pcs.get(highT.clientId).pc === pc2 &&
        pc2.closeCalls === 0
      );

      // Additional disconnect/fail without ever connecting must remain bounded at maxRecoveryAttempts=2
      const countAfterRetry = createdMockPcs.length;
      lowT.clearLogs();
      pc2.emitConnectionState('disconnected');
      await advanceBy(4000);
      pc2.emitConnectionState('failed');
      await flushPromises();
      check('[37A] Repeated disconnect/failure after collided retry remains strictly bounded',
        (hostM as any).pcs.get(highT.clientId).pc === pc2 &&
        createdMockPcs.length === countAfterRetry &&
        pc2.closeCalls === 0 &&
        lowT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 0
      );

      // When pc2 later connects cleanly, budget resets so subsequent failure recovers normally
      pc2.emitConnectionState('connected');
      pc2.emitConnectionState('failed');
      await flushPromises();
      check('[37A] Healthy connected transition resets budget for normal future recovery',
        lowT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1
      );

      nextCreateOfferOverride = null;
      nextPcInitialConnectionStateQueue = [];
      hostM.closeAll(); guestM.closeAll(); lowT.leave(); highT.leave();
    });

    // Part B: Colliding remote offer connects pc2 cleanly -> clears initial-offer requirement without redundant offers
    await withFakeTimers(async ({ advanceBy, now }) => {
      const hub = new RecoveryHub();
      const tA = new RecoveryTransport(hub);
      const tB = new RecoveryTransport(hub);
      const lowT = tA.clientId < tB.clientId ? tA : tB;
      const highT = tA.clientId < tB.clientId ? tB : tA;
      const hostM = new MediaManager(lowT, dummyIce, () => lowT.clientId, {
        disconnectGraceMs: 4000,
        recoverRequestCooldownMs: 0,
        maxRecoveryAttempts: 2,
        now
      });
      const guestM = new MediaManager(highT, dummyIce, () => lowT.clientId, {
        disconnectGraceMs: 4000,
        recoverRequestCooldownMs: 0,
        maxRecoveryAttempts: 2,
        now
      });
      lowT.join({ userId: 'u-h', nickname: 'Host', avatar: 'H', joinedAt: 100 });
      highT.join({ userId: 'u-g', nickname: 'Guest', avatar: 'G', joinedAt: 200 });
      hostM.setPeers([highT.clientId]);
      guestM.setPeers([lowT.clientId]);
      await hostM.start('screen');
      await flushPromises();

      const pc1 = (hostM as any).pcs.get(highT.clientId).pc as MockRTCPeerConnection;
      pc1.emitConnectionState('failed');
      await flushPromises();

      nextPcInitialConnectionStateQueue.push('new');
      let resolveInitialPc2Offer!: (v: any) => void;
      nextCreateOfferOverride = () => {
        nextCreateOfferOverride = null;
        return new Promise((res) => { resolveInitialPc2Offer = res; });
      };

      lowT.clearLogs();
      pc1.emitConnectionState('failed');
      await Promise.resolve();
      const pc2 = (hostM as any).pcs.get(highT.clientId).pc as MockRTCPeerConnection;

      highT.send('rtc', { to: lowT.clientId, description: { type: 'offer', sdp: 'guest-working-offer' } });
      await flushPromises();
      resolveInitialPc2Offer({ type: 'offer', sdp: 'aborted-pc2-offer' });
      await flushPromises();

      // Incoming remote offer succeeded in establishing connected ICE
      pc2.emitConnectionState('connected');
      await advanceBy(10_000);
      check('[37B] Connected pc2 after collision emits zero redundant recovery offers',
        (hostM as any).pcs.get(highT.clientId).pc === pc2 &&
        pc2.closeCalls === 0 &&
        lowT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 0
      );

      // Genuine later disconnect runs Stage 1 recovery cleanly on pc2
      pc2.emitConnectionState('disconnected');
      await advanceBy(4000);
      check('[37B] Subsequent genuine disconnect after connected establishment triggers bounded Stage 1 offer',
        lowT.sentMessages.filter((m) => m.event === 'rtc' && m.data?.description?.type === 'offer').length === 1 &&
        (hostM as any).pcs.get(highT.clientId).pc === pc2
      );

      nextCreateOfferOverride = null;
      nextPcInitialConnectionStateQueue = [];
      hostM.closeAll(); guestM.closeAll(); lowT.leave(); highT.leave();
    });
  }

  console.log('\n════════════════════════════════════════════════════════════════');
  console.log(`  SCREEN SHARING TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('════════════════════════════════════════════════════════════════\n');

  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error('Fatal test error:', e);
  process.exit(1);
});
