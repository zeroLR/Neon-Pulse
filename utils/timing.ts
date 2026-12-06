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
