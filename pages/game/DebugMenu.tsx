
import React, { useState, useEffect } from 'react';
import { Settings, Shield, Activity, Box, RefreshCw, Square, User, Sliders, Sparkles, Camera, Timer, Compass, Volume2, Crosshair } from 'lucide-react';
import { DebugConfig } from '../../types';
import { GAME_CONFIG } from '../../constants';
import type { HitTimingStats } from '../../utils/timing';

interface DebugMenuProps {
  config: DebugConfig;
  onConfigChange: (newConfig: DebugConfig) => void;
  onRecalibrate: () => void;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  /** Returns current audio-vs-game-clock drift in ms, or null if unavailable. */
  getAudioDrift?: () => number | null;
  /** Returns a short status string for the active sync mode (e.g. "YouTube PLL · Playing"). */
  getSyncStatus?: () => string;
  /** Returns aggregate hit timing error stats (mean & SD in ms) for the current run. */
  getHitTimingStats?: () => HitTimingStats | null;
}

// Live readout of the drift between the music position and the game clock.
// Polls on an interval (the values live in refs, outside React state).
const AudioDriftReadout: React.FC<{
  getAudioDrift: () => number | null;
  getSyncStatus?: () => string;
  getHitTimingStats?: () => HitTimingStats | null;
}> = ({ getAudioDrift, getSyncStatus, getHitTimingStats }) => {
  const [drift, setDrift] = useState<number | null>(null);
  const [syncStatus, setSyncStatus] = useState<string>('');
  const [timingStats, setTimingStats] = useState<HitTimingStats | null>(null);

  useEffect(() => {
    const update = () => {
      setDrift(getAudioDrift());
      if (getSyncStatus) setSyncStatus(getSyncStatus());
      if (getHitTimingStats) setTimingStats(getHitTimingStats());
    };
    update();
    const i = setInterval(update, 200);
    return () => clearInterval(i);
  }, [getAudioDrift, getSyncStatus, getHitTimingStats]);

  const abs = drift === null ? 0 : Math.abs(drift);
  const color =
    drift === null ? 'text-gray-500'
    : abs < 20 ? 'text-green-400'
    : abs < 50 ? 'text-yellow-400'
    : 'text-red-400';

  const meanColor =
    !timingStats ? 'text-gray-500'
    : Math.abs(timingStats.meanMs) <= 30 ? 'text-emerald-400'
    : Math.abs(timingStats.meanMs) <= 60 ? 'text-amber-400'
    : 'text-red-400';

  return (
    <div className="space-y-2">
      <div className="space-y-1 p-2 bg-white/5 rounded">
        <div className="flex justify-between text-xs text-gray-400">
          <span className="flex items-center gap-2"><Timer size={12} /> Audio Drift</span>
          <span className={`font-mono ${color}`}>
            {drift === null ? '—' : `${drift > 0 ? '+' : ''}${drift.toFixed(0)} ms`}
          </span>
        </div>
        <div className="flex justify-between text-[10px] text-gray-500 font-mono">
          <span>music − game clock</span>
          {syncStatus && <span className="text-cyan-400/80">{syncStatus}</span>}
        </div>
      </div>

      {getHitTimingStats && (
        <div className="space-y-1 p-2 bg-white/5 rounded">
          <div className="flex justify-between text-xs text-gray-400">
            <span className="flex items-center gap-2"><Crosshair size={12} /> Hit Timing</span>
            <span className={`font-mono ${meanColor}`}>
              {!timingStats
                ? '—'
                : `${timingStats.meanMs > 0 ? '+' : ''}${timingStats.meanMs.toFixed(0)} ±${timingStats.sdMs.toFixed(0)} ms`}
            </span>
          </div>
          <div className="flex justify-between text-[10px] text-gray-500 font-mono">
            <span>− early · + late</span>
            <span>n = {timingStats?.count ?? 0}</span>
          </div>
        </div>
      )}
    </div>
  );
};

const DebugMenu: React.FC<DebugMenuProps> = ({
  config,
  onConfigChange,
  onRecalibrate,
  isOpen,
  setIsOpen,
  getAudioDrift,
  getSyncStatus,
  getHitTimingStats,
}) => {
  const toggle = (key: keyof DebugConfig) => {
    onConfigChange({ ...config, [key]: !config[key] });
  };

  const handleSliderChange = (key: keyof DebugConfig, value: number) => {
    onConfigChange({ ...config, [key]: value });
  };

  return (
    <div className="absolute top-4 left-4 z-[60] flex flex-col items-start gap-2">
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className="p-2 bg-gray-900/80 border border-gray-700 rounded text-white hover:bg-gray-800 hover:text-[#00f3ff] transition-colors"
      >
        <Settings size={20} />
      </button>

      {isOpen && (
        <div className="p-4 bg-gray-900/95 border border-gray-700 rounded-lg backdrop-blur-md shadow-xl w-72 space-y-4 animate-fade-in-down max-h-[80vh] overflow-y-auto">
            <h3 className="text-xs font-mono uppercase text-gray-500 tracking-widest mb-2">Game Settings</h3>

            <button 
                onClick={() => toggle('showHitPlane')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.showHitPlane ? 'bg-[#00f3ff]/20 text-[#00f3ff]' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Crosshair size={14} /> Hit Plane Guide</span>
                <span className="text-[10px] font-mono">{config.showHitPlane ? 'ON' : 'OFF'}</span>
            </button>

            <button 
                onClick={() => toggle('showAvatar')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.showAvatar ? 'bg-purple-500/20 text-purple-400' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><User size={14} /> Avatar Visibility</span>
                <span className="text-[10px] font-mono">{config.showAvatar ? 'VISIBLE' : 'HIDDEN'}</span>
            </button>

            <button 
                onClick={() => toggle('showTrail')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.showTrail ? 'bg-[#00f3ff]/20 text-[#00f3ff]' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Sparkles size={14} /> Saber Trail</span>
                <span className="text-[10px] font-mono">{config.showTrail ? 'ON' : 'OFF'}</span>
            </button>

            <button 
                onClick={() => toggle('showCameraPreview')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.showCameraPreview ? 'bg-orange-500/20 text-orange-400' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Camera size={14} /> Camera Preview</span>
                <span className="text-[10px] font-mono">{config.showCameraPreview ? 'ON' : 'OFF'}</span>
            </button>

            <div className="space-y-1 p-2 bg-white/5 rounded">
                <div className="flex justify-between text-xs text-gray-400">
                    <span className="flex items-center gap-2"><Sliders size={12}/> Saber Size</span>
                    <span>{config.saberScale.toFixed(1)}x</span>
                </div>
                <input 
                    type="range" 
                    min="1" max="3" step="0.1"
                    value={config.saberScale}
                    onChange={(e) => handleSliderChange('saberScale', parseFloat(e.target.value))}
                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-[#00f3ff]"
                />
            </div>

            <div className="space-y-1 p-2 bg-white/5 rounded">
                <div className="flex justify-between text-xs text-gray-400">
                    <span className="flex items-center gap-2"><Sliders size={12}/> Block Size</span>
                    <span>{config.blockScale.toFixed(1)}x</span>
                </div>
                <input 
                    type="range" 
                    min="0.5" max="2" step="0.1"
                    value={config.blockScale}
                    onChange={(e) => handleSliderChange('blockScale', parseFloat(e.target.value))}
                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-[#ff00ff]"
                />
            </div>

            <div className="h-px bg-gray-700 my-2"></div>
            <h3 className="text-xs font-mono uppercase text-gray-500 tracking-widest mb-2">Dev Tools</h3>
            
            <button 
                onClick={() => toggle('godMode')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.godMode ? 'bg-[#00f3ff]/20 text-[#00f3ff]' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Shield size={14} /> God Mode</span>
                <span className="text-[10px] font-mono">{config.godMode ? 'ON' : 'OFF'}</span>
            </button>

            <button 
                onClick={() => toggle('checkDirection')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.checkDirection ? 'bg-cyan-500/20 text-cyan-300' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Compass size={14} /> Direction Check</span>
                <span className="text-[10px] font-mono">{config.checkDirection ? 'ON' : 'OFF'}</span>
            </button>

            <button 
                onClick={() => toggle('showNodes')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.showNodes ? 'bg-[#ff00ff]/20 text-[#ff00ff]' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Activity size={14} /> Show Nodes</span>
                <span className="text-[10px] font-mono">{config.showNodes ? 'ON' : 'OFF'}</span>
            </button>

            <button 
                onClick={() => toggle('showHitboxes')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.showHitboxes ? 'bg-yellow-500/20 text-yellow-400' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Box size={14} /> Saber Hitboxes</span>
                <span className="text-[10px] font-mono">{config.showHitboxes ? 'ON' : 'OFF'}</span>
            </button>

            <button 
                onClick={() => toggle('showBlockHitboxes')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.showBlockHitboxes ? 'bg-green-500/20 text-green-400' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Square size={14} /> Block Hitboxes</span>
                <span className="text-[10px] font-mono">{config.showBlockHitboxes ? 'ON' : 'OFF'}</span>
            </button>

            <div className="h-px bg-gray-700 my-2"></div>
            <h3 className="text-xs font-mono uppercase text-gray-500 tracking-widest mb-2">Audio Sync</h3>

            <button 
                onClick={() => toggle('hitTick')}
                className={`flex items-center justify-between w-full p-2 rounded text-sm ${config.hitTick ? 'bg-emerald-500/20 text-emerald-300' : 'text-gray-400 hover:bg-white/5'}`}
            >
                <span className="flex items-center gap-2"><Volume2 size={14} /> Hit Plane Tick</span>
                <span className="text-[10px] font-mono">{config.hitTick ? 'ON' : 'OFF'}</span>
            </button>

            <div className="space-y-1 p-2 bg-white/5 rounded">
                <div className="flex justify-between items-center text-xs text-gray-400">
                    <span className="flex items-center gap-2"><Sliders size={12}/> Audio Offset</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[#00f3ff]">
                        {config.audioOffsetMs > 0 ? '+' : ''}{config.audioOffsetMs} ms
                      </span>
                      {config.audioOffsetMs !== 0 && (
                        <button
                          onClick={() => handleSliderChange('audioOffsetMs', 0)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-gray-300 hover:text-white"
                          title="Reset to 0 ms"
                        >
                          0
                        </button>
                      )}
                    </div>
                </div>
                <input 
                    type="range" 
                    min={GAME_CONFIG.AUDIO_OFFSET.MIN_MS}
                    max={GAME_CONFIG.AUDIO_OFFSET.MAX_MS}
                    step={GAME_CONFIG.AUDIO_OFFSET.STEP_MS}
                    value={config.audioOffsetMs}
                    onChange={(e) => handleSliderChange('audioOffsetMs', parseInt(e.target.value, 10))}
                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-[#00f3ff]"
                />
                <div className="text-[10px] text-gray-500">
                  + blocks later (BT / YT lag) · − earlier
                </div>
            </div>

            {getAudioDrift && (
              <AudioDriftReadout
                getAudioDrift={getAudioDrift}
                getSyncStatus={getSyncStatus}
                getHitTimingStats={getHitTimingStats}
              />
            )}

            <div className="h-px bg-gray-700 my-2"></div>

            <button
                onClick={onRecalibrate}
                className="flex items-center justify-center gap-2 w-full p-2 rounded text-sm bg-white/10 text-white hover:bg-white/20 transition-colors"
            >
                <RefreshCw size={14} /> Recalibrate Hand
            </button>
        </div>
      )}
    </div>
  );
};

export default DebugMenu;