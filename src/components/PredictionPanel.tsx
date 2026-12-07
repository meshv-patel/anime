import { useEffect, useMemo, useState } from 'react';
import { Check, Eye, EyeOff, HelpCircle, Lock, Plus, Trophy } from 'lucide-react';
import { doesPredictionAnswerMatch, formatUserFriendlyError } from '../lib/roomUi';
import type { Prediction, PredictionAnswer, PredictionKind } from '../lib/types';
import { usePredictions } from '../hooks/usePredictions';
import type { Session } from '../hooks/useRoomSession';
import { Avatar } from './Avatar';

export interface ActivePredictionViewProps {
  predictions: Prediction[];
  activePrediction: Prediction;
  activeId: string | null;
  activeAnswers: PredictionAnswer[];
  myAnswer: string;
  isHost: boolean;
  spoilerRevealed: boolean;
  textDraft: string;
  customOutcome: string;
  submitting: boolean;
  moderating: boolean;
  resolving: boolean;
  distinctRevealedAnswers: string[];
  onSelectPrediction: (id: string) => void;
  onRevealSpoiler: () => void;
  onTextDraftChange: (v: string) => void;
  onCustomOutcomeChange: (v: string) => void;
  onSubmitChoice: (predId: string, optionText: string) => void;
  onSubmitText: (predId: string) => void;
  onLock: (predId: string) => void;
  onRevealAnswers: (predId: string) => void;
  onResolve: (predId: string, winningOption: string) => void;
}

export function ActivePredictionView({
  predictions,
  activePrediction,
  activeId,
  activeAnswers,
  myAnswer,
  isHost,
  spoilerRevealed,
  textDraft,
  customOutcome,
  submitting,
  moderating,
  resolving,
  distinctRevealedAnswers,
  onSelectPrediction,
  onRevealSpoiler,
  onTextDraftChange,
  onCustomOutcomeChange,
  onSubmitChoice,
  onSubmitText,
  onLock,
  onRevealAnswers,
  onResolve
}: ActivePredictionViewProps) {
  const spoilerHidden = activePrediction.isSpoiler && !spoilerRevealed;
  return (
    <div className="space-y-3 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-4">
      {/* Prediction Selector Tabs */}
      {predictions.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {predictions.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPrediction(p.id)}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
                (activeId ?? predictions[0]?.id) === p.id
                  ? 'border-[#343044] bg-[#343044] text-[#FFF4E8]'
                  : 'border-[#343044]/12 bg-[#FFFAF4] text-[#56506B] hover:border-[#343044]/30 hover:text-[#343044]'
              }`}
            >
              #{idx + 1} {p.status.toUpperCase()}
            </button>
          ))}
        </div>
      )}

      {/* Question Banner (Safe status metadata always shown; spoiler text masked until revealed) */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
            activePrediction.status === 'open'
              ? 'border-[#343044]/10 bg-[#C9DCD2]/70 text-[#1F4B38]'
              : activePrediction.status === 'locked'
                ? 'border-[#343044]/10 bg-[#F4D98D]/70 text-[#343044]'
                : activePrediction.status === 'revealed'
                  ? 'border-[#343044]/10 bg-[#D9D0F0]/70 text-[#343044]'
                  : 'border-[#343044]/10 bg-[#F6C6B8]/70 text-[#9F3A38]'
          }`}>
            ● {activePrediction.status}
          </span>
          <span className="text-xs font-bold text-[#946200] tabular-nums">+{activePrediction.pointsReward} pts</span>
          {activePrediction.isSpoiler && (
            <span className="rounded-full bg-[#F6C6B8]/55 px-2 py-0.5 text-[10px] font-bold text-[#9F3A38]">
              Spoiler
            </span>
          )}
        </div>
        {spoilerHidden ? (
          <div className="mt-2 space-y-2 rounded-xl border border-[#F6C6B8] bg-[#F6C6B8]/25 p-3">
            <p className="text-xs text-[#343044]">This prediction may contain episode spoilers.</p>
            <button
              type="button"
              onClick={onRevealSpoiler}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-[#343044]/15 bg-[#FFFAF4] px-3 py-1 text-xs font-bold text-[#9F3A38] transition hover:bg-[#F6C6B8]/40 focus-visible:outline-2 focus-visible:outline-[#343044]"
            >
              <EyeOff size={13} aria-hidden="true" /> Click to reveal spoiler
            </button>
          </div>
        ) : (
          <p className="font-display text-sm font-bold text-[#343044]">{activePrediction.question}</p>
        )}
      </div>

      {!spoilerHidden && (
        <>
          {/* Voting / Submission Section */}
          {activePrediction.status === 'open' && (
            <div className="space-y-2 pt-2">
              {activePrediction.kind === 'choice' ? (
                <div className="grid gap-2">
                  {activePrediction.options.map((opt) => {
                    const isSelected = myAnswer === opt.text;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={submitting}
                        onClick={() => onSubmitChoice(activePrediction.id, opt.text)}
                        className={`flex min-h-[38px] items-center justify-between rounded-xl border px-3.5 py-2 text-left text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
                          isSelected
                            ? 'border-[#343044] bg-[#343044] text-[#FFF4E8] shadow-sm'
                            : 'border-[#343044]/12 bg-[#FFFAF4] text-[#343044] hover:border-[#343044]/35 hover:bg-[#F4D98D]/25'
                        }`}
                      >
                        <span>{opt.text}</span>
                        {isSelected && <Check size={14} className="text-[#F4D98D]" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    className="field bg-[#FFFAF4] py-2 text-xs"
                    placeholder="Enter your prediction…"
                    maxLength={200}
                    value={textDraft}
                    onChange={(e) => onTextDraftChange(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && textDraft.trim()) onSubmitText(activePrediction.id); }}
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    onClick={() => onSubmitText(activePrediction.id)}
                    disabled={!textDraft.trim() || submitting}
                    className="btn min-h-[38px] shrink-0 bg-[#343044] !px-4 text-xs font-extrabold text-[#FFF4E8] hover:bg-[#46415c]"
                  >
                    {submitting ? 'Saving…' : myAnswer ? 'Update' : 'Lock in'}
                  </button>
                </div>
              )}

              {myAnswer && (
                <p className="flex items-center gap-1 text-xs font-semibold text-[#1F4B38]">
                  <Check size={13} aria-hidden="true" /> Your prediction is recorded. You may change it until submissions lock.
                </p>
              )}
              {!isHost && (
                <p className="text-[11px] text-[#56506B]">Host controls when voting locks and answers are revealed.</p>
              )}
            </div>
          )}

          {/* Locked State Warning */}
          {activePrediction.status === 'locked' && (
            <div className="rounded-xl border border-[#F4D98D] bg-[#F4D98D]/35 p-3 text-xs text-[#343044]">
              <p className="flex items-center gap-1.5 font-bold"><Lock size={13} aria-hidden="true" /> Submissions are locked!</p>
              <p className="mt-0.5 text-[#56506B]">
                Your prediction: <span className="font-bold text-[#343044]">{myAnswer || 'None submitted'}</span>.{' '}
                {isHost ? 'Reveal answers or declare the winning outcome below.' : 'Waiting for the host to reveal all answers.'}
              </p>
            </div>
          )}

          {/* Revealed / Resolved Answers List */}
          {(activePrediction.status === 'revealed' || activePrediction.status === 'resolved') && (() => {
            const anyWinner = activePrediction.status === 'resolved' && activeAnswers.some((ans) =>
              doesPredictionAnswerMatch(ans.answer, activePrediction.winningOption, activePrediction.kind, activePrediction.options)
            );
            return (
              <div className="space-y-2 pt-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-[#56506B]">Submissions ({activeAnswers.length})</h5>
                {activeAnswers.length === 0 ? (
                  <p className="text-xs text-[#56506B]">No answers were submitted for this round.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {activeAnswers.map((ans) => {
                      const isWinner =
                        activePrediction.status === 'resolved' &&
                        doesPredictionAnswerMatch(
                          ans.answer,
                          activePrediction.winningOption,
                          activePrediction.kind,
                          activePrediction.options
                        );

                      return (
                        <li
                          key={ans.id}
                          className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                            isWinner
                              ? 'border-[#343044]/15 bg-[#C9DCD2]/70 font-bold text-[#1F4B38]'
                              : 'border-[#343044]/10 bg-[#FFFAF4] text-[#343044]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Avatar value={ans.avatar ?? ''} size={22} />
                            <span>{ans.nickname ?? 'Player'}</span>
                          </div>
                          <span className="font-bold">{ans.answer}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {activePrediction.winningOption && (
                  <div className="rounded-xl border border-[#F6C6B8] bg-[#F6C6B8]/35 p-2.5 text-center text-xs text-[#343044]">
                    Winning Outcome: <strong className="text-[#343044]">{activePrediction.winningOption}</strong>
                    {activePrediction.status === 'resolved' && activeAnswers.length > 0 && !anyWinner && (
                      <span className="mt-0.5 block text-[11px] text-[#56506B]">No exact matching answers scored points.</span>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Host Admin Controls */}
          {isHost && activePrediction.status !== 'resolved' && activePrediction.status !== 'cancelled' && (
            <div className="space-y-3 border-t border-[#343044]/10 pt-3">
              {activePrediction.status === 'open' && (
                <button
                  type="button"
                  disabled={moderating}
                  onClick={() => onLock(activePrediction.id)}
                  className="btn min-h-[34px] border border-[#343044]/15 bg-[#FFFAF4] px-3.5 py-1.5 text-xs font-bold text-[#343044] hover:bg-[#F4D98D]/45"
                >
                  <Lock size={13} aria-hidden="true" /> {moderating ? 'Locking…' : 'Lock Submissions'}
                </button>
              )}
              {activePrediction.status === 'locked' && (
                <button
                  type="button"
                  disabled={moderating || resolving}
                  onClick={() => onRevealAnswers(activePrediction.id)}
                  className="btn min-h-[34px] border border-[#343044]/15 bg-[#FFFAF4] px-3.5 py-1.5 text-xs font-bold text-[#343044] hover:bg-[#D9D0F0]/55"
                >
                  <Eye size={13} aria-hidden="true" /> {moderating ? 'Revealing…' : 'Reveal Answers'}
                </button>
              )}
              {(activePrediction.status === 'revealed' || activePrediction.status === 'locked') && (
                <div className="w-full space-y-2 pt-1">
                  <p className="text-xs font-bold text-[#343044]">Declare Winning Outcome:</p>
                  {activePrediction.kind === 'choice' ? (
                    <div className="flex flex-wrap gap-1.5">
                      {activePrediction.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={resolving || moderating}
                          onClick={() => onResolve(activePrediction.id, opt.text)}
                          className="min-h-[32px] rounded-full border border-[#343044]/15 bg-[#C9DCD2]/70 px-3 py-1 text-xs font-bold text-[#1F4B38] transition hover:bg-[#C9DCD2] disabled:opacity-40"
                        >
                          ✓ {opt.text}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {distinctRevealedAnswers.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {distinctRevealedAnswers.map((ansText) => (
                            <button
                              key={ansText}
                              type="button"
                              disabled={resolving || moderating}
                              onClick={() => onResolve(activePrediction.id, ansText)}
                              className="min-h-[32px] rounded-full border border-[#343044]/15 bg-[#C9DCD2]/70 px-3 py-1 text-xs font-bold text-[#1F4B38] transition hover:bg-[#C9DCD2] disabled:opacity-40"
                            >
                              ✓ {ansText}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          className="field bg-[#FFFAF4] py-1.5 text-xs"
                          placeholder="Type exact winning outcome (case-sensitive)…"
                          maxLength={200}
                          value={customOutcome}
                          onChange={(e) => onCustomOutcomeChange(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter' && customOutcome.trim()) onResolve(activePrediction.id, customOutcome); }}
                          disabled={resolving || moderating}
                        />
                        <button
                          type="button"
                          disabled={!customOutcome.trim() || resolving || moderating}
                          onClick={() => onResolve(activePrediction.id, customOutcome)}
                          className="btn min-h-[36px] shrink-0 bg-[#343044] !px-3.5 !py-1.5 text-xs font-extrabold text-[#FFF4E8] hover:bg-[#46415c]"
                        >
                          {resolving ? 'Resolving…' : 'Resolve'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface PredictionPanelProps {
  session: Session | null;
  roomId: string;
  userId: string;
  nickname: string;
  avatar: string;
  isHost: boolean;
}

export function PredictionPanel({
  session,
  roomId,
  userId,
  nickname,
  avatar,
  isHost
}: PredictionPanelProps) {
  const {
    predictions,
    activePrediction,
    activeAnswers,
    myAnswer,
    leaderboard,
    celebrating,
    error,
    activeId,
    setActiveId,
    createPrediction,
    submitAnswer,
    lockPrediction,
    revealPrediction,
    resolvePrediction
  } = usePredictions(session, roomId, userId, nickname, avatar, isHost);

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [question, setQuestion] = useState('');
  const [kind, setKind] = useState<PredictionKind>('choice');
  const [options, setOptions] = useState<string[]>(['Yes', 'No']);
  const [isSpoiler, setIsSpoiler] = useState(false);
  const [pointsReward, setPointsReward] = useState(10);
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);

  // Voting / resolution state
  const [textDraft, setTextDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [customOutcome, setCustomOutcome] = useState('');
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setTextDraft(myAnswer);
    setCustomOutcome('');
  }, [activePrediction?.id, myAnswer]);

  const distinctRevealedAnswers = useMemo(() => {
    const seen = new Set<string>();
    for (const a of activeAnswers) {
      const trimmed = a.answer.trim();
      if (!trimmed || trimmed === '🔒 Submitted') continue;
      if (!seen.has(trimmed)) seen.add(trimmed);
    }
    return [...seen];
  }, [activeAnswers]);

  const handleCreate = async () => {
    if (creating) return;
    const cleanQ = question.trim();
    if (cleanQ.length < 3) {
      setFormError('Question must be at least 3 characters.');
      return;
    }
    const cleanOpts = kind === 'choice' ? options.map((o) => o.trim()).filter(Boolean) : [];
    if (kind === 'choice') {
      if (cleanOpts.length < 2) {
        setFormError('Multiple choice needs at least 2 non-empty options.');
        return;
      }
      const uniqueLower = new Set(cleanOpts.map((o) => o.toLowerCase()));
      if (uniqueLower.size !== cleanOpts.length) {
        setFormError('Choice options must be distinct.');
        return;
      }
    }
    setFormError('');
    setCreating(true);
    try {
      const ok = await createPrediction(cleanQ, kind, cleanOpts, null, null, isSpoiler, pointsReward);
      if (ok) {
        setQuestion('');
        setOptions(['Yes', 'No']);
        setIsSpoiler(false);
        setShowForm(false);
      }
    } finally {
      setCreating(false);
    }
  };

  const handleSubmitChoice = async (predId: string, text: string) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await submitAnswer(predId, text);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitText = async (predId: string) => {
    const trimmed = textDraft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await submitAnswer(predId, trimmed);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLock = async (predId: string) => {
    if (!isHost || moderating) return;
    setModerating(true);
    try {
      await lockPrediction(predId);
    } finally {
      setModerating(false);
    }
  };

  const handleReveal = async (predId: string) => {
    if (!isHost || moderating) return;
    setModerating(true);
    try {
      await revealPrediction(predId);
    } finally {
      setModerating(false);
    }
  };

  const handleResolve = async (predId: string, winningOption: string) => {
    const trimmed = winningOption.trim();
    if (!isHost || resolving || !trimmed) return;
    setResolving(true);
    try {
      const ok = await resolvePrediction(predId, trimmed);
      if (ok) setCustomOutcome('');
    } finally {
      setResolving(false);
    }
  };

  const addOption = () => {
    if (options.length < 5) setOptions([...options, `Option ${options.length + 1}`]);
  };

  const updateOption = (idx: number, val: string) => {
    const list = [...options];
    list[idx] = val;
    setOptions(list);
  };

  return (
    <div className="space-y-4 p-4 text-sm">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#343044]/10 pb-3">
        <div>
          <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-[#343044]">
            <Trophy size={17} className="text-[#946200]" aria-hidden="true" /> Episode Predictions
          </h3>
          <p className="text-xs text-[#56506B]">Predict what happens next and climb the room leaderboard!</p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          className={`inline-flex min-h-[34px] items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
            showForm
              ? 'border-[#343044]/15 bg-[#F6C6B8] text-[#343044]'
              : 'border-[#343044]/15 bg-[#FFF4E8] text-[#343044] hover:bg-[#F4D98D]/45'
          }`}
        >
          <Plus size={14} aria-hidden="true" /> New
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-[#F6C6B8] bg-[#F6C6B8]/35 px-3 py-2 text-xs font-medium text-[#9F3A38]">
          {formatUserFriendlyError(error)}
        </p>
      )}

      {celebrating && (
        <div className="rounded-2xl border border-[#F4D98D] bg-[#F4D98D]/45 p-3 text-center font-display text-sm font-extrabold text-[#343044] shadow-sm">
          🎉 CORRECT PREDICTION! POINTS AWARDED! 🎉
        </div>
      )}

      {/* Creation Form */}
      {showForm && (
        <div className="space-y-3 rounded-2xl border border-[#343044]/12 bg-[#FFF4E8] p-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#343044]">Create New Prediction</h4>
          <input
            className="field bg-[#FFFAF4] py-2 text-xs"
            placeholder="e.g. Will Tanjiro land the final strike this episode?"
            maxLength={200}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setKind('choice')}
              className={`min-h-[34px] rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                kind === 'choice'
                  ? 'border-[#343044] bg-[#343044] text-[#FFF4E8]'
                  : 'border-[#343044]/15 bg-[#FFFAF4] text-[#343044] hover:border-[#343044]/30'
              }`}
            >
              Multiple Choice
            </button>
            <button
              type="button"
              onClick={() => setKind('text')}
              className={`min-h-[34px] rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                kind === 'text'
                  ? 'border-[#343044] bg-[#343044] text-[#FFF4E8]'
                  : 'border-[#343044]/15 bg-[#FFFAF4] text-[#343044] hover:border-[#343044]/30'
              }`}
            >
              Custom Text
            </button>
          </div>

          {kind === 'choice' && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#343044]">Options</label>
              {options.map((opt, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    className="field bg-[#FFFAF4] py-1.5 text-xs"
                    value={opt}
                    onChange={(e) => updateOption(i, e.target.value)}
                  />
                  {options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setOptions(options.filter((_, idx) => idx !== i))}
                      className="px-2 text-[#56506B] hover:text-[#9F3A38]"
                      aria-label={`Remove option ${i + 1}`}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {options.length < 5 && (
                <button
                  type="button"
                  onClick={addOption}
                  className="text-xs font-bold text-[#343044] underline decoration-[#F4D98D] decoration-2"
                >
                  + Add another option
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-4 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[#343044]">
              <input
                type="checkbox"
                checked={isSpoiler}
                onChange={(e) => setIsSpoiler(e.target.checked)}
                className="h-4 w-4 accent-[#343044]"
              />
              <span>Spoiler question</span>
            </label>

            <div className="flex items-center gap-2 text-xs text-[#56506B]">
              <span>Reward:</span>
              <select
                value={pointsReward}
                onChange={(e) => setPointsReward(Number(e.target.value))}
                className="rounded-lg border border-[#343044]/15 bg-[#FFFAF4] px-2.5 py-1 text-xs font-bold text-[#343044]"
              >
                <option value={10}>10 pts</option>
                <option value={20}>20 pts</option>
                <option value={50}>50 pts</option>
              </select>
            </div>
          </div>

          {formError && <p role="alert" className="text-xs font-medium text-[#9F3A38]">{formError}</p>}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={!question.trim() || creating}
              className="btn min-h-[38px] flex-1 bg-[#343044] py-2 text-xs font-extrabold text-[#FFF4E8] hover:bg-[#46415c]"
            >
              {creating ? 'Posting…' : 'Post Prediction'}
            </button>
            <button
              type="button"
              disabled={creating}
              onClick={() => { setFormError(''); setShowForm(false); }}
              className="btn min-h-[38px] border border-[#343044]/15 bg-[#FFFAF4] py-2 text-xs font-bold text-[#343044] hover:bg-[#F6C6B8]/35"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Active Prediction Card */}
      {activePrediction ? (
        <ActivePredictionView
          predictions={predictions}
          activePrediction={activePrediction}
          activeId={activeId}
          activeAnswers={activeAnswers}
          myAnswer={myAnswer}
          isHost={isHost}
          spoilerRevealed={!!revealedSpoilers[activePrediction.id]}
          textDraft={textDraft}
          customOutcome={customOutcome}
          submitting={submitting}
          moderating={moderating}
          resolving={resolving}
          distinctRevealedAnswers={distinctRevealedAnswers}
          onSelectPrediction={setActiveId}
          onRevealSpoiler={() => setRevealedSpoilers((prev) => ({ ...prev, [activePrediction.id]: true }))}
          onTextDraftChange={setTextDraft}
          onCustomOutcomeChange={setCustomOutcome}
          onSubmitChoice={(predId, optText) => void handleSubmitChoice(predId, optText)}
          onSubmitText={(predId) => void handleSubmitText(predId)}
          onLock={(predId) => void handleLock(predId)}
          onRevealAnswers={(predId) => void handleReveal(predId)}
          onResolve={(predId, winOpt) => void handleResolve(predId, winOpt)}
        />
      ) : (
        <div className="rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] px-4 py-8 text-center text-xs text-[#56506B]">
          <HelpCircle size={22} className="mx-auto mb-2 text-[#56506B]" aria-hidden="true" />
          No predictions active yet. Click &quot;+ New&quot; above to post the first prediction!
        </div>
      )}

      {/* Room Scoreboard / Leaderboard */}
      <div className="space-y-2 border-t border-[#343044]/10 pt-4">
        <h4 className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider text-[#343044]">
          <Trophy size={14} className="text-[#946200]" aria-hidden="true" /> Room Scoreboard
        </h4>

        {leaderboard.length === 0 ? (
          <p className="text-xs text-[#56506B]">No scores recorded yet. Win predictions or complete bingos to earn points!</p>
        ) : (
          <ul className="space-y-1.5">
            {leaderboard.map((sc, i) => (
              <li
                key={sc.userId}
                className="flex items-center justify-between rounded-xl border border-[#343044]/10 bg-[#FFF4E8] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="w-4 font-extrabold tabular-nums text-[#946200]">{i + 1}.</span>
                  <Avatar value={sc.avatar ?? ''} size={20} />
                  <span className="font-bold text-[#343044]">{sc.nickname}</span>
                </div>
                <div className="flex items-center gap-3 text-[#56506B] tabular-nums">
                  <span title="Predictions won">🎯 {sc.predictionsWon}</span>
                  <span title="Bingos won">🌸 {sc.bingosWon}</span>
                  <span className="font-extrabold text-[#343044]">{sc.score} pts</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
