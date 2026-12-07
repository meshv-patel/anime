import { useState } from 'react';
import { Dices, Trophy } from 'lucide-react';
import type { Peer } from '../lib/types';
import type { Session } from '../hooks/useRoomSession';
import { BingoPanel } from './BingoPanel';
import { PredictionPanel } from './PredictionPanel';

interface GamesPanelProps {
  session: Session | null;
  roomId: string;
  userId: string;
  nickname: string;
  avatar: string;
  isHost: boolean;
  peers?: Peer[];
}

export function GamesPanel(props: GamesPanelProps) {
  const [activeTab, setActiveTab] = useState<'bingo' | 'predictions'>('bingo');

  return (
    <div className="flex h-full flex-col bg-[#FFFAF4]">
      {/* Sub-tab Navigation */}
      <div className="border-b border-[#343044]/10 bg-[#FFF4E8] p-2">
        <div className="flex gap-1.5 rounded-2xl border border-[#343044]/10 bg-[#FFFAF4] p-1" role="group" aria-label="Mini-games">
          <button
            type="button"
            aria-pressed={activeTab === 'bingo'}
            onClick={() => setActiveTab('bingo')}
            className={`flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
              activeTab === 'bingo'
                ? 'bg-[#343044] text-[#FFF4E8] shadow-sm'
                : 'text-[#56506B] hover:bg-[#343044]/8 hover:text-[#343044]'
            }`}
          >
            <Dices size={15} aria-hidden="true" />
            <span>Anime Bingo</span>
          </button>

          <button
            type="button"
            aria-pressed={activeTab === 'predictions'}
            onClick={() => setActiveTab('predictions')}
            className={`flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
              activeTab === 'predictions'
                ? 'bg-[#343044] text-[#FFF4E8] shadow-sm'
                : 'text-[#56506B] hover:bg-[#343044]/8 hover:text-[#343044]'
            }`}
          >
            <Trophy size={15} aria-hidden="true" />
            <span>Predictions</span>
          </button>
        </div>
      </div>

      {/* Tab Contents */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {activeTab === 'bingo' ? (
          <BingoPanel
            session={props.session}
            roomId={props.roomId}
            userId={props.userId}
            nickname={props.nickname}
            isHost={props.isHost}
            peers={props.peers}
          />
        ) : (
          <PredictionPanel
            session={props.session}
            roomId={props.roomId}
            userId={props.userId}
            nickname={props.nickname}
            avatar={props.avatar}
            isHost={props.isHost}
          />
        )}
      </div>
    </div>
  );
}
