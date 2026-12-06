import React, { useRef, useCallback, useEffect, useMemo } from 'react';
import { GAME_CONFIG } from '../constants';

export const YT_PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export interface UseYouTubePlayerReturn {
  youtubePlayerRef: React.RefObject<HTMLIFrameElement>;
  startListening: () => void;
  pauseYouTube: () => void;
  playYouTube: () => void;
  restartYouTube: () => void;
  seekTo: (seconds: number) => void;
  /**
   * Best-effort estimate of the YouTube player's current playback position (seconds).
   * Extrapolates at `playbackRate` only while `playerState === PLAYING (1)`.
   * Returns null if no valid position has been reported or telemetry is stale.
   */
  getEstimatedTime: () => number | null;
  /** Latest YouTube playerState (-1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued). */
  getPlayerState: () => number;
  /** True once the iframe has responded with at least one state/time telemetry message. */
  hasTelemetry: () => boolean;
  /**
   * True when the game clock should wait for YouTube (startup buffering or mid-song
   * buffering stall). Falls back to false after START_FALLBACK_MS if telemetry is blocked.
   */
  shouldHoldClock: () => boolean;
}

export const useYouTubePlayer = (): UseYouTubePlayerReturn => {
  const youtubePlayerRef = useRef<HTMLIFrameElement>(null);

  // Last playback position reported by the YouTube iframe, with local receipt time.
  const lastPosition = useRef<{ time: number; at: number } | null>(null);
  const playerStateRef = useRef<number>(YT_PLAYER_STATE.UNSTARTED);
  const playbackRateRef = useRef<number>(1);
  const hasTelemetryRef = useRef<boolean>(false);
  const playRequestedAtRef = useRef<number | null>(null);
  const handshakeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Guards against stale pre-seek infoDelivery packets right after seekTo/restart.
  const pendingSeekRef = useRef<{ target: number; until: number } | null>(null);

  const clearHandshakeRetry = useCallback(() => {
    if (handshakeTimerRef.current !== null) {
      clearInterval(handshakeTimerRef.current);
      handshakeTimerRef.current = null;
    }
  }, []);

  // Ask the iframe to start streaming state updates (infoDelivery / onStateChange).
  const startListening = useCallback(() => {
    youtubePlayerRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'listening', id: 'youtube-player', channel: 'widget' }), '*'
    );
  }, []);

  // Listen for the iframe's `infoDelivery` and `onStateChange` messages.
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      if (!event.origin.includes('youtube.com')) return;
      let data: any;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      if (data?.event === 'onReady') {
        startListening();
        return;
      }

      if (data?.event === 'onStateChange' && typeof data.info === 'number') {
        hasTelemetryRef.current = true;
        clearHandshakeRetry();
        playerStateRef.current = data.info;
        return;
      }

      if (data?.event === 'infoDelivery' && data.info && typeof data.info === 'object') {
        hasTelemetryRef.current = true;
        clearHandshakeRetry();

        if (typeof data.info.playerState === 'number') {
          playerStateRef.current = data.info.playerState;
        }
        if (typeof data.info.playbackRate === 'number' && data.info.playbackRate > 0) {
          playbackRateRef.current = data.info.playbackRate;
        }
        if (typeof data.info.currentTime === 'number') {
          const now = performance.now();
          const reportedTime = data.info.currentTime;
          const pending = pendingSeekRef.current;

          if (pending) {
            if (Math.abs(reportedTime - pending.target) <= 2.0) {
              // Seek confirmed by iframe
              pendingSeekRef.current = null;
              lastPosition.current = { time: reportedTime, at: now };
            } else if (now > pending.until) {
              // Timeout expired; resume accepting updates
              pendingSeekRef.current = null;
              lastPosition.current = { time: reportedTime, at: now };
            }
            // Otherwise ignore stale pre-seek packet
          } else {
            lastPosition.current = { time: reportedTime, at: now };
          }
        }
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      clearHandshakeRetry();
    };
  }, [startListening, clearHandshakeRetry]);

  const getEstimatedTime = useCallback((): number | null => {
    const snap = lastPosition.current;
    if (!snap) return null;
    const elapsed = (performance.now() - snap.at) / 1000;
    // If no update for a while, treat telemetry as stale.
    if (elapsed > 5) return null;
    if (playerStateRef.current === YT_PLAYER_STATE.PLAYING) {
      return snap.time + elapsed * playbackRateRef.current;
    }
    // Frozen while buffering/paused
    return snap.time;
  }, []);

  const getPlayerState = useCallback(() => playerStateRef.current, []);
  const hasTelemetry = useCallback(() => hasTelemetryRef.current, []);

  const shouldHoldClock = useCallback((): boolean => {
    if (hasTelemetryRef.current) {
      const state = playerStateRef.current;
      // Hold during unstarted (-1), buffering (3), cued (5), or paused (2);
      // allow clock to run during PLAYING (1) and ENDED (0, so tail blocks clear).
      return state !== YT_PLAYER_STATE.PLAYING && state !== YT_PLAYER_STATE.ENDED;
    }
    // No telemetry yet: wait briefly after playYouTube() so initial buffering
    // does not cause a startup jump, then gracefully fall back to free-running dt.
    if (playRequestedAtRef.current !== null) {
      const waitedMs = performance.now() - playRequestedAtRef.current;
      return waitedMs < GAME_CONFIG.YOUTUBE_SYNC.START_FALLBACK_MS;
    }
    return false;
  }, []);

  const pauseYouTube = useCallback(() => {
    lastPosition.current = null;
    playRequestedAtRef.current = null;
    clearHandshakeRetry();
    if (youtubePlayerRef.current?.contentWindow) {
      youtubePlayerRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'pauseVideo' }), '*'
      );
    }
  }, [clearHandshakeRetry]);

  const playYouTube = useCallback(() => {
    playRequestedAtRef.current = performance.now();
    if (youtubePlayerRef.current?.contentWindow) {
      startListening();
      youtubePlayerRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo' }), '*'
      );
      // Retry handshake briefly if the iframe hasn't emitted telemetry yet.
      if (!hasTelemetryRef.current) {
        clearHandshakeRetry();
        let attempts = 0;
        handshakeTimerRef.current = setInterval(() => {
          attempts++;
          if (hasTelemetryRef.current || attempts >= 10) {
            clearHandshakeRetry();
            return;
          }
          startListening();
        }, 250);
      }
    }
  }, [startListening, clearHandshakeRetry]);

  const seekTo = useCallback((seconds: number) => {
    lastPosition.current = null;
    pendingSeekRef.current = { target: seconds, until: performance.now() + 1500 };
    if (youtubePlayerRef.current?.contentWindow) {
      youtubePlayerRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [seconds, true] }), '*'
      );
    }
  }, []);

  const restartYouTube = useCallback(() => {
    lastPosition.current = null;
    playRequestedAtRef.current = null;
    pendingSeekRef.current = { target: 0, until: performance.now() + 1500 };
    clearHandshakeRetry();
    if (youtubePlayerRef.current?.contentWindow) {
      // Seek to beginning and pause, will auto-play when countdown ends
      youtubePlayerRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [0, true] }), '*'
      );
      youtubePlayerRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'pauseVideo' }), '*'
      );
    }
  }, [clearHandshakeRetry]);

  return useMemo(() => ({
    youtubePlayerRef,
    startListening,
    pauseYouTube,
    playYouTube,
    restartYouTube,
    seekTo,
    getEstimatedTime,
    getPlayerState,
    hasTelemetry,
    shouldHoldClock,
  }), [startListening, pauseYouTube, playYouTube, restartYouTube, seekTo, getEstimatedTime, getPlayerState, hasTelemetry, shouldHoldClock]);
};
