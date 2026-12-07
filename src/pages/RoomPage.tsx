import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Bookmark, Check, ChevronsRight, Clapperboard, Copy, Crown, ListVideo, MessagesSquare, Settings, Wifi, WifiOff, Columns2, Rows2, Dices, Activity, MonitorUp, MonitorOff, Scroll, UserPlus } from 'lucide-react';
import { Chat } from '../components/Chat';
import { DiagnosticsOverlay } from '../components/DiagnosticsOverlay';
import { EmaPanel } from '../components/EmaPanel';
import { GamesPanel } from '../components/GamesPanel';
import { InviteShareModal, PostCreateInviteBanner } from '../components/InviteShareModal';
import { MediaDock, RemoteAudioReceivers } from '../components/MediaDock';
import { ModeBadge } from '../components/ModeBadge';
import { MomentsPanel, RoomPanel, WatchlistPanel } from '../components/Panels';
import { ReactionBar } from '../components/ReactionBar';
import { SourceForm } from '../components/SourceForm';
import { Stage, type LocalFile } from '../components/Stage';
import { Avatar } from '../components/Avatar';
import { Furin } from '../components/Furin';
import { SeasonalAtmosphere } from '../components/SeasonalAtmosphere';
import { useChat } from '../hooks/useChat';
import { useFullscreen } from '../hooks/useFullscreen';
import { useReactions } from '../hooks/useReactions';
import { useRoomSession } from '../hooks/useRoomSession';
import { useRoomStore } from '../hooks/useRoomStore';
import { liveConfigured } from '../lib/env';
import { isValidRoomId } from '../lib/ids';
import { buildInviteUrl, copyTextWithFallback } from '../lib/invite';
import {
  formatUserFriendlyError,
  getNextTabForKey,
  resolveNextViewMode,
  resolveScreenShareControl,
  ROOM_TAB_ORDER,
  type RoomTab
} from '../lib/roomUi';
import { loadPrefs, loadProfile, savePrefs, type Prefs } from '../lib/storage';
import type { MediaSource, Profile } from '../lib/types';

type Tab = RoomTab;
const noopSub = () => () => {};

export default function RoomPage() {
  const { roomId = '' } = useParams();
  const profile = loadProfile();
  if (!isValidRoomId(roomId)) return <Fail msg="That room link is not valid." />;
  if (!profile) return <Navigate to={`/start?join=${roomId}`} replace />;
  return <RoomView key={roomId} roomId={roomId} profile={profile} />;
}

function Fail({ msg }: { msg: string }) {
  return (
    <div className="grid min-h-screen place-items-center p-6"><div className="panel max-w-md p-8 text-center"><p className="text-4xl">🍂</p><h1 className="mt-3 font-display text-2xl font-bold">Can't open this room</h1><p className="mt-2 text-sm text-paper/70" role="alert">{msg}</p><Link to="/start" className="btn-lantern mt-6">Create or join another room</Link></div></div>
  );
}

function RoomView({ roomId, profile }: { roomId: string; profile: Profile }) {
  const nav = useNavigate();
  const location = useLocation();
  const justCreatedOnEntry = Boolean((location.state as { justCreated?: boolean } | null)?.justCreated);
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [tab, setTab] = useState<Tab>('chat');
  const [panelOpen, setPanelOpen] = useState(true);
  const [theater, setTheater] = useState(false);
  const [viewMode, setViewMode] = useState<'video' | 'screen'>('video');
  const [localFile, setLocalFile] = useState<LocalFile | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [diagOpen, setDiagOpen] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteOpenedBlocked, setInviteOpenedBlocked] = useState(false);
  const [showWelcomeInvite, setShowWelcomeInvite] = useState(justCreatedOnEntry);
  const [screenErr, setScreenErr] = useState('');
  const [voiceAudioBlocked, setVoiceAudioBlocked] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const retryVoiceAudioRef = useRef<() => void>(() => {});
  const tablistRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const cdTimer = useRef<ReturnType<typeof setInterval>>();
  const inviteTimer = useRef<ReturnType<typeof setTimeout>>();
  const prevScreenActiveRef = useRef(false);

  const handleVoiceAudioStateChange = useCallback((blocked: boolean, retry: () => void) => {
    retryVoiceAudioRef.current = retry;
    setVoiceAudioBlocked(blocked);
  }, []);

  const handleRetryVoiceAudio = useCallback(() => {
    retryVoiceAudioRef.current();
  }, []);

  const handleDismissScreenError = useCallback(() => {
    setScreenErr('');
  }, []);

  const S = useRoomSession(roomId, profile);
  const { session, peers } = S;
  const { isFs, toggle: toggleFs, supported: fsSupported } = useFullscreen(stageRef);
  const chatVisible = panelOpen && tab === 'chat' && !isFs && !theater;
  const chat = useChat(session, profile, peers, chatVisible, !chatVisible, prefs);
  const rx = useReactions(session, peers, profile.nickname);
  const store = useRoomStore(roomId, session);
  const subscribeMedia = useCallback(
    (cb: () => void) => session?.media.subscribe(cb) ?? noopSub(),
    [session?.media]
  );
  const getMediaVersion = useCallback(
    () => session?.media.version ?? 0,
    [session?.media]
  );
  useSyncExternalStore(subscribeMedia, getMediaVersion, getMediaVersion);

  const setPrefs = (p: Prefs) => { setPrefsState(p); savePrefs(p); };
  const media = session?.media;
  const screenState = media?.getScreenState() ?? { state: 'idle', sharerId: null, isLocal: false, hasAudio: false, warning: null };
  const remoteSharerId = media?.remoteSharer() ?? null;
  const screenStream = media ? (media.local.screen ?? (remoteSharerId ? media.remote.get(remoteSharerId)?.screen ?? null : null)) : null;
  const sharerName = peers.find((p) => p.clientId === (screenState.sharerId ?? remoteSharerId))?.nickname ?? 'Someone';
  const isScreenSharing = media?.isLocal('screen') ?? false;
  const screenActive = isScreenSharing || Boolean(remoteSharerId) || Boolean(screenStream);
  const shareControl = resolveScreenShareControl(S.isHost, isScreenSharing);

  // Sync viewMode with screen-share start/end transitions (including browser stop / host disconnect)
  useEffect(() => {
    const nextMode = resolveNextViewMode(viewMode, prevScreenActiveRef.current, screenActive);
    prevScreenActiveRef.current = screenActive;
    if (nextMode !== viewMode) {
      setViewMode(nextMode);
    }
    if (screenActive) {
      setScreenErr('');
    }
  }, [screenActive, viewMode]);

  const handleStartScreen = async () => {
    if (!S.isHost) return;
    setScreenErr('');
    try {
      await media?.start('screen');
      setViewMode('screen');
    } catch (e) {
      setScreenErr(
        formatUserFriendlyError(e, 'Could not start screen sharing. Check browser permissions and try again.')
      );
    }
  };

  const handleStopScreen = () => {
    setScreenErr('');
    media?.stop('screen');
    setViewMode('video');
  };

  const openInviteModal = useCallback((blockedFallback = false) => {
    setInviteOpenedBlocked(blockedFallback);
    setInviteModalOpen(true);
  }, []);

  const closeInviteModal = useCallback(() => {
    setInviteModalOpen(false);
    setInviteOpenedBlocked(false);
  }, []);

  const handleCopyInvite = async () => {
    if (inviteTimer.current) clearTimeout(inviteTimer.current);
    const url = buildInviteUrl(roomId);
    const result = await copyTextWithFallback(url);
    if (result === 'blocked') {
      setInviteStatus('failed');
      openInviteModal(true);
    } else {
      setInviteStatus('copied');
    }
    inviteTimer.current = setTimeout(() => setInviteStatus('idle'), 2500);
  };

  useEffect(() => () => { if (inviteTimer.current) clearTimeout(inviteTimer.current); }, []);

  // Clear post-creation history state once consumed so page reloads do not re-trigger the welcome prompt
  useEffect(() => {
    if ((location.state as { justCreated?: boolean } | null)?.justCreated) {
      setShowWelcomeInvite(true);
      nav(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, nav]);

  // Dismiss welcome invite prompt automatically once another participant joins
  useEffect(() => {
    if (showWelcomeInvite && peers.length > 1) {
      setShowWelcomeInvite(false);
    }
  }, [showWelcomeInvite, peers.length]);

  // A local-file source needs each viewer's own copy; forget ours when the source changes to something else.
  useEffect(() => {
    setLocalFile((f) => { const s = S.source; if (s?.kind === 'local' && f && f.name === s.fileName) return f; if (f) URL.revokeObjectURL(f.url); return null; });
  }, [S.source]);
  useEffect(() => () => { setLocalFile((f) => { if (f) URL.revokeObjectURL(f.url); return null; }); }, []);

  // 3-2-1 countdown (each client counts locally; the initiator resumes playback)
  const runCountdown = useCallback((initiator: boolean) => {
    if (cdTimer.current) clearInterval(cdTimer.current);
    let n = 3; setCountdown(n);
    cdTimer.current = setInterval(() => {
      n -= 1;
      if (n > 0) { setCountdown(n); return; }
      clearInterval(cdTimer.current); setCountdown(null);
      if (initiator) void session?.sync.play();
    }, 1000);
  }, [session]);
  useEffect(() => session?.transport.on('cd', () => runCountdown(false)), [session, runCountdown]);
  useEffect(() => () => { if (cdTimer.current) clearInterval(cdTimer.current); }, []);
  const startCountdown = () => { if (!session || !S.canControl || !S.source) return; session.sync.pause(); session.transport.send('cd', {}); runCountdown(true); };

  const pickLocal = (f: File) => setLocalFile({ url: URL.createObjectURL(f), name: f.name, size: f.size });
  const loadLocalAsSource = (f: File) => {
    pickLocal(f);
    session?.sync.setSource({ kind: 'local', url: '', title: f.name.replace(/\.[^.]+$/, ''), fileName: f.name, size: f.size });
  };
  const loadSource = (s: MediaSource) => session?.sync.setSource(s);

  // Auto-scroll selected tab into view in the horizontally scrollable tabstrip and clear stale cross-tab errors
  useEffect(() => {
    const el = tabRefs.current[tab];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    store.clearError();
    if (tab === 'ema') {
      void store.reload();
    }
  }, [tab]);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const nextTab = getNextTabForKey(tab, e.key, ROOM_TAB_ORDER);
    if (nextTab) {
      e.preventDefault();
      setTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      const targetTab = ROOM_TAB_ORDER.find((id) => tabRefs.current[id] === document.activeElement);
      if (targetTab) {
        e.preventDefault();
        setTab(targetTab);
      }
    }
  };

  const handleGetDiagnostics = useCallback(async () => {
    const base = await S.getDiagnostics();
    return {
      ...base,
      screenAudio: media?.getScreenAudioDiagnostics() ?? null,
      ema: {
        ...store.emaDiagnostics,
        reactStateCount: store.emaList.length
      }
    };
  }, [S, media, store.emaDiagnostics, store.emaList.length]);

  if (S.phase === 'error') return <Fail msg={formatUserFriendlyError(S.error, 'Could not join this room. Check your connection and try again.')} />;
  if (S.phase === 'loading' || !session || !S.room) {
    return (
      <div className="grid min-h-screen place-items-center p-6">
        <div className="text-center space-y-3" role="status" aria-live="polite" aria-label="Joining room">
          <span className="mx-auto block h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-lantern-400" aria-hidden="true" />
          <p className="font-display text-lg font-bold text-paper">Joining watch room…</p>
          <p className="text-xs text-paper/70">Connecting to your friends and preparing the room</p>
        </div>
      </div>
    );
  }

  const connected = S.status === 'connected';
  const inviteUrl = buildInviteUrl(roomId);
  const host = peers.find((p) => p.userId === S.room!.hostId);
  const tabs: Array<[Tab, string, JSX.Element, number?]> = [
    ['chat', 'Chat', <MessagesSquare size={16} />, chat.unread],
    ['list', 'Watchlist', <ListVideo size={16} />],
    ['moments', 'Moments', <Bookmark size={16} />],
    ['ema', 'Wishes (Ema)', <Scroll size={16} />],
    ['games', 'Games', <Dices size={16} />],
    ['room', 'Room', <Settings size={16} />]
  ];
  const sideVisible = panelOpen || theater;

  return (
    <div className={`mx-auto ${isFs ? 'p-0 m-0 max-w-none' : 'relative max-w-[1500px] px-3 pb-10 pt-3 sm:px-5'}`}>
      <SeasonalAtmosphere paused={isScreenSharing} />
      {/* Persistent voice-chat audio receivers mounted outside fullscreen-hidden layout */}
      <RemoteAudioReceivers
        media={session.media}
        suppressFloatingPrompt={isFs}
        onBlockedStateChange={handleVoiceAudioStateChange}
      />
      {!isFs && (
        <header className="relative z-10 mb-3 flex flex-wrap items-center gap-3">
          <Link to="/" className="font-display text-lg font-extrabold">🌸 Anime Together</Link>
          <ModeBadge />
          <span role="status" className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${connected ? 'bg-emerald-400/15 text-emerald-300' : 'bg-sakura-500/25 text-sakura-200'}`}>{connected ? <Wifi size={13} /> : <WifiOff size={13} />}{connected ? 'Connected' : S.status === 'connecting' ? 'Connecting…' : S.status === 'reconnecting' ? 'Reconnecting…' : 'Offline'}</span>
          {shareControl.visible && (
            <button
              className={`btn ${shareControl.action === 'stop' ? 'bg-sakura-500 text-white hover:bg-sakura-600' : 'btn-lantern'} flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold shadow-md`}
              onClick={() => void (shareControl.action === 'stop' ? handleStopScreen() : handleStartScreen())}
              title={shareControl.action === 'stop' ? 'Stop screen sharing' : 'Start sharing screen & audio'}
            >
              {shareControl.action === 'stop' ? <MonitorOff size={14} /> : <MonitorUp size={14} />}
              <span>{shareControl.action === 'stop' ? 'Stop Sharing' : 'Share Screen'}</span>
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <div className="flex -space-x-2">{peers.map((p) => <Avatar key={p.clientId} value={p.avatar} size={32} title={p.nickname + (p.userId === S.room!.hostId ? ' (host)' : '')} />)}</div>
            <button
              type="button"
              onClick={() => openInviteModal(false)}
              data-header-invite-btn="true"
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition active:scale-95 ${
                shareControl.visible
                  ? 'border border-lantern-400/55 bg-lantern-400/15 text-lantern-200 hover:bg-lantern-400 hover:text-ink-950'
                  : 'btn-lantern shadow-md'
              }`}
              aria-label="Invite friends to room"
              title="Invite friends (Link, Share & QR)"
            >
              <UserPlus size={15} aria-hidden="true" />
              <span>Invite Friends</span>
            </button>
            <Furin />
            <button className={`icon-btn ${diagOpen ? 'bg-lantern-400 text-ink-950' : ''}`} onClick={() => setDiagOpen(!diagOpen)} aria-label="Toggle diagnostics" title="Toggle diagnostics (Ctrl+Shift+D)"><Activity size={16} /></button>
            <button
              className={`icon-btn relative ${inviteStatus === 'copied' ? 'bg-emerald-500/25 text-emerald-300' : inviteStatus === 'failed' ? 'bg-sakura-500/25 text-sakura-200' : ''}`}
              onClick={() => void handleCopyInvite()}
              aria-label={inviteStatus === 'copied' ? 'Invitation link copied' : inviteStatus === 'failed' ? 'Could not copy link automatically. Invitation dialog opened for manual copy.' : 'Quick copy invitation link'}
              title={inviteStatus === 'copied' ? 'Copied!' : inviteStatus === 'failed' ? 'Copy blocked — manual link opened' : 'Quick copy invitation link'}
            >
              {inviteStatus === 'copied' ? <Check size={16} /> : <Copy size={16} />}
            </button>
            {inviteStatus !== 'idle' && (
              <span role="status" aria-live="polite" className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${inviteStatus === 'copied' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sakura-500/20 text-sakura-200'}`}>
                {inviteStatus === 'copied' ? 'Link copied' : 'Select link to copy'}
              </span>
            )}
            <button className={`icon-btn ${theater ? 'bg-lantern-400 text-ink-950' : ''}`} aria-pressed={theater} onClick={() => setTheater(!theater)} aria-label="Theater mode" title="Theater mode">{theater ? <Rows2 size={16} /> : <Clapperboard size={16} />}</button>
            <button className="icon-btn relative" aria-pressed={panelOpen} onClick={() => setPanelOpen(!panelOpen)} aria-label={panelOpen ? 'Collapse side panel' : 'Expand side panel'} title="Toggle side panel">{panelOpen ? <ChevronsRight size={16} /> : <Columns2 size={16} />}
              {!panelOpen && chat.unread > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-lantern-400 px-1 text-[10px] font-extrabold text-ink-950">{chat.unread}</span>}</button>
          </div>
        </header>
      )}

      {!isFs && !connected && <p role="alert" className="relative z-10 mb-3 rounded-2xl bg-sakura-500/20 px-4 py-2 text-sm">{S.status === 'offline' ? 'Realtime is unavailable, so nothing you do will reach other people.' : 'Realtime connection interrupted. Reconnecting; playback, chat and reactions may not reach others until it returns.'}</p>}
      {!isFs && screenErr && (
        <div role="alert" className="relative z-10 mb-3 flex items-center justify-between gap-3 rounded-2xl bg-sakura-500/20 px-4 py-2 text-sm text-sakura-200">
          <span>{screenErr}</span>
          <button type="button" onClick={() => setScreenErr('')} className="text-xs font-bold text-paper/80 hover:text-paper" aria-label="Dismiss screen share error">Dismiss</button>
        </div>
      )}
      {!isFs && showWelcomeInvite && (
        <PostCreateInviteBanner
          roomId={roomId}
          inviteUrl={inviteUrl}
          demo={!liveConfigured}
          onShowQr={() => openInviteModal(false)}
          onCopyBlocked={() => openInviteModal(true)}
          onDismiss={() => setShowWelcomeInvite(false)}
        />
      )}

      <div className={`${isFs ? '' : 'relative z-10 '}grid gap-4 ${sideVisible && !theater && !isFs ? 'lg:grid-cols-[minmax(0,1fr)_380px]' : ''}`}>
        <main className="min-w-0 space-y-4">
          <Stage
            stageRef={stageRef}
            sync={session.sync}
            source={S.source}
            localFile={localFile}
            canControl={S.canControl}
            syncStatus={S.syncStatus}
            isFs={isFs}
            fsSupported={fsSupported}
            onFs={() => void toggleFs()}
            viewMode={viewMode}
            onViewMode={setViewMode}
            screenStream={screenStream}
            screenOwner={media!.local.screen ? 'me' : remoteSharerId}
            sharerName={sharerName}
            isHost={S.isHost}
            hostName={host?.nickname ?? 'The host'}
            screenStatus={screenState.state}
            hasScreenAudio={screenState.hasAudio}
            screenAudioWarning={screenState.warning}
            onStartScreen={handleStartScreen}
            onStopScreen={handleStopScreen}
            floats={rx.floats}
            fx={rx.fx}
            toasts={chat.toasts}
            unread={chatVisible ? 0 : chat.unread}
            countdown={countdown}
            theater={theater}
            onPickLocal={pickLocal}
            voiceAudioBlocked={voiceAudioBlocked}
            onRetryVoiceAudio={handleRetryVoiceAudio}
            screenError={screenErr}
            onDismissScreenError={handleDismissScreenError}
            onInvite={() => openInviteModal(false)}
            peerCount={peers.length}
          />

          {!isFs && (
            <section className="panel flex flex-wrap items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-xl font-bold">
                  {isScreenSharing
                    ? '📺 Sharing your screen & audio'
                    : remoteSharerId
                    ? `📺 Watching ${sharerName}'s screen share`
                    : S.source?.title ?? 'Ready for screen sharing'}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-paper/60">
                  <span className="flex items-center gap-1"><Crown size={12} className="text-lantern-400" />Host: {host?.nickname ?? 'away'}{S.isHost && ' (you)'}</span>
                  <span>{S.hostOnly ? 'Host controls playback' : 'Everyone can control playback'}</span>
                </p>
              </div>
              <ReactionBar onReact={rx.send} disabled={!connected} />
            </section>
          )}

          <div className={`grid gap-4 xl:grid-cols-2 ${isFs ? 'hidden' : ''}`} aria-hidden={isFs || undefined}>
            <section className="panel p-4">
              <h2 className="mb-3 font-bold flex items-center justify-between">
                <span>Watch party audio &amp; video</span>
                <span className="text-xs font-normal text-paper/50">Primary Experience</span>
              </h2>
              <MediaDock media={session.media} peers={peers} myId={session.transport.clientId} isHost={S.isHost} />
            </section>
            <section className="panel p-4">
              <h2 className="mb-3 font-bold flex items-center justify-between">
                <span>Alternative: Direct video link</span>
                <span className="text-xs font-normal text-paper/50">MP4 / HLS Stream</span>
              </h2>
              <SourceForm canControl={S.canControl} onLoad={loadSource} onLocal={loadLocalAsSource} />
            </section>
          </div>
        </main>

        {sideVisible && !isFs && (
          <aside className={`panel flex min-h-0 flex-col overflow-hidden ${theater ? 'h-[520px]' : 'h-[560px] lg:sticky lg:top-3 lg:h-[calc(100vh-1.5rem)]'}`} aria-label="Room side panel">
            <div
              ref={tablistRef}
              role="tablist"
              aria-label="Room navigation"
              onKeyDown={handleTabKeyDown}
              className="flex min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-white/10 p-2 scroll-smooth scrollbar-thin [overflow-scrolling:touch]"
            >
              {tabs.map(([id, label, icon, badge]) => (
                <button
                  key={id}
                  id={`room-tab-${id}`}
                  ref={(el) => { tabRefs.current[id] = el; }}
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls={`room-tabpanel-${id}`}
                  tabIndex={tab === id ? 0 : -1}
                  onClick={() => setTab(id)}
                  className={`relative flex flex-shrink-0 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-lantern-400 ${
                    tab === id ? 'bg-white/15 text-paper shadow-sm' : 'text-paper/60 hover:bg-white/5 hover:text-paper'
                  }`}
                >
                  {icon}
                  <span>{label}</span>
                  {!!badge && tab !== id && (
                    <span className="grid h-4 min-w-4 place-items-center rounded-full bg-lantern-400 px-1 text-[10px] font-extrabold text-ink-950">
                      {badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              id={`room-tabpanel-${tab}`}
              aria-labelledby={`room-tab-${tab}`}
              className="min-h-0 flex-1 overflow-y-auto"
            >
              {tab === 'chat' && <Chat messages={chat.messages} myClientId={session.transport.clientId} typingNames={chat.typingNames} onSend={chat.send} onTyping={chat.notifyTyping} disabled={!connected} />}
              {tab === 'list' && <WatchlistPanel items={store.watch} error={store.watchError} onAdd={store.addWatch} onUpdate={store.updateWatch} onRemove={store.removeWatch} />}
              {tab === 'moments' && (
                <MomentsPanel
                  items={store.moments}
                  error={store.momentsError}
                  canSeek={S.canControl}
                  hasVideo={!!S.source}
                  onSave={async (note) => {
                    try {
                      await store.addMoment({
                        note,
                        position: S.source ? session.sync.currentTime() : 0,
                        sourceTitle: S.source?.title ?? ''
                      });
                      return true;
                    } catch {
                      return false;
                    }
                  }}
                  onSeek={(t) => session.sync.seek(t)}
                  onRemove={store.removeMoment}
                />
              )}
              {tab === 'ema' && <EmaPanel items={store.emaList} currentUserId={session.userId} authorNickname={profile.nickname} isDemo={!liveConfigured} error={store.emaError} onReload={store.reload} onAdd={store.addEma} onRemove={store.removeEma} />}
              {tab === 'games' && <GamesPanel session={session} roomId={roomId} userId={session.userId} nickname={profile.nickname} avatar={profile.avatar} isHost={S.isHost} peers={peers} />}
              {tab === 'room' && <RoomPanel inviteUrl={inviteUrl} roomId={roomId} peers={peers} myClientId={session.transport.clientId} hostId={S.room.hostId} isHost={S.isHost} hostOnly={S.hostOnly} prefs={prefs}
                expiresAt={S.room.expiresAt} maxParticipants={S.room.maxParticipants} demo={!liveConfigured} onHostOnly={S.setHostOnly} onTransfer={(p) => S.transferHost(p)} onPrefs={setPrefs}
                onCountdown={startCountdown} canCountdown={S.canControl && !!S.source} onOpenInvite={() => openInviteModal(false)} onLeave={() => nav('/')} />}
            </div>
          </aside>
        )}
      </div>

      <InviteShareModal
        open={inviteModalOpen}
        roomId={roomId}
        inviteUrl={inviteUrl}
        expiresAt={S.room.expiresAt}
        maxParticipants={S.room.maxParticipants}
        demo={!liveConfigured}
        isFullscreen={isFs}
        suppressBackdropBlur={isScreenSharing}
        initialFocusBlocked={inviteOpenedBlocked}
        onClose={closeInviteModal}
      />

      <DiagnosticsOverlay
        isOpen={diagOpen}
        onClose={() => setDiagOpen(false)}
        getDiagnostics={handleGetDiagnostics}
      />
    </div>
  );
}
