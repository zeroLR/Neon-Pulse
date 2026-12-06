// Three.js helpers
export { 
  disposeObject3D,
  createHitPlaneGuide,
  createBlockMesh, 
  createSaberMesh, 
  createTrailMesh,
  updateTrail,
  createAvatarMesh,
  mapTo3D,
  TRAIL_LENGTH
} from './threeHelpers';

// Collision detection
export { 
  checkSlashDirection,
  getSaberBladePoints, 
  checkSaberIntersection, 
  checkBlockCollision 
} from './collision';

// Visual effects
export { 
  createExplosion, 
  createSlashEffect, 
  createDebris,
  updateParticles,
  updateShockwaves,
  updateSlashEffects,
  updateDebris
} from './effects';
export type { EffectRefs } from './effects';

// Timing & block positioning
export {
  getBeatIntervalMs,
  getCurrentBeat,
  getBeatZDistance,
  getBlockZForBeat,
  getApproachProgress,
  stepSoftPllClock,
  DEFAULT_SOFT_PLL_CONFIG,
  getHitTimingErrorMs,
  classifyHitTiming,
  computeTimingStats,
} from './timing';
export type { SoftPllConfig, HitTimingGrade, HitTimingStats } from './timing';
