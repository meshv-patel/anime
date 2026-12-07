import { EyeOff, Lightbulb, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../lib/types';
import { Avatar } from './Avatar';

const PROMPTS = [
  'Who is your favourite character so far, and why?', 'What do you think will happen next? (No spoilers if you have read ahead!)',
  'Rate this episode so far out of 10.', 'Which scene made you laugh the most?', 'Best opening or ending song you have heard this season?', 'Would you recommend this to a friend yet?'
];

function Bubble({ m, mine }: { m: ChatMessage; mine: boolean }) {
  const [shown, setShown] = useState(false);
  if (m.kind === 'system') {
    return (
      <div className="my-1 flex justify-center">
        <p className="rounded-full border border-[#343044]/10 bg-[#FFF4E8] px-3 py-1 text-center text-[11px] font-medium text-[#56506B]">
          {m.text}
        </p>
      </div>
    );
  }
  const time = new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const isPrompt = m.kind === 'prompt';
  return (
    <div className={`flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
      <Avatar value={m.avatar} size={30} />
      <div
        className={`max-w-[82%] rounded-2xl border px-3.5 py-2.5 shadow-sm ${
          isPrompt
            ? 'border-[#343044]/12 bg-[#D9D0F0]/45 text-[#343044]'
            : mine
              ? 'rounded-br-md border-[#343044]/12 bg-[#F4D98D]/40 text-[#343044]'
              : 'rounded-bl-md border-[#343044]/10 bg-[#FFF4E8] text-[#343044]'
        }`}
      >
        <p className={`flex items-baseline gap-2 text-[11px] ${mine ? 'justify-end' : ''}`}>
          <span className={`font-bold ${isPrompt ? 'text-[#343044]' : mine ? 'text-[#343044]' : 'text-[#9F3A38]'}`}>
            {mine ? 'You' : m.nickname}
          </span>
          <span className="tabular-nums text-[#56506B]">{time}</span>
        </p>
        {isPrompt && <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-[#56506B]">Discussion prompt</p>}
        {m.spoiler && !shown ? (
          <button
            type="button"
            className="mt-1.5 inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border border-[#F6C6B8] bg-[#F6C6B8]/40 px-2.5 py-1 text-xs font-bold text-[#9F3A38] transition hover:bg-[#F6C6B8]/65 focus-visible:outline-2 focus-visible:outline-[#343044]"
            onClick={() => setShown(true)}
          >
            <EyeOff size={13} aria-hidden="true" />
            <span>Spoiler · Click to reveal</span>
          </button>
        ) : (
          <p className="mt-0.5 break-words text-sm leading-relaxed text-[#343044]">{m.text}</p>
        )}
      </div>
    </div>
  );
}

interface Props { messages: ChatMessage[]; myClientId: string; typingNames: string[]; onSend(text: string, spoiler: boolean, kind?: 'chat' | 'prompt'): boolean; onTyping(): void; disabled: boolean }

export function Chat({ messages, myClientId, typingNames, onSend, onTyping, disabled }: Props) {
  const [text, setText] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const [prompts, setPrompts] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);
  const submit = () => { if (onSend(text, spoiler)) { setText(''); setSpoiler(false); } };
  return (
    <div className="flex h-full min-h-0 flex-col bg-[#FFFAF4]">
      <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4" role="log" aria-live="polite" aria-label="Chat messages">
        {messages.length === 0 && (
          <div className="mt-6 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-5 text-center">
            <p className="text-sm font-bold text-[#343044]">It is quiet in here. Say hello 👋</p>
            <p className="mt-1 text-xs text-[#56506B]">Thank you for watching together · ありがとう</p>
          </div>
        )}
        {messages.map((m) => <Bubble key={m.id} m={m} mine={m.clientId === myClientId} />)}
        <div ref={end} />
      </div>
      <p className="min-h-[22px] shrink-0 px-4 py-0.5 text-[11px] font-medium text-[#56506B]" aria-live="polite">
        {typingNames.length ? `${typingNames.join(', ')} ${typingNames.length > 1 ? 'are' : 'is'} typing…` : ''}
      </p>
      {prompts && (
        <ul className="mx-3 mb-2 max-h-36 shrink-0 overflow-y-auto rounded-2xl border border-[#343044]/12 bg-[#FFF4E8] p-1.5 shadow-lg">
          {PROMPTS.map((p) => (
            <li key={p}>
              <button
                type="button"
                className="w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-[#343044] transition hover:bg-[#D9D0F0]/55 focus-visible:outline-2 focus-visible:outline-[#343044]"
                onClick={() => { onSend(p, false, 'prompt'); setPrompts(false); }}
              >
                {p}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="shrink-0 border-t border-[#343044]/10 bg-[#FFF4E8] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
        <div className="flex items-center gap-2">
          <input
            className="field min-h-[42px] py-2 text-sm"
            value={text}
            maxLength={500}
            disabled={disabled}
            placeholder={disabled ? 'Reconnecting…' : spoiler ? 'Write a spoiler message…' : 'Say something to the room…'}
            aria-label="Message"
            onChange={(e) => { setText(e.target.value); onTyping(); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
          />
          <button
            type="button"
            className="icon-btn min-h-[42px] min-w-[42px] shrink-0 bg-[#343044] text-[#FFF4E8] shadow-md hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044] disabled:opacity-40"
            onClick={submit}
            disabled={disabled || !text.trim()}
            aria-label="Send message"
            title="Send message"
          >
            <Send size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={spoiler}
            onClick={() => setSpoiler(!spoiler)}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
              spoiler
                ? 'border-[#343044]/15 bg-[#F6C6B8] text-[#343044]'
                : 'border-[#343044]/12 bg-[#FFFAF4] text-[#56506B] hover:border-[#F6C6B8] hover:text-[#343044]'
            }`}
          >
            <EyeOff size={13} aria-hidden="true" />
            <span>Spoiler</span>
          </button>
          <button
            type="button"
            aria-expanded={prompts}
            onClick={() => setPrompts(!prompts)}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
              prompts
                ? 'border-[#343044]/15 bg-[#D9D0F0] text-[#343044]'
                : 'border-[#343044]/12 bg-[#FFFAF4] text-[#56506B] hover:border-[#D9D0F0] hover:text-[#343044]'
            }`}
          >
            <Lightbulb size={13} className="text-[#946200]" aria-hidden="true" />
            <span>Prompts</span>
          </button>
        </div>
      </div>
    </div>
  );
}
