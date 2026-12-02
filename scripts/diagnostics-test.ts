/**
 * Anime Together — WebRTC Diagnostics & Statistics Telemetry Test Suite
 * Validates the sampling model, metric deltas, candidate-pair / codec resolution,
 * multi-stream isolation (screen vs cam, audio vs video), resource safety, and UI polling.
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LocalTransport } from '../src/realtime/localTransport';
import { MediaManager, type PeerDiagnostic } from '../src/media/mediaManager';
import { DiagnosticsOverlay, startMainThreadFramePacingMonitor } from '../src/components/DiagnosticsOverlay';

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
}

class MockSender {
  params: any = { encodings: [{}] };
  constructor(public track: any) {}
  getParameters() { return JSON.parse(JSON.stringify(this.params)); }
  async setParameters(p: any) { this.params = p; }
}

class MockRTCPeerConnection {
  connectionState: RTCPeerConnectionState = 'connected';
  iceConnectionState: RTCIceConnectionState = 'connected';
  iceGatheringState: RTCIceGatheringState = 'complete';
  signalingState: RTCSignalingState = 'stable';
  onicecandidate: ((e: any) => void) | null = null;
  onnegotiationneeded: (() => void) | null = null;
  ontrack: ((e: any) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  localDescription: any = null;
  remoteDescription: any = null;
  senders: Array<MockSender> = [];

  statsReports: Map<string, any> = new Map();
  statsDelay = 0;
  statsCallCount = 0;
  statsShouldFail = false;

  addTrack(track: any, stream: any) {
    const sender = new MockSender(track);
    this.senders.push(sender);
    return sender;
  }
  removeTrack(sender: any) {
    this.senders = this.senders.filter((s) => s !== sender);
  }
  async getStats() {
    this.statsCallCount++;
    if (this.statsDelay > 0) await sleep(this.statsDelay);
    if (this.statsShouldFail) {
      throw new Error('Simulated getStats failure');
    }
    return this.statsReports;
  }
  async createOffer() { return { type: 'offer', sdp: 'mock-offer' }; }
  async createAnswer() { return { type: 'answer', sdp: 'mock-answer' }; }
  async setLocalDescription(desc?: any) { this.localDescription = desc || { type: 'offer', sdp: 'mock-local' }; }
  async setRemoteDescription(desc: any) { this.remoteDescription = desc; }
  async addIceCandidate(cand: any) {}
  restartIce() {}
  close() { this.connectionState = 'closed'; }
}

const mockMediaDevices = {
  async getDisplayMedia(constraints?: any) {
    const vTrack = new MockTrack('video');
    const aTrack = new MockTrack('audio');
    return new MockMediaStream([vTrack, aTrack]) as any;
  },
  async getUserMedia(constraints?: any) {
    const tracks: MockTrack[] = [];
    if (constraints.audio) tracks.push(new MockTrack('audio'));
    if (constraints.video) tracks.push(new MockTrack('video'));
    return new MockMediaStream(tracks) as any;
  }
};

// Global environment shims
(globalThis as any).window = { isSecureContext: true };
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaDevices: mockMediaDevices },
  configurable: true
});
(globalThis as any).RTCPeerConnection = MockRTCPeerConnection;
(globalThis as any).MediaStream = MockMediaStream;

async function run() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log('  ANIME TOGETHER — WEBRTC DIAGNOSTICS & TELEMETRY TEST SUITE');
  console.log('════════════════════════════════════════════════════════════════\n');

  const dummyIce = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  const roomId = 'room-diag-verification';
  const tHost = new LocalTransport(roomId);
  const tGuest = new LocalTransport(roomId);
  const mHost = new MediaManager(tHost, dummyIce, () => tHost.clientId);
  const mGuest = new MediaManager(tGuest, dummyIce, () => tHost.clientId);

  tHost.join({ userId: 'u-host', nickname: 'Host', avatar: '🌸|#fff', joinedAt: 100 });
  tGuest.join({ userId: 'u-guest', nickname: 'Guest', avatar: '🦊|#fff', joinedAt: 200 });
  mHost.setPeers([tGuest.clientId]);
  mGuest.setPeers([tHost.clientId]);
  await mHost.start('screen');
  await sleep(30);

  const getPc = (m: MediaManager, peerId: string): MockRTCPeerConnection => (m as any).pcs.get(peerId).pc;
  const pcHost = getPc(mHost, tGuest.clientId);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 1: Independent Inbound and Outbound Video Samples for the Same Peer
  // ───────────────────────────────────────────────────────────────────────────
  console.log('▶ [1] Independent Inbound and Outbound Video Samples for the Same Peer');
  pcHost.statsReports = new Map([
    ['out-v', {
      id: 'out-v',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 1001,
      bytesSent: 1_000_000,
      timestamp: 1000
    }],
    ['in-v', {
      id: 'in-v',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 2001,
      bytesReceived: 500_000,
      timestamp: 1000
    }]
  ]);

  // First sample sets baseline
  await mHost.getDiagnostics();
  const samplesMap = (mHost as any).rtpSamples as Map<string, any>;
  const outKey = `${tGuest.clientId}:outbound:video:1001`;
  const inKey = `${tGuest.clientId}:inbound:video:2001`;

  check('Sampling: Outbound video sample recorded under separate key', samplesMap.has(outKey));
  check('Sampling: Inbound video sample recorded under separate key', samplesMap.has(inKey));
  check('Sampling: Keys do not collide for same peer', outKey !== inKey);

  // Second sample: advance both by 1000ms
  // Outbound: +500,000 bytes over 1000ms => 4000 kbps
  // Inbound: +250,000 bytes over 1000ms => 2000 kbps
  pcHost.statsReports = new Map([
    ['out-v', {
      id: 'out-v',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 1001,
      bytesSent: 1_500_000,
      timestamp: 2000
    }],
    ['in-v', {
      id: 'in-v',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 2001,
      bytesReceived: 750_000,
      timestamp: 2000
    }]
  ]);

  const diag1 = await mHost.getDiagnostics();
  const ov1 = diag1[0].outboundVideoStreams[0];
  const iv1 = diag1[0].inboundVideoStreams[0];

  check('Sampling: Outbound video calculates correct sampled bitrate (4000 kbps)', ov1?.bitrateKbps === 4000, `got ${ov1?.bitrateKbps}`);
  check('Sampling: Inbound video calculates correct sampled bitrate (2000 kbps)', iv1?.bitrateKbps === 2000, `got ${iv1?.bitrateKbps}`);
  check('Sampling: Outbound calculation does not overwrite or corrupt inbound bitrate', ov1?.bitrateKbps !== iv1?.bitrateKbps);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 2: Independent Inbound and Outbound Audio Samples
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [2] Independent Inbound and Outbound Audio Samples');
  pcHost.statsReports.set('out-a', {
    id: 'out-a',
    type: 'outbound-rtp',
    kind: 'audio',
    ssrc: 3001,
    bytesSent: 20_000,
    timestamp: 2000
  });
  pcHost.statsReports.set('in-a', {
    id: 'in-a',
    type: 'inbound-rtp',
    kind: 'audio',
    ssrc: 4001,
    bytesReceived: 10_000,
    timestamp: 2000
  });

  await mHost.getDiagnostics();
  const outAudKey = `${tGuest.clientId}:outbound:audio:3001`;
  const inAudKey = `${tGuest.clientId}:inbound:audio:4001`;

  check('Sampling: Outbound audio sample stored under distinct audio key', samplesMap.has(outAudKey));
  check('Sampling: Inbound audio sample stored under distinct audio key', samplesMap.has(inAudKey));

  // Advance audio by 1000ms: out +16,000 bytes => 128 kbps, in +8,000 bytes => 64 kbps
  pcHost.statsReports.set('out-a', {
    id: 'out-a',
    type: 'outbound-rtp',
    kind: 'audio',
    ssrc: 3001,
    bytesSent: 36_000,
    timestamp: 3000
  });
  pcHost.statsReports.set('in-a', {
    id: 'in-a',
    type: 'inbound-rtp',
    kind: 'audio',
    ssrc: 4001,
    bytesReceived: 18_000,
    timestamp: 3000
  });

  const diag2 = await mHost.getDiagnostics();
  const oa2 = diag2[0].outboundAudioStreams[0];
  const ia2 = diag2[0].inboundAudioStreams[0];

  check('Sampling: Outbound audio calculates correct bitrate (128 kbps)', oa2?.bitrateKbps === 128, `got ${oa2?.bitrateKbps}`);
  check('Sampling: Inbound audio calculates correct bitrate (64 kbps)', ia2?.bitrateKbps === 64, `got ${ia2?.bitrateKbps}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 3: Screen and Webcam Video Samples Do Not Overwrite One Another
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [3] Screen and Webcam Video Samples Do Not Overwrite One Another');
  // Two outbound video reports (e.g. Screen ssrc: 5001, Cam ssrc: 5002)
  pcHost.statsReports = new Map([
    ['out-screen', {
      id: 'out-screen',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 5001,
      bytesSent: 2_000_000,
      timestamp: 3000
    }],
    ['out-cam', {
      id: 'out-cam',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 5002,
      bytesSent: 300_000,
      timestamp: 3000
    }]
  ]);

  await mHost.getDiagnostics();
  const screenKey = `${tGuest.clientId}:outbound:video:5001`;
  const camKey = `${tGuest.clientId}:outbound:video:5002`;

  check('Multi-Video: Screen and Cam have distinct sample map entries', samplesMap.has(screenKey) && samplesMap.has(camKey) && screenKey !== camKey);

  // Advance: Screen +375,000 bytes => 3000 kbps; Cam +62,500 bytes => 500 kbps
  pcHost.statsReports = new Map([
    ['out-screen', {
      id: 'out-screen',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 5001,
      bytesSent: 2_375_000,
      timestamp: 4000
    }],
    ['out-cam', {
      id: 'out-cam',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 5002,
      bytesSent: 362_500,
      timestamp: 4000
    }]
  ]);

  const diag3 = await mHost.getDiagnostics();
  check('Multi-Video: Both video streams returned in outboundVideoStreams', diag3[0].outboundVideoStreams.length === 2);
  const streamScreen = diag3[0].outboundVideoStreams.find((s) => s.ssrc === 5001);
  const streamCam = diag3[0].outboundVideoStreams.find((s) => s.ssrc === 5002);
  check('Multi-Video: Screen video bitrate calculated correctly (3000 kbps)', streamScreen?.bitrateKbps === 3000, `got ${streamScreen?.bitrateKbps}`);
  check('Multi-Video: Cam video bitrate calculated correctly (500 kbps)', streamCam?.bitrateKbps === 500, `got ${streamCam?.bitrateKbps}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 4 & 5: Bitrate Formula & Counter Reset Handling
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [4 & 5] Bitrate Formula & Counter Reset Handling');
  // Counter reset: renegotiation drops bytesSent from 2,375,000 to 50,000
  pcHost.statsReports = new Map([
    ['out-screen', {
      id: 'out-screen',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 5001,
      bytesSent: 50_000,
      timestamp: 5000
    }]
  ]);

  const diagReset = await mHost.getDiagnostics();
  const resetVid = diagReset[0].outboundVideoStreams.find((s) => s.ssrc === 5001);
  check('Reset: Decreasing byte counter does NOT produce negative bitrate', resetVid?.bitrateKbps === undefined || resetVid?.bitrateKbps >= 0);
  check('Reset: Returns undefined (N/A) upon counter reset', resetVid?.bitrateKbps === undefined);

  // Next sample resumes cleanly from new baseline (50,000 -> 175,000 over 1s => 1000 kbps)
  pcHost.statsReports = new Map([
    ['out-screen', {
      id: 'out-screen',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 5001,
      bytesSent: 175_000,
      timestamp: 6000
    }]
  ]);
  const diagResumed = await mHost.getDiagnostics();
  const resumedVid = diagResumed[0].outboundVideoStreams.find((s) => s.ssrc === 5001);
  check('Reset: Recovers and accurately calculates bitrate on subsequent sample (1000 kbps)', resumedVid?.bitrateKbps === 1000, `got ${resumedVid?.bitrateKbps}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 6: Zero and Invalid Timestamp Handling
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [6] Zero and Invalid Timestamp Handling');
  pcHost.statsReports = new Map([
    ['in-ts-test', {
      id: 'in-ts-test',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 6001,
      bytesReceived: 100_000,
      timestamp: 0 // invalid zero timestamp
    }]
  ]);
  await mHost.getDiagnostics();
  const tsRecord = samplesMap.get(`${tGuest.clientId}:inbound:video:6001`);
  check('Timestamp: Zero timestamp falls back to Date.now() > 0', tsRecord && tsRecord.timestamp > 0);

  // Tight poll (< 200ms) rejects calculation to avoid division by near-zero
  pcHost.statsReports = new Map([
    ['in-ts-test', {
      id: 'in-ts-test',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 6001,
      bytesReceived: 105_000,
      timestamp: tsRecord.timestamp + 50 // only 50ms later
    }]
  ]);
  const diagTight = await mHost.getDiagnostics();
  const tightVid = diagTight[0].inboundVideoStreams.find((s) => s.ssrc === 6001);
  check('Timestamp: Delta < 200ms rejects unstable instantaneous calculation', tightVid?.bitrateKbps === undefined);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 7: Packet-Loss Percentage Using Counter Deltas
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [7] Packet-Loss Percentage Using Counter Deltas');
  // Baseline: 1000 packets received, 10 packets lost
  pcHost.statsReports = new Map([
    ['loss-test', {
      id: 'loss-test',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 7001,
      bytesReceived: 100_000,
      packetsReceived: 1000,
      packetsLost: 10,
      timestamp: 10_000
    }]
  ]);
  await mHost.getDiagnostics();

  // Sample 2: 1980 packets received (+980), 30 packets lost (+20)
  // Delta total = 980 + 20 = 1000 pkts. Loss = 20 / 1000 = 2.0%
  pcHost.statsReports = new Map([
    ['loss-test', {
      id: 'loss-test',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 7001,
      bytesReceived: 200_000,
      packetsReceived: 1980,
      packetsLost: 30,
      timestamp: 11_000
    }]
  ]);
  const diagLoss = await mHost.getDiagnostics();
  const lossStream = diagLoss[0].inboundVideoStreams.find((s) => s.ssrc === 7001);
  check('Packet Loss: Accurately calculates delta loss percentage (2.0%)', lossStream?.packetLossPct === 2.0, `got ${lossStream?.packetLossPct}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 8: Frame-Drop Ratio Using Counter Deltas
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [8] Frame-Drop Ratio Using Counter Deltas');
  // Baseline: 100 decoded, 2 dropped
  pcHost.statsReports = new Map([
    ['drop-test', {
      id: 'drop-test',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 8001,
      framesDecoded: 100,
      framesDropped: 2,
      timestamp: 20_000
    }]
  ]);
  await mHost.getDiagnostics();

  // Sample 2: 190 decoded (+90), 12 dropped (+10)
  // Delta total = 90 + 10 = 100 frames. Drop ratio = 10 / 100 = 10.0%
  pcHost.statsReports = new Map([
    ['drop-test', {
      id: 'drop-test',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 8001,
      framesDecoded: 190,
      framesDropped: 12,
      timestamp: 21_000
    }]
  ]);
  const diagDrop = await mHost.getDiagnostics();
  const dropStream = diagDrop[0].inboundVideoStreams.find((s) => s.ssrc === 8001);
  check('Frame Drop: Accurately calculates delta frame drop ratio (10.0%)', dropStream?.frameDropRatioPct === 10.0, `got ${dropStream?.frameDropRatioPct}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 9: Jitter-Buffer Delay Using Recent Deltas
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [9] Jitter-Buffer Delay Using Recent Deltas');
  // Baseline: 5.00s cumulative delay across 100 emitted frames (average 50ms)
  pcHost.statsReports = new Map([
    ['jb-test', {
      id: 'jb-test',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 9001,
      jitterBufferDelay: 5.0,
      jitterBufferEmittedCount: 100,
      timestamp: 30_000
    }]
  ]);
  await mHost.getDiagnostics();

  // Sample 2: Spurt of latency in recent 1s!
  // Emitted 20 frames (+20), added 1.6s delay (+1.6s)
  // Recent delta delay = 1.6 / 20 = 80ms! (Lifetime average would only be 6.6/120 = 55ms)
  pcHost.statsReports = new Map([
    ['jb-test', {
      id: 'jb-test',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 9001,
      jitterBufferDelay: 6.6,
      jitterBufferEmittedCount: 120,
      timestamp: 31_000
    }]
  ]);
  const diagJb = await mHost.getDiagnostics();
  const jbStream = diagJb[0].inboundVideoStreams.find((s) => s.ssrc === 9001);
  check('Jitter Buffer: Reflects recent delta delay (80ms), not muted lifetime average', jbStream?.avgJitterBufferDelayMs === 80, `got ${jbStream?.avgJitterBufferDelayMs}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 10: Missing Optional Browser Stats Fields
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [10] Missing Optional Browser Stats Fields');
  pcHost.statsReports = new Map([
    ['minimal-stat', {
      id: 'minimal-stat',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 10001
      // All other fields omitted (no resolution, no jitter, no bytes, no codec)
    }]
  ]);
  const diagMinimal = await mHost.getDiagnostics();
  const minStream = diagMinimal[0].inboundVideoStreams.find((s) => s.ssrc === 10001);
  check('Optional Fields: Missing stats do not crash query', !!minStream);
  check('Optional Fields: Missing resolution is undefined (renders as N/A in UI)', minStream?.frameWidth === undefined);
  check('Optional Fields: Missing jitter is undefined', minStream?.jitter === undefined);
  check('Optional Fields: Missing codec is undefined', minStream?.codec === undefined);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 11: Codec Association from RTCStatsReport
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [11] Codec Association from RTCStatsReport');
  pcHost.statsReports = new Map([
    ['codec-v', {
      id: 'codec-v',
      type: 'codec',
      mimeType: 'video/H264',
      clockRate: 90000,
      sdpFmtpLine: 'profile-level-id=42e01f;level-asymmetry-allowed=1'
    }],
    ['codec-a', {
      id: 'codec-a',
      type: 'codec',
      mimeType: 'audio/opus',
      clockRate: 48000,
      channels: 2
    }],
    ['rtp-v', {
      id: 'rtp-v',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 11001,
      codecId: 'codec-v'
    }],
    ['rtp-a', {
      id: 'rtp-a',
      type: 'inbound-rtp',
      kind: 'audio',
      ssrc: 11002,
      codecId: 'codec-a'
    }]
  ]);

  const diagCodec = await mHost.getDiagnostics();
  const vidCodecStream = diagCodec[0].inboundVideoStreams.find((s) => s.ssrc === 11001);
  const audCodecStream = diagCodec[0].inboundAudioStreams.find((s) => s.ssrc === 11002);

  check('Codec: Video codec associates and formats profile info', vidCodecStream?.codec?.includes('H264') && vidCodecStream?.codec?.includes('42e01f'));
  check('Codec: Audio codec associates and formats channels and clock rate', audCodecStream?.codec?.includes('OPUS') && audCodecStream?.codec?.includes('48kHz') && audCodecStream?.codec?.includes('2ch'));

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 12: Selected Candidate-Pair Association & IP Privacy
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [12] Selected Candidate-Pair Association & IP Privacy');
  pcHost.statsReports = new Map([
    ['transport-1', {
      id: 'transport-1',
      type: 'transport',
      selectedCandidatePairId: 'cp-active'
    }],
    ['cp-active', {
      id: 'cp-active',
      type: 'candidate-pair',
      state: 'succeeded',
      localCandidateId: 'cand-local',
      remoteCandidateId: 'cand-remote',
      currentRoundTripTime: 0.042, // 42ms
      availableOutgoingBitrate: 8_500_000, // 8500 kbps
      protocol: 'udp'
    }],
    ['cand-local', {
      id: 'cand-local',
      type: 'local-candidate',
      candidateType: 'srflx',
      protocol: 'udp',
      address: '198.51.100.12', // Private/public IP should NOT be displayed
      port: 54321
    }],
    ['cand-remote', {
      id: 'cand-remote',
      type: 'remote-candidate',
      candidateType: 'relay',
      protocol: 'udp',
      address: '203.0.113.88',
      port: 3478
    }]
  ]);

  const diagCand = await mHost.getDiagnostics();
  const cp = diagCand[0].candidatePair;

  check('Candidate Pair: Correct active pair selected via transport relation', cp?.pairId === 'cp-active');
  check('Candidate Pair: Identifies TURN relay connection', cp?.isRelay === true);
  check('Candidate Pair: Measures current RTT in milliseconds (42ms)', cp?.currentRoundTripTimeMs === 42);
  check('Candidate Pair: Available outgoing bitrate reported in kbps (8500 kbps)', cp?.availableOutgoingBitrateKbps === 8500);
  check('Privacy: Candidate pair label does NOT expose raw IP addresses or ports', !cp?.selectedPair.includes('198.51.100') && !cp?.selectedPair.includes('54321'));

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 13: Peer Cleanup Removes Old Samples
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [13] Peer Cleanup Removes Old Samples');
  check('Cleanup: Samples exist for peer before departure', samplesMap.size > 0);
  mHost.setPeers([]); // Peer departs room
  check('Cleanup: All samples for departed peer are purged from rtpSamples', samplesMap.size === 0);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 14: Slow getStats() Does Not Create Overlapping Polls
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [14] Slow getStats() Does Not Create Overlapping Polls');
  mHost.setPeers([tGuest.clientId]);
  const pcHost2 = getPc(mHost, tGuest.clientId);
  pcHost2.statsDelay = 50; // 50ms delay
  pcHost2.statsCallCount = 0;

  // Fire two concurrent getDiagnostics calls
  const [dRes1, dRes2] = await Promise.all([
    mHost.getDiagnostics(),
    mHost.getDiagnostics()
  ]);

  check('Concurrency: Two concurrent diagnostics calls return valid arrays', dRes1.length === 1 && dRes2.length === 1);
  check('Concurrency: In-flight deduplication invoked getStats exactly once', pcHost2.statsCallCount === 1, `calls: ${pcHost2.statsCallCount}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 15: Failed getStats() Call Does Not Break Subsequent Polling
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [15] Failed getStats() Call Does Not Break Subsequent Polling');
  pcHost2.statsShouldFail = true;
  const diagFailed = await mHost.getDiagnostics();
  check('Failure Recovery: getDiagnostics does not crash on getStats error', diagFailed.length === 1 && diagFailed[0].connectionState === 'connected');

  pcHost2.statsShouldFail = false;
  pcHost2.statsDelay = 0;
  const diagRecovered = await mHost.getDiagnostics();
  check('Failure Recovery: Subsequent poll after failure succeeds cleanly', diagRecovered.length === 1);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 16: Closing Diagnostics Overlay Stops Polling (Simulated Controller)
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [16] Closing Diagnostics Overlay Stops Polling');
  let pollCount = 0;
  let timerRef: any = null;
  let isSimOpen = true;

  const startPolling = () => {
    if (!isSimOpen) return;
    pollCount++;
    timerRef = setInterval(() => {
      if (!isSimOpen) return;
      pollCount++;
    }, 10);
  };

  startPolling();
  await sleep(35);
  const countWhileOpen = pollCount;
  check('Polling Safety: Overlay polls when open', countWhileOpen >= 2);

  // Close overlay: clears interval
  isSimOpen = false;
  clearInterval(timerRef);
  await sleep(35);
  check('Polling Safety: Polling completely halts when overlay is closed', pollCount === countWhileOpen, `polls after close: ${pollCount - countWhileOpen}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 17: Outbound Audio-Level Attribution via mediaSourceId
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [17] Outbound Audio-Level Attribution via mediaSourceId');
  pcHost2.statsReports = new Map([
    ['ms-mic', {
      id: 'ms-mic',
      type: 'media-source',
      kind: 'audio',
      audioLevel: 0.25,
      totalAudioEnergy: 0.12,
      totalSamplesDuration: 5.0
    }],
    ['out-a-ms', {
      id: 'out-a-ms',
      type: 'outbound-rtp',
      kind: 'audio',
      ssrc: 17001,
      mediaSourceId: 'ms-mic',
      bytesSent: 10_000,
      timestamp: 50_000
    }],
    ['out-a-noms', {
      id: 'out-a-noms',
      type: 'outbound-rtp',
      kind: 'audio',
      ssrc: 17002,
      // mediaSourceId omitted and no audioLevel on RTP report
      bytesSent: 5_000,
      timestamp: 50_000
    }]
  ]);

  const diagAudSrc = await mHost.getDiagnostics();
  const oaWithSrc = diagAudSrc[0].outboundAudioStreams.find((s) => s.ssrc === 17001);
  const oaWithoutSrc = diagAudSrc[0].outboundAudioStreams.find((s) => s.ssrc === 17002);

  check('Audio Source: Resolves audioLevel from media-source report', oaWithSrc?.audioLevel === 0.25, `got ${oaWithSrc?.audioLevel}`);
  check('Audio Source: Detects voice activity from media-source audioLevel', oaWithSrc?.audioStatus === 'active' && oaWithSrc?.audioActive === true);
  check('Audio Source: Reports status unknown (not silent) when media-source is unavailable', oaWithoutSrc?.audioStatus === 'unknown', `got ${oaWithoutSrc?.audioStatus}`);
  check('Audio Source: audioLevel is undefined when unavailable', oaWithoutSrc?.audioLevel === undefined);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 18: Frame-Drop Metric Clarity (Cumulative vs Recent Interval)
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [18] Frame-Drop Metric Clarity (Cumulative vs Recent Interval)');
  pcHost2.statsReports = new Map([
    ['drop-clarity', {
      id: 'drop-clarity',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 18001,
      framesDecoded: 500,
      framesDropped: 10,
      timestamp: 60_000
    }]
  ]);
  await mHost.getDiagnostics();

  // Second tick: +100 decoded, +25 dropped over 2000ms => delta drop ratio = 25 / 125 = 20.0%
  pcHost2.statsReports = new Map([
    ['drop-clarity', {
      id: 'drop-clarity',
      type: 'inbound-rtp',
      kind: 'video',
      ssrc: 18001,
      framesDecoded: 600,
      framesDropped: 35,
      timestamp: 62_000
    }]
  ]);
  const diagClarity = await mHost.getDiagnostics();
  const dropClarityStream = diagClarity[0].inboundVideoStreams.find((s) => s.ssrc === 18001);

  check('Frame Drop Clarity: Preserves cumulative lifetime decoded total (600)', dropClarityStream?.framesDecoded === 600);
  check('Frame Drop Clarity: Preserves cumulative lifetime dropped total (35)', dropClarityStream?.framesDropped === 35);
  check('Frame Drop Clarity: Measures recent interval drop ratio (20.0%)', dropClarityStream?.frameDropRatioPct === 20.0, `got ${dropClarityStream?.frameDropRatioPct}`);
  check('Frame Drop Clarity: Records sampling window duration (2000ms)', dropClarityStream?.dropSamplingWindowMs === 2000, `got ${dropClarityStream?.dropSamplingWindowMs}`);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 19: Granular RTP Sample Cleanup by Track and Kind
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [19] Granular RTP Sample Cleanup by Track and Kind');
  await mHost.start('cam');
  await sleep(30);

  const screenTrackId = mHost.local.screen!.getVideoTracks()[0].id;
  const camTrackId = mHost.local.cam!.getVideoTracks()[0].id;

  pcHost2.statsReports = new Map([
    ['out-screen-clean', {
      id: 'out-screen-clean',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 19001,
      trackIdentifier: screenTrackId,
      bytesSent: 100_000,
      timestamp: 70_000
    }],
    ['out-cam-clean', {
      id: 'out-cam-clean',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 19002,
      trackIdentifier: camTrackId,
      bytesSent: 50_000,
      timestamp: 70_000
    }]
  ]);
  await mHost.getDiagnostics();

  const samplesAfterBoth = (mHost as any).rtpSamples as Map<string, any>;
  const screenSampleKey = `${tGuest.clientId}:outbound:video:19001`;
  const camSampleKey = `${tGuest.clientId}:outbound:video:19002`;

  check('Cleanup: Samples exist for both screen and cam before stop', samplesAfterBoth.has(screenSampleKey) && samplesAfterBoth.has(camSampleKey));

  // Stop only screen sharing
  mHost.stop('screen');

  check('Cleanup: Screen sample is purged from rtpSamples', !samplesAfterBoth.has(screenSampleKey));
  check('Cleanup: Cam sample remains intact in rtpSamples', samplesAfterBoth.has(camSampleKey));

  // Stop cam
  mHost.stop('cam');
  check('Cleanup: Cam sample is purged after cam stopped', !samplesAfterBoth.has(camSampleKey));

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 20: Codec Sample-Rate Semantics for Audio Concealment
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [20] Codec Sample-Rate Semantics for Audio Concealment');
  pcHost2.statsReports = new Map([
    // Codec 1: Opus (RFC 7587: 48 kHz RTP clock rate & 48 kHz decoded sample rate)
    ['c-opus', {
      id: 'c-opus',
      type: 'codec',
      mimeType: 'audio/opus',
      clockRate: 48000
    }],
    // Codec 2: PCMU (RFC 3551: 8 kHz RTP clock rate & 8 kHz decoded sample rate)
    ['c-pcmu', {
      id: 'c-pcmu',
      type: 'codec',
      mimeType: 'audio/PCMU',
      clockRate: 8000
    }],
    // Codec 3: PCMA (RFC 3551: 8 kHz RTP clock rate & 8 kHz decoded sample rate)
    ['c-pcma', {
      id: 'c-pcma',
      type: 'codec',
      mimeType: 'audio/PCMA',
      clockRate: 8000
    }],
    // Codec 4: G.722 (RFC 3551 Section 4.5.2: 8 kHz RTP clock rate, but 16 kHz audio sampling rate!)
    ['c-g722', {
      id: 'c-g722',
      type: 'codec',
      mimeType: 'audio/G722',
      clockRate: 8000 // Realistic WebRTC RTP clock rate
    }],
    // Codec 5: Unknown codec with ambiguous sample rate
    ['c-unknown', {
      id: 'c-unknown',
      type: 'codec',
      mimeType: 'audio/custom-proprietary',
      clockRate: 32000
    }],
    ['rtp-opus', {
      id: 'rtp-opus',
      type: 'inbound-rtp',
      kind: 'audio',
      ssrc: 20001,
      codecId: 'c-opus',
      concealedSamples: 0,
      totalSamplesDuration: 1.0,
      timestamp: 80_000
    }],
    ['rtp-pcmu', {
      id: 'rtp-pcmu',
      type: 'inbound-rtp',
      kind: 'audio',
      ssrc: 20002,
      codecId: 'c-pcmu',
      concealedSamples: 0,
      totalSamplesDuration: 1.0,
      timestamp: 80_000
    }],
    ['rtp-pcma', {
      id: 'rtp-pcma',
      type: 'inbound-rtp',
      kind: 'audio',
      ssrc: 20003,
      codecId: 'c-pcma',
      concealedSamples: 0,
      totalSamplesDuration: 1.0,
      timestamp: 80_000
    }],
    ['rtp-g722', {
      id: 'rtp-g722',
      type: 'inbound-rtp',
      kind: 'audio',
      ssrc: 20004,
      codecId: 'c-g722',
      concealedSamples: 0,
      totalSamplesDuration: 1.0,
      timestamp: 80_000
    }],
    ['rtp-unknown', {
      id: 'rtp-unknown',
      type: 'inbound-rtp',
      kind: 'audio',
      ssrc: 20005,
      codecId: 'c-unknown',
      concealedSamples: 0,
      totalSamplesDuration: 1.0,
      timestamp: 80_000
    }],
    ['rtp-nocodec', {
      id: 'rtp-nocodec',
      type: 'inbound-rtp',
      kind: 'audio',
      ssrc: 20006,
      concealedSamples: 0,
      totalSamplesDuration: 1.0,
      timestamp: 80_000
    }]
  ]);
  await mHost.getDiagnostics();

  // Second sample: advance 1.0s
  // Opus: +2400 concealed samples over 1s => 2400 / 48000 = 5.0%
  // PCMU: +400 concealed samples over 1s => 400 / 8000 = 5.0%
  // PCMA: +400 concealed samples over 1s => 400 / 8000 = 5.0%
  // G.722: +800 concealed samples over 1s => 800 / 16000 = 5.0% (NOT 800/8000 = 10%!)
  // Unknown: +800 concealed samples => unavailable percentage
  // Missing codec: +800 concealed samples => unavailable percentage
  pcHost2.statsReports.set('rtp-opus', {
    id: 'rtp-opus',
    type: 'inbound-rtp',
    kind: 'audio',
    ssrc: 20001,
    codecId: 'c-opus',
    concealedSamples: 2400,
    totalSamplesDuration: 2.0,
    timestamp: 81_000
  });
  pcHost2.statsReports.set('rtp-pcmu', {
    id: 'rtp-pcmu',
    type: 'inbound-rtp',
    kind: 'audio',
    ssrc: 20002,
    codecId: 'c-pcmu',
    concealedSamples: 400,
    totalSamplesDuration: 2.0,
    timestamp: 81_000
  });
  pcHost2.statsReports.set('rtp-pcma', {
    id: 'rtp-pcma',
    type: 'inbound-rtp',
    kind: 'audio',
    ssrc: 20003,
    codecId: 'c-pcma',
    concealedSamples: 400,
    totalSamplesDuration: 2.0,
    timestamp: 81_000
  });
  pcHost2.statsReports.set('rtp-g722', {
    id: 'rtp-g722',
    type: 'inbound-rtp',
    kind: 'audio',
    ssrc: 20004,
    codecId: 'c-g722',
    concealedSamples: 800,
    totalSamplesDuration: 2.0,
    timestamp: 81_000
  });
  pcHost2.statsReports.set('rtp-unknown', {
    id: 'rtp-unknown',
    type: 'inbound-rtp',
    kind: 'audio',
    ssrc: 20005,
    codecId: 'c-unknown',
    concealedSamples: 800,
    totalSamplesDuration: 2.0,
    timestamp: 81_000
  });
  pcHost2.statsReports.set('rtp-nocodec', {
    id: 'rtp-nocodec',
    type: 'inbound-rtp',
    kind: 'audio',
    ssrc: 20006,
    concealedSamples: 800,
    totalSamplesDuration: 2.0,
    timestamp: 81_000
  });

  const diagConceal = await mHost.getDiagnostics();
  const audOpus = diagConceal[0].inboundAudioStreams.find((s) => s.ssrc === 20001);
  const audPcmu = diagConceal[0].inboundAudioStreams.find((s) => s.ssrc === 20002);
  const audPcma = diagConceal[0].inboundAudioStreams.find((s) => s.ssrc === 20003);
  const audG722 = diagConceal[0].inboundAudioStreams.find((s) => s.ssrc === 20004);
  const audUnknown = diagConceal[0].inboundAudioStreams.find((s) => s.ssrc === 20005);
  const audNoCodec = diagConceal[0].inboundAudioStreams.find((s) => s.ssrc === 20006);

  check('Concealment: Opus uses 48 kHz decoded sample rate (5.0%)', audOpus?.concealedSamplesRatioPct === 5.0, `got ${audOpus?.concealedSamplesRatioPct}`);
  check('Concealment: PCMU uses 8 kHz decoded sample rate (5.0%)', audPcmu?.concealedSamplesRatioPct === 5.0, `got ${audPcmu?.concealedSamplesRatioPct}`);
  check('Concealment: PCMA uses 8 kHz decoded sample rate (5.0%)', audPcma?.concealedSamplesRatioPct === 5.0, `got ${audPcma?.concealedSamplesRatioPct}`);
  check('Concealment: G.722 uses 16 kHz decoded sample rate despite 8 kHz clockRate (5.0%)', audG722?.concealedSamplesRatioPct === 5.0, `got ${audG722?.concealedSamplesRatioPct}`);
  check('Concealment: Unknown codec omits percentage and provides explanation', audUnknown?.concealedSamplesRatioPct === undefined && audUnknown?.concealmentUnavailableReason?.includes('unavailable for codec'));
  check('Concealment: Missing codec report omits percentage and provides explanation', audNoCodec?.concealedSamplesRatioPct === undefined && audNoCodec?.concealmentUnavailableReason?.includes('Codec report unavailable'));
  check('Concealment: Preserves raw cumulative concealed samples counter (800)', audG722?.concealedSamples === 800 && audUnknown?.concealedSamples === 800);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 21: Strict Candidate-Pair Selection & Uncertainty Boundaries
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [21] Strict Candidate-Pair Selection & Uncertainty Boundaries');

  // Scenario A: Exactly one succeeded candidate pair without transport or selected: true
  // Must NOT be crowned as selected; must be uncertain!
  pcHost2.statsReports = new Map([
    ['cp-single', {
      id: 'cp-single',
      type: 'candidate-pair',
      state: 'succeeded',
      localCandidateId: 'cand-l1',
      remoteCandidateId: 'cand-r1',
      currentRoundTripTime: 0.045
    }],
    ['cand-l1', { id: 'cand-l1', type: 'local-candidate', candidateType: 'host', protocol: 'udp' }],
    ['cand-r1', { id: 'cand-r1', type: 'remote-candidate', candidateType: 'host', protocol: 'udp' }]
  ]);

  const diagSingleSucceeded = await mHost.getDiagnostics();
  check('Candidate Selection: Single succeeded pair without selection evidence is Uncertain', diagSingleSucceeded[0].candidatePair === undefined && diagSingleSucceeded[0].selectedPair?.includes('Uncertain'));

  // Scenario B: Multiple succeeded candidate pairs without transport or selected: true
  pcHost2.statsReports = new Map([
    ['cp-cand-a', {
      id: 'cp-cand-a',
      type: 'candidate-pair',
      state: 'succeeded',
      localCandidateId: 'cand-l1',
      remoteCandidateId: 'cand-r1',
      currentRoundTripTime: 0.030
    }],
    ['cp-cand-b', {
      id: 'cp-cand-b',
      type: 'candidate-pair',
      state: 'succeeded',
      localCandidateId: 'cand-l2',
      remoteCandidateId: 'cand-r2',
      currentRoundTripTime: 0.080
    }],
    ['cand-l1', { id: 'cand-l1', type: 'local-candidate', candidateType: 'host', protocol: 'udp' }],
    ['cand-r1', { id: 'cand-r1', type: 'remote-candidate', candidateType: 'host', protocol: 'udp' }],
    ['cand-l2', { id: 'cand-l2', type: 'local-candidate', candidateType: 'srflx', protocol: 'udp' }],
    ['cand-r2', { id: 'cand-r2', type: 'remote-candidate', candidateType: 'srflx', protocol: 'udp' }]
  ]);

  const diagMultipleSucceeded = await mHost.getDiagnostics();
  check('Candidate Selection: Multiple succeeded pairs without selection evidence are Uncertain', diagMultipleSucceeded[0].candidatePair === undefined && diagMultipleSucceeded[0].selectedPair?.includes('Uncertain'));

  // Scenario C: Authoritative transport-selected pair
  pcHost2.statsReports.set('trans-auth', {
    id: 'trans-auth',
    type: 'transport',
    selectedCandidatePairId: 'cp-cand-b'
  });

  const diagAuthoritative = await mHost.getDiagnostics();
  check('Candidate Selection: Valid transport.selectedCandidatePairId establishes authoritative selection', diagAuthoritative[0].candidatePair?.pairId === 'cp-cand-b' && diagAuthoritative[0].candidatePair?.selectionConfidence === 'authoritative');
  check('Candidate Selection: Correct RTT associated with authoritative pair (80ms)', diagAuthoritative[0].candidatePair?.currentRoundTripTimeMs === 80);

  // Scenario D: Explicitly selected pair flag (selected === true)
  pcHost2.statsReports.delete('trans-auth');
  const cpA = pcHost2.statsReports.get('cp-cand-a');
  cpA.selected = true;

  const diagExplicit = await mHost.getDiagnostics();
  check('Candidate Selection: candidate-pair.selected === true establishes explicit selection', diagExplicit[0].candidatePair?.pairId === 'cp-cand-a' && diagExplicit[0].candidatePair?.selectionConfidence === 'explicit');
  check('Candidate Selection: Correct RTT associated with explicit pair (30ms)', diagExplicit[0].candidatePair?.currentRoundTripTimeMs === 30);

  // Scenario E: No candidate pairs exist at all
  pcHost2.statsReports = new Map();
  const diagEmpty = await mHost.getDiagnostics();
  check('Candidate Selection: No candidate pairs produces undefined selection without crashing', diagEmpty[0].candidatePair === undefined && diagEmpty[0].selectedPair === undefined);

  mHost.closeAll(); tHost.leave();
  mGuest.closeAll(); tGuest.leave();

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 22: Multiple Peer Connections & Independent Per-Peer Outbound Samples
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [22] Multiple Peer Connections & Independent Per-Peer Outbound Samples');
  const roomMulti = 'room-diag-multi';
  const tMHost = new LocalTransport(roomMulti);
  const tMGuestA = new LocalTransport(roomMulti);
  const tMGuestB = new LocalTransport(roomMulti);
  const mMHost = new MediaManager(tMHost, dummyIce, () => tMHost.clientId);
  const mMGuestA = new MediaManager(tMGuestA, dummyIce, () => tMHost.clientId);
  const mMGuestB = new MediaManager(tMGuestB, dummyIce, () => tMHost.clientId);

  tMHost.join({ userId: 'u-mh', nickname: 'MultiHost', avatar: '🌸|#fff', joinedAt: 100 });
  tMGuestA.join({ userId: 'u-mga', nickname: 'GuestA', avatar: '🦊|#fff', joinedAt: 200 });
  tMGuestB.join({ userId: 'u-mgb', nickname: 'GuestB', avatar: '🐼|#fff', joinedAt: 300 });
  mMHost.setPeers([tMGuestA.clientId, tMGuestB.clientId]);
  mMGuestA.setPeers([tMHost.clientId, tMGuestB.clientId]);
  mMGuestB.setPeers([tMHost.clientId, tMGuestA.clientId]);
  await mMHost.start('screen');
  await sleep(30);

  const pcPeerA = getPc(mMHost, tMGuestA.clientId);
  const pcPeerB = getPc(mMHost, tMGuestB.clientId);
  const multiScreenTrackId = mMHost.local.screen!.getVideoTracks()[0].id;

  pcPeerA.statsReports = new Map([
    ['out-a', {
      id: 'out-a',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 22001,
      trackIdentifier: multiScreenTrackId,
      bytesSent: 1_000_000,
      framesSent: 100,
      framesEncoded: 100,
      totalEncodeTime: 1.0,
      qualityLimitationReason: 'cpu',
      qualityLimitationDurations: { none: 10.0, cpu: 1.0, bandwidth: 0.0, other: 0.0 },
      timestamp: 100_000
    }]
  ]);
  pcPeerB.statsReports = new Map([
    ['out-b', {
      id: 'out-b',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 22002,
      trackIdentifier: multiScreenTrackId,
      bytesSent: 1_000_000,
      framesSent: 100,
      framesEncoded: 100,
      totalEncodeTime: 1.0,
      qualityLimitationReason: 'none',
      qualityLimitationDurations: { none: 10.0, cpu: 0.0, bandwidth: 0.0, other: 0.0 },
      timestamp: 100_000
    }]
  ]);
  await mMHost.getDiagnostics();

  // Advance Peer A (cpu throttled, 30 encoded fps, 10ms avg encode) vs Peer B (60 encoded fps, 2.5ms avg encode)
  pcPeerA.statsReports = new Map([
    ['out-a', {
      id: 'out-a',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 22001,
      trackIdentifier: multiScreenTrackId,
      bytesSent: 1_500_000,
      framesSent: 130,
      framesEncoded: 130,
      totalEncodeTime: 1.3,
      targetBitrate: 2_500_000,
      encoderImplementation: 'VideoToolbox',
      qualityLimitationReason: 'cpu',
      qualityLimitationDurations: { none: 10.2, cpu: 1.8, bandwidth: 0.0, other: 0.0 },
      timestamp: 101_000
    }]
  ]);
  pcPeerB.statsReports = new Map([
    ['out-b', {
      id: 'out-b',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 22002,
      trackIdentifier: multiScreenTrackId,
      bytesSent: 1_250_000,
      framesSent: 160,
      framesEncoded: 160,
      totalEncodeTime: 1.15,
      targetBitrate: 4_500_000,
      encoderImplementation: 'VideoToolbox',
      qualityLimitationReason: 'none',
      qualityLimitationDurations: { none: 11.0, cpu: 0.0, bandwidth: 0.0, other: 0.0 },
      timestamp: 101_000
    }]
  ]);

  const diagMulti = await mMHost.getDiagnostics();
  const dPeerA = diagMulti.find((d) => d.peerId === tMGuestA.clientId)?.outboundVideoStreams[0];
  const dPeerB = diagMulti.find((d) => d.peerId === tMGuestB.clientId)?.outboundVideoStreams[0];

  check('Multi-Peer: Both peers returned with isolated outbound video diagnostics', diagMulti.length === 2 && !!dPeerA && !!dPeerB);
  check('Multi-Peer: Peer A independent bitrate & targetBitrate (4000 / 2500 kbps)', dPeerA?.bitrateKbps === 4000 && dPeerA?.targetBitrateKbps === 2500);
  check('Multi-Peer: Peer B independent bitrate & targetBitrate (2000 / 4500 kbps)', dPeerB?.bitrateKbps === 2000 && dPeerB?.targetBitrateKbps === 4500);
  check('Multi-Peer: Peer A encodedFps=30 & avgEncodeTimeMs=10', dPeerA?.encodedFps === 30 && dPeerA?.avgEncodeTimeMs === 10, `got ${dPeerA?.encodedFps}/${dPeerA?.avgEncodeTimeMs}`);
  check('Multi-Peer: Peer B encodedFps=60 & avgEncodeTimeMs=2.5', dPeerB?.encodedFps === 60 && dPeerB?.avgEncodeTimeMs === 2.5, `got ${dPeerB?.encodedFps}/${dPeerB?.avgEncodeTimeMs}`);
  check('Multi-Peer: Peer qualityLimitationDurations deltas are isolated', dPeerA?.deltaQualityLimitationDurations?.cpu === 0.8 && dPeerB?.deltaQualityLimitationDurations?.none === 1 && dPeerB?.deltaQualityLimitationDurations?.cpu === 0);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 23: Concurrent Screen & Camera Sources via mediaSourceId + Source Cleanup
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [23] Concurrent Screen & Camera Sources via mediaSourceId & Source Cleanup');
  await mMHost.start('cam');
  await sleep(30);
  const multiCamTrackId = mMHost.local.cam!.getVideoTracks()[0].id;
  const multiSamples = (mMHost as any).rtpSamples as Map<string, any>;

  pcPeerA.statsReports = new Map([
    ['ms-screen-a', {
      id: 'ms-screen-a',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: multiScreenTrackId,
      width: 1920,
      height: 1080,
      framesPerSecond: 30
    }],
    ['ms-cam-a', {
      id: 'ms-cam-a',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: multiCamTrackId,
      width: 640,
      height: 360,
      framesPerSecond: 24
    }],
    ['out-ms-screen', {
      id: 'out-ms-screen',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 23001,
      mediaSourceId: 'ms-screen-a',
      // Deliberately omit trackIdentifier on outbound-rtp (Chromium behavior)
      frameWidth: 1920,
      frameHeight: 1080,
      framesPerSecond: 28,
      bytesSent: 500_000,
      timestamp: 110_000
    }],
    ['out-ms-cam', {
      id: 'out-ms-cam',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 23002,
      mediaSourceId: 'ms-cam-a',
      frameWidth: 640,
      frameHeight: 360,
      framesPerSecond: 24,
      bytesSent: 150_000,
      timestamp: 110_000
    }]
  ]);

  const diagConcurrent = await mMHost.getDiagnostics();
  const dMultiPeerA = diagConcurrent.find((d) => d.peerId === tMGuestA.clientId)!;
  const ovScreen = dMultiPeerA.outboundVideoStreams.find((s) => s.ssrc === 23001);
  const ovCam = dMultiPeerA.outboundVideoStreams.find((s) => s.ssrc === 23002);

  check('Concurrent Sources: Resolves screen source via mediaSourceId even when cam is active', ovScreen?.source === 'screen' && ovScreen?.trackId === multiScreenTrackId);
  check('Concurrent Sources: Resolves cam source via mediaSourceId even when screen is active', ovCam?.source === 'cam' && ovCam?.trackId === multiCamTrackId);
  check('Concurrent Sources: Exposes capture dimensions and FPS from media-source', ovScreen?.captureWidth === 1920 && ovScreen?.captureHeight === 1080 && ovScreen?.captureFps === 30 && ovCam?.captureWidth === 640 && ovCam?.captureFps === 24);
  check('Concurrent Sources: Legacy outboundVideo shortcut prioritizes screen over cam', dMultiPeerA.outboundVideo?.ssrc === 23001);

  const screenMsSampleKey = `${tMGuestA.clientId}:outbound:video:23001`;
  const camMsSampleKey = `${tMGuestA.clientId}:outbound:video:23002`;
  check('mediaSourceId Cleanup: Both screen and cam samples stored with resolved trackIds', multiSamples.has(screenMsSampleKey) && multiSamples.has(camMsSampleKey));

  mMHost.stop('screen');
  check('mediaSourceId Cleanup: Stopping screen purges screen sample while preserving cam sample', !multiSamples.has(screenMsSampleKey) && multiSamples.has(camMsSampleKey));

  // Dangling mediaSourceId (no matching media-source report in browser stats) must not crash or drop valid stream
  pcPeerA.statsReports = new Map([
    ['out-dangling-ms', {
      id: 'out-dangling-ms',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 23099,
      mediaSourceId: 'nonexistent-media-source',
      frameWidth: 640,
      frameHeight: 360,
      bytesSent: 90_000,
      timestamp: 111_000
    }]
  ]);
  const diagDanglingMs = (await mMHost.getDiagnostics()).find((d) => d.peerId === tMGuestA.clientId)!.outboundVideoStreams.find((s) => s.ssrc === 23099);
  check('Dangling mediaSourceId: Missing media-source report keeps stream valid with capture fields undefined',
    !!diagDanglingMs && diagDanglingMs.captureWidth === undefined && diagDanglingMs.captureFps === undefined && diagDanglingMs.source === 'cam'
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 24: Inactive Outbound Reports, Removed Senders, & Stale SSRC Filtering
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [24] Inactive Outbound Reports, Removed Senders & Stale SSRC Filtering');
  // Case A & B: active: false report, lingering stopped screen report (both via mediaSourceId and via retired SSRC without trackId), plus legitimate minimal report
  pcPeerA.statsReports = new Map([
    ['ms-cam-a', {
      id: 'ms-cam-a',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: multiCamTrackId,
      width: 640,
      height: 360,
      framesPerSecond: 24
    }],
    ['ms-screen-stopped', {
      id: 'ms-screen-stopped',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: multiScreenTrackId
    }],
    ['out-inactive', {
      id: 'out-inactive',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 24001,
      active: false,
      bytesSent: 999_999,
      timestamp: 120_000
    }],
    ['out-stopped-screen-ms', {
      id: 'out-stopped-screen-ms',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 24002,
      mediaSourceId: 'ms-screen-stopped',
      bytesSent: 888_888,
      timestamp: 120_000
    }],
    ['out-retired-ssrc-orphan', {
      id: 'out-retired-ssrc-orphan',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 23001, // Retired when screen stopped above, now missing both active flag and trackId
      bytesSent: 777_777,
      timestamp: 120_000
    }],
    ['out-live-cam-no-ids', {
      id: 'out-live-cam-no-ids',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 24003,
      // Intentionally omit mediaSourceId, trackIdentifier, and active while cam IS live
      bytesSent: 120_000,
      timestamp: 120_000
    }],
    ['out-live-cam-with-ms', {
      id: 'out-live-cam-with-ms',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 23002,
      mediaSourceId: 'ms-cam-a',
      bytesSent: 180_000,
      timestamp: 120_000
    }]
  ]);

  // Seed an inactive sample directly to verify inactive filtering deletes it
  multiSamples.set(`${tMGuestA.clientId}:outbound:video:24001`, { timestamp: 119_000, bytes: 900_000 });

  const diagStale = await mMHost.getDiagnostics();
  const stalePeerA = diagStale.find((d) => d.peerId === tMGuestA.clientId)!;

  check('Stale Filter: Excludes r.active === false report', !stalePeerA.outboundVideoStreams.some((s) => s.ssrc === 24001));
  check('Stale Filter: Purges rtpSamples entry for r.active === false report', !multiSamples.has(`${tMGuestA.clientId}:outbound:video:24001`));
  check('Stale Filter: Excludes removed-sender report resolved via mediaSourceId', !stalePeerA.outboundVideoStreams.some((s) => s.ssrc === 24002));
  check('Stale Filter: Excludes lingering orphan SSRC from stopped screen sender even without active:false', !stalePeerA.outboundVideoStreams.some((s) => s.ssrc === 23001));
  check('Stale Filter: Preserves active cam stream with mediaSourceId', stalePeerA.outboundVideoStreams.some((s) => s.ssrc === 23002));
  check('Stale Filter: Preserves legitimate active stream omitting optional active/trackId/mediaSourceId', stalePeerA.outboundVideoStreams.some((s) => s.ssrc === 24003));

  // Verify superseded SSRC for same live track (ssrc 23002 -> ssrc 24099 for multiCamTrackId) cleans up 23002 sample
  pcPeerA.statsReports = new Map([
    ['ms-cam-a', { id: 'ms-cam-a', type: 'media-source', kind: 'video', trackIdentifier: multiCamTrackId }],
    ['out-cam-resumed-new-ssrc', {
      id: 'out-cam-resumed-new-ssrc',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 24099,
      mediaSourceId: 'ms-cam-a',
      bytesSent: 200_000,
      timestamp: 121_000
    }]
  ]);
  await mMHost.getDiagnostics();
  check('Stale SSRC Replacement: Old SSRC sample for same live track is removed', !multiSamples.has(`${tMGuestA.clientId}:outbound:video:23002`) && multiSamples.has(`${tMGuestA.clientId}:outbound:video:24099`));

  // Verify when getSenders() reports 0 live senders (after cam stops), even unknown SSRCs are filtered cleanly
  mMHost.stop('cam');
  (pcPeerA as any).getSenders = () => [];
  pcPeerA.statsReports = new Map([
    ['out-after-stop-all', {
      id: 'out-after-stop-all',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 24999,
      bytesSent: 1000,
      timestamp: 122_000
    }]
  ]);
  const diagAfterAllStopped = await mMHost.getDiagnostics();
  check('Stale Filter: Filters lingering outbound reports when all senders have stopped', diagAfterAllStopped.find((d) => d.peerId === tMGuestA.clientId)?.outboundVideoStreams.length === 0);
  delete (pcPeerA as any).getSenders;

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 25: Outbound Encode Deltas, Zero Delta, Counter Resets & Missing Fields
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [25] Outbound Encode Deltas, Zero Delta, Counter Resets & Missing Fields');
  await mMHost.start('screen');
  await sleep(30);
  const edgeTrackId = mMHost.local.screen!.getVideoTracks()[0].id;

  // Tick 1: Baseline
  pcPeerA.statsReports = new Map([
    ['edge-out', {
      id: 'edge-out',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 25001,
      trackIdentifier: edgeTrackId,
      bytesSent: 1_000_000,
      framesSent: 300,
      framesEncoded: 300,
      totalEncodeTime: 3.0,
      qualityLimitationDurations: { none: 5.0, cpu: 1.0, bandwidth: 0.0, other: 0.0 },
      timestamp: 200_000
    }]
  ]);
  await mMHost.getDiagnostics();

  // Tick 2: Normal progression (+24 frames, +0.36s encode time => avgEncodeTimeMs=15.0, encodedFps=24)
  pcPeerA.statsReports = new Map([
    ['edge-out', {
      id: 'edge-out',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 25001,
      trackIdentifier: edgeTrackId,
      bytesSent: 1_300_000,
      framesSent: 325,
      framesEncoded: 324,
      totalEncodeTime: 3.36,
      targetBitrate: 3_200_000,
      encoderImplementation: 'libvpx',
      qualityLimitationReason: 'cpu',
      qualityLimitationDurations: { none: 5.4, cpu: 1.6, bandwidth: 0.0, other: 0.0 },
      retransmittedBytesSent: 4096,
      retransmittedPacketsSent: 4,
      nackCount: 2,
      pliCount: 1,
      timestamp: 201_000
    }]
  ]);
  const diagEncodeOk = (await mMHost.getDiagnostics()).find((d) => d.peerId === tMGuestA.clientId)!.outboundVideoStreams[0];
  check('Outbound Math: avgEncodeTimeMs computes accurately (15.0 ms)', diagEncodeOk.avgEncodeTimeMs === 15, `got ${diagEncodeOk.avgEncodeTimeMs}`);
  check('Outbound Math: encodedFps & deltas compute accurately (24 fps)', diagEncodeOk.encodedFps === 24 && diagEncodeOk.deltaFramesEncoded === 24 && diagEncodeOk.deltaFramesSent === 25);
  check('Outbound Math: Exposes encoderImplementation, targetBitrateKbps & retransmit/nack/pli', diagEncodeOk.encoderImplementation === 'libvpx' && diagEncodeOk.targetBitrateKbps === 3200 && diagEncodeOk.retransmittedPacketsSent === 4 && diagEncodeOk.nackCount === 2 && diagEncodeOk.pliCount === 1);

  // Tick 3: Zero framesEncoded delta over 1000ms (stalled encoder)
  pcPeerA.statsReports = new Map([
    ['edge-out', {
      id: 'edge-out',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 25001,
      trackIdentifier: edgeTrackId,
      bytesSent: 1_300_000,
      framesSent: 325,
      framesEncoded: 324,
      totalEncodeTime: 3.36,
      qualityLimitationReason: 'cpu',
      qualityLimitationDurations: { none: 5.4, cpu: 2.6, bandwidth: 0.0, other: 0.0 },
      timestamp: 202_000
    }]
  ]);
  const diagZeroDelta = (await mMHost.getDiagnostics()).find((d) => d.peerId === tMGuestA.clientId)!.outboundVideoStreams[0];
  check('Zero Delta: deltaFramesEncoded=0 yields encodedFps=0 (real zero)', diagZeroDelta.deltaFramesEncoded === 0 && diagZeroDelta.encodedFps === 0);
  check('Zero Delta: avgEncodeTimeMs is undefined on zero encoded frames (never 0 or Infinity/NaN)', diagZeroDelta.avgEncodeTimeMs === undefined);
  check('Zero Delta: Limitation duration delta still tracks +1.0s in cpu', diagZeroDelta.deltaQualityLimitationDurations?.cpu === 1);

  // Tick 4: Counter reset (all counters drop below previous baseline) + non-finite values
  pcPeerA.statsReports = new Map([
    ['edge-out', {
      id: 'edge-out',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 25001,
      trackIdentifier: edgeTrackId,
      bytesSent: 10_000,
      framesSent: 5,
      framesEncoded: 5,
      totalEncodeTime: 0.05,
      targetBitrate: Infinity,
      framesPerSecond: NaN,
      qualityLimitationDurations: { none: 0.5, cpu: 0.0, bandwidth: 0.0, other: 0.0 },
      timestamp: 203_000
    }]
  ]);
  const diagCounterReset = (await mMHost.getDiagnostics()).find((d) => d.peerId === tMGuestA.clientId)!.outboundVideoStreams[0];
  check('Counter Reset: Decreasing framesEncoded / totalEncodeTime prevents negative deltas', diagCounterReset.deltaFramesEncoded === undefined && diagCounterReset.deltaTotalEncodeTime === undefined && diagCounterReset.avgEncodeTimeMs === undefined && diagCounterReset.encodedFps === undefined);
  check('Counter Reset: Decreasing qualityLimitationDurations yields undefined deltas', diagCounterReset.deltaQualityLimitationDurations === undefined);
  check('Non-Finite Guard: Infinity targetBitrate & NaN framesPerSecond become undefined', diagCounterReset.targetBitrateKbps === undefined && diagCounterReset.framesPerSecond === undefined);

  // Tick 5: Missing optional outbound stats remain undefined (no fabricated zeros/none)
  pcPeerA.statsReports = new Map([
    ['minimal-out', {
      id: 'minimal-out',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 25002,
      trackIdentifier: edgeTrackId,
      timestamp: 204_000
    }]
  ]);
  const diagMinimalOut = (await mMHost.getDiagnostics()).find((d) => d.peerId === tMGuestA.clientId)!.outboundVideoStreams[0];
  check('Missing Outbound Stats: All omitted optional fields remain undefined (no fake 0/none)',
    diagMinimalOut.encoderImplementation === undefined &&
    diagMinimalOut.qualityLimitationReason === undefined &&
    diagMinimalOut.qualityLimitationDurations === undefined &&
    diagMinimalOut.totalEncodeTime === undefined &&
    diagMinimalOut.avgEncodeTimeMs === undefined &&
    diagMinimalOut.framesEncoded === undefined &&
    diagMinimalOut.framesSent === undefined &&
    diagMinimalOut.encodedFps === undefined &&
    diagMinimalOut.targetBitrateKbps === undefined &&
    diagMinimalOut.captureWidth === undefined &&
    diagMinimalOut.captureFps === undefined &&
    diagMinimalOut.retransmittedPacketsSent === undefined
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 26: Requested vs Actual Sender Parameters, Throwing & Missing getParameters
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [26] Requested vs Actual Sender Parameter Readback & Failure Resilience');
  const peerASenders = ((mMHost as any).pcs.get(tMGuestA.clientId).senders.get('screen') as any[]) || [];
  const screenVidSenderObj = peerASenders.find((s) => s.mediaType === 'video')?.sender;
  const peerBSenders = ((mMHost as any).pcs.get(tMGuestB.clientId).senders.get('screen') as any[]) || [];
  const peerBVidSenderObj = peerBSenders.find((s) => s.mediaType === 'video')?.sender;

  // Capture what addTo() actually passed to setParameters() before overriding getParameters() for readback tests
  const actualSetScreenPrefA = screenVidSenderObj?.params?.degradationPreference;
  const actualSetScreenPrefB = peerBVidSenderObj?.params?.degradationPreference;
  const divergentReadbackPref = actualSetScreenPrefA === 'maintain-framerate' ? 'balanced' : 'maintain-framerate';

  // Simulate browser returning a different preference & capping maxBitrate lower than requested
  screenVidSenderObj.getParameters = () => ({
    degradationPreference: divergentReadbackPref,
    encodings: [{ maxBitrate: 1_500_000, maxFramerate: 15, scaleResolutionDownBy: 2, active: true }]
  });
  // Simulate throwing getParameters on Peer B
  peerBVidSenderObj.getParameters = () => {
    throw new Error('Sender transceiver stopped');
  };

  pcPeerA.statsReports = new Map([
    ['out-p-a', { id: 'out-p-a', type: 'outbound-rtp', kind: 'video', ssrc: 26001, trackIdentifier: edgeTrackId, timestamp: 210_000 }]
  ]);
  pcPeerB.statsReports = new Map([
    ['out-p-b', { id: 'out-p-b', type: 'outbound-rtp', kind: 'video', ssrc: 26002, trackIdentifier: edgeTrackId, timestamp: 210_000 }]
  ]);

  const diagParams = await mMHost.getDiagnostics();
  const spPeerA = diagParams.find((d) => d.peerId === tMGuestA.clientId)?.outboundVideoStreams[0]?.senderParameters;
  const spPeerB = diagParams.find((d) => d.peerId === tMGuestB.clientId)?.outboundVideoStreams[0]?.senderParameters;

  check('Sender Config: requested.degradationPreference matches actual value passed to setParameters() and differs from readback',
    typeof actualSetScreenPrefA === 'string' &&
    spPeerA?.requested?.degradationPreference === actualSetScreenPrefA &&
    spPeerA?.requested?.maxBitrate === 4_500_000 &&
    spPeerA?.readbackStatus === 'available' &&
    spPeerA?.actual?.degradationPreference === divergentReadbackPref
  );
  check('Sender Config: Captures actual encodings maxBitrate, maxFramerate, scaleResolutionDownBy & active',
    spPeerA?.actual?.encodings[0]?.maxBitrate === 1_500_000 &&
    spPeerA?.actual?.encodings[0]?.maxBitrateKbps === 1500 &&
    spPeerA?.actual?.encodings[0]?.maxFramerate === 15 &&
    spPeerA?.actual?.encodings[0]?.scaleResolutionDownBy === 2 &&
    spPeerA?.actual?.encodings[0]?.active === true
  );
  check('Sender Config: Throwing getParameters fails gracefully without breaking diagnostics',
    spPeerB?.readbackStatus === 'failed' &&
    spPeerB?.readbackError?.includes('Sender transceiver stopped') &&
    spPeerB?.requested?.degradationPreference === actualSetScreenPrefB
  );

  // Missing getParameters after addTo() reports unavailable actual while keeping prior requested metadata
  screenVidSenderObj.getParameters = undefined;
  const diagMissingGetParams = await mMHost.getDiagnostics();
  const spMissing = diagMissingGetParams.find((d) => d.peerId === tMGuestA.clientId)?.outboundVideoStreams[0]?.senderParameters;
  check('Sender Config: Missing sender.getParameters during readback reports unavailable without losing requested config',
    spMissing?.readbackStatus === 'unavailable' && spMissing?.actual === undefined && spMissing?.requested?.degradationPreference === actualSetScreenPrefA
  );

  // Verify dynamic requested preference derivation across baseline 'maintain-framerate', custom 'balanced', and unsupported getParameters() during addTo()
  const testConfiguredPreferenceDerivation = async (mode: 'maintain-framerate' | 'balanced' | 'unsupported-at-add' | 'empty-encodings') => {
    const trH = new LocalTransport(`room-pref-${mode}`);
    const trG = new LocalTransport(`room-pref-${mode}`);
    let capturedPassedPref: any;
    class PrefCustomPc extends MockRTCPeerConnection {
      addTrack(track: any, _stream: any) {
        const sender = new MockSender(track);
        if (track.kind === 'video') {
          if (mode === 'unsupported-at-add') {
            (sender as any).getParameters = undefined;
          } else if (mode === 'empty-encodings') {
            sender.getParameters = () => ({ encodings: [] });
          } else {
            sender.getParameters = () => {
              const p: any = { encodings: [{}] };
              Object.defineProperty(p, 'degradationPreference', {
                enumerable: true,
                get: () => mode,
                set: () => { /* simulate baseline or clamped parameter object holding mode */ }
              });
              return p;
            };
            sender.setParameters = async (p: any) => {
              capturedPassedPref = p?.degradationPreference;
              sender.params = p;
            };
          }
        }
        this.senders.push(sender);
        return sender;
      }
    }
    (globalThis as any).RTCPeerConnection = PrefCustomPc;
    const mm = new MediaManager(trH, dummyIce, () => trH.clientId);
    trH.join({ userId: `u-${mode}`, nickname: `Host-${mode}`, avatar: '🌸|#fff', joinedAt: 100 });
    mm.setPeers([trG.clientId]);
    await mm.start('screen');
    await sleep(30);
    const vidTrackId = mm.local.screen!.getVideoTracks()[0].id;
    getPc(mm, trG.clientId).statsReports = new Map([
      ['pref-out', { id: 'pref-out', type: 'outbound-rtp', kind: 'video', ssrc: 26800, trackIdentifier: vidTrackId, timestamp: 215_000 }]
    ]);
    const diag = await mm.getDiagnostics();
    const sp = diag[0]?.outboundVideoStreams[0]?.senderParameters;
    mm.closeAll(); trH.leave();
    (globalThis as any).RTCPeerConnection = MockRTCPeerConnection;
    return { sp, capturedPassedPref };
  };

  const resBaselineMf = await testConfiguredPreferenceDerivation('maintain-framerate');
  check('Sender Config: Baseline maintain-framerate preference derives requestedParams dynamically from setParameters payload',
    resBaselineMf.capturedPassedPref === 'maintain-framerate' &&
    resBaselineMf.sp?.requested?.degradationPreference === 'maintain-framerate' &&
    resBaselineMf.sp?.requested?.setParametersStatus === 'applied'
  );

  const resBalanced = await testConfiguredPreferenceDerivation('balanced');
  check('Sender Config: Alternative balanced preference derives requestedParams dynamically without hardcoding',
    resBalanced.capturedPassedPref === 'balanced' &&
    resBalanced.sp?.requested?.degradationPreference === 'balanced' &&
    resBalanced.sp?.requested?.setParametersStatus === 'applied'
  );

  const resUnsupportedAdd = await testConfiguredPreferenceDerivation('unsupported-at-add');
  check('Sender Config: Unavailable getParameters() at addTo() leaves requested preference and bitrate undefined (never invented)',
    resUnsupportedAdd.sp?.requested?.degradationPreference === undefined &&
    resUnsupportedAdd.sp?.requested?.maxBitrate === undefined &&
    resUnsupportedAdd.sp?.requested?.setParametersStatus === 'unsupported'
  );

  const resEmptyEnc = await testConfiguredPreferenceDerivation('empty-encodings');
  check('Sender Config: Empty encodings at addTo() reports setParametersStatus none with undefined preference/bitrate',
    resEmptyEnc.sp?.requested?.degradationPreference === undefined &&
    resEmptyEnc.sp?.requested?.maxBitrate === undefined &&
    resEmptyEnc.sp?.requested?.setParametersStatus === 'none'
  );

  // Asynchronous setParameters rejection should update setParametersStatus to rejected without throwing
  const rejTransportHost = new LocalTransport('room-rej');
  const rejTransportGuest = new LocalTransport('room-rej');
  class RejectingSetParamsPc extends MockRTCPeerConnection {
    addTrack(track: any, _stream: any) {
      const sender = new MockSender(track);
      if (track.kind === 'video') {
        sender.setParameters = async () => { throw new Error('InvalidModificationError'); };
      }
      this.senders.push(sender);
      return sender;
    }
  }
  (globalThis as any).RTCPeerConnection = RejectingSetParamsPc;
  const mRej = new MediaManager(rejTransportHost, dummyIce, () => rejTransportHost.clientId);
  rejTransportHost.join({ userId: 'u-rej', nickname: 'RejHost', avatar: '🌸|#fff', joinedAt: 100 });
  mRej.setPeers([rejTransportGuest.clientId]);
  await mRej.start('screen');
  await sleep(30);
  const rejTrackId = mRej.local.screen!.getVideoTracks()[0].id;
  getPc(mRej, rejTransportGuest.clientId).statsReports = new Map([
    ['rej-out', { id: 'rej-out', type: 'outbound-rtp', kind: 'video', ssrc: 26999, trackIdentifier: rejTrackId, timestamp: 220_000 }]
  ]);
  const diagRej = await mRej.getDiagnostics();
  const spRej = diagRej[0]?.outboundVideoStreams[0]?.senderParameters;
  check('Sender Config: Records async setParameters rejection state distinctly from readback',
    spRej?.requested?.setParametersStatus === 'rejected' &&
    spRej?.requested?.setParametersError?.includes('InvalidModificationError') &&
    spRej?.readbackStatus === 'available'
  );
  mRej.closeAll(); rejTransportHost.leave();
  (globalThis as any).RTCPeerConnection = MockRTCPeerConnection;

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 27: DiagnosticsOverlay UI Rendering (N/A semantics) & rAF Cleanup
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [27] DiagnosticsOverlay UI N/A Rendering & requestAnimationFrame Cleanup');
  const closedHtml = renderToStaticMarkup(
    React.createElement(DiagnosticsOverlay, {
      isOpen: false,
      onClose: () => {},
      getDiagnostics: async () => ({})
    })
  );
  check('UI Rendering: Closed overlay renders empty markup', closedHtml === '');

  const missingStatsData = {
    connectionStatus: 'connected',
    syncStatus: 'synced',
    roomId: 'room-ui',
    peerCount: 1,
    isHost: true,
    webrtcPeers: [{
      peerId: 'guest-ui-1',
      connectionState: 'connected',
      iceConnectionState: 'connected',
      iceGatheringState: 'complete',
      signalingState: 'stable',
      isRelay: false,
      inboundVideoStreams: [],
      outboundVideoStreams: [{
        source: 'screen',
        ssrc: 27001,
        senderParameters: {
          requested: { degradationPreference: 'maintain-resolution', maxBitrateKbps: 4500, setParametersStatus: 'applied' },
          readbackStatus: 'unavailable',
          readbackError: 'sender.getParameters() unsupported'
        }
      }],
      inboundAudioStreams: [],
      outboundAudioStreams: [{ source: 'mic', ssrc: 27002 }]
    }]
  };

  const missingHtml = renderToStaticMarkup(
    React.createElement(DiagnosticsOverlay, {
      isOpen: true,
      onClose: () => {},
      getDiagnostics: async () => missingStatsData,
      initialData: missingStatsData
    })
  );

  check('UI Rendering: Renders Quality Limitation unavailable as N/A (not "none")',
    missingHtml.includes('Quality Limitation: </span><span class="">N/A</span>')
  );
  check('UI Rendering: Renders missing Encoder, Encode Time, Frames, Capture, Bitrate, and Audio packets as N/A',
    missingHtml.includes('Enc: N/A') &&
    missingHtml.includes('Avg Encode Time: </span><span class="">N/A</span>') &&
    missingHtml.includes('Frames (Sent / Enc): </span>N/A / N/A') &&
    missingHtml.includes('Capture: </span>N/A @ N/A') &&
    missingHtml.includes('Actual N/A / Target: N/A') &&
    missingHtml.includes('Packets Sent: </span>N/A')
  );
  check('UI Rendering: Displays requested config alongside unavailable actual readback',
    missingHtml.includes('pref=maintain-resolution, maxBitrate=4500 kbps (applied)') &&
    missingHtml.includes('Unavailable (sender.getParameters() unsupported)')
  );

  const fullStatsData = {
    ...missingStatsData,
    webrtcPeers: [{
      ...missingStatsData.webrtcPeers[0],
      outboundVideoStreams: [{
        source: 'screen',
        ssrc: 27003,
        encoderImplementation: 'VideoToolbox',
        codec: 'H264 • 90kHz',
        bitrateKbps: 3100,
        targetBitrateKbps: 4200,
        captureWidth: 1920,
        captureHeight: 1080,
        captureFps: 30,
        frameWidth: 1920,
        frameHeight: 1080,
        encodedFps: 29.5,
        avgEncodeTimeMs: 14.2,
        qualityLimitationReason: 'cpu',
        deltaQualityLimitationDurations: { none: 0.4, cpu: 0.6 },
        framesSent: 500,
        framesEncoded: 498,
        deltaFramesEncoded: 29,
        bytesSent: 102400,
        retransmittedPacketsSent: 2,
        retransmittedBytesSent: 2048,
        nackCount: 1,
        pliCount: 0,
        senderParameters: {
          requested: { degradationPreference: 'maintain-resolution', maxBitrateKbps: 4500, setParametersStatus: 'applied' },
          readbackStatus: 'available',
          actual: {
            degradationPreference: 'maintain-framerate',
            encodings: [{ maxBitrateKbps: 2000, maxFramerate: 24, scaleResolutionDownBy: 1.5, active: true }]
          }
        }
      }]
    }]
  };

  const fullHtml = renderToStaticMarkup(
    React.createElement(DiagnosticsOverlay, {
      isOpen: true,
      onClose: () => {},
      getDiagnostics: async () => fullStatsData,
      initialData: fullStatsData
    })
  );

  check('UI Rendering: Displays full outbound video telemetry and actual readback difference',
    fullHtml.includes('Enc: VideoToolbox') &&
    fullHtml.includes('3100 kbps / Target: 4200 kbps') &&
    fullHtml.includes('1920x1080 @ 30 fps') &&
    fullHtml.includes('1920x1080 @ 29.5 fps') &&
    fullHtml.includes('14.2 ms/frame') &&
    fullHtml.includes('none 0.40s, cpu 0.60s') &&
    fullHtml.includes('pref=maintain-framerate, [#0 maxBitrate=2000 kbps, maxFps=24, scaleDown=1.5x, active=true]')
  );
  check('UI Rendering: Labels main-thread frame pacing accurately (never OS CPU or GPU utilization)',
    fullHtml.includes('UI Main-Thread Frame Pacing (Overlay Open Only)') &&
    fullHtml.includes('not total host CPU, macOS WindowServer, or GPU utilization')
  );

  const failedReadbackData = {
    ...missingStatsData,
    webrtcPeers: [{
      ...missingStatsData.webrtcPeers[0],
      outboundVideoStreams: [{
        source: 'screen',
        ssrc: 27004,
        senderParameters: {
          requested: { degradationPreference: 'maintain-resolution', maxBitrateKbps: 4500, setParametersStatus: 'applied' },
          readbackStatus: 'failed',
          readbackError: 'Sender transceiver stopped'
        }
      }]
    }]
  };
  const failedHtml = renderToStaticMarkup(
    React.createElement(DiagnosticsOverlay, {
      isOpen: true,
      onClose: () => {},
      getDiagnostics: async () => failedReadbackData,
      initialData: failedReadbackData
    })
  );
  check('UI Rendering: Displays explicit Failed readback state and error message',
    failedHtml.includes('Failed (Sender transceiver stopped)') &&
    failedHtml.includes('pref=maintain-resolution, maxBitrate=4500 kbps (applied)')
  );

  // Verify requestAnimationFrame lifecycle: batched window updates, stall detection, and clean cancellation on close
  const rafQueue = new Map<number, (ts: number) => void>();
  const cancelledIds: number[] = [];
  let nextRafId = 1;
  const pacingSamples: any[] = [];

  const pacingMonitor = startMainThreadFramePacingMonitor({
    requestFrame: (cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      cancelledIds.push(id);
      rafQueue.delete(id);
    },
    windowMs: 1000,
    onSample: (sample) => pacingSamples.push(sample)
  });

  const fireNextFrame = (ts: number) => {
    const first = rafQueue.entries().next();
    if (first.done) return false;
    const [id, cb] = first.value;
    rafQueue.delete(id);
    cb(ts);
    return true;
  };

  check('rAF Monitor: Starts running immediately when opened and schedules 1 initial frame', pacingMonitor.isRunning() && rafQueue.size === 1);
  // Frame timestamps: 16ms steady cadence except 38ms slow frame and 65ms stall before crossing 1000ms
  fireNextFrame(0);
  fireNextFrame(16);
  fireNextFrame(54);  // 38ms (>34ms, <=50ms)
  fireNextFrame(500); // not yet >= 1000ms? wait: keep <=1000ms with small 16ms steps around one 65ms stall
  check('rAF Monitor: Does NOT trigger React state updates before windowMs (avoids per-frame re-renders)', pacingSamples.length === 0);

  // Recreate a crisp 16ms + single 65ms stall window verification cleanly
  pacingMonitor.stop();
  rafQueue.clear();
  cancelledIds.length = 0;
  pacingSamples.length = 0;
  nextRafId = 100;

  const pacingMonitor2 = startMainThreadFramePacingMonitor({
    requestFrame: (cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      cancelledIds.push(id);
      rafQueue.delete(id);
    },
    windowMs: 1000,
    onSample: (sample) => pacingSamples.push(sample)
  });

  const fireNextFrame2 = (ts: number) => {
    const first = rafQueue.entries().next();
    if (first.done) return false;
    const [id, cb] = first.value;
    rafQueue.delete(id);
    cb(ts);
    return true;
  };

  let curTs = 0;
  fireNextFrame2(curTs);
  curTs += 16; fireNextFrame2(curTs);  // 16ms normal
  curTs += 38; fireNextFrame2(curTs);  // 38ms slow (>34ms, <=50ms)
  curTs += 65; fireNextFrame2(curTs);  // 65ms long stall (>34ms & >50ms)
  while (curTs < 980) {
    curTs += 16;
    fireNextFrame2(curTs);
  }
  check('rAF Monitor: Still batches without firing onSample prior to windowMs=1000ms', pacingSamples.length === 0);
  curTs += 25; fireNextFrame2(curTs);  // crosses >=1000ms with normal 25ms frame
  check('rAF Monitor: Emits aggregated sample once window elapses and captures exact slow/stall counts',
    pacingSamples.length === 1 &&
    pacingSamples[0].longStallsOver50ms === 1 &&
    pacingSamples[0].slowFramesOver34ms === 2 &&
    pacingSamples[0].maxFrameMs === 65
  );

  const pendingIdBeforeClose = [...rafQueue.keys()][0];
  const pendingCbBeforeClose = rafQueue.get(pendingIdBeforeClose)!;
  pacingMonitor2.stop();
  check('rAF Monitor: Closing cancels pending requestAnimationFrame callback and stops loop',
    !pacingMonitor2.isRunning() && cancelledIds.includes(pendingIdBeforeClose) && rafQueue.size === 0
  );

  // Even if browser invokes an already-queued callback synchronously after stop(), no sample or re-schedule occurs
  pendingCbBeforeClose(2500);
  check('rAF Monitor: Stale frame callback after stop() does not emit samples or reschedule',
    pacingSamples.length === 1 && rafQueue.size === 0
  );

  mMHost.closeAll(); tMHost.leave();
  mMGuestA.closeAll(); tMGuestA.leave();
  mMGuestB.closeAll(); tMGuestB.leave();

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 28: P2-1 — Transient active:false Does Not Permanently Retire Live SSRC
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [28] Transient active:false vs Genuine Track Retirement (P2-1 Regression)');
  const roomP2 = 'room-diag-p2-fixes';
  const tP2Host = new LocalTransport(roomP2);
  const tP2GuestA = new LocalTransport(roomP2);
  const tP2GuestB = new LocalTransport(roomP2);
  const mP2Host = new MediaManager(tP2Host, dummyIce, () => tP2Host.clientId);

  tP2Host.join({ userId: 'u-p2h', nickname: 'P2Host', avatar: '🌸|#fff', joinedAt: 100 });
  tP2GuestA.join({ userId: 'u-p2a', nickname: 'P2GuestA', avatar: '🦊|#fff', joinedAt: 200 });
  tP2GuestB.join({ userId: 'u-p2b', nickname: 'P2GuestB', avatar: '🐼|#fff', joinedAt: 300 });
  mP2Host.setPeers([tP2GuestA.clientId, tP2GuestB.clientId]);
  await mP2Host.start('screen');
  await sleep(30);

  const pcP2A = getPc(mP2Host, tP2GuestA.clientId);
  const pcP2B = getPc(mP2Host, tP2GuestB.clientId);
  const p2ScreenTrackId = mP2Host.local.screen!.getVideoTracks()[0].id;
  const p2Samples = (mP2Host as any).rtpSamples as Map<string, any>;
  const p2StateA = (mP2Host as any).pcs.get(tP2GuestA.clientId);

  // 1) Baseline active live screen report
  pcP2A.statsReports = new Map([
    ['p2-live', {
      id: 'p2-live',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28001,
      active: true,
      trackIdentifier: p2ScreenTrackId,
      bytesSent: 100_000,
      framesEncoded: 30,
      timestamp: 300_000
    }]
  ]);
  const dP2Base = await mP2Host.getDiagnostics();
  check('P2-1 Transient: Baseline live SSRC 28001 is present',
    dP2Base.find((d) => d.peerId === tP2GuestA.clientId)?.outboundVideoStreams.some((s) => s.ssrc === 28001) === true
  );

  // 2) Live track transiently reports active:false -> hidden for this poll, NOT permanently retired
  pcP2A.statsReports = new Map([
    ['p2-live', {
      id: 'p2-live',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28001,
      active: false,
      trackIdentifier: p2ScreenTrackId,
      bytesSent: 100_000,
      framesEncoded: 30,
      timestamp: 301_000
    }]
  ]);
  const dP2Paused = await mP2Host.getDiagnostics();
  check('P2-1 Transient: Inactive active:false report is excluded while paused',
    dP2Paused.find((d) => d.peerId === tP2GuestA.clientId)?.outboundVideoStreams.some((s) => s.ssrc === 28001) === false
  );
  check('P2-1 Transient: Live track SSRC 28001 is NOT added to retiredSsrcs on transient active:false',
    !p2StateA.retiredSsrcs.has(28001)
  );

  // 3) Same SSRC resumes with active:true + trackIdentifier -> computes clean fresh baseline & next delta
  pcP2A.statsReports = new Map([
    ['p2-live', {
      id: 'p2-live',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28001,
      active: true,
      trackIdentifier: p2ScreenTrackId,
      bytesSent: 200_000,
      framesEncoded: 60,
      timestamp: 302_000
    }]
  ]);
  const dP2ResumedWithId = await mP2Host.getDiagnostics();
  pcP2A.statsReports = new Map([
    ['p2-live', {
      id: 'p2-live',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28001,
      active: true,
      trackIdentifier: p2ScreenTrackId,
      bytesSent: 325_000,
      framesEncoded: 90,
      timestamp: 303_000
    }]
  ]);
  const dP2ResumedDelta = await mP2Host.getDiagnostics();
  const resumedVidWithId = dP2ResumedDelta.find((d) => d.peerId === tP2GuestA.clientId)?.outboundVideoStreams.find((s) => s.ssrc === 28001);
  check('P2-1 Transient: Same SSRC recovers with trackIdentifier and produces valid deltas (1000 kbps / 30 fps)',
    dP2ResumedWithId.find((d) => d.peerId === tP2GuestA.clientId)?.outboundVideoStreams.some((s) => s.ssrc === 28001) === true &&
    resumedVidWithId?.bitrateKbps === 1000 &&
    resumedVidWithId?.encodedFps === 30
  );

  // 4) Transient active:false AGAIN (even when active:false report omits trackIdentifier), followed by resume WITHOUT trackIdentifier or mediaSourceId
  pcP2A.statsReports = new Map([
    ['p2-live', {
      id: 'p2-live',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28001,
      active: false,
      bytesSent: 325_000,
      timestamp: 304_000
    }]
  ]);
  await mP2Host.getDiagnostics();
  pcP2A.statsReports = new Map([
    ['p2-live', {
      id: 'p2-live',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28001,
      active: true,
      // Deliberately omit trackIdentifier and mediaSourceId while screen sender remains active in st.senders
      bytesSent: 450_000,
      framesEncoded: 120,
      timestamp: 305_000
    }]
  ]);
  const dP2ResumedNoId = await mP2Host.getDiagnostics();
  check('P2-1 Transient: Resumed SSRC recovers WITHOUT trackIdentifier/mediaSourceId while internal sender stays active',
    dP2ResumedNoId.find((d) => d.peerId === tP2GuestA.clientId)?.outboundVideoStreams.some((s) => s.ssrc === 28001) === true
  );

  // 5) Genuinely stopped track must STILL filter & retire its SSRCs permanently (while active cam stays unaffected)
  await mP2Host.start('cam');
  await sleep(30);
  const p2CamTrackId = mP2Host.local.cam!.getVideoTracks()[0].id;
  pcP2A.statsReports = new Map([
    ['p2-live-cam', {
      id: 'p2-live-cam',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28002,
      trackIdentifier: p2CamTrackId,
      bytesSent: 100_000,
      timestamp: 306_000
    }],
    ['p2-live', {
      id: 'p2-live',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28001,
      trackIdentifier: p2ScreenTrackId,
      bytesSent: 500_000,
      timestamp: 306_000
    }]
  ]);
  await mP2Host.getDiagnostics();

  // Stop screen while cam keeps running -> 28001 is genuinely retired, and another stopped screen SSRC 28003 with active:false is also retired
  mP2Host.stop('screen');
  pcP2A.statsReports = new Map([
    ['p2-live-cam', {
      id: 'p2-live-cam',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28002,
      trackIdentifier: p2CamTrackId,
      bytesSent: 150_000,
      timestamp: 307_000
    }],
    ['p2-stopped-orphan', {
      id: 'p2-stopped-orphan',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28001,
      bytesSent: 500_000,
      timestamp: 307_000
    }],
    ['p2-stopped-inactive-ssrc', {
      id: 'p2-stopped-inactive-ssrc',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28003,
      active: false,
      trackIdentifier: p2ScreenTrackId,
      bytesSent: 50_000,
      timestamp: 307_000
    }]
  ]);
  const dP2Stopped = await mP2Host.getDiagnostics();
  const stoppedPeerA = dP2Stopped.find((d) => d.peerId === tP2GuestA.clientId)!;
  check('P2-1 Retirement: Stopped track SSRCs (28001 & 28003) are filtered and permanently retired while cam (28002) stays active',
    !stoppedPeerA.outboundVideoStreams.some((s) => s.ssrc === 28001) &&
    !stoppedPeerA.outboundVideoStreams.some((s) => s.ssrc === 28003) &&
    p2StateA.retiredSsrcs.has(28001) &&
    p2StateA.retiredSsrcs.has(28003) &&
    stoppedPeerA.outboundVideoStreams.some((s) => s.ssrc === 28002)
  );

  // Even if 28003 later reappears without active:false or trackIdentifier, retiredSsrcs continues filtering it
  pcP2A.statsReports = new Map([
    ['p2-live-cam', {
      id: 'p2-live-cam',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28002,
      trackIdentifier: p2CamTrackId,
      bytesSent: 200_000,
      timestamp: 308_000
    }],
    ['p2-stopped-zombie-no-ids', {
      id: 'p2-stopped-zombie-no-ids',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 28003,
      bytesSent: 50_000,
      timestamp: 308_000
    }]
  ]);
  const dP2Zombie = await mP2Host.getDiagnostics();
  check('P2-1 Retirement: Stopped SSRC 28003 stays excluded even when later stats omit active:false and trackId',
    !dP2Zombie.find((d) => d.peerId === tP2GuestA.clientId)!.outboundVideoStreams.some((s) => s.ssrc === 28003)
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 29: P2-2 — Simultaneous Active SSRCs Sharing Track ID & Deferred Pruning
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [29] Concurrent Same-Track Active SSRCs & Deferred Pruning (P2-2 Regression)');
  const peerASsrc1Key = `${tP2GuestA.clientId}:outbound:video:29001`;
  const peerASsrc2Key = `${tP2GuestA.clientId}:outbound:video:29002`;
  const peerBSsrcKey = `${tP2GuestB.clientId}:outbound:video:29003`;

  // Tick 1: Two simultaneously active SSRCs (29001 & 29002) referencing the same live cam track via mediaSourceId, plus Peer B (29003)
  pcP2A.statsReports = new Map([
    ['ms-cam-shared', {
      id: 'ms-cam-shared',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: p2CamTrackId,
      width: 1280,
      height: 720,
      framesPerSecond: 30
    }],
    ['out-ssrc-1', {
      id: 'out-ssrc-1',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 29001,
      active: true,
      mediaSourceId: 'ms-cam-shared',
      bytesSent: 1_000_000,
      framesEncoded: 100,
      framesSent: 100,
      totalEncodeTime: 1.0,
      timestamp: 400_000
    }],
    ['out-ssrc-2', {
      id: 'out-ssrc-2',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 29002,
      active: true,
      mediaSourceId: 'ms-cam-shared',
      bytesSent: 400_000,
      framesEncoded: 50,
      framesSent: 50,
      totalEncodeTime: 0.2,
      timestamp: 400_000
    }]
  ]);
  pcP2B.statsReports = new Map([
    ['ms-cam-b', {
      id: 'ms-cam-b',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: p2CamTrackId
    }],
    ['out-ssrc-b', {
      id: 'out-ssrc-b',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 29003,
      active: true,
      mediaSourceId: 'ms-cam-b',
      bytesSent: 500_000,
      framesEncoded: 60,
      framesSent: 60,
      totalEncodeTime: 0.6,
      timestamp: 400_000
    }]
  ]);

  const dMultiSsrc1 = await mP2Host.getDiagnostics();
  const mSsrcPeerA1 = dMultiSsrc1.find((d) => d.peerId === tP2GuestA.clientId)!;
  check('P2-2 Concurrent SSRC: Both SSRCs sharing trackId survive baseline polling pass',
    mSsrcPeerA1.outboundVideoStreams.some((s) => s.ssrc === 29001) &&
    mSsrcPeerA1.outboundVideoStreams.some((s) => s.ssrc === 29002) &&
    p2Samples.has(peerASsrc1Key) &&
    p2Samples.has(peerASsrc2Key) &&
    p2Samples.has(peerBSsrcKey)
  );

  // Tick 2 (+1000ms): Both SSRCs stay active with distinct bitrates/fps/encodeTimes
  pcP2A.statsReports = new Map([
    ['ms-cam-shared', {
      id: 'ms-cam-shared',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: p2CamTrackId,
      width: 1280,
      height: 720,
      framesPerSecond: 30
    }],
    ['out-ssrc-1', {
      id: 'out-ssrc-1',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 29001,
      active: true,
      mediaSourceId: 'ms-cam-shared',
      bytesSent: 1_125_000, // +125KB => 1000 kbps
      framesEncoded: 130,   // +30 frames => 30 fps
      framesSent: 130,
      totalEncodeTime: 1.3, // +0.30s / 30 => 10.0 ms
      timestamp: 401_000
    }],
    ['out-ssrc-2', {
      id: 'out-ssrc-2',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 29002,
      active: true,
      mediaSourceId: 'ms-cam-shared',
      bytesSent: 462_500,   // +62.5KB => 500 kbps
      framesEncoded: 65,    // +15 frames => 15 fps
      framesSent: 65,
      totalEncodeTime: 0.26,// +0.06s / 15 => 4.0 ms
      timestamp: 401_000
    }]
  ]);
  pcP2B.statsReports = new Map([
    ['ms-cam-b', {
      id: 'ms-cam-b',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: p2CamTrackId
    }],
    ['out-ssrc-b', {
      id: 'out-ssrc-b',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 29003,
      active: true,
      mediaSourceId: 'ms-cam-b',
      bytesSent: 750_000,   // +250KB => 2000 kbps
      framesEncoded: 90,
      framesSent: 90,
      totalEncodeTime: 0.9,
      timestamp: 401_000
    }]
  ]);

  const dMultiSsrc2 = await mP2Host.getDiagnostics();
  const ssrc1Diag = dMultiSsrc2.find((d) => d.peerId === tP2GuestA.clientId)?.outboundVideoStreams.find((s) => s.ssrc === 29001);
  const ssrc2Diag = dMultiSsrc2.find((d) => d.peerId === tP2GuestA.clientId)?.outboundVideoStreams.find((s) => s.ssrc === 29002);
  const ssrcBDiag = dMultiSsrc2.find((d) => d.peerId === tP2GuestB.clientId)?.outboundVideoStreams.find((s) => s.ssrc === 29003);

  check('P2-2 Concurrent SSRC: SSRC 29001 retains sample history & calculates exact deltas (1000 kbps / 30 fps / 10 ms)',
    ssrc1Diag?.bitrateKbps === 1000 && ssrc1Diag?.encodedFps === 30 && ssrc1Diag?.avgEncodeTimeMs === 10
  );
  check('P2-2 Concurrent SSRC: SSRC 29002 retains independent history & calculates exact deltas (500 kbps / 15 fps / 4 ms)',
    ssrc2Diag?.bitrateKbps === 500 && ssrc2Diag?.encodedFps === 15 && ssrc2Diag?.avgEncodeTimeMs === 4
  );
  check('P2-2 Concurrent SSRC: Peer B sample isolated & unaffected (2000 kbps)', ssrcBDiag?.bitrateKbps === 2000);

  // Tick 3 (+1000ms): SSRC 29002 disappears from Peer A's reports; 29002 must be pruned while 29001 & Peer B 29003 survive cleanly
  pcP2A.statsReports = new Map([
    ['ms-cam-shared', {
      id: 'ms-cam-shared',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: p2CamTrackId
    }],
    ['out-ssrc-1', {
      id: 'out-ssrc-1',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 29001,
      active: true,
      mediaSourceId: 'ms-cam-shared',
      bytesSent: 1_250_000, // +125KB => 1000 kbps
      framesEncoded: 160,   // +30 frames => 30 fps
      framesSent: 160,
      totalEncodeTime: 1.6,
      timestamp: 402_000
    }]
  ]);
  pcP2B.statsReports = new Map([
    ['ms-cam-b', {
      id: 'ms-cam-b',
      type: 'media-source',
      kind: 'video',
      trackIdentifier: p2CamTrackId
    }],
    ['out-ssrc-b', {
      id: 'out-ssrc-b',
      type: 'outbound-rtp',
      kind: 'video',
      ssrc: 29003,
      active: true,
      mediaSourceId: 'ms-cam-b',
      bytesSent: 1_000_000, // +250KB => 2000 kbps
      framesEncoded: 120,
      framesSent: 120,
      totalEncodeTime: 1.2,
      timestamp: 402_000
    }]
  ]);

  const dMultiSsrc3 = await mP2Host.getDiagnostics();
  const ssrc1AfterPrune = dMultiSsrc3.find((d) => d.peerId === tP2GuestA.clientId)?.outboundVideoStreams.find((s) => s.ssrc === 29001);
  const ssrcBAfterPrune = dMultiSsrc3.find((d) => d.peerId === tP2GuestB.clientId)?.outboundVideoStreams.find((s) => s.ssrc === 29003);

  check('P2-2 Deferred Pruning: Disappeared SSRC 29002 sample & aux map entry are pruned while active SSRC survives',
    !p2Samples.has(peerASsrc2Key) &&
    !p2StateA.ssrcTrackMap.has(29002) &&
    p2StateA.ssrcTrackMap.has(29001) &&
    p2Samples.has(peerASsrc1Key) &&
    p2Samples.has(peerBSsrcKey)
  );
  check('P2-2 Deferred Pruning: Remaining SSRC 29001 & isolated Peer B 29003 keep valid continuous deltas',
    ssrc1AfterPrune?.bitrateKbps === 1000 && ssrc1AfterPrune?.encodedFps === 30 && ssrcBAfterPrune?.bitrateKbps === 2000
  );

  // Stop cam -> all remaining cam SSRC samples cleaned up across peers
  mP2Host.stop('cam');
  check('P2-2 Deferred Pruning: Stopping track purges all remaining multi-peer SSRC samples for that track',
    !p2Samples.has(peerASsrc1Key) && !p2Samples.has(peerASsrc2Key) && !p2Samples.has(peerBSsrcKey)
  );

  mP2Host.closeAll(); tP2Host.leave(); tP2GuestA.leave(); tP2GuestB.leave();

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 30: Auxiliary SSRC Identity Survival When Screen Pauses Then Stops (Cam Active)
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n▶ [30] Auxiliary SSRC Identity Survival After active:false Sample Deletion & Peer Teardown');
  const room30 = 'room-diag-ssrc-aux';
  const t30Host = new LocalTransport(room30);
  const t30GuestA = new LocalTransport(room30);
  const t30GuestB = new LocalTransport(room30);
  const m30Host = new MediaManager(t30Host, dummyIce, () => t30Host.clientId);

  t30Host.join({ userId: 'u-30h', nickname: 'Host30', avatar: '🌸|#fff', joinedAt: 100 });
  t30GuestA.join({ userId: 'u-30a', nickname: 'Guest30A', avatar: '🦊|#fff', joinedAt: 200 });
  t30GuestB.join({ userId: 'u-30b', nickname: 'Guest30B', avatar: '🐼|#fff', joinedAt: 300 });
  m30Host.setPeers([t30GuestA.clientId, t30GuestB.clientId]);
  await m30Host.start('screen');
  await m30Host.start('cam');
  await sleep(30);

  const pc30A = getPc(m30Host, t30GuestA.clientId);
  const pc30B = getPc(m30Host, t30GuestB.clientId);
  const s30ScreenVidTrackId = m30Host.local.screen!.getVideoTracks()[0].id;
  const s30CamVidTrackId = m30Host.local.cam!.getVideoTracks()[0].id;
  const samples30 = (m30Host as any).rtpSamples as Map<string, any>;
  const state30A = (m30Host as any).pcs.get(t30GuestA.clientId);
  const state30B = (m30Host as any).pcs.get(t30GuestB.clientId);

  // 1) Screen and cam both active across Peer A and Peer B
  pc30A.statsReports = new Map([
    ['ms-30-scr', { id: 'ms-30-scr', type: 'media-source', kind: 'video', trackIdentifier: s30ScreenVidTrackId }],
    ['ms-30-cam', { id: 'ms-30-cam', type: 'media-source', kind: 'video', trackIdentifier: s30CamVidTrackId }],
    ['out-30-scr-a', {
      id: 'out-30-scr-a', type: 'outbound-rtp', kind: 'video',
      ssrc: 30001, active: true, mediaSourceId: 'ms-30-scr',
      bytesSent: 500_000, framesEncoded: 60, timestamp: 500_000
    }],
    ['out-30-cam-a', {
      id: 'out-30-cam-a', type: 'outbound-rtp', kind: 'video',
      ssrc: 30002, active: true, mediaSourceId: 'ms-30-cam',
      bytesSent: 200_000, framesEncoded: 30, timestamp: 500_000
    }]
  ]);
  pc30B.statsReports = new Map([
    ['ms-30-scr-b', { id: 'ms-30-scr-b', type: 'media-source', kind: 'video', trackIdentifier: s30ScreenVidTrackId }],
    ['ms-30-cam-b', { id: 'ms-30-cam-b', type: 'media-source', kind: 'video', trackIdentifier: s30CamVidTrackId }],
    ['out-30-scr-b', {
      id: 'out-30-scr-b', type: 'outbound-rtp', kind: 'video',
      ssrc: 30011, active: true, mediaSourceId: 'ms-30-scr-b',
      bytesSent: 400_000, framesEncoded: 60, timestamp: 500_000
    }],
    ['out-30-cam-b', {
      id: 'out-30-cam-b', type: 'outbound-rtp', kind: 'video',
      ssrc: 30012, active: true, mediaSourceId: 'ms-30-cam-b',
      bytesSent: 150_000, framesEncoded: 30, timestamp: 500_000
    }]
  ]);
  await m30Host.getDiagnostics();
  check('Aux SSRC Map: Records active screen & cam SSRCs per peer in ssrcTrackMap',
    state30A.ssrcTrackMap.get(30001)?.trackId === s30ScreenVidTrackId &&
    state30A.ssrcTrackMap.get(30002)?.trackId === s30CamVidTrackId &&
    state30B.ssrcTrackMap.get(30011)?.trackId === s30ScreenVidTrackId &&
    state30B.ssrcTrackMap.get(30012)?.trackId === s30CamVidTrackId
  );

  // 2) Peer A screen SSRC 30001 reports active:false (causing its RTP sample to be deleted); Peer B stays active
  pc30A.statsReports = new Map([
    ['out-30-scr-a', {
      id: 'out-30-scr-a', type: 'outbound-rtp', kind: 'video',
      ssrc: 30001, active: false,
      bytesSent: 500_000, timestamp: 501_000
    }],
    ['ms-30-cam', { id: 'ms-30-cam', type: 'media-source', kind: 'video', trackIdentifier: s30CamVidTrackId }],
    ['out-30-cam-a', {
      id: 'out-30-cam-a', type: 'outbound-rtp', kind: 'video',
      ssrc: 30002, active: true, mediaSourceId: 'ms-30-cam',
      bytesSent: 262_500, framesEncoded: 54, timestamp: 501_000
    }]
  ]);
  pc30B.statsReports = new Map([
    ['ms-30-scr-b', { id: 'ms-30-scr-b', type: 'media-source', kind: 'video', trackIdentifier: s30ScreenVidTrackId }],
    ['ms-30-cam-b', { id: 'ms-30-cam-b', type: 'media-source', kind: 'video', trackIdentifier: s30CamVidTrackId }],
    ['out-30-scr-b', {
      id: 'out-30-scr-b', type: 'outbound-rtp', kind: 'video',
      ssrc: 30011, active: true, mediaSourceId: 'ms-30-scr-b',
      bytesSent: 525_000, framesEncoded: 90, timestamp: 501_000
    }],
    ['out-30-cam-b', {
      id: 'out-30-cam-b', type: 'outbound-rtp', kind: 'video',
      ssrc: 30012, active: true, mediaSourceId: 'ms-30-cam-b',
      bytesSent: 212_500, framesEncoded: 54, timestamp: 501_000
    }]
  ]);
  const d30Paused = await m30Host.getDiagnostics();
  const d30PausedB = d30Paused.find((d) => d.peerId === t30GuestB.clientId)!;
  check('Aux SSRC Map: active:false deletes Peer A screen RTP sample while retaining ssrcTrackMap & not retiring live 30001',
    !samples30.has(`${t30GuestA.clientId}:outbound:video:30001`) &&
    state30A.ssrcTrackMap.get(30001)?.trackId === s30ScreenVidTrackId &&
    !state30A.retiredSsrcs.has(30001) &&
    d30PausedB.outboundVideoStreams.some((s) => s.ssrc === 30011) &&
    d30PausedB.outboundVideoStreams.find((s) => s.ssrc === 30011)?.bitrateKbps === 1000
  );

  // 3) Stop screen BEFORE another active report arrives (cam continues running!)
  m30Host.stop('screen');
  check('Aux SSRC Map: Stopping screen retires 30001 despite prior sample deletion and cleans screen entries from ssrcTrackMap',
    state30A.retiredSsrcs.has(30001) &&
    !state30A.ssrcTrackMap.has(30001) &&
    state30A.ssrcTrackMap.has(30002) &&
    state30B.retiredSsrcs.has(30011) &&
    !state30B.ssrcTrackMap.has(30011) &&
    state30B.ssrcTrackMap.has(30012)
  );

  // 4) Residual screen reports (both with active:false and with omitted active/trackId) must be filtered while cam continues unaffected
  pc30A.statsReports = new Map([
    ['out-30-scr-residual-inactive', {
      id: 'out-30-scr-residual-inactive', type: 'outbound-rtp', kind: 'video',
      ssrc: 30001, active: false,
      bytesSent: 500_000, timestamp: 502_000
    }],
    ['out-30-scr-residual-unlabeled', {
      id: 'out-30-scr-residual-unlabeled', type: 'outbound-rtp', kind: 'video',
      ssrc: 30001, // Replayed without active:false or trackId/mediaSourceId
      bytesSent: 500_000, timestamp: 502_000
    }],
    ['ms-30-cam', { id: 'ms-30-cam', type: 'media-source', kind: 'video', trackIdentifier: s30CamVidTrackId }],
    ['out-30-cam-a', {
      id: 'out-30-cam-a', type: 'outbound-rtp', kind: 'video',
      ssrc: 30002, active: true, mediaSourceId: 'ms-30-cam',
      bytesSent: 325_000, framesEncoded: 78, timestamp: 502_000
    }]
  ]);
  const d30AfterStop = await m30Host.getDiagnostics();
  const peerA30Streams = d30AfterStop.find((d) => d.peerId === t30GuestA.clientId)!.outboundVideoStreams;
  const peerACam = peerA30Streams.find((s) => s.ssrc === 30002);
  check('Aux SSRC Map: Filters residual unlabelled stopped screen SSRC 30001 while Peer A cam keeps computing deltas (500 kbps / 24 fps)',
    peerA30Streams.length === 1 &&
    !peerA30Streams.some((s) => s.ssrc === 30001) &&
    peerACam?.source === 'cam' &&
    peerACam?.bitrateKbps === 500 &&
    peerACam?.encodedFps === 24
  );

  // 5) Peer teardown clears Peer B auxiliary maps completely without affecting Peer A
  m30Host.setPeers([t30GuestA.clientId]);
  check('Aux SSRC Map: Peer teardown clears dropped peer ssrcTrackMap & retired sets while preserving remaining peer',
    state30B.ssrcTrackMap.size === 0 &&
    state30B.retiredSsrcs.size === 0 &&
    state30B.retiredTrackIds.size === 0 &&
    state30B.retiredMediaTypes.size === 0 &&
    state30A.ssrcTrackMap.has(30002) &&
    state30A.retiredSsrcs.has(30001)
  );

  m30Host.closeAll();
  check('Aux SSRC Map: closeAll clears all remaining peer auxiliary maps and samples',
    state30A.ssrcTrackMap.size === 0 &&
    state30A.retiredSsrcs.size === 0 &&
    samples30.size === 0
  );
  t30Host.leave(); t30GuestA.leave(); t30GuestB.leave();

  console.log('\n════════════════════════════════════════════════════════════════');
  console.log(`  DIAGNOSTICS TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('════════════════════════════════════════════════════════════════\n');

  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error('Fatal test error:', e);
  process.exit(1);
});
