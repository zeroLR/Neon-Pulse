import { GAME_CONFIG } from '../constants';

/**
 * Duration of one beat in milliseconds at the given BPM.
 */
export const getBeatIntervalMs = (bpm: number): number => 60000 / bpm;

/**
 * Current song position expressed in exact (floating-point) beats at the hit plane.
 * Can be negative before `startDelayMs` elapses so early notes still spawn smoothly
 * `lookahead` beats in advance.
 */
export const getCurrentBeat = (
  gameTimeMs: number,
  startDelayMs: number,
  bpm: number
): number => (gameTimeMs - startDelayMs) / getBeatIntervalMs(bpm);

/**
 * Distance a block travels along Z in one beat (`SPAWN_Z` -> `HIT_Z`).
 */
export const getBeatZDistance = (
  spawnZ: number = GAME_CONFIG.SPAWN_Z,
  hitZ: number = GAME_CONFIG.HIT_Z
): number => Math.abs(hitZ - spawnZ);

/**
 * Clock-locked Z position for a block whose target arrival beat is `noteBeat`.
 * Computing Z directly from the master clock instead of integrating `z += speed * dt`
 * ensures frame drops or clamped `dt` never cause permanent drift on in-flight blocks.
 */
export const getBlockZForBeat = (
  noteBeat: number,
  currentBeat: number,
  beatZDistance: number = getBeatZDistance(),
  hitZ: number = GAME_CONFIG.HIT_Z
): number => hitZ - (noteBeat - currentBeat) * beatZDistance;

/**
 * Normalized interpolation progress t from `spawnZ` (0) to `hitZ` (1).
 * Clamped at >= 0 so blocks farther than `spawnZ` stay at their spread start X/Y
 * until entering the final approach beat.
 */
export const getApproachProgress = (
  z: number,
  spawnZ: number = GAME_CONFIG.SPAWN_Z,
  hitZ: number = GAME_CONFIG.HIT_Z
): number => {
  const totalDist = hitZ - spawnZ;
  if (totalDist === 0) return 1;
  return Math.max(0, (z - spawnZ) / totalDist);
};

export interface SoftPllConfig {
  deadbandMs: number;
  snapThresholdMs: number;
  correctionRate: number;
}

export const DEFAULT_SOFT_PLL_CONFIG: SoftPllConfig = {
  deadbandMs: GAME_CONFIG.YOUTUBE_SYNC.DEADBAND_MS,
  snapThresholdMs: GAME_CONFIG.YOUTUBE_SYNC.SNAP_THRESHOLD_MS,
  correctionRate: GAME_CONFIG.YOUTUBE_SYNC.CORRECTION_RATE,
};

/**
 * Advance a game clock (ms) by `dtSec` and smoothly phase-lock it to an external
 * reference clock (such as YouTube's `getEstimatedTime() * 1000`):
 * - Within ±deadbandMs: keep predicted time (prevents IPC micro-jitter).
 * - Between deadbandMs and snapThresholdMs: smoothly pull toward reference using
 *   frame-rate-independent exponential convergence (never steps backwards).
 * - At/above snapThresholdMs: snap immediately (recovers from buffering/seeks/startup).
 * - When externalTimeMs is null: free-run using `dtSec`.
 */
export const stepSoftPllClock = (
  currentGameTimeMs: number,
  dtSec: number,
  externalTimeMs: number | null,
  config: SoftPllConfig = DEFAULT_SOFT_PLL_CONFIG
): number => {
  const safeDt = Math.max(0, dtSec);
  const predictedMs = currentGameTimeMs + safeDt * 1000;

  if (externalTimeMs === null || !Number.isFinite(externalTimeMs)) {
    return predictedMs;
  }

  const driftMs = externalTimeMs - predictedMs;
  const absDrift = Math.abs(driftMs);

  if (absDrift <= config.deadbandMs) {
    return predictedMs;
  }

  if (absDrift >= config.snapThresholdMs) {
    return Math.max(0, externalTimeMs);
  }

  // Frame-rate-independent exponential pull-in; clamp >= currentGameTimeMs so
  // blocks never visibly jitter backwards when absorbing moderate negative drift.
  const alpha = 1 - Math.exp(-safeDt * config.correctionRate);
  const correctedMs = predictedMs + driftMs * alpha;
  return Math.max(currentGameTimeMs, correctedMs);
};
