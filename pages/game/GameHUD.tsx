import React, { useState, useEffect } from 'react';
import { GameStats } from '../../types';
import { ScoreDisplay, ComboDisplay, HealthBar } from './HUD';

export interface CutFeedback {
  label: string;
  detail?: string;
  tone?: 'good' | 'timing' | 'bad';
  at: number;
}

interface GameHUDProps {
  statsRef: React.MutableRefObject<GameStats>;
  cutFeedbackRef?: React.MutableRefObject<CutFeedback | null>;
}

const CutFeedbackBanner: React.FC<{ cutFeedbackRef: React.MutableRefObject<CutFeedback | null> }> = ({ cutFeedbackRef }) => {
  const [feedback, setFeedback] = useState<CutFeedback | null>(null);

  useEffect(() => {
    const i = setInterval(() => {
      const fb = cutFeedbackRef.current;
      if (fb && performance.now() - fb.at < 550) {
        setFeedback(fb);
      } else {
        setFeedback(null);
      }
    }, 60);
    return () => clearInterval(i);
  }, [cutFeedbackRef]);

  if (!feedback) return null;

  const toneStyle =
    feedback.tone === 'good'
      ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
      : feedback.tone === 'timing'
        ? 'bg-amber-500/15 border-amber-400/60 text-amber-300'
        : 'bg-red-500/20 border-red-400/60 text-red-300';

  return (
    <span className={`mt-2 px-3 py-0.5 rounded border text-xs font-mono uppercase tracking-widest ${toneStyle}`}>
      {feedback.label}
      {feedback.detail ? <span className="ml-2 opacity-85">{feedback.detail}</span> : null}
    </span>
  );
};

const GameHUD: React.FC<GameHUDProps> = ({ statsRef, cutFeedbackRef }) => {
  return (
    <div className="absolute top-0 left-0 w-full p-8 flex justify-between items-start z-20 pointer-events-none">
      {/* Spacer for Debug Menu on Left */}
      <div className="w-16"></div>

      <div className="flex flex-col items-center">
        <span className="text-gray-400 text-xs font-mono uppercase tracking-widest">Score</span>
        <span
          className="text-4xl font-black text-white italic tracking-tighter"
          style={{ textShadow: '0 0 20px rgba(255,255,255,0.5)' }}
        >
          <ScoreDisplay statsRef={statsRef} />
        </span>
        {cutFeedbackRef && <CutFeedbackBanner cutFeedbackRef={cutFeedbackRef} />}
      </div>

      <div className="flex flex-col items-end">
        <span className="text-gray-400 text-xs font-mono uppercase tracking-widest">Combo</span>
        <span
          className="text-6xl font-black text-[#00f3ff] italic"
          style={{ textShadow: '0 0 20px cyan' }}
        >
          <ComboDisplay statsRef={statsRef} />
        </span>
      </div>

      {/* Health Bar */}
      <div className="absolute bottom-10 left-1/2 transform -translate-x-1/2 w-1/2 h-1 bg-gray-800 rounded overflow-hidden">
        <HealthBar statsRef={statsRef} />
      </div>
    </div>
  );
};

export default GameHUD;
