import type { Transport } from '../realtime/transport';
import type { ConnStatus } from '../lib/types';

export interface MediaManagerOptions {
  disconnectGraceMs?: number;
  maxRecoveryAttempts?: number;
  recoverRequestCooldownMs?: number;
  now?: () => number;
}

export type MediaKind = 'mic' | 'cam' | 'screen';
export interface RemoteMedia { mic?: MediaStream; cam?: MediaStream; screen?: MediaStream }
export type ScreenAudioStatus = 'active' | 'muted' | 'ended' | 'missing' | 'failed';

export interface ScreenAudioDiagnostics {
  browser: string;
  displaySurface?: string;
  hasAudioTrack: boolean;
  audioStatus: ScreenAudioStatus;
  transmissionState: 'transmitting' | 'connecting' | 'local-only' | 'none';
  videoTracksCount: number;
  audioTracksCount: number;
  videoTrackState?: string;
  audioTrackState?: string;
  audioTrackMuted?: boolean;
  addedToPeers: boolean;
  peersCount: number;
  eventsLog: Array<{ timestamp: number; type: string; detail?: string }>;
}

export interface InboundVideoDiagnostic {
  trackId?: string;
  source: MediaSourceLabel;
  ssrc?: number;
  bytesReceived?: number;
  bitrateKbps?: number;
  framesReceived?: number;
  framesDecoded?: number;
  framesDropped?: number;
  frameWidth?: number;
  frameHeight?: number;
  framesPerSecond?: number;
  packetsReceived?: number;
  packetsLost?: number;
  packetLossPct?: number;
  frameDropRatioPct?: number;
  jitter?: number;
  jitterBufferDelay?: number;
  jitterBufferEmittedCount?: number;
  avgJitterBufferDelayMs?: number;
  keyframesDecoded?: number;
  nackCount?: number;
  pliCount?: number;
  codec?: string;
  decoderImplementation?: string;
  totalDecodeTime?: number;
  avgDecodeTimeMs?: number;
  dropSamplingWindowMs?: number;
}

export interface SenderEncodingDiagnostic {
  maxBitrate?: number;
  maxBitrateKbps?: number;
  maxFramerate?: number;
  scaleResolutionDownBy?: number;
  active?: boolean;
}

export interface RequestedSenderParameters {
  degradationPreference?: string;
  maxBitrate?: number;
  maxBitrateKbps?: number;
  setParametersStatus?: 'none' | 'pending' | 'applied' | 'rejected' | 'unsupported';
  setParametersError?: string;
}

export interface SenderParametersDiagnostic {
  requested?: RequestedSenderParameters;
  readbackStatus: 'available' | 'unavailable' | 'failed';
  readbackError?: string;
  actual?: {
    degradationPreference?: string;
    encodings: SenderEncodingDiagnostic[];
  };
}

export interface OutboundVideoDiagnostic {
  trackId?: string;
  source: MediaSourceLabel;
  ssrc?: number;
  active?: boolean;
  bytesSent?: number;
  bitrateKbps?: number;
  targetBitrateKbps?: number;
  framesEncoded?: number;
  framesSent?: number;
  deltaFramesEncoded?: number;
  deltaFramesSent?: number;
  encodedFps?: number;
  frameWidth?: number;
  frameHeight?: number;
  framesPerSecond?: number;
  captureWidth?: number;
  captureHeight?: number;
  captureFps?: number;
  qualityLimitationReason?: string;
  qualityLimitationDurations?: Record<string, number>;
  deltaQualityLimitationDurations?: Record<string, number>;
  totalEncodeTime?: number;
  deltaTotalEncodeTime?: number;
  avgEncodeTimeMs?: number;
  retransmittedBytesSent?: number;
  retransmittedPacketsSent?: number;
  nackCount?: number;
  pliCount?: number;
  codec?: string;
  encoderImplementation?: string;
  senderParameters?: SenderParametersDiagnostic;
}

export interface InboundAudioDiagnostic {
  trackId?: string;
  source: MediaSourceLabel;
  ssrc?: number;
  bytesReceived?: number;
  bitrateKbps?: number;
  packetsReceived?: number;
  packetsLost?: number;
  packetLossPct?: number;
  jitter?: number;
  jitterBufferDelay?: number;
  jitterBufferEmittedCount?: number;
  avgJitterBufferDelayMs?: number;
  audioLevel?: number;
  totalAudioEnergy?: number;
  totalSamplesDuration?: number;
  concealedSamples?: number;
  silentConcealedSamples?: number;
  concealedSamplesRatioPct?: number;
  concealmentUnavailableReason?: string;
  sampleRate?: number;
  codec?: string;
  roundTripTimeMs?: number;
  trackMuted?: boolean;
  trackEnabled?: boolean;
  audioActive?: boolean;
  audioStatus?: 'muted' | 'active' | 'silent' | 'unknown';
}

export interface OutboundAudioDiagnostic {
  trackId?: string;
  source: MediaSourceLabel;
  ssrc?: number;
  bytesSent?: number;
  bitrateKbps?: number;
  packetsSent?: number;
  retransmittedPacketsSent?: number;
  nackCount?: number;
  audioLevel?: number;
  totalAudioEnergy?: number;
  codec?: string;
  targetBitrateKbps?: number;
  trackMuted?: boolean;
  trackEnabled?: boolean;
  audioActive?: boolean;
  audioStatus?: 'muted' | 'active' | 'silent' | 'unknown';
}

export interface SelectedCandidatePairDiagnostic {
  pairId?: string;
  state?: string;
  selectionConfidence?: 'authoritative' | 'explicit' | 'uncertain';
  localCandidateType?: string;
  remoteCandidateType?: string;
  protocol?: string;
  isRelay: boolean;
  selectedPair: string;
  currentRoundTripTimeMs?: number;
  availableOutgoingBitrateKbps?: number;
  availableIncomingBitrateKbps?: number;
  bytesSent?: number;
  bytesReceived?: number;
}

export type MediaSourceLabel = 'screen' | 'cam' | 'mic' | 'screen-audio' | 'unknown';

export interface PeerDiagnostic {
  peerId: string;
  connectionState: RTCPeerConnectionState;
  iceConnectionState: RTCIceConnectionState;
  iceGatheringState: RTCIceGatheringState;
  signalingState: RTCSignalingState;
  isRelay: boolean;
  localCandidateType?: string;
  remoteCandidateType?: string;
  selectedPair?: string;
  bytesReceived?: number;
  bytesSent?: number;
  candidatePair?: SelectedCandidatePairDiagnostic;
  inboundVideo?: InboundVideoDiagnostic;
  outboundVideo?: OutboundVideoDiagnostic;
  inboundAudio?: InboundAudioDiagnostic;
  outboundAudio?: OutboundAudioDiagnostic;
  inboundVideoStreams: InboundVideoDiagnostic[];
  outboundVideoStreams: OutboundVideoDiagnostic[];
  inboundAudioStreams: InboundAudioDiagnostic[];
  outboundAudioStreams: OutboundAudioDiagnostic[];
}

export interface TrackSender {
  sender: RTCRtpSender;
  trackId: string;
  kind: MediaKind;
  mediaType: 'audio' | 'video';
  requestedParams?: RequestedSenderParameters;
}

interface PeerState {
  pc: RTCPeerConnection; polite: boolean; makingOffer: boolean; ignoreOffer: boolean;
  senders: Map<MediaKind, TrackSender[]>;
  candidateQueue: RTCIceCandidateInit[];
  retiredTrackIds: Set<string>;
  retiredSsrcs: Set<number>;
  retiredMediaTypes: Set<'audio' | 'video'>;
  ssrcTrackMap: Map<number, { trackId?: string; mediaKind?: MediaKind; mediaType: 'audio' | 'video' }>;
  generation: number;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  recoveryAttempts: number;
  recoveryPromise: Promise<void> | null;
  recoveryEpoch: number | null;
  stage1PendingEpoch: number | null;
  initialOfferPendingEpoch: number | null;
  needsInitialOffer: boolean;
  initialOfferInterrupts: number;
  lastOfferOutcome: 'sent' | 'collision' | 'aborted' | 'failed' | null;
  lastOfferEpoch: number | null;
  makingOfferDepth: number;
  remoteOfferEpoch: number;
}

export interface RtpSampleRecord {
  timestamp: number;
  peerId?: string;
  direction?: 'inbound' | 'outbound';
  mediaType?: 'audio' | 'video';
  mediaKind?: MediaKind;
  trackId?: string;
  ssrc?: number;
  bytes?: number;
  packets?: number;
  packetsLost?: number;
  framesDecoded?: number;
  framesDropped?: number;
  framesReceived?: number;
  framesSent?: number;
  framesEncoded?: number;
  jitterBufferDelay?: number;
  jitterBufferEmittedCount?: number;
  totalSamplesDuration?: number;
  concealedSamples?: number;
  totalDecodeTime?: number;
  totalEncodeTime?: number;
  qualityLimitationDurations?: Record<string, number>;
  audioEnergy?: number;
}

const num = (v: any): number | undefined => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const nonNegNum = (v: any): number | undefined => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
const str = (v: any): string | undefined => typeof v === 'string' && v.trim() ? v.trim() : undefined;

function validSampleWindowMs(curTs: number, prev: RtpSampleRecord | undefined): number | undefined {
  if (!prev) return undefined;
  const deltaMs = curTs - prev.timestamp;
  if (!Number.isFinite(deltaMs) || deltaMs < 200 || deltaMs > 10000) return undefined;
  return deltaMs;
}

function computeNonNegDelta(cur: number | undefined, prevVal: number | undefined): number | undefined {
  if (cur === undefined || prevVal === undefined) return undefined;
  if (!Number.isFinite(cur) || !Number.isFinite(prevVal) || cur < 0 || prevVal < 0) return undefined;
  const delta = cur - prevVal;
  if (!Number.isFinite(delta) || delta < 0) return undefined;
  return delta;
}

function parseQualityLimitationDurations(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const parsed: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    const clean = nonNegNum(val);
    if (clean !== undefined) parsed[key] = clean;
  }
  return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function computeQualityLimitationDeltas(
  cur: Record<string, number> | undefined,
  prev: Record<string, number> | undefined,
  deltaMs: number | undefined
): Record<string, number> | undefined {
  if (!cur || !prev || deltaMs === undefined) return undefined;
  const deltas: Record<string, number> = {};
  for (const [key, curVal] of Object.entries(cur)) {
    const prevVal = prev[key];
    if (prevVal === undefined) continue;
    const d = computeNonNegDelta(curVal, prevVal);
    if (d === undefined) return undefined; // Counter reset or invalid value invalidates the delta snapshot
    deltas[key] = Number(d.toFixed(3));
  }
  return Object.keys(deltas).length > 0 ? deltas : undefined;
}

function computeBitrateKbps(
  curBytes: number | undefined,
  curTs: number,
  prev: RtpSampleRecord | undefined
): number | undefined {
  if (curBytes === undefined || !prev || prev.bytes === undefined) return undefined;
  const deltaMs = validSampleWindowMs(curTs, prev);
  if (deltaMs === undefined) return undefined;
  const deltaBytes = computeNonNegDelta(curBytes, prev.bytes);
  if (deltaBytes === undefined) return undefined; // Counter reset or renegotiation
  return Math.round(((deltaBytes * 8) / (deltaMs / 1000)) / 1000);
}

function computeLossPct(
  curPackets: number | undefined,
  curLost: number | undefined,
  prev: RtpSampleRecord | undefined
): number | undefined {
  if (curPackets === undefined || curLost === undefined || !prev || prev.packets === undefined || prev.packetsLost === undefined) {
    return undefined;
  }
  const deltaPackets = curPackets - prev.packets;
  const deltaLost = curLost - prev.packetsLost;
  if (deltaPackets < 0 || deltaLost < 0) return undefined;
  const total = deltaPackets + deltaLost;
  if (total <= 0) return 0;
  return Number(((deltaLost / total) * 100).toFixed(1));
}

function computeDropRatioPct(
  curDecoded: number | undefined,
  curDropped: number | undefined,
  prev: RtpSampleRecord | undefined
): number | undefined {
  if (curDecoded === undefined || curDropped === undefined || !prev || prev.framesDecoded === undefined || prev.framesDropped === undefined) {
    return undefined;
  }
  const deltaDecoded = curDecoded - prev.framesDecoded;
  const deltaDropped = curDropped - prev.framesDropped;
  if (deltaDecoded < 0 || deltaDropped < 0) return undefined;
  const total = deltaDecoded + deltaDropped;
  if (total <= 0) return 0;
  return Number(((deltaDropped / total) * 100).toFixed(1));
}

function computeAvgJitterBufferDelayMs(
  curDelay: number | undefined,
  curEmitted: number | undefined,
  prev: RtpSampleRecord | undefined
): number | undefined {
  if (curDelay === undefined || curEmitted === undefined) return undefined;
  if (prev && prev.jitterBufferDelay !== undefined && prev.jitterBufferEmittedCount !== undefined) {
    const deltaDelay = curDelay - prev.jitterBufferDelay;
    const deltaEmitted = curEmitted - prev.jitterBufferEmittedCount;
    if (deltaEmitted > 0 && deltaDelay >= 0) {
      return Math.round((deltaDelay / deltaEmitted) * 1000);
    }
  }
  if (curEmitted > 0 && curDelay >= 0) {
    return Math.round((curDelay / curEmitted) * 1000);
  }
  return undefined;
}

function formatCodecInfo(codecId: string | undefined, codecMap: Map<string, any>): string | undefined {
  if (!codecId || !codecMap.has(codecId)) return undefined;
  const c = codecMap.get(codecId)!;
  if (!c.mimeType) return undefined;
  const cleanMime = c.mimeType.replace(/^(video|audio)\//i, '').toUpperCase();
  const parts = [cleanMime];
  if (c.clockRate) parts.push(`${c.clockRate / 1000}kHz`);
  if (c.channels && c.channels > 1) parts.push(`${c.channels}ch`);
  if (c.sdpFmtpLine) {
    const profMatch = c.sdpFmtpLine.match(/profile-level-id=([a-fA-F0-9]+)/);
    if (profMatch) parts.push(`profile ${profMatch[1]}`);
  }
  return parts.join(' • ');
}

function findMediaSourceReport(report: any, getReport: (id: string) => any): any | undefined {
  const mediaSourceId = str(report?.mediaSourceId);
  if (!mediaSourceId) return undefined;
  const ms = getReport(mediaSourceId);
  if (!ms || (ms.type && ms.type !== 'media-source')) return undefined;
  return ms;
}

function resolveOutboundTrackId(report: any, mediaSource?: any): string | undefined {
  return str(report?.trackIdentifier)
    ?? str(report?.trackId)
    ?? str(mediaSource?.trackIdentifier)
    ?? str(mediaSource?.trackId);
}

function mapMediaKindToLabel(mediaKind: MediaKind, mediaType: 'audio' | 'video'): MediaSourceLabel {
  if (mediaKind === 'screen') return mediaType === 'audio' ? 'screen-audio' : 'screen';
  if (mediaKind === 'mic') return 'mic';
  if (mediaKind === 'cam') return 'cam';
  return 'unknown';
}

function classifyOutboundSource(
  report: any,
  kind: 'audio' | 'video',
  st: PeerState,
  resolvedTrackId?: string
): MediaSourceLabel {
  const tid = resolvedTrackId ?? resolveOutboundTrackId(report);
  for (const [mediaKind, senders] of st.senders.entries()) {
    for (const ts of senders) {
      if (tid && (ts.trackId === tid || (ts.sender && (ts.sender as any).track?.id === tid))) {
        return mapMediaKindToLabel(mediaKind, ts.mediaType);
      }
    }
  }
  const matchingSenders: Array<{ mediaKind: MediaKind; mediaType: 'audio' | 'video' }> = [];
  for (const [mediaKind, senders] of st.senders.entries()) {
    for (const ts of senders) {
      if (ts.mediaType === kind) matchingSenders.push({ mediaKind, mediaType: ts.mediaType });
    }
  }
  if (matchingSenders.length === 1) {
    const s = matchingSenders[0];
    return mapMediaKindToLabel(s.mediaKind, s.mediaType);
  }
  return 'unknown';
}

interface ActiveOutboundIdentity {
  activeTrackIds: Set<string>;
  activeSendersOfType: TrackSender[];
  hasPcSenders: boolean;
  activePcSendersOfType: any[];
}

function collectActiveOutboundIdentity(
  st: PeerState,
  mediaType: 'audio' | 'video',
  localStreams: Partial<Record<MediaKind, MediaStream>>
): ActiveOutboundIdentity {
  const activeTrackIds = new Set<string>();
  const activeSendersOfType: TrackSender[] = [];

  for (const senders of st.senders.values()) {
    for (const ts of senders) {
      if (ts.mediaType !== mediaType) continue;
      const trackState = (ts.sender as any)?.track?.readyState;
      if (trackState === 'ended') continue;
      activeSendersOfType.push(ts);
      if (ts.trackId) activeTrackIds.add(ts.trackId);
      const senderTrackId = str((ts.sender as any)?.track?.id);
      if (senderTrackId) activeTrackIds.add(senderTrackId);
    }
  }

  let hasPcSenders = false;
  const activePcSendersOfType: any[] = [];
  if (typeof (st.pc as any)?.getSenders === 'function') {
    hasPcSenders = true;
    try {
      const pcSenders = (st.pc as any).getSenders() || [];
      for (const s of pcSenders) {
        if (!s?.track) continue;
        if (s.track.kind === mediaType && s.track.readyState !== 'ended') {
          activePcSendersOfType.push(s);
          if (str(s.track.id)) activeTrackIds.add(s.track.id);
        }
      }
    } catch {
      // Ignore getSenders() error on transitional PeerConnection states
    }
  }

  // Also include local live tracks matching mediaType
  for (const stream of Object.values(localStreams)) {
    if (!stream) continue;
    const tracks = mediaType === 'video' ? stream.getVideoTracks() : stream.getAudioTracks();
    for (const t of tracks) {
      if (t.readyState !== 'ended' && str(t.id)) {
        activeTrackIds.add(t.id);
      }
    }
  }

  return { activeTrackIds, activeSendersOfType, hasPcSenders, activePcSendersOfType };
}

function isStaleOutboundReport(
  report: any,
  resolvedTrackId: string | undefined,
  curSsrc: number | undefined,
  st: PeerState,
  identity: ActiveOutboundIdentity,
  mediaType: 'audio' | 'video'
): boolean {
  if (report?.active === false) return true;

  if (resolvedTrackId) {
    if (identity.activeTrackIds.has(resolvedTrackId)) {
      if (curSsrc !== undefined) st.retiredSsrcs.delete(curSsrc);
      return false;
    }
    if (st.retiredTrackIds.has(resolvedTrackId)) return true;
    if (identity.activeSendersOfType.length > 0 || identity.hasPcSenders || st.retiredMediaTypes.has(mediaType)) {
      return true;
    }
    return false;
  }

  // Optional track identifiers omitted: only filter when reliably known stale
  if (curSsrc !== undefined && st.retiredSsrcs.has(curSsrc)) return true;
  if (identity.hasPcSenders && identity.activePcSendersOfType.length === 0 && identity.activeSendersOfType.length === 0) {
    return true;
  }
  if (st.retiredMediaTypes.has(mediaType) && identity.activeSendersOfType.length === 0) {
    return true;
  }
  return false;
}

function shouldRetireOutboundSsrc(
  resolvedTrackId: string | undefined,
  prevSample: RtpSampleRecord | undefined,
  knownSsrcMeta: { trackId?: string; mediaKind?: MediaKind; mediaType: 'audio' | 'video' } | undefined,
  st: PeerState,
  identity: ActiveOutboundIdentity,
  mediaType: 'audio' | 'video'
): boolean {
  const effectiveTrackId = resolvedTrackId ?? prevSample?.trackId ?? knownSsrcMeta?.trackId;
  if (effectiveTrackId) {
    // Transient active:false on a live track must never permanently retire its SSRC
    if (identity.activeTrackIds.has(effectiveTrackId)) return false;
    if (st.retiredTrackIds.has(effectiveTrackId)) return true;
    return identity.activeSendersOfType.length > 0 || identity.hasPcSenders || st.retiredMediaTypes.has(mediaType);
  }
  if (identity.hasPcSenders && identity.activePcSendersOfType.length === 0 && identity.activeSendersOfType.length === 0) {
    return true;
  }
  if (st.retiredMediaTypes.has(mediaType) && identity.activeSendersOfType.length === 0) {
    return true;
  }
  return false;
}

function findMatchingVideoSender(
  st: PeerState,
  source: MediaSourceLabel,
  resolvedTrackId?: string
): { ts?: TrackSender; sender?: RTCRtpSender; ambiguous?: boolean } {
  for (const senders of st.senders.values()) {
    for (const ts of senders) {
      if (ts.mediaType !== 'video') continue;
      if (resolvedTrackId && (ts.trackId === resolvedTrackId || (ts.sender as any)?.track?.id === resolvedTrackId)) {
        return { ts, sender: ts.sender };
      }
    }
  }
  if (source === 'screen' || source === 'cam') {
    const bySource = (st.senders.get(source) ?? []).filter((ts) => ts.mediaType === 'video');
    if (bySource.length === 1) {
      return { ts: bySource[0], sender: bySource[0].sender };
    }
  }
  const allVideo: TrackSender[] = [];
  for (const senders of st.senders.values()) {
    for (const ts of senders) {
      if (ts.mediaType === 'video') allVideo.push(ts);
    }
  }
  if (allVideo.length === 1) {
    return { ts: allVideo[0], sender: allVideo[0].sender };
  }
  if (typeof (st.pc as any)?.getSenders === 'function') {
    try {
      const pcVideo = ((st.pc as any).getSenders() || []).filter((s: any) => s?.track?.kind === 'video');
      if (resolvedTrackId) {
        const matched = pcVideo.find((s: any) => s.track?.id === resolvedTrackId);
        if (matched) return { sender: matched };
      }
      if (pcVideo.length === 1 && allVideo.length === 0) {
        return { sender: pcVideo[0] };
      }
    } catch {
      // Ignore getSenders failures
    }
  }
  return { ambiguous: allVideo.length > 1 && !resolvedTrackId };
}

function readSenderParametersDiagnostic(
  st: PeerState,
  source: MediaSourceLabel,
  resolvedTrackId?: string
): SenderParametersDiagnostic {
  const match = findMatchingVideoSender(st, source, resolvedTrackId);
  const requested = match.ts?.requestedParams ? { ...match.ts.requestedParams } : undefined;
  const sender = match.sender;

  if (!sender) {
    return {
      ...(requested ? { requested } : {}),
      readbackStatus: 'unavailable',
      readbackError: match.ambiguous
        ? 'Multiple active video senders; cannot uniquely associate sender parameters'
        : 'No matching active video sender'
    };
  }
  if (typeof sender.getParameters !== 'function') {
    return {
      ...(requested ? { requested } : {}),
      readbackStatus: 'unavailable',
      readbackError: 'sender.getParameters() unsupported'
    };
  }

  try {
    const raw = sender.getParameters();
    if (!raw || typeof raw !== 'object' || typeof (raw as any).then === 'function') {
      return {
        ...(requested ? { requested } : {}),
        readbackStatus: 'unavailable',
        readbackError: 'sender.getParameters() returned no readable object'
      };
    }

    const encodingsRaw = Array.isArray((raw as any).encodings) ? (raw as any).encodings : [];
    const encodings: SenderEncodingDiagnostic[] = encodingsRaw.map((enc: any) => {
      const maxBitrate = nonNegNum(enc?.maxBitrate);
      const maxFramerate = nonNegNum(enc?.maxFramerate);
      const scaleRaw = num(enc?.scaleResolutionDownBy);
      return {
        maxBitrate,
        maxBitrateKbps: maxBitrate !== undefined ? Math.round(maxBitrate / 1000) : undefined,
        maxFramerate,
        scaleResolutionDownBy: scaleRaw !== undefined && scaleRaw > 0 ? scaleRaw : undefined,
        active: typeof enc?.active === 'boolean' ? enc.active : undefined
      };
    });

    return {
      ...(requested ? { requested } : {}),
      readbackStatus: 'available',
      actual: {
        degradationPreference: str((raw as any).degradationPreference),
        encodings
      }
    };
  } catch (err: any) {
    return {
      ...(requested ? { requested } : {}),
      readbackStatus: 'failed',
      readbackError: str(err?.message) ?? 'sender.getParameters() threw'
    };
  }
}

function classifyInboundSource(
  report: any,
  kind: 'audio' | 'video',
  peerId: string,
  rem: RemoteMedia | undefined
): MediaSourceLabel {
  const tid = report.trackIdentifier ?? report.trackId;
  if (rem) {
    if (kind === 'video') {
      if (rem.screen && rem.screen.getVideoTracks().some(t => t.id === tid)) return 'screen';
      if (rem.cam && rem.cam.getVideoTracks().some(t => t.id === tid)) return 'cam';
      if (rem.screen && !rem.cam) return 'screen';
      if (rem.cam && !rem.screen) return 'cam';
    } else if (kind === 'audio') {
      if (rem.screen && rem.screen.getAudioTracks().some(t => t.id === tid)) return 'screen-audio';
      if (rem.mic && rem.mic.getAudioTracks().some(t => t.id === tid)) return 'mic';
      if (rem.screen && !rem.mic) return 'screen-audio';
      if (rem.mic && !rem.screen) return 'mic';
    }
  }
  return 'unknown';
}

export class MediaError extends Error {
  constructor(public code: 'unsupported' | 'insecure' | 'denied' | 'no-device' | 'busy' | 'other', message: string) { super(message); }
}

export function describeMediaError(e: unknown, kind: MediaKind): MediaError {
  if (e instanceof MediaError) return e;
  const name = (e as any)?.name as string | undefined;
  const what = kind === 'screen' ? 'screen sharing' : kind === 'mic' ? 'the microphone' : 'the camera';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (kind === 'screen') {
      return new MediaError('denied', 'Screen sharing was cancelled or permission was denied.');
    }
    return new MediaError('denied', `Permission to use ${what} was denied. Allow it in your browser's site settings and try again.`);
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new MediaError('no-device', `No ${kind === 'mic' ? 'microphone' : 'camera'} was found.`);
  if (name === 'NotReadableError' || name === 'AbortError') return new MediaError('busy', `${what} is in use by another app or could not be started.`);
  return new MediaError('other', `Could not start ${what}: ${(e as Error)?.message ?? 'unknown error'}`);
}

/**
 * Mesh WebRTC manager for mic / webcam / screen. Media flows peer-to-peer; the Transport only carries signaling.
 * Uses the "perfect negotiation" pattern. Announces which stream is which kind via the `mm` event.
 * Supports N peers architecturally (full mesh), but a mesh is only comfortable for a handful of people.
 */
export class MediaManager {
  local: Partial<Record<MediaKind, MediaStream>> = {};
  remote = new Map<string, RemoteMedia>();
  lastError: MediaError | null = null;
  screenAudioWarning: string | null = null;
  screenAudioStatus: ScreenAudioStatus = 'missing';
  lastScreenState: 'idle' | 'sharing' | 'connecting' | 'ended' | 'failed' = 'idle';
  private screenAudioEvents: Array<{ timestamp: number; type: string; detail?: string }> = [];
  private screenDisplaySurface?: string;
  private audioTrackListeners = new Map<MediaStreamTrack, { ended: () => void; mute: () => void; unmute: () => void }>();
  private rawAnnounced = new Map<string, Record<string, MediaKind>>(); // peer -> streamId -> kind (before host gate)
  private announced = new Map<string, Record<string, MediaKind>>(); // peer -> streamId -> kind
  private orphans = new Map<string, MediaStream>();                  // `${peer}:${streamId}` -> stream, awaiting `mm`
  private pcs = new Map<string, PeerState>();
  private rtpSamples = new Map<string, RtpSampleRecord>();
  private inFlightStats = new Map<string, Promise<any>>();
  private recoverRequestTimestamps = new Map<string, { at: number; epoch: number }>();
  private pendingRecoverSignals = new Map<string, { seq: number; resetPeer: boolean; epoch: number }>();
  private recoverSignalSeq = 0;
  private peerIds: string[] = [];
  private listeners = new Set<() => void>();
  private offs: Array<() => void> = [];
  private lastTransportStatus: ConnStatus;
  private hasBeenConnected: boolean;
  private lastKnownHostClientId: string | null = null;
  private transportEpoch = 0;
  private pcGenSeq = 0;
  private disposed = false;
  private readonly disconnectGraceMs: number;
  private readonly maxRecoveryAttempts: number;
  private readonly recoverRequestCooldownMs: number;
  private readonly now: () => number;
  version = 0;

  constructor(
    private t: Transport,
    private cfg: RTCConfiguration,
    private getHostClientId?: () => string | null,
    opts?: MediaManagerOptions
  ) {
    this.disconnectGraceMs = opts?.disconnectGraceMs ?? 4000;
    this.maxRecoveryAttempts = opts?.maxRecoveryAttempts ?? 2;
    this.recoverRequestCooldownMs = opts?.recoverRequestCooldownMs ?? 750;
    this.now = opts?.now ?? (() => Date.now());
    this.lastTransportStatus = t.status;
    this.hasBeenConnected = t.status === 'connected';
    this.lastKnownHostClientId = this.resolveHostClientId() ?? null;

    this.offs.push(t.on('rtc', (d, from) => void this.onSignal(from, d)));
    this.offs.push(t.on('mm', (d, from) => this.onAnnounce(from, d)));
    if (typeof t.onStatus === 'function') {
      this.offs.push(t.onStatus((s) => this.handleTransportStatus(s)));
    }
  }

  setHostResolver(resolver: () => string | null) {
    this.getHostClientId = resolver;
    this.lastKnownHostClientId = this.resolveHostClientId() ?? null;
    this.handleAuthorityUpdate();
  }

  private resolveHostClientId(): string | null | undefined {
    if (!this.getHostClientId) return undefined;
    const id = this.getHostClientId();
    return typeof id === 'string' && id.trim().length > 0 ? id : null;
  }

  private isAuthorizedHostForScreen(clientId: string): boolean {
    const hostClientId = this.resolveHostClientId();
    if (hostClientId === undefined) return true;
    return hostClientId !== null && clientId === hostClientId;
  }

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private notify() { this.version++; this.listeners.forEach((l) => l()); }

  static support() {
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    return { secure: window.isSecureContext, webrtc: typeof RTCPeerConnection !== 'undefined', screen: !!md?.getDisplayMedia, usermedia: !!md?.getUserMedia };
  }

  /** Detect browser family for diagnostics and telemetry. */
  static detectBrowser(): string {
    if (typeof navigator === 'undefined') return 'unknown';
    const ua = navigator.userAgent || '';
    if (/Edg\//.test(ua)) return 'Edge';
    if ((navigator as any).brave && typeof (navigator as any).brave.isBrave === 'function') return 'Brave';
    if (/Chrome\//.test(ua) && !/Edg\//.test(ua)) return 'Chrome';
    if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) return 'Safari';
    if (/Firefox\//.test(ua)) return 'Firefox';
    return 'Other';
  }

  private logScreenEvent(type: string, detail?: string) {
    const entry = { timestamp: Date.now(), type, detail };
    this.screenAudioEvents.push(entry);
    if (this.screenAudioEvents.length > 50) this.screenAudioEvents.shift();
    if (typeof console !== 'undefined' && console.info) {
      console.info(`[media:screen] ${type}${detail ? ` - ${detail}` : ''}`);
    }
  }

  /** Who is sharing a screen right now (clientId), based on announcements and host authorization. */
  remoteSharer(): string | null {
    for (const [id, map] of this.announced) {
      if (Object.values(map).includes('screen') && this.isAuthorizedHostForScreen(id)) {
        return id;
      }
    }
    return null;
  }
  isLocal(kind: MediaKind) { return !!this.local[kind]; }

  /** Check if the screen stream (local or remote) contains an active live audio track. */
  hasScreenAudio(clientId?: string): boolean {
    if (!clientId || clientId === this.t.clientId) {
      const s = this.local.screen;
      if (!s) return false;
      return s.getAudioTracks().some((t) => t.readyState === 'live' && !t.muted && t.enabled);
    }
    const rem = this.remote.get(clientId)?.screen;
    if (!rem) return false;
    return rem.getAudioTracks().some((t) => t.readyState === 'live' && !t.muted && t.enabled);
  }

  /** Current screen sharing lifecycle state for UI indicators. */
  getScreenState(): {
    state: 'idle' | 'sharing' | 'connecting' | 'ended' | 'failed';
    sharerId: string | null;
    isLocal: boolean;
    hasAudio: boolean;
    audioStatus: ScreenAudioStatus;
    transmissionState: 'transmitting' | 'connecting' | 'local-only' | 'none';
    warning: string | null;
  } {
    if (this.isLocal('screen')) {
      const hasAudio = this.hasScreenAudio();
      let audioStatus = this.screenAudioStatus;
      let transmissionState: 'transmitting' | 'connecting' | 'local-only' | 'none' = 'none';

      const audioTracks = this.local.screen?.getAudioTracks() ?? [];
      if (audioTracks.length === 0) {
        audioStatus = 'missing';
        transmissionState = 'none';
      } else if (audioTracks.some((t) => t.readyState === 'ended')) {
        audioStatus = 'ended';
        transmissionState = 'none';
      } else if (audioTracks.some((t) => t.muted || !t.enabled)) {
        audioStatus = 'muted';
        transmissionState = 'none';
      } else if (hasAudio) {
        audioStatus = 'active';
        if (this.pcs.size === 0) {
          transmissionState = 'local-only';
        } else {
          let hasConnectedPeer = false;
          for (const st of this.pcs.values()) {
            if (st.pc.connectionState === 'connected') {
              hasConnectedPeer = true;
              break;
            }
          }
          transmissionState = hasConnectedPeer ? 'transmitting' : 'connecting';
        }
      }

      return {
        state: 'sharing',
        sharerId: this.t.clientId,
        isLocal: true,
        hasAudio,
        audioStatus,
        transmissionState,
        warning: this.screenAudioWarning
      };
    }
    const remoteId = this.remoteSharer();
    if (remoteId) {
      const rem = this.remote.get(remoteId)?.screen;
      const pc = this.pcs.get(remoteId)?.pc;
      if (pc && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) {
        return {
          state: 'failed',
          sharerId: remoteId,
          isLocal: false,
          hasAudio: false,
          audioStatus: 'failed',
          transmissionState: 'none',
          warning: 'WebRTC connection to host failed.'
        };
      }
      if (rem) {
        const hasAudio = this.hasScreenAudio(remoteId);
        const remAudioTracks = rem.getAudioTracks();
        let remStatus: ScreenAudioStatus = 'missing';
        if (remAudioTracks.length === 0) {
          remStatus = 'missing';
        } else if (remAudioTracks.some((t) => t.readyState === 'ended')) {
          remStatus = 'ended';
        } else if (remAudioTracks.some((t) => t.muted || !t.enabled)) {
          remStatus = 'muted';
        } else if (hasAudio) {
          remStatus = 'active';
        }
        const pcConnected = !pc || pc.connectionState === 'connected';
        const interrupted = pc && pc.connectionState === 'disconnected';
        return {
          state: 'sharing',
          sharerId: remoteId,
          isLocal: false,
          hasAudio,
          audioStatus: remStatus,
          transmissionState: !hasAudio ? 'none' : pcConnected ? 'transmitting' : 'connecting',
          warning: interrupted ? 'WebRTC connection interrupted, attempting recovery.' : null
        };
      }
      return {
        state: 'connecting',
        sharerId: remoteId,
        isLocal: false,
        hasAudio: false,
        audioStatus: 'missing',
        transmissionState: 'connecting',
        warning: null
      };
    }
    if (this.lastScreenState === 'ended') {
      return {
        state: 'ended',
        sharerId: null,
        isLocal: false,
        hasAudio: false,
        audioStatus: this.screenAudioStatus,
        transmissionState: 'none',
        warning: null
      };
    }
    if (this.lastScreenState === 'failed') {
      return {
        state: 'failed',
        sharerId: null,
        isLocal: false,
        hasAudio: false,
        audioStatus: 'failed',
        transmissionState: 'none',
        warning: this.lastError?.message ?? null
      };
    }
    return {
      state: 'idle',
      sharerId: null,
      isLocal: false,
      hasAudio: false,
      audioStatus: 'missing',
      transmissionState: 'none',
      warning: null
    };
  }

  /** Retrieve full diagnostics regarding screen-share audio capture and WebRTC transmission. */
  getScreenAudioDiagnostics(): ScreenAudioDiagnostics {
    const screen = this.local.screen;
    const videoTrack = screen?.getVideoTracks()[0];
    const audioTrack = screen?.getAudioTracks()[0];
    let peersWithAudio = 0;
    for (const st of this.pcs.values()) {
      const senders = st.senders.get('screen') ?? [];
      if (senders.some((ts) => ts.mediaType === 'audio')) {
        peersWithAudio++;
      }
    }
    const state = this.getScreenState();
    return {
      browser: MediaManager.detectBrowser(),
      displaySurface: this.screenDisplaySurface ?? videoTrack?.getSettings?.()?.displaySurface,
      hasAudioTrack: this.hasScreenAudio(),
      audioStatus: state.audioStatus,
      transmissionState: state.transmissionState,
      videoTracksCount: screen ? screen.getVideoTracks().length : 0,
      audioTracksCount: screen ? screen.getAudioTracks().length : 0,
      videoTrackState: videoTrack?.readyState,
      audioTrackState: audioTrack?.readyState,
      audioTrackMuted: audioTrack?.muted,
      addedToPeers: peersWithAudio > 0,
      peersCount: this.pcs.size,
      eventsLog: [...this.screenAudioEvents]
    };
  }

  setPeers(ids: string[]) {
    if (this.disposed) return;
    const prev = new Set(this.peerIds);
    this.peerIds = [...ids];
    const allKnown = new Set([
      ...this.pcs.keys(),
      ...this.remote.keys(),
      ...this.announced.keys(),
      ...this.rawAnnounced.keys()
    ]);
    for (const id of allKnown) if (!ids.includes(id)) this.dropPeer(id);
    this.reconcileAnnouncedStreams();
    const fresh = ids.filter((id) => !prev.has(id));
    if (fresh.length && this.hasHealthyLocalMedia()) {
      this.announce();
      for (const id of fresh) {
        for (const k of Object.keys(this.local) as MediaKind[]) {
          const stream = this.local[k];
          if (!stream) continue;
          if (k === 'screen' && !this.isAuthorizedHostForScreen(this.t.clientId)) continue;
          this.addTo(id, k, stream, true);
        }
      }
    }
    this.lastKnownHostClientId = this.resolveHostClientId() ?? null;
    this.notify();
  }

  /** Reconcile announcements and recovery when room authority or resolved host changes. */
  handleAuthorityUpdate() {
    if (this.disposed) return;
    const nextHostId = this.resolveHostClientId() ?? null;
    const hostChanged = nextHostId !== this.lastKnownHostClientId;
    this.lastKnownHostClientId = nextHostId;
    const announcementsChanged = this.reconcileAnnouncedStreams();

    if (this.t.status === 'connected') {
      if (this.hasHealthyLocalMedia() && (!this.isLocal('screen') || this.isAuthorizedHostForScreen(this.t.clientId))) {
        this.announce();
        for (const id of this.peerIds) {
          this.ensureLocalTracksOnPeer(id);
        }
      }
      if (hostChanged && nextHostId && this.peerIds.includes(nextHostId) && this.isMissingRemoteScreenFrom(nextHostId)) {
        const st = this.pcs.get(nextHostId);
        if (!st) {
          this.requestOfferFromPeer(nextHostId, false);
        } else if (!this.isPeerHealthy(st)) {
          void this.recoverPeer(nextHostId, 'authority-update');
        } else {
          this.requestOfferFromPeer(nextHostId, false);
        }
      }
    }

    if (hostChanged || announcementsChanged) {
      this.notify();
    }
  }

  async start(kind: MediaKind) {
    if (this.local[kind]) return;
    if (kind === 'screen' && this.getHostClientId) {
      const hostId = this.resolveHostClientId();
      if (!hostId || hostId !== this.t.clientId) {
        throw new MediaError('denied', 'Only the room host can share screen in this room.');
      }
    }
    const sup = MediaManager.support();
    if (!sup.secure) throw new MediaError('insecure', 'Camera, microphone and screen capture need HTTPS (or localhost). Open the site over https://.');
    if (!sup.webrtc) throw new MediaError('unsupported', 'This browser does not support WebRTC.');
    if (kind === 'screen' && !sup.screen) throw new MediaError('unsupported', 'Screen sharing is not supported in this browser (it is generally unavailable on phones). Try desktop Chrome, Edge, Firefox or Safari.');
    if (kind !== 'screen' && !sup.usermedia) throw new MediaError('unsupported', 'This browser cannot access the camera or microphone.');
    let stream: MediaStream;
    try {
      if (kind === 'screen') {
        this.logScreenEvent('capture-requested', `Browser: ${MediaManager.detectBrowser()}`);
        const displayOptsTier1: any = {
          video: {
            width: { ideal: 1920, max: 2560 },
            height: { ideal: 1080, max: 1440 },
            frameRate: { ideal: 30, max: 30 }
          },
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          },
          systemAudio: 'include',
          selfBrowserSurface: 'exclude',
          surfaceSwitching: 'include'
        };
        try {
          stream = await navigator.mediaDevices.getDisplayMedia(displayOptsTier1);
        } catch (displayErr1: any) {
          if (
            displayErr1?.name === 'OverconstrainedError' ||
            displayErr1?.name === 'TypeError' ||
            displayErr1?.name === 'NotSupportedError'
          ) {
            this.logScreenEvent('capture-fallback-tier2', displayErr1.message);
            try {
              stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
            } catch (displayErr2: any) {
              if (
                displayErr2?.name === 'OverconstrainedError' ||
                displayErr2?.name === 'TypeError' ||
                displayErr2?.name === 'NotSupportedError'
              ) {
                this.logScreenEvent('capture-fallback-tier3-video-only', displayErr2.message);
                stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
              } else {
                throw displayErr2;
              }
            }
          } else {
            throw displayErr1;
          }
        }

        const videoTracks = stream.getVideoTracks();
        if (videoTracks.length === 0) {
          throw new MediaError('other', 'No video track was captured from the display.');
        }
        if (this.disposed) {
          stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
          throw new MediaError('other', 'Media session is closed.');
        }

        const videoTrack = videoTracks[0];
        if (videoTrack && 'contentHint' in videoTrack) {
          try {
            videoTrack.contentHint = 'motion';
            this.logScreenEvent('content-hint-set', 'Video track contentHint set to motion');
          } catch {
            // Non-fatal if browser restricts setting contentHint
          }
        }

        const audioTracks = stream.getAudioTracks();
        const displaySurface = videoTracks[0]?.getSettings?.()?.displaySurface;
        this.screenDisplaySurface = displaySurface;

        if (audioTracks.length > 0) {
          const audioTrack = audioTracks[0];
          this.screenAudioStatus = 'active';
          this.screenAudioWarning = null;
          this.logScreenEvent('audio-captured', `Tracks: ${audioTracks.length}, surface: ${displaySurface ?? 'unknown'}`);

          const onAudioEnded = () => {
            this.logScreenEvent('audio-track-ended', `Audio track ${audioTrack.id} ended`);
            this.screenAudioStatus = 'ended';
            this.screenAudioWarning = "Screen audio track ended or was disconnected. Video continues sharing.";
            for (const [peerId, st] of this.pcs) {
              const senders = st.senders.get('screen') ?? [];
              const remaining: TrackSender[] = [];
              for (const ts of senders) {
                if (ts.trackId === audioTrack.id || ts.sender.track === audioTrack) {
                  this.retireSenderTrack(peerId, st, ts.trackId, 'screen', 'audio');
                  try { st.pc.removeTrack(ts.sender); } catch {}
                } else {
                  remaining.push(ts);
                }
              }
              st.senders.set('screen', remaining);
              this.refreshRetiredMediaTypes(st);
            }
            this.pruneSamplesForTrack(audioTrack.id);
            this.notify();
          };

          const onAudioMute = () => {
            this.logScreenEvent('audio-track-muted', `Audio track ${audioTrack.id} muted`);
            this.notify();
          };

          const onAudioUnmute = () => {
            this.logScreenEvent('audio-track-unmuted', `Audio track ${audioTrack.id} unmuted`);
            this.notify();
          };

          audioTrack.addEventListener('ended', onAudioEnded);
          audioTrack.addEventListener('mute', onAudioMute);
          audioTrack.addEventListener('unmute', onAudioUnmute);
          this.audioTrackListeners.set(audioTrack, { ended: onAudioEnded, mute: onAudioMute, unmute: onAudioUnmute });
        } else {
          this.screenAudioStatus = 'missing';
          this.screenAudioWarning = "Your browser or selected sharing source did not provide audio. Try sharing a browser tab in Chrome or Brave.";
          this.logScreenEvent('audio-missing', `No audio tracks returned. Surface: ${displaySurface ?? 'unknown'}`);
        }

        this.lastScreenState = 'sharing';
      } else {
        stream = await navigator.mediaDevices.getUserMedia(kind === 'mic'
          ? { audio: { echoCancellation: true, noiseSuppression: true } }
          : { video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } } });
        if (this.disposed) {
          stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
          throw new MediaError('other', 'Media session is closed.');
        }
      }
      this.lastError = null;
    } catch (e) {
      const err = describeMediaError(e, kind);
      this.lastError = err;
      if (kind === 'screen') {
        this.screenAudioStatus = 'failed';
        this.lastScreenState = 'failed';
      }
      throw err;
    }
    // The browser/OS can end a share (e.g. "Stop sharing" bar). Detect and clean up.
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      this.logScreenEvent('video-track-ended', 'Screen sharing stopped by user or browser');
      this.stop(kind);
    });
    this.local[kind] = stream;
    this.announce();
    for (const id of this.peerIds) this.addTo(id, kind, stream);
    this.notify();
  }

  stop(kind: MediaKind) {
    const s = this.local[kind];
    if (!s) return;
    delete this.local[kind];
    if (kind === 'screen') {
      this.screenAudioWarning = null;
      this.screenAudioStatus = 'missing';
      this.screenDisplaySurface = undefined;
      this.lastScreenState = 'ended';
      this.logScreenEvent('screen-stopped');
      for (const [track, listeners] of this.audioTrackListeners) {
        track.removeEventListener('ended', listeners.ended);
        track.removeEventListener('mute', listeners.mute);
        track.removeEventListener('unmute', listeners.unmute);
      }
      this.audioTrackListeners.clear();
    }
    for (const [peerId, st] of this.pcs) {
      for (const ts of st.senders.get(kind) ?? []) {
        this.retireSenderTrack(peerId, st, ts.trackId, kind, ts.mediaType);
        try { st.pc.removeTrack(ts.sender); } catch { /* already gone */ }
      }
      st.senders.delete(kind);
      this.refreshRetiredMediaTypes(st);
    }
    s.getTracks().forEach((t) => {
      for (const [peerId, st] of this.pcs) {
        this.retireSenderTrack(peerId, st, t.id, kind, t.kind === 'audio' ? 'audio' : 'video');
      }
      this.pruneSamplesForTrack(t.id);
      t.stop();
    });
    this.pruneSamplesForKind(kind, 'outbound');
    this.announce();
    this.notify();
  }

  private retireSenderTrack(
    peerId: string,
    st: PeerState,
    trackId: string | undefined,
    kind: MediaKind,
    mediaType: 'audio' | 'video'
  ) {
    if (trackId) st.retiredTrackIds.add(trackId);
    for (const [key, rec] of this.rtpSamples.entries()) {
      if (rec.peerId !== peerId || rec.direction !== 'outbound' || rec.mediaType !== mediaType) continue;
      if ((trackId && (rec.trackId === trackId || key.endsWith(`:${trackId}`))) || rec.mediaKind === kind) {
        if (rec.ssrc !== undefined) st.retiredSsrcs.add(rec.ssrc);
        this.rtpSamples.delete(key);
      }
    }
    // Retire SSRC identities independently of rtpSamples (which may already be deleted on active:false)
    for (const [ssrc, meta] of st.ssrcTrackMap.entries()) {
      if (meta.mediaType !== mediaType) continue;
      if ((trackId && meta.trackId === trackId) || meta.mediaKind === kind) {
        st.retiredSsrcs.add(ssrc);
        st.ssrcTrackMap.delete(ssrc);
      }
    }
  }

  private refreshRetiredMediaTypes(st: PeerState) {
    for (const mediaType of ['video', 'audio'] as const) {
      let hasActive = false;
      for (const senders of st.senders.values()) {
        if (senders.some((ts) => ts.mediaType === mediaType)) {
          hasActive = true;
          break;
        }
      }
      if (hasActive) {
        st.retiredMediaTypes.delete(mediaType);
      } else if (st.retiredTrackIds.size > 0 || st.retiredSsrcs.size > 0) {
        st.retiredMediaTypes.add(mediaType);
      }
    }
  }

  private pruneSamplesForTrack(trackId: string | undefined) {
    if (!trackId) return;
    for (const [key, rec] of this.rtpSamples.entries()) {
      if (rec.trackId === trackId || key.endsWith(`:${trackId}`)) {
        this.rtpSamples.delete(key);
      }
    }
  }

  private pruneSamplesForKind(kind: MediaKind, direction?: 'inbound' | 'outbound') {
    for (const [key, rec] of this.rtpSamples.entries()) {
      if (rec.mediaKind === kind && (!direction || rec.direction === direction)) {
        this.rtpSamples.delete(key);
      }
    }
  }

  closeAll() {
    this.disposed = true;
    this.transportEpoch++;
    (Object.keys(this.local) as MediaKind[]).forEach((k) => this.stop(k));
    for (const id of [...this.pcs.keys()]) this.dropPeer(id);
    this.offs.forEach((o) => o()); this.offs = [];
    this.remote.clear(); this.announced.clear(); this.rawAnnounced.clear(); this.orphans.clear();
    this.rtpSamples.clear();
    this.inFlightStats.clear();
    this.recoverRequestTimestamps.clear();
    this.pendingRecoverSignals.clear();
    this.listeners.clear();
  }

  // ── internals ──
  private hasHealthyLocalMedia(): boolean {
    for (const [k, stream] of Object.entries(this.local) as Array<[MediaKind, MediaStream | undefined]>) {
      if (!stream) continue;
      if (k === 'screen' && !this.isAuthorizedHostForScreen(this.t.clientId)) continue;
      if (stream.getTracks().some((t) => t.readyState !== 'ended')) return true;
    }
    return false;
  }

  private hasLocalSenders(st: PeerState): boolean {
    for (const senders of st.senders.values()) {
      if (senders.length > 0) return true;
    }
    return false;
  }

  private clearPeerDisconnectTimer(st: PeerState) {
    if (st.disconnectTimer !== null) {
      clearTimeout(st.disconnectTimer);
      st.disconnectTimer = null;
    }
  }

  private isPeerHealthy(st: PeerState): boolean {
    return (
      st.pc.connectionState === 'connected' &&
      st.pc.iceConnectionState !== 'failed' &&
      st.pc.iceConnectionState !== 'disconnected' &&
      st.pc.iceConnectionState !== 'closed' &&
      st.pc.signalingState === 'stable'
    );
  }

  private serializeDescription(desc: RTCSessionDescription | RTCSessionDescriptionInit | null | undefined) {
    if (!desc) return desc;
    return typeof (desc as any).toJSON === 'function' ? (desc as any).toJSON() : desc;
  }

  private isMissingRemoteScreenFrom(id: string): boolean {
    return !this.isLocal('screen') && this.remoteSharer() === id && !this.remote.get(id)?.screen;
  }

  private resetPeerRecoveryState(st: PeerState) {
    st.recoveryAttempts = 0;
    st.needsInitialOffer = false;
    st.initialOfferInterrupts = 0;
  }

  private supersedeStalePeerRecoveryLocks() {
    for (const st of this.pcs.values()) {
      if (st.recoveryPromise !== null && st.recoveryEpoch !== this.transportEpoch) {
        st.recoveryPromise = null;
        st.recoveryEpoch = null;
      }
      if (st.stage1PendingEpoch !== null && st.stage1PendingEpoch !== this.transportEpoch) {
        st.recoveryAttempts = Math.max(0, st.recoveryAttempts - 1);
        st.stage1PendingEpoch = null;
      }
      if (st.initialOfferPendingEpoch !== null && st.initialOfferPendingEpoch !== this.transportEpoch) {
        st.initialOfferPendingEpoch = null;
        if (!this.isPcClosed(st.pc) && st.initialOfferInterrupts < this.maxRecoveryAttempts) {
          st.initialOfferInterrupts += 1;
          st.needsInitialOffer = true;
        } else {
          st.needsInitialOffer = false;
        }
      }
    }
  }

  private handleTransportStatus(status: ConnStatus) {
    if (this.disposed) return;
    if (status === this.lastTransportStatus) return;
    this.lastTransportStatus = status;

    if (status !== 'connected') {
      this.transportEpoch++;
      this.pendingRecoverSignals.clear();
      this.recoverRequestTimestamps.clear();
      this.supersedeStalePeerRecoveryLocks();
      for (const st of this.pcs.values()) {
        this.clearPeerDisconnectTimer(st);
      }
      this.notify();
      return;
    }

    const isReconnect = this.hasBeenConnected;
    this.hasBeenConnected = true;
    if (!isReconnect) {
      return;
    }

    this.transportEpoch++;
    this.pendingRecoverSignals.clear();
    this.recoverRequestTimestamps.clear();
    this.supersedeStalePeerRecoveryLocks();
    this.reconcileAnnouncedStreams();
    if (this.hasHealthyLocalMedia()) {
      this.announce();
    }

    for (const id of [...this.peerIds]) {
      if (this.disposed || this.t.status !== 'connected') break;
      const st = this.pcs.get(id);
      const missingRemoteScreen = this.isMissingRemoteScreenFrom(id);
      if (this.hasHealthyLocalMedia()) {
        if (!st) {
          this.ensureLocalTracksOnPeer(id);
          if (missingRemoteScreen) {
            this.requestOfferFromPeer(id, false);
          }
          continue;
        }
        this.ensureLocalTracksOnPeer(id);
        if (!this.isPeerHealthy(st)) {
          void this.recoverPeer(id, 'transport-reconnect');
        } else {
          this.resetPeerRecoveryState(st);
          this.clearPeerDisconnectTimer(st);
          if (missingRemoteScreen) {
            this.requestOfferFromPeer(id, false);
          }
        }
      } else if (st) {
        if (!this.isPeerHealthy(st)) {
          void this.recoverPeer(id, 'transport-reconnect');
        } else {
          this.resetPeerRecoveryState(st);
          this.clearPeerDisconnectTimer(st);
          if (missingRemoteScreen) {
            this.requestOfferFromPeer(id, false);
          }
        }
      } else if (missingRemoteScreen) {
        this.requestOfferFromPeer(id, false);
      }
    }
    this.notify();
  }

  private ensureLocalTracksOnPeer(id: string): boolean {
    if (this.disposed || !this.peerIds.includes(id)) return false;
    let addedAny = false;
    for (const k of Object.keys(this.local) as MediaKind[]) {
      const stream = this.local[k];
      if (!stream) continue;
      if (k === 'screen' && !this.isAuthorizedHostForScreen(this.t.clientId)) continue;
      const liveTracks = stream.getTracks().filter((t) => t.readyState !== 'ended');
      if (liveTracks.length === 0) continue;
      const st = this.pcs.get(id);
      const existing = st?.senders.get(k) ?? [];
      const existingIds = new Set(existing.map((ts) => ts.trackId));
      const needsAttach =
        !st ||
        existing.length !== liveTracks.length ||
        liveTracks.some((tr) => !existingIds.has(tr.id));
      if (needsAttach) {
        this.addTo(id, k, stream, true);
        addedAny = true;
      }
    }
    return addedAny;
  }

  private peerHasAnnouncedMedia(id: string): boolean {
    const map = this.announced.get(id);
    return !!map && Object.keys(map).length > 0;
  }

  private scheduleDisconnectRecovery(id: string, st: PeerState) {
    if (this.disposed || this.pcs.get(id) !== st || this.t.status !== 'connected') return;
    if (st.recoveryAttempts >= this.maxRecoveryAttempts && !st.needsInitialOffer) return;
    if (st.disconnectTimer !== null) return;

    const expectedGen = st.generation;
    const expectedEpoch = this.transportEpoch;
    st.disconnectTimer = setTimeout(() => {
      if (this.disposed) return;
      const current = this.pcs.get(id);
      if (!current || current !== st || current.generation !== expectedGen) return;
      current.disconnectTimer = null;
      if (expectedEpoch !== this.transportEpoch || this.t.status !== 'connected') return;
      if (this.isPeerHealthy(current)) {
        this.resetPeerRecoveryState(current);
        return;
      }
      void this.recoverPeer(id, 'disconnected-timeout');
    }, this.disconnectGraceMs);
  }

  private requestOfferFromPeer(id: string, resetPeer: boolean) {
    if (this.disposed || this.t.status !== 'connected' || !this.peerIds.includes(id)) return;
    if (!this.peerHasAnnouncedMedia(id)) return;
    this.sig(id, { recover: 'offer', resetPeer });
  }

  private isPcClosed(pc: RTCPeerConnection): boolean {
    return pc.connectionState === 'closed';
  }

  private acquireMakingOffer(st: PeerState): () => void {
    st.makingOfferDepth += 1;
    st.makingOffer = true;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      st.makingOfferDepth = Math.max(0, st.makingOfferDepth - 1);
      st.makingOffer = st.makingOfferDepth > 0;
    };
  }

  private runWithPeerLock(
    id: string,
    st: PeerState,
    taskFn: (expectedEpoch: number) => Promise<void>
  ): Promise<void> {
    if (st.recoveryPromise && st.recoveryEpoch === this.transportEpoch) {
      return st.recoveryPromise;
    }
    let release!: () => void;
    const lock = new Promise<void>((res) => { release = res; });
    const expectedGen = st.generation;
    const expectedEpoch = this.transportEpoch;
    st.recoveryPromise = lock;
    st.recoveryEpoch = expectedEpoch;

    void taskFn(expectedEpoch)
      .catch((err) => {
        console.warn(`[rtc] Peer recovery task error (${id})`, err);
      })
      .finally(() => {
        if (
          st.recoveryPromise === lock &&
          st.generation === expectedGen &&
          st.recoveryEpoch === expectedEpoch
        ) {
          st.recoveryPromise = null;
          st.recoveryEpoch = null;
        }
        release();
      });

    return lock;
  }

  private async renegotiateWithIceRestart(
    id: string,
    st: PeerState
  ): Promise<'sent' | 'collision' | 'aborted' | 'failed'> {
    if (this.disposed || this.pcs.get(id) !== st || this.isPcClosed(st.pc) || this.t.status !== 'connected') {
      return 'aborted';
    }
    const expectedEpoch = this.transportEpoch;
    const expectedGen = st.generation;
    const startOfferEpoch = st.remoteOfferEpoch;
    const isAborted = () =>
      this.disposed ||
      this.pcs.get(id) !== st ||
      st.generation !== expectedGen ||
      expectedEpoch !== this.transportEpoch ||
      this.isPcClosed(st.pc) ||
      this.t.status !== 'connected';
    const hasIncomingOfferCollision = () =>
      st.remoteOfferEpoch !== startOfferEpoch || st.pc.signalingState === 'have-remote-offer';

    const recordOutcome = (outcome: 'sent' | 'collision' | 'aborted' | 'failed') => {
      if (
        !this.disposed &&
        this.pcs.get(id) === st &&
        st.generation === expectedGen &&
        expectedEpoch === this.transportEpoch
      ) {
        st.lastOfferOutcome = outcome;
        st.lastOfferEpoch = expectedEpoch;
      }
      return outcome;
    };

    if (hasIncomingOfferCollision()) {
      return recordOutcome('collision');
    }

    const releaseMakingOffer = this.acquireMakingOffer(st);
    try {
      if (st.pc.signalingState === 'have-local-offer' && typeof st.pc.setLocalDescription === 'function') {
        try { await st.pc.setLocalDescription({ type: 'rollback' } as any); } catch { /* ignore if unsupported */ }
        if (isAborted()) return recordOutcome('aborted');
        if (hasIncomingOfferCollision()) return recordOutcome('collision');
      }

      if (typeof st.pc.restartIce === 'function') {
        st.pc.restartIce();
      }
      if (isAborted()) return recordOutcome('aborted');
      if (hasIncomingOfferCollision()) return recordOutcome('collision');

      const offer = await st.pc.createOffer({ iceRestart: true });
      if (isAborted()) return recordOutcome('aborted');
      if (hasIncomingOfferCollision()) return recordOutcome('collision');

      await st.pc.setLocalDescription(offer as any);
      if (isAborted()) return recordOutcome('aborted');
      if (hasIncomingOfferCollision()) return recordOutcome('collision');

      const desc = this.serializeDescription(st.pc.localDescription ?? offer);
      if (desc) {
        this.sig(id, { description: desc });
        return recordOutcome('sent');
      }
      return recordOutcome('failed');
    } catch (err) {
      if (isAborted()) {
        return recordOutcome('aborted');
      }
      if (hasIncomingOfferCollision()) {
        return recordOutcome('collision');
      }
      console.warn('[rtc] ICE restart renegotiation failed', err);
      return recordOutcome('failed');
    } finally {
      releaseMakingOffer();
    }
  }

  private replacePeerConnection(
    id: string,
    oldSt: PeerState | undefined,
    nextRecoveryAttempts: number,
    options?: { skipSignal?: boolean }
  ): PeerState {
    if (oldSt) {
      this.clearPeerDisconnectTimer(oldSt);
      oldSt.recoveryPromise = null;
      oldSt.recoveryEpoch = null;
      oldSt.stage1PendingEpoch = null;
      oldSt.initialOfferPendingEpoch = null;
      oldSt.needsInitialOffer = false;
      oldSt.initialOfferInterrupts = 0;
      oldSt.ssrcTrackMap.clear();
      oldSt.retiredTrackIds.clear();
      oldSt.retiredSsrcs.clear();
      oldSt.retiredMediaTypes.clear();
      oldSt.pc.ontrack = null;
      oldSt.pc.onicecandidate = null;
      oldSt.pc.onnegotiationneeded = null;
      oldSt.pc.onconnectionstatechange = null;
      oldSt.pc.oniceconnectionstatechange = null;
      oldSt.pc.onicegatheringstatechange = null;
      try { oldSt.pc.close(); } catch { /* already closed */ }
      this.pcs.delete(id);
    }
    this.remote.delete(id);
    this.inFlightStats.delete(id);
    for (const k of [...this.rtpSamples.keys()]) {
      if (k.startsWith(`${id}:`)) this.rtpSamples.delete(k);
    }
    for (const k of [...this.orphans.keys()]) {
      if (k.startsWith(id + ':')) this.orphans.delete(k);
    }

    const nextSt = this.createPc(id, nextRecoveryAttempts);

    if (this.hasHealthyLocalMedia()) {
      for (const k of Object.keys(this.local) as MediaKind[]) {
        const stream = this.local[k];
        if (!stream) continue;
        if (k === 'screen' && !this.isAuthorizedHostForScreen(this.t.clientId)) continue;
        if (stream.getTracks().some((tr) => tr.readyState !== 'ended')) {
          this.addTo(id, k, stream, true);
        }
      }
    }

    if (!options?.skipSignal && this.t.status === 'connected') {
      if (this.hasLocalSenders(nextSt)) {
        nextSt.needsInitialOffer = true;
        void this.runWithPeerLock(id, nextSt, async (expectedEpoch) => {
          if (
            this.disposed ||
            this.pcs.get(id) !== nextSt ||
            expectedEpoch !== this.transportEpoch ||
            this.t.status !== 'connected' ||
            !this.peerIds.includes(id) ||
            this.isPcClosed(nextSt.pc)
          ) {
            return;
          }
          nextSt.initialOfferPendingEpoch = expectedEpoch;
          try {
            const outcome = await this.renegotiateWithIceRestart(id, nextSt);
            if (
              !this.disposed &&
              this.pcs.get(id) === nextSt &&
              expectedEpoch === this.transportEpoch &&
              outcome !== 'aborted' &&
              outcome !== 'collision'
            ) {
              nextSt.needsInitialOffer = false;
            }
          } finally {
            if (nextSt.initialOfferPendingEpoch === expectedEpoch) {
              nextSt.initialOfferPendingEpoch = null;
            }
          }
        });
      } else {
        this.requestOfferFromPeer(id, true);
      }
    }

    this.notify();
    return nextSt;
  }

  private async runPeerRecovery(id: string, st: PeerState, expectedEpoch: number): Promise<void> {
    const expectedGen = st.generation;
    const isStillCurrent = () =>
      !this.disposed &&
      this.pcs.get(id) === st &&
      st.generation === expectedGen &&
      expectedEpoch === this.transportEpoch &&
      this.t.status === 'connected' &&
      this.peerIds.includes(id);

    if (!isStillCurrent()) return;

    if (this.isPeerHealthy(st)) {
      this.resetPeerRecoveryState(st);
      this.clearPeerDisconnectTimer(st);
      return;
    }

    if (st.recoveryAttempts >= this.maxRecoveryAttempts && !st.needsInitialOffer) {
      return;
    }

    this.clearPeerDisconnectTimer(st);
    const shouldReplaceClosed = this.isPcClosed(st.pc);

    if (st.needsInitialOffer && !shouldReplaceClosed) {
      st.needsInitialOffer = false;
      st.initialOfferPendingEpoch = expectedEpoch;
      try {
        if (this.hasHealthyLocalMedia()) {
          this.announce();
          this.ensureLocalTracksOnPeer(id);
          if (this.isMissingRemoteScreenFrom(id)) {
            this.requestOfferFromPeer(id, false);
          }
        }
        if (this.hasLocalSenders(st)) {
          await this.renegotiateWithIceRestart(id, st);
        } else {
          if (st.initialOfferPendingEpoch === expectedEpoch) {
            st.initialOfferPendingEpoch = null;
          }
          this.requestOfferFromPeer(id, true);
        }
      } finally {
        if (st.initialOfferPendingEpoch === expectedEpoch) {
          st.initialOfferPendingEpoch = null;
        }
      }
      this.notify();
      return;
    }

    // Stage 1: ICE restart / fresh offer request when PC is still alive and below Stage 2
    if (st.recoveryAttempts === 0 && !shouldReplaceClosed) {
      st.recoveryAttempts = 1;
      st.stage1PendingEpoch = expectedEpoch;
      try {
        if (this.hasHealthyLocalMedia()) {
          this.announce();
          this.ensureLocalTracksOnPeer(id);
          if (this.isMissingRemoteScreenFrom(id)) {
            this.requestOfferFromPeer(id, false);
          }
          const outcome = await this.renegotiateWithIceRestart(id, st);
          if (st.stage1PendingEpoch === expectedEpoch) {
            st.stage1PendingEpoch = null;
          }
          if (outcome === 'failed' && isStillCurrent() && st.recoveryAttempts < this.maxRecoveryAttempts) {
            this.replacePeerConnection(id, st, Math.min(this.maxRecoveryAttempts, st.recoveryAttempts + 1));
          }
        } else if (this.hasLocalSenders(st)) {
          const outcome = await this.renegotiateWithIceRestart(id, st);
          if (st.stage1PendingEpoch === expectedEpoch) {
            st.stage1PendingEpoch = null;
          }
          if (outcome === 'failed' && isStillCurrent() && st.recoveryAttempts < this.maxRecoveryAttempts) {
            this.replacePeerConnection(id, st, Math.min(this.maxRecoveryAttempts, st.recoveryAttempts + 1));
          }
        } else {
          st.stage1PendingEpoch = null;
          this.requestOfferFromPeer(id, false);
        }
      } finally {
        if (st.stage1PendingEpoch === expectedEpoch) {
          st.stage1PendingEpoch = null;
        }
      }
      this.notify();
      return;
    }

    if (!isStillCurrent()) return;

    // Stage 2 (or already closed PC): cleanly tear down and rebuild RTCPeerConnection
    const nextAttempts = Math.min(this.maxRecoveryAttempts, st.recoveryAttempts + 1);
    if (this.hasHealthyLocalMedia()) {
      this.announce();
    }
    this.replacePeerConnection(id, st, nextAttempts);
  }

  private recoverPeer(id: string, _reason: string): Promise<void> {
    if (this.disposed || this.t.status !== 'connected' || !this.peerIds.includes(id)) {
      return Promise.resolve();
    }
    const st = this.pcs.get(id);
    if (!st) {
      if (this.hasHealthyLocalMedia()) {
        this.ensureLocalTracksOnPeer(id);
      }
      if (this.isMissingRemoteScreenFrom(id)) {
        this.requestOfferFromPeer(id, false);
      }
      return Promise.resolve();
    }

    if (st.recoveryPromise && st.recoveryEpoch === this.transportEpoch) {
      return st.recoveryPromise;
    }

    if (this.isPeerHealthy(st)) {
      this.resetPeerRecoveryState(st);
      this.clearPeerDisconnectTimer(st);
      if (this.isMissingRemoteScreenFrom(id)) {
        this.requestOfferFromPeer(id, false);
      }
      return Promise.resolve();
    }

    if (st.recoveryAttempts >= this.maxRecoveryAttempts && !st.needsInitialOffer) {
      return Promise.resolve();
    }

    return this.runWithPeerLock(id, st, async (expectedEpoch) => {
      await this.runPeerRecovery(id, st, expectedEpoch);
    });
  }

  private announce() {
    if (this.disposed) return;
    const streams: Record<string, MediaKind> = {};
    for (const [k, s] of Object.entries(this.local)) {
      if (!s) continue;
      if (k === 'screen' && !this.isAuthorizedHostForScreen(this.t.clientId)) continue;
      streams[s.id] = k as MediaKind;
    }
    this.t.send('mm', { streams });
  }

  private applyRawAnnouncement(from: string, rawMap: Record<string, MediaKind>): boolean {
    const map: Record<string, MediaKind> = {};
    for (const [id, k] of Object.entries(rawMap)) {
      if (k === 'mic' || k === 'cam') {
        map[id] = k;
      } else if (k === 'screen' && this.isAuthorizedHostForScreen(from)) {
        map[id] = k;
      }
    }
    const prevMap = this.announced.get(from) ?? {};
    const changed =
      Object.keys(prevMap).length !== Object.keys(map).length ||
      Object.entries(map).some(([k, v]) => prevMap[k] !== v);
    const hadScreen = Object.values(prevMap).includes('screen');
    const nowHasScreen = Object.values(map).includes('screen');
    this.announced.set(from, map);
    // drop remote streams that are no longer announced
    const rem = this.remote.get(from);
    if (rem) {
      for (const k of ['mic', 'cam', 'screen'] as MediaKind[]) {
        if (rem[k] && map[rem[k]!.id] !== k) {
          rem[k]!.getTracks().forEach((t) => this.pruneSamplesForTrack(t.id));
          delete rem[k];
        }
      }
    }
    for (const [key, stream] of [...this.orphans]) {
      if (key.startsWith(from + ':') && map[stream.id]) {
        this.orphans.delete(key);
        this.assign(from, stream);
      }
    }

    if (nowHasScreen) {
      this.lastScreenState = this.remote.get(from)?.screen ? 'sharing' : 'connecting';
    } else if (hadScreen && !nowHasScreen && !this.remoteSharer() && !this.isLocal('screen')) {
      this.lastScreenState = 'ended';
    }
    return changed;
  }

  private reconcileAnnouncedStreams(): boolean {
    let anyChanged = false;
    for (const [from, rawMap] of this.rawAnnounced) {
      if (this.applyRawAnnouncement(from, rawMap)) {
        anyChanged = true;
      }
    }
    return anyChanged;
  }

  private onAnnounce(from: string, d: any) {
    if (this.disposed) return;
    if (!d || typeof d.streams !== 'object' || d.streams === null) return;
    const rawMap: Record<string, MediaKind> = {};
    for (const [id, k] of Object.entries(d.streams)) {
      if (k === 'mic' || k === 'cam' || k === 'screen') {
        rawMap[id.slice(0, 80)] = k;
      }
    }
    this.rawAnnounced.set(from, rawMap);
    this.applyRawAnnouncement(from, rawMap);
    this.notify();
  }
  private assign(from: string, stream: MediaStream) {
    const kind = this.announced.get(from)?.[stream.id];
    if (!kind) { this.orphans.set(`${from}:${stream.id}`, stream); return; }
    this.remote.set(from, { ...this.remote.get(from), [kind]: stream });
    if (kind === 'screen') {
      this.lastScreenState = 'sharing';
    }
    this.notify();
  }
  private sig(to: string, payload: Record<string, unknown>) { this.t.send('rtc', { to, ...payload }); }

  /** Retrieve diagnostic snapshot of all active WebRTC peer connections and candidate pairs. */
  async getDiagnostics(): Promise<PeerDiagnostic[]> {
    const results: PeerDiagnostic[] = [];
    for (const [peerId, st] of this.pcs) {
      const diag: PeerDiagnostic = {
        peerId,
        connectionState: st.pc.connectionState,
        iceConnectionState: st.pc.iceConnectionState,
        iceGatheringState: st.pc.iceGatheringState,
        signalingState: st.pc.signalingState,
        isRelay: false,
        inboundVideoStreams: [],
        outboundVideoStreams: [],
        inboundAudioStreams: [],
        outboundAudioStreams: []
      };

      try {
        if (typeof st.pc.getStats === 'function') {
          let statsPromise = this.inFlightStats.get(peerId);
          if (!statsPromise) {
            statsPromise = st.pc.getStats();
            this.inFlightStats.set(peerId, statsPromise);
          }
          let stats: any = null;
          try {
            stats = await statsPromise;
          } finally {
            this.inFlightStats.delete(peerId);
          }

          if (stats) {
            this.processPeerStats(peerId, st, stats, diag);
          }
        }
      } catch (err) {
        console.warn(`[rtc] Failed to query stats for peer ${peerId}:`, err);
      }
      results.push(diag);
    }
    return results;
  }

  private processPeerStats(peerId: string, st: PeerState, stats: any, diag: PeerDiagnostic) {
    const reports: any[] = typeof stats.values === 'function'
      ? [...stats.values()]
      : Array.isArray(stats)
      ? stats
      : Object.values(stats);

    const getReport = (id: string) => typeof stats.get === 'function' ? stats.get(id) : reports.find((r: any) => r.id === id);

    // 1. Codec Map
    const codecMap = new Map<string, any>();
    for (const r of reports) {
      if (r.type === 'codec') {
        codecMap.set(r.id, r);
      }
    }

    // 2. Candidate Pair Resolution
    let selectedPair: any = null;
    let selectionConfidence: 'authoritative' | 'explicit' | 'uncertain' = 'uncertain';

    // Priority 1: Transport relationship (authoritative per W3C WebRTC-Stats)
    for (const r of reports) {
      if (r.type === 'transport' && r.selectedCandidatePairId) {
        selectedPair = getReport(r.selectedCandidatePairId);
        if (selectedPair) {
          selectionConfidence = 'authoritative';
          break;
        }
      }
    }
    // Priority 2: Explicitly marked selected on candidate-pair
    if (!selectedPair) {
      const explicitlySelected = reports.filter((r: any) => r.type === 'candidate-pair' && r.selected === true);
      if (explicitlySelected.length === 1) {
        selectedPair = explicitlySelected[0];
        selectionConfidence = 'explicit';
      }
    }
    // When selection cannot be established, candidate pair is indeterminate (uncertain)
    if (!selectedPair) {
      const candidatePairs = reports.filter((r: any) => r.type === 'candidate-pair');
      if (candidatePairs.length > 0) {
        diag.selectedPair = 'Uncertain (candidate pair selection indeterminate)';
      }
    }
    if (selectedPair) {
      const local = getReport(selectedPair.localCandidateId);
      const remote = getReport(selectedPair.remoteCandidateId);
      const localType = local?.candidateType ?? 'unknown';
      const remoteType = remote?.candidateType ?? 'unknown';
      const protocol = (selectedPair.protocol || local?.protocol || 'udp').toUpperCase();
      const isRelay = localType === 'relay' || remoteType === 'relay';
      const formatType = (t: string) => t === 'relay' ? 'TURN (relay)' : t === 'srflx' ? 'STUN (srflx)' : t === 'host' ? 'Host (direct)' : t;

      diag.localCandidateType = localType;
      diag.remoteCandidateType = remoteType;
      diag.isRelay = isRelay;
      diag.selectedPair = `${formatType(localType)} → ${formatType(remoteType)} (${protocol})`;
      diag.bytesSent = num(selectedPair.bytesSent);
      diag.bytesReceived = num(selectedPair.bytesReceived);

      diag.candidatePair = {
        pairId: selectedPair.id,
        state: selectedPair.state ?? 'active',
        selectionConfidence,
        localCandidateType: localType,
        remoteCandidateType: remoteType,
        protocol,
        isRelay,
        selectedPair: diag.selectedPair,
        currentRoundTripTimeMs: typeof selectedPair.currentRoundTripTime === 'number'
          ? Math.round(selectedPair.currentRoundTripTime * 1000)
          : (typeof selectedPair.totalRoundTripTime === 'number' && selectedPair.responsesReceived
            ? Math.round((selectedPair.totalRoundTripTime / selectedPair.responsesReceived) * 1000)
            : undefined),
        availableOutgoingBitrateKbps: typeof selectedPair.availableOutgoingBitrate === 'number'
          ? Math.round(selectedPair.availableOutgoingBitrate / 1000)
          : undefined,
        availableIncomingBitrateKbps: typeof selectedPair.availableIncomingBitrate === 'number'
          ? Math.round(selectedPair.availableIncomingBitrate / 1000)
          : undefined,
        bytesSent: num(selectedPair.bytesSent),
        bytesReceived: num(selectedPair.bytesReceived)
      };
    }

    // 3. Process RTP Reports
    const rem = this.remote.get(peerId);
    const seenOutboundSampleKeys = new Set<string>();
    const seenOutboundSsrcs = new Set<number>();
    const activeOutboundTracks = new Map<string, { mediaType: 'audio' | 'video'; trackId: string }>();

    for (const r of reports) {
      if (r.type === 'inbound-rtp') {
        const isVideo = r.kind === 'video' || r.mediaType === 'video';
        const isAudio = r.kind === 'audio' || r.mediaType === 'audio';
        if (!isVideo && !isAudio) continue;

        const mediaType = isVideo ? 'video' : 'audio';
        const streamKey = String(r.ssrc ?? r.trackIdentifier ?? r.trackId ?? r.id);
        const sampleKey = `${peerId}:inbound:${mediaType}:${streamKey}`;
        const prev = this.rtpSamples.get(sampleKey);
        const nowTs = typeof r.timestamp === 'number' && r.timestamp > 0 ? r.timestamp : Date.now();

        const curBytes = num(r.bytesReceived);
        const curPackets = num(r.packetsReceived);
        const curLost = num(r.packetsLost);
        const curDecoded = num(r.framesDecoded);
        const curDropped = num(r.framesDropped);
        const curJitterDelay = num(r.jitterBufferDelay);
        const curJitterEmitted = num(r.jitterBufferEmittedCount);
        const curConcealed = num(r.concealedSamples);
        const curDuration = num(r.totalSamplesDuration);
        const curDecodeTime = num(r.totalDecodeTime);

        const bitrateKbps = computeBitrateKbps(curBytes, nowTs, prev);
        const packetLossPct = computeLossPct(curPackets, curLost, prev);
        const avgJitterBufferDelayMs = computeAvgJitterBufferDelayMs(curJitterDelay, curJitterEmitted, prev);

        const codec = formatCodecInfo(r.codecId, codecMap);
        const source = classifyInboundSource(r, mediaType, peerId, rem);

        if (isVideo) {
          const frameDropRatioPct = computeDropRatioPct(curDecoded, curDropped, prev);
          const dropSamplingWindowMs = prev && prev.framesDecoded !== undefined && prev.framesDropped !== undefined
            ? Math.max(0, nowTs - prev.timestamp)
            : undefined;
          let avgDecodeTimeMs: number | undefined;
          if (curDecodeTime !== undefined && curDecoded !== undefined && prev && prev.totalDecodeTime !== undefined && prev.framesDecoded !== undefined) {
            const dTime = curDecodeTime - prev.totalDecodeTime;
            const dFrames = curDecoded - prev.framesDecoded;
            if (dFrames > 0 && dTime >= 0) {
              avgDecodeTimeMs = Number(((dTime / dFrames) * 1000).toFixed(1));
            }
          }

          const iv: InboundVideoDiagnostic = {
            trackId: r.trackIdentifier ?? r.trackId,
            source,
            ssrc: num(r.ssrc),
            bytesReceived: curBytes,
            bitrateKbps,
            framesReceived: num(r.framesReceived),
            framesDecoded: curDecoded,
            framesDropped: curDropped,
            frameWidth: num(r.frameWidth),
            frameHeight: num(r.frameHeight),
            framesPerSecond: num(r.framesPerSecond),
            packetsReceived: curPackets,
            packetsLost: curLost,
            packetLossPct,
            frameDropRatioPct,
            dropSamplingWindowMs,
            jitter: num(r.jitter),
            jitterBufferDelay: curJitterDelay,
            jitterBufferEmittedCount: curJitterEmitted,
            avgJitterBufferDelayMs,
            keyframesDecoded: num(r.keyFramesDecoded),
            nackCount: num(r.nackCount),
            pliCount: num(r.pliCount),
            codec,
            decoderImplementation: str(r.decoderImplementation),
            totalDecodeTime: curDecodeTime,
            avgDecodeTimeMs
          };
          diag.inboundVideoStreams.push(iv);
        } else {
          // Inbound Audio
          // Defensible codec-specific mappings for decoded audio sample rate (not RTP clockRate)
          const codecReport = r.codecId ? codecMap.get(r.codecId) : undefined;
          let sampleRate: number | undefined;
          let concealmentUnavailableReason: string | undefined;

          const mime = (codecReport?.mimeType ?? '').toLowerCase();
          if (mime.includes('opus')) {
            // RFC 7587: Opus decoded audio sample rate in WebRTC is 48000 Hz
            sampleRate = 48000;
          } else if (mime.includes('pcmu')) {
            // RFC 3551: PCMU (G.711 u-law) decoded audio sample rate is 8000 Hz
            sampleRate = 8000;
          } else if (mime.includes('pcma')) {
            // RFC 3551: PCMA (G.711 A-law) decoded audio sample rate is 8000 Hz
            sampleRate = 8000;
          } else if (mime.includes('g722')) {
            // RFC 3551 Section 4.5.2: G.722 audio sampling rate is 16000 Hz (even though RTP clockRate is 8000 Hz)
            sampleRate = 16000;
          } else {
            concealmentUnavailableReason = codecReport
              ? `Decoded audio sample rate unavailable for codec ${codecReport.mimeType || 'unknown'}`
              : 'Codec report unavailable from WebRTC stats';
          }

          let concealedSamplesRatioPct: number | undefined;
          if (curConcealed !== undefined && curDuration !== undefined && prev && prev.concealedSamples !== undefined && prev.totalSamplesDuration !== undefined) {
            const dConcealed = curConcealed - prev.concealedSamples;
            const dDuration = curDuration - prev.totalSamplesDuration;
            if (dDuration > 0 && dConcealed >= 0) {
              if (sampleRate !== undefined) {
                const expectedSamples = dDuration * sampleRate;
                if (expectedSamples > 0) {
                  concealedSamplesRatioPct = Number(((dConcealed / expectedSamples) * 100).toFixed(1));
                }
              }
            }
          }

          const trackId = r.trackIdentifier ?? r.trackId;
          const matchedTrack = rem ? (
            source === 'screen-audio' ? rem.screen?.getAudioTracks().find(t => t.id === trackId) :
            source === 'mic' ? rem.mic?.getAudioTracks().find(t => t.id === trackId) :
            undefined
          ) : undefined;

          const audioLevel = num(r.audioLevel);
          const totalAudioEnergy = num(r.totalAudioEnergy);
          const deltaEnergy = totalAudioEnergy !== undefined && prev?.audioEnergy !== undefined ? totalAudioEnergy - prev.audioEnergy : undefined;

          let audioStatus: 'muted' | 'active' | 'silent' | 'unknown' = 'unknown';
          let audioActive = false;
          if (matchedTrack && matchedTrack.muted) {
            audioStatus = 'muted';
          } else if (audioLevel !== undefined || deltaEnergy !== undefined) {
            const hasSound = (audioLevel !== undefined && audioLevel > 0.005) || (deltaEnergy !== undefined && deltaEnergy > 0.0001);
            audioActive = hasSound;
            audioStatus = hasSound ? 'active' : 'silent';
          } else {
            audioStatus = 'unknown';
          }

          const ia: InboundAudioDiagnostic = {
            trackId,
            source,
            ssrc: num(r.ssrc),
            bytesReceived: curBytes,
            bitrateKbps,
            packetsReceived: curPackets,
            packetsLost: curLost,
            packetLossPct,
            jitter: num(r.jitter),
            jitterBufferDelay: curJitterDelay,
            jitterBufferEmittedCount: curJitterEmitted,
            avgJitterBufferDelayMs,
            audioLevel,
            totalAudioEnergy,
            totalSamplesDuration: curDuration,
            concealedSamples: curConcealed,
            silentConcealedSamples: num(r.silentConcealedSamples),
            concealedSamplesRatioPct,
            concealmentUnavailableReason,
            sampleRate,
            codec,
            roundTripTimeMs: typeof r.roundTripTime === 'number' ? Math.round(r.roundTripTime * 1000) : undefined,
            trackMuted: matchedTrack ? matchedTrack.muted : undefined,
            trackEnabled: matchedTrack ? matchedTrack.enabled : undefined,
            audioActive,
            audioStatus
          };
          diag.inboundAudioStreams.push(ia);
        }

        // Store new sample with trackId and mediaKind
        this.rtpSamples.set(sampleKey, {
          timestamp: nowTs,
          peerId,
          direction: 'inbound',
          mediaType: isVideo ? 'video' : 'audio',
          mediaKind: source === 'screen' || source === 'screen-audio' ? 'screen' : source === 'cam' ? 'cam' : source === 'mic' ? 'mic' : undefined,
          trackId: r.trackIdentifier ?? r.trackId,
          bytes: curBytes,
          packets: curPackets,
          packetsLost: curLost,
          framesDecoded: curDecoded,
          framesDropped: curDropped,
          framesReceived: num(r.framesReceived),
          jitterBufferDelay: curJitterDelay,
          jitterBufferEmittedCount: curJitterEmitted,
          totalSamplesDuration: curDuration,
          concealedSamples: curConcealed,
          totalDecodeTime: curDecodeTime,
          audioEnergy: num(r.totalAudioEnergy)
        });
      } else if (r.type === 'outbound-rtp') {
        const isVideo = r.kind === 'video' || r.mediaType === 'video';
        const isAudio = r.kind === 'audio' || r.mediaType === 'audio';
        if (!isVideo && !isAudio) continue;

        const mediaType = isVideo ? 'video' : 'audio';
        const mediaSource = findMediaSourceReport(r, getReport);
        const resolvedTrackId = resolveOutboundTrackId(r, mediaSource);
        const curSsrc = nonNegNum(r.ssrc);
        const streamKey = String(r.ssrc ?? resolvedTrackId ?? r.id);
        const sampleKey = `${peerId}:outbound:${mediaType}:${streamKey}`;

        const activeIdentity = collectActiveOutboundIdentity(st, mediaType, this.local);
        const existingSample = this.rtpSamples.get(sampleKey);
        const knownSsrcMeta = curSsrc !== undefined ? st.ssrcTrackMap.get(curSsrc) : undefined;
        if (isStaleOutboundReport(r, resolvedTrackId, curSsrc, st, activeIdentity, mediaType)) {
          this.rtpSamples.delete(sampleKey);
          if (
            curSsrc !== undefined &&
            shouldRetireOutboundSsrc(resolvedTrackId, existingSample, knownSsrcMeta, st, activeIdentity, mediaType)
          ) {
            st.retiredSsrcs.add(curSsrc);
            st.ssrcTrackMap.delete(curSsrc);
          }
          continue;
        }

        const prev = existingSample;
        const nowTs = typeof r.timestamp === 'number' && Number.isFinite(r.timestamp) && r.timestamp > 0 ? r.timestamp : Date.now();
        const deltaMs = validSampleWindowMs(nowTs, prev);

        const curBytes = nonNegNum(r.bytesSent);
        const curPackets = nonNegNum(r.packetsSent);
        const curFramesSent = nonNegNum(r.framesSent);
        const curFramesEncoded = nonNegNum(r.framesEncoded);
        const curTotalEncodeTime = nonNegNum(r.totalEncodeTime);
        const curQLDurations = parseQualityLimitationDurations(r.qualityLimitationDurations);

        const bitrateKbps = computeBitrateKbps(curBytes, nowTs, prev);
        const codec = formatCodecInfo(r.codecId, codecMap);
        const source = classifyOutboundSource(r, mediaType, st, resolvedTrackId);
        let outboundAudioEnergy: number | undefined;

        if (isVideo) {
          const rawTargetBitrate = nonNegNum(r.targetBitrate);
          const targetBitrateKbps = rawTargetBitrate !== undefined ? Math.round(rawTargetBitrate / 1000) : undefined;

          const deltaFramesEncoded = deltaMs !== undefined ? computeNonNegDelta(curFramesEncoded, prev?.framesEncoded) : undefined;
          const deltaFramesSent = deltaMs !== undefined ? computeNonNegDelta(curFramesSent, prev?.framesSent) : undefined;
          const deltaTotalEncodeTime = deltaMs !== undefined ? computeNonNegDelta(curTotalEncodeTime, prev?.totalEncodeTime) : undefined;

          const encodedFps = deltaMs !== undefined && deltaFramesEncoded !== undefined
            ? Number((deltaFramesEncoded / (deltaMs / 1000)).toFixed(1))
            : undefined;

          // Division by deltaFramesEncoded === 0 is undefined; resets invalidate avgEncodeTimeMs cleanly
          const avgEncodeTimeMs = deltaFramesEncoded !== undefined && deltaFramesEncoded > 0 && deltaTotalEncodeTime !== undefined
            ? Number(((deltaTotalEncodeTime / deltaFramesEncoded) * 1000).toFixed(1))
            : undefined;

          const deltaQualityLimitationDurations = computeQualityLimitationDeltas(
            curQLDurations,
            prev?.qualityLimitationDurations,
            deltaMs
          );

          const captureWidth = (() => {
            const w = num(mediaSource?.width);
            return w !== undefined && w > 0 ? w : undefined;
          })();
          const captureHeight = (() => {
            const h = num(mediaSource?.height);
            return h !== undefined && h > 0 ? h : undefined;
          })();
          const captureFps = nonNegNum(mediaSource?.framesPerSecond);

          const senderParameters = readSenderParametersDiagnostic(st, source, resolvedTrackId);

          const ov: OutboundVideoDiagnostic = {
            trackId: resolvedTrackId,
            source,
            ssrc: curSsrc,
            active: typeof r.active === 'boolean' ? r.active : undefined,
            bytesSent: curBytes,
            bitrateKbps,
            targetBitrateKbps,
            framesEncoded: curFramesEncoded,
            framesSent: curFramesSent,
            deltaFramesEncoded,
            deltaFramesSent,
            encodedFps,
            frameWidth: num(r.frameWidth),
            frameHeight: num(r.frameHeight),
            framesPerSecond: nonNegNum(r.framesPerSecond),
            captureWidth,
            captureHeight,
            captureFps,
            qualityLimitationReason: str(r.qualityLimitationReason),
            qualityLimitationDurations: curQLDurations,
            deltaQualityLimitationDurations,
            totalEncodeTime: curTotalEncodeTime,
            deltaTotalEncodeTime: deltaTotalEncodeTime !== undefined ? Number(deltaTotalEncodeTime.toFixed(6)) : undefined,
            avgEncodeTimeMs,
            retransmittedBytesSent: nonNegNum(r.retransmittedBytesSent),
            retransmittedPacketsSent: nonNegNum(r.retransmittedPacketsSent),
            nackCount: nonNegNum(r.nackCount),
            pliCount: nonNegNum(r.pliCount),
            codec,
            encoderImplementation: str(r.encoderImplementation),
            senderParameters
          };
          diag.outboundVideoStreams.push(ov);
        } else {
          // Outbound Audio
          const trackId = resolvedTrackId;
          const matchedTrack = (
            source === 'screen-audio' ? this.local.screen?.getAudioTracks().find(t => t.id === trackId) :
            source === 'mic' ? this.local.mic?.getAudioTracks().find(t => t.id === trackId) :
            undefined
          );

          const audioLevel = num(mediaSource?.audioLevel) ?? num(r.audioLevel);
          const totalAudioEnergy = num(mediaSource?.totalAudioEnergy) ?? num(r.totalAudioEnergy);
          outboundAudioEnergy = totalAudioEnergy;
          const deltaEnergy = totalAudioEnergy !== undefined && prev?.audioEnergy !== undefined ? totalAudioEnergy - prev.audioEnergy : undefined;

          let audioStatus: 'muted' | 'active' | 'silent' | 'unknown' = 'unknown';
          let audioActive = false;
          if (matchedTrack && matchedTrack.muted) {
            audioStatus = 'muted';
          } else if (audioLevel !== undefined || deltaEnergy !== undefined) {
            const hasSound = (audioLevel !== undefined && audioLevel > 0.005) || (deltaEnergy !== undefined && deltaEnergy > 0.0001);
            audioActive = hasSound;
            audioStatus = hasSound ? 'active' : 'silent';
          } else {
            audioStatus = 'unknown';
          }

          const rawTargetBitrate = nonNegNum(r.targetBitrate);
          const oa: OutboundAudioDiagnostic = {
            trackId,
            source,
            ssrc: curSsrc,
            bytesSent: curBytes,
            bitrateKbps,
            packetsSent: curPackets,
            retransmittedPacketsSent: num(r.retransmittedPacketsSent),
            nackCount: num(r.nackCount),
            audioLevel,
            totalAudioEnergy,
            codec,
            targetBitrateKbps: rawTargetBitrate !== undefined ? Math.round(rawTargetBitrate / 1000) : undefined,
            trackMuted: matchedTrack ? matchedTrack.muted : undefined,
            trackEnabled: matchedTrack ? matchedTrack.enabled : undefined,
            audioActive,
            audioStatus
          };
          diag.outboundAudioStreams.push(oa);
        }

        // Store new sample with trackId, mediaKind, ssrc, and encode counters
        const resolvedMediaKind: MediaKind | undefined =
          source === 'screen' || source === 'screen-audio' ? 'screen' :
          source === 'cam' ? 'cam' :
          source === 'mic' ? 'mic' :
          undefined;
        this.rtpSamples.set(sampleKey, {
          timestamp: nowTs,
          peerId,
          direction: 'outbound',
          mediaType: isVideo ? 'video' : 'audio',
          mediaKind: resolvedMediaKind,
          trackId: resolvedTrackId,
          ssrc: curSsrc,
          bytes: curBytes,
          packets: curPackets,
          framesSent: curFramesSent,
          framesEncoded: curFramesEncoded,
          totalEncodeTime: curTotalEncodeTime,
          qualityLimitationDurations: curQLDurations,
          audioEnergy: outboundAudioEnergy
        });
        seenOutboundSampleKeys.add(sampleKey);
        if (curSsrc !== undefined) {
          seenOutboundSsrcs.add(curSsrc);
          const prevMeta = st.ssrcTrackMap.get(curSsrc);
          const trackChanged = Boolean(resolvedTrackId && prevMeta?.trackId && resolvedTrackId !== prevMeta.trackId);
          st.ssrcTrackMap.set(curSsrc, {
            trackId: resolvedTrackId ?? prevMeta?.trackId,
            mediaKind: resolvedMediaKind ?? (trackChanged ? undefined : prevMeta?.mediaKind),
            mediaType
          });
        }
        if (resolvedTrackId) {
          activeOutboundTracks.set(`${mediaType}:${resolvedTrackId}`, { mediaType, trackId: resolvedTrackId });
        }
      }
    }

    // Prune superseded/orphaned SSRC samples & auxiliary mappings after all active reports have been observed
    if (activeOutboundTracks.size > 0 || st.retiredTrackIds.size > 0 || st.retiredSsrcs.size > 0) {
      for (const [key, rec] of this.rtpSamples.entries()) {
        if (rec.peerId !== peerId || rec.direction !== 'outbound' || seenOutboundSampleKeys.has(key)) continue;
        const isSupersededForActiveTrack = Boolean(
          rec.mediaType &&
          rec.trackId &&
          activeOutboundTracks.has(`${rec.mediaType}:${rec.trackId}`)
        );
        const isKnownRetired = Boolean(
          (rec.trackId && st.retiredTrackIds.has(rec.trackId)) ||
          (rec.ssrc !== undefined && st.retiredSsrcs.has(rec.ssrc))
        );
        if (isSupersededForActiveTrack || isKnownRetired) {
          this.rtpSamples.delete(key);
        }
      }
      for (const [ssrc, meta] of st.ssrcTrackMap.entries()) {
        if (seenOutboundSsrcs.has(ssrc)) continue;
        const isSupersededForActiveTrack = Boolean(
          meta.trackId &&
          activeOutboundTracks.has(`${meta.mediaType}:${meta.trackId}`)
        );
        const isKnownRetiredTrack = Boolean(meta.trackId && st.retiredTrackIds.has(meta.trackId));
        if (isKnownRetiredTrack) {
          st.retiredSsrcs.add(ssrc);
          st.ssrcTrackMap.delete(ssrc);
        } else if (isSupersededForActiveTrack || st.retiredSsrcs.has(ssrc)) {
          st.ssrcTrackMap.delete(ssrc);
        }
      }
    }

    // Set legacy shortcuts (prioritizing screen, then first stream)
    diag.inboundVideo = diag.inboundVideoStreams.find(s => s.source === 'screen') ?? diag.inboundVideoStreams[0];
    diag.outboundVideo = diag.outboundVideoStreams.find(s => s.source === 'screen') ?? diag.outboundVideoStreams[0];
    diag.inboundAudio = diag.inboundAudioStreams.find(s => s.source === 'screen-audio') ?? diag.inboundAudioStreams[0];
    diag.outboundAudio = diag.outboundAudioStreams.find(s => s.source === 'screen-audio') ?? diag.outboundAudioStreams[0];
  }

  private createPc(id: string, recoveryAttempts = 0): PeerState {
    const pc = new RTCPeerConnection(this.cfg);
    const generation = ++this.pcGenSeq;
    const st: PeerState = {
      pc,
      polite: this.t.clientId < id,
      makingOffer: false,
      ignoreOffer: false,
      senders: new Map(),
      candidateQueue: [],
      retiredTrackIds: new Set(),
      retiredSsrcs: new Set(),
      retiredMediaTypes: new Set(),
      ssrcTrackMap: new Map(),
      generation,
      disconnectTimer: null,
      recoveryAttempts,
      recoveryPromise: null,
      recoveryEpoch: null,
      stage1PendingEpoch: null,
      initialOfferPendingEpoch: null,
      needsInitialOffer: false,
      initialOfferInterrupts: 0,
      lastOfferOutcome: null,
      lastOfferEpoch: null,
      makingOfferDepth: 0,
      remoteOfferEpoch: 0
    };
    pc.onicecandidate = (e) => {
      if (this.disposed || this.pcs.get(id) !== st || pc.connectionState === 'closed') return;
      if (e.candidate) this.sig(id, { candidate: typeof (e.candidate as any).toJSON === 'function' ? e.candidate.toJSON() : e.candidate });
    };
    pc.onnegotiationneeded = async () => {
      if (this.disposed || st.makingOffer || st.pc.signalingState !== 'stable' || this.pcs.get(id) !== st) return;
      const expectedEpoch = this.transportEpoch;
      const releaseMakingOffer = this.acquireMakingOffer(st);
      try {
        await pc.setLocalDescription();
        if (
          this.disposed ||
          this.pcs.get(id) !== st ||
          st.generation !== generation ||
          expectedEpoch !== this.transportEpoch ||
          pc.connectionState === 'closed' ||
          this.t.status !== 'connected'
        ) {
          return;
        }
        const desc = this.serializeDescription(pc.localDescription);
        if (desc) this.sig(id, { description: desc });
      } catch (e) { console.warn('[rtc] negotiation failed', e); }
      finally {
        releaseMakingOffer();
      }
    };
    pc.ontrack = (e) => {
      if (this.disposed || this.pcs.get(id) !== st) return;
      if (e.streams[0]) this.assign(id, e.streams[0]);
    };
    pc.onconnectionstatechange = () => {
      if (this.disposed || this.pcs.get(id) !== st) return;
      const state = pc.connectionState;
      if (state === 'connected') {
        this.clearPeerDisconnectTimer(st);
        this.resetPeerRecoveryState(st);
      } else if (state === 'disconnected') {
        this.scheduleDisconnectRecovery(id, st);
      } else if (state === 'failed' || state === 'closed') {
        this.clearPeerDisconnectTimer(st);
        if (this.t.status === 'connected') {
          void this.recoverPeer(id, `connection-${state}`);
        }
      }
      this.notify();
    };
    pc.oniceconnectionstatechange = () => {
      if (this.disposed || this.pcs.get(id) !== st) return;
      const iceState = pc.iceConnectionState;
      if (iceState === 'connected' || iceState === 'completed') {
        if (pc.connectionState === 'connected') {
          this.clearPeerDisconnectTimer(st);
          this.resetPeerRecoveryState(st);
        }
      } else if (iceState === 'disconnected') {
        this.scheduleDisconnectRecovery(id, st);
      } else if (iceState === 'failed' && this.t.status === 'connected') {
        this.clearPeerDisconnectTimer(st);
        void this.recoverPeer(id, 'ice-failed');
      }
      this.notify();
    };
    pc.onicegatheringstatechange = () => {
      if (this.disposed || this.pcs.get(id) !== st) return;
      this.notify();
    };
    this.pcs.set(id, st);
    return st;
  }
  private addTo(id: string, kind: MediaKind, stream: MediaStream, liveOnly = false) {
    const st = this.pcs.get(id) ?? this.createPc(id);
    const existing = st.senders.get(kind);
    if (existing && existing.length > 0) {
      for (const ts of existing) {
        this.retireSenderTrack(id, st, ts.trackId, kind, ts.mediaType);
        try { st.pc.removeTrack(ts.sender); } catch { /* ignore */ }
      }
      st.senders.delete(kind);
      this.refreshRetiredMediaTypes(st);
    }
    const senders: TrackSender[] = [];
    const tracks = liveOnly ? stream.getTracks().filter((t) => t.readyState !== 'ended') : stream.getTracks();
    for (const tr of tracks) {
      try {
        const sender = st.pc.addTrack(tr, stream);
        const mediaType = tr.kind as 'audio' | 'video';
        st.retiredTrackIds.delete(tr.id);
        st.retiredMediaTypes.delete(mediaType);
        const ts: TrackSender = {
          sender,
          trackId: tr.id,
          kind,
          mediaType
        };
        senders.push(ts);
        if (kind === 'screen') {
          this.logScreenEvent('track-added-to-peer', `Peer: ${id}, track: ${tr.kind} (${tr.id})`);
          if (tr.kind === 'video') {
            ts.requestedParams = {
              setParametersStatus: 'unsupported'
            };
          }
          if (tr.kind === 'video' && typeof sender.getParameters === 'function') {
            try {
              const params = sender.getParameters();
              if (params && params.encodings && params.encodings.length > 0) {
                let modified = false;
                (params as any).degradationPreference = 'maintain-framerate';
                modified = true;
                const peerCount = Math.max(1, this.peerIds.length);
                const targetBitrate = peerCount > 2 ? 3_000_000 : 4_500_000;
                if (params.encodings[0].maxBitrate === undefined || params.encodings[0].maxBitrate > targetBitrate) {
                  params.encodings[0].maxBitrate = targetBitrate;
                  modified = true;
                }
                const requestedPref = str((params as any).degradationPreference);
                const appliedBitrate = num(params.encodings[0].maxBitrate);
                ts.requestedParams = {
                  ...(requestedPref ? { degradationPreference: requestedPref } : {}),
                  ...(appliedBitrate !== undefined
                    ? { maxBitrate: appliedBitrate, maxBitrateKbps: Math.round(appliedBitrate / 1000) }
                    : {}),
                  setParametersStatus: modified && typeof sender.setParameters === 'function' ? 'pending' : 'unsupported'
                };
                if (modified && typeof sender.setParameters === 'function') {
                  sender.setParameters(params).then(() => {
                    if (ts.requestedParams) ts.requestedParams.setParametersStatus = 'applied';
                  }).catch((err) => {
                    if (ts.requestedParams) {
                      ts.requestedParams.setParametersStatus = 'rejected';
                      ts.requestedParams.setParametersError = str(err?.message) ?? 'setParameters rejected';
                    }
                    console.warn('[media] Safe setParameters notice:', err?.message);
                  });
                }
              } else if (ts.requestedParams) {
                ts.requestedParams = { setParametersStatus: 'none' };
              }
            } catch (err: any) {
              if (ts.requestedParams) {
                const errMsg = str(err?.message);
                ts.requestedParams = {
                  setParametersStatus: 'unsupported',
                  ...(errMsg ? { setParametersError: errMsg } : {})
                };
              }
              // Gracefully handle unsupported getParameters/setParameters
            }
          }
        }
      } catch (e) {
        console.warn(`[media] Failed to add track ${tr.kind} to peer ${id}`, e);
      }
    }
    st.senders.set(kind, senders);
  }
  private dropPeer(id: string) {
    const st = this.pcs.get(id);
    if (st) {
      this.clearPeerDisconnectTimer(st);
      st.recoveryPromise = null;
      st.recoveryEpoch = null;
      st.stage1PendingEpoch = null;
      st.initialOfferPendingEpoch = null;
      st.needsInitialOffer = false;
      st.initialOfferInterrupts = 0;
      st.ssrcTrackMap.clear();
      st.retiredTrackIds.clear();
      st.retiredSsrcs.clear();
      st.retiredMediaTypes.clear();
      st.pc.ontrack = null;
      st.pc.onicecandidate = null;
      st.pc.onnegotiationneeded = null;
      st.pc.onconnectionstatechange = null;
      st.pc.oniceconnectionstatechange = null;
      st.pc.onicegatheringstatechange = null;
      try { st.pc.close(); } catch { /* already closed */ }
      this.pcs.delete(id);
    }
    this.remote.delete(id); this.announced.delete(id); this.rawAnnounced.delete(id);
    this.inFlightStats.delete(id);
    this.recoverRequestTimestamps.delete(id);
    this.pendingRecoverSignals.delete(id);
    for (const k of [...this.rtpSamples.keys()]) {
      if (k.startsWith(`${id}:`)) this.rtpSamples.delete(k);
    }
    for (const k of [...this.orphans.keys()]) if (k.startsWith(id + ':')) this.orphans.delete(k);
    this.notify();
  }

  private async handleRecoverOfferSignal(from: string, initialResetPeer: boolean): Promise<void> {
    if (!this.hasHealthyLocalMedia()) {
      this.announce();
      return;
    }
    this.announce();

    const requestEpoch = this.transportEpoch;
    let resetPeer = initialResetPeer;

    for (let pass = 0; pass < 4; pass++) {
      if (
        this.disposed ||
        this.t.status !== 'connected' ||
        !this.peerIds.includes(from) ||
        requestEpoch !== this.transportEpoch ||
        !this.hasHealthyLocalMedia()
      ) {
        return;
      }

      const current = this.pcs.get(from);
      if (current && current.recoveryPromise && current.recoveryEpoch === this.transportEpoch) {
        const targetGen = current.generation;
        const prevPending = this.pendingRecoverSignals.get(from);
        const mergedReset =
          (prevPending && prevPending.epoch === requestEpoch ? prevPending.resetPeer : false) ||
          resetPeer;
        const mySeq = ++this.recoverSignalSeq;
        this.pendingRecoverSignals.set(from, {
          seq: mySeq,
          resetPeer: mergedReset,
          epoch: requestEpoch
        });

        await current.recoveryPromise;

        const latestPending = this.pendingRecoverSignals.get(from);
        if (!latestPending || latestPending.seq !== mySeq) {
          return;
        }
        this.pendingRecoverSignals.delete(from);

        if (
          this.disposed ||
          this.t.status !== 'connected' ||
          !this.peerIds.includes(from) ||
          requestEpoch !== this.transportEpoch ||
          !this.hasHealthyLocalMedia()
        ) {
          return;
        }

        const afterSt = this.pcs.get(from);
        if (afterSt && afterSt.generation !== targetGen) {
          // Existing PC was replaced by a newer peer connection during the lock; do not destroy the newer PC.
          return;
        }
        if (
          afterSt === current &&
          !mergedReset &&
          current.lastOfferOutcome === 'sent' &&
          current.lastOfferEpoch === requestEpoch
        ) {
          // The active lock already sent a fresh offer for this transport epoch.
          return;
        }
        resetPeer = mergedReset;
        continue;
      }

      const needsReplace =
        resetPeer ||
        !current ||
        this.isPcClosed(current.pc) ||
        current.pc.connectionState === 'failed' ||
        current.pc.connectionState === 'disconnected' ||
        current.pc.signalingState !== 'stable';

      if (needsReplace) {
        this.replacePeerConnection(from, current, 0);
        return;
      }

      const targetGen = current.generation;
      await this.runWithPeerLock(from, current, async (expectedEpoch) => {
        if (
          this.disposed ||
          this.pcs.get(from) !== current ||
          current.generation !== targetGen ||
          expectedEpoch !== this.transportEpoch ||
          this.t.status !== 'connected' ||
          !this.peerIds.includes(from)
        ) {
          return;
        }
        this.ensureLocalTracksOnPeer(from);
        const outcome = await this.renegotiateWithIceRestart(from, current);
        if (
          outcome === 'failed' &&
          !this.disposed &&
          this.pcs.get(from) === current &&
          current.generation === targetGen &&
          expectedEpoch === this.transportEpoch &&
          this.t.status === 'connected' &&
          this.peerIds.includes(from) &&
          current.recoveryAttempts < this.maxRecoveryAttempts
        ) {
          const nextAttempts = Math.min(this.maxRecoveryAttempts, current.recoveryAttempts + 2);
          this.replacePeerConnection(from, current, nextAttempts);
        }
      });
      return;
    }
  }

  private async onSignal(from: string, d: any) {
    if (this.disposed) return;
    if (!d || d.to !== this.t.clientId) return;
    // SEC-03 fix: Validate sender is in the authorized room roster before allocating resources.
    // Reject unknown or departed peers to prevent unbounded RTCPeerConnection allocation.
    if (!this.peerIds.includes(from)) return;
    // SEC-03 fix: Enforce maximum peer connection count based on room capacity.
    // Room max is typically 6-12; we allow up to 12 peers (max room size).
    const MAX_PEERS = 12;
    if (this.pcs.size >= MAX_PEERS && !this.pcs.has(from)) return;

    if (d.recover === 'offer') {
      if (this.t.status !== 'connected') return;
      const now = this.now();
      const lastReq = this.recoverRequestTimestamps.get(from);
      if (
        lastReq !== undefined &&
        lastReq.epoch === this.transportEpoch &&
        now >= lastReq.at &&
        now - lastReq.at < this.recoverRequestCooldownMs
      ) {
        return;
      }
      this.recoverRequestTimestamps.set(from, { at: now, epoch: this.transportEpoch });

      try {
        await this.handleRecoverOfferSignal(from, Boolean(d.resetPeer));
      } catch (e) {
        console.warn('[rtc] recover offer signal error', e);
      }
      return;
    }

    let st = this.pcs.get(from);
    if (!st) {
      st = this.createPc(from);
    } else if (st.pc.connectionState === 'closed') {
      st = this.replacePeerConnection(from, st, 0, { skipSignal: true });
    }
    const expectedGen = st.generation;
    const expectedEpoch = this.transportEpoch;
    try {
      if (d.description && typeof d.description.type === 'string') {
        const collision = d.description.type === 'offer' && (st.makingOffer || st.pc.signalingState !== 'stable');
        st.ignoreOffer = !st.polite && collision;
        if (st.ignoreOffer) return;
        if (d.description.type === 'offer') {
          st.remoteOfferEpoch++;
        }
        await st.pc.setRemoteDescription(d.description);
        if (this.disposed || this.pcs.get(from) !== st || st.generation !== expectedGen) return;
        if (st.candidateQueue.length) {
          for (const cand of st.candidateQueue) {
            if (this.disposed || this.pcs.get(from) !== st || st.generation !== expectedGen) return;
            try { await st.pc.addIceCandidate(cand); } catch (e) { console.warn('[rtc] queued candidate error', e); }
          }
          st.candidateQueue = [];
        }
        if (d.description.type === 'offer') {
          await st.pc.setLocalDescription();
          if (
            this.disposed ||
            this.pcs.get(from) !== st ||
            st.generation !== expectedGen ||
            expectedEpoch !== this.transportEpoch ||
            st.pc.connectionState === 'closed' ||
            this.t.status !== 'connected'
          ) {
            return;
          }
          const desc = this.serializeDescription(st.pc.localDescription);
          if (desc) this.sig(from, { description: desc });
        }
      } else if (d.candidate) {
        if (!st.pc.remoteDescription) {
          st.candidateQueue.push(d.candidate);
        } else {
          try { await st.pc.addIceCandidate(d.candidate); } catch (e) { if (!st.ignoreOffer) console.warn('[rtc] candidate', e); }
        }
      }
    } catch (e) { console.warn('[rtc] signal error', e); }
  }
}
