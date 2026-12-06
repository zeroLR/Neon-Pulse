import React, { useEffect, useRef, useCallback, useMemo, forwardRef, useImperativeHandle } from 'react';
import * as THREE from 'three';
import { GAME_CONFIG, TRACK_LAYOUT, getTrackIndexByLabel, normalizeToNotes, TimedNote } from '../../constants';
import { Beatmap } from '../../types';

// Hooks
import { 
  useAudio, 
  useGameState, 
  useCameraPreview, 
  useCalibration,
  useThreeScene,
  useYouTubePlayer,
  useAudioClock,
  usePoseTracking
} from '../../hooks';
import { YT_PLAYER_STATE } from '../../hooks/useYouTubePlayer';

// Utils
import { 
  disposeObject3D,
  createBlockMesh,
  updateTrail as updateTrailUtil,
  updateAvatar as updateAvatarUtil,
  mapTo3D as mapTo3DUtil,
} from '../../utils/threeHelpers';
import {
  getCurrentBeat,
  getBeatZDistance,
  getBlockZForBeat,
  getApproachProgress,
  stepSoftPllClock,
  getHitTimingErrorMs,
  classifyHitTiming,
  computeTimingStats,
} from '../../utils/timing';
import { 
  checkSlashDirection,
  getSaberBladePoints, 
  checkBlockCollision as checkBlockCollisionUtil 
} from '../../utils/collision';
import { 
  createExplosion as createExplosionUtil,
  createSlashEffect as createSlashEffectUtil,
  createDebris as createDebrisUtil,
  updateParticles,
  updateShockwaves,
  updateSlashEffects,
  updateDebris,
  EffectRefs
} from '../../utils/effects';

// Components
import CalibrationOverlay from './CalibrationOverlay';
import DebugMenu from './DebugMenu';
import PauseMenu from './PauseMenu';
import CountdownOverlay from './CountdownOverlay';
import GameHUD, { CutFeedback } from './GameHUD';
import ControlButtons from './ControlButtons';
import CameraPreview from './CameraPreview';
import YouTubePlayer from './YouTubePlayer';
import ErrorOverlay from './ErrorOverlay';

// Exposed methods for parent component
export interface GameCanvasHandle {
  stopPoseDetection: () => void;
}

interface GameCanvasProps {
  onGameOver: (score: number) => void;
  gameStatus: 'loading' | 'playing' | 'gameover' | 'menu' | 'calibration' | 'beatmap-select' | 'beatmap-editor';
  setGameStatus: (status: any) => void;
  onCalibrationComplete: () => void;
  onRecalibrateRequest: () => void;
  onExit?: () => void;
  beatmap: Beatmap;
}

const YouTubeBufferingBanner: React.FC<{ isBuffering: () => boolean }> = ({ isBuffering }) => {
  const [visible, setVisible] = React.useState(false);

  useEffect(() => {
    const i = setInterval(() => setVisible(isBuffering()), 150);
    return () => clearInterval(i);
  }, [isBuffering]);

  if (!visible) return null;

  return (
    <div className="absolute top-24 left-1/2 -translate-x-1/2 z-40 pointer-events-none px-4 py-1.5 rounded-full bg-black/80 border border-cyan-500/50 text-cyan-300 text-xs font-mono flex items-center gap-2">
      <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
      Syncing YouTube audio…
    </div>
  );
};

const GameCanvas = forwardRef<GameCanvasHandle, GameCanvasProps>(({ 
  onGameOver, 
  gameStatus, 
  setGameStatus, 
  onCalibrationComplete,
  onRecalibrateRequest,
  onExit,
  beatmap
}, ref) => {
  // Refs
  const flashRef = useRef<HTMLDivElement>(null);
  const cameraStartedForSession = useRef<boolean>(false);
  const isExiting = useRef<boolean>(false); // Flag to prevent camera restart during exit

  // Pose Tracking (lazy initialization)
  const poseTracking = usePoseTracking();
  const { 
    rawLandmarks, 
    permissionError, 
    isActive: isPoseActive, 
    isInitializing: isPoseInitializing, 
    isReady: isPoseReady,  // True when first pose result received
    start: startPose, 
    stop: stopPose 
  } = poseTracking;
  
  // Expose methods to parent via ref
  useImperativeHandle(ref, () => ({
    stopPoseDetection: () => {
      stopPose();
    }
  }), [stopPose]);

  // Three.js Scene
  const threeScene = useThreeScene();
  const { containerRef, refs: sceneRefs, shakeIntensity, clearBlockMeshes, clearEffects } = threeScene;

  // YouTube Player
  const youtube = useYouTubePlayer();

  // Web Audio master clock - used when the beatmap ships a local/remote audio file.
  // Drives game time from the audio hardware clock instead of accumulated frame deltas.
  const audioClock = useAudioClock();
  const {
    load: loadAudio,
    play: playAudio,
    pause: pauseAudio,
    stop: stopAudio,
    getTime: getAudioTime,
    isPlaying: isAudioPlaying,
    setVolume: setAudioVolume,
    isLoaded: isAudioLoaded,
    loadError: audioLoadError,
  } = audioClock;
  const useAudioMaster = !!beatmap.audioUrl;
  const useYouTubeSync = !useAudioMaster && !!beatmap.youtubeId;

  // Audio
  const audio = useAudio();

  // Game State
  const gameState = useGameState();
  const { 
    stats, 
    resetStats,
    isPaused, 
    setIsPaused, 
    countdown, 
    isGameActive, 
    startCountdown,
    cancelCountdown,
    currentMeasure, 
    currentBeat,
    debugConfig, 
    setDebugConfig, 
    isDebugOpen, 
    setIsDebugOpen 
  } = gameState;

  // Calibration
  const calibration = useCalibration(onCalibrationComplete);

  // Camera Preview - only show when pose is ready
  const cameraPreview = useCameraPreview(poseTracking.videoRef, rawLandmarks, debugConfig.showCameraPreview && isPoseReady);

  // Z distance a block travels per beat (SPAWN_Z -> HIT_Z)
  const beatZDistance = getBeatZDistance();
  
  // Start delay: beatmap startDelay + user's global audio offset calibration (ms)
  const startDelay = beatmap.startDelay ?? GAME_CONFIG.INITIAL_SPAWN_DELAY;
  const effectiveStartDelay = startDelay + debugConfig.audioOffsetMs;

  // Flattened, beat-sorted notes - the single representation the spawner reads.
  // Works for both the float-beat `notes` format and the legacy measure/beat `data`.
  const timedNotes = useMemo(() => normalizeToNotes(beatmap), [beatmap]);

  // Game state refs
  const blocks = useRef<any[]>([]);
  const lastTime = useRef<number>(0);
  const accumulatedGameTime = useRef<number>(0); // Total game time excluding pauses (ms)
  const lastUpdateTime = useRef<number>(0); // Last frame time for delta calculation
  const beatmapCompleted = useRef<boolean>(false);
  const gameOverDelayTimer = useRef<number | null>(null);
  const spawnedBeatIndex = useRef<number>(0);
  const tickedNoteIndex = useRef<number>(0);
  const hitTimingErrorsRef = useRef<number[]>([]);
  const nextTrackFlash = useRef<number[] | null>(null);
  const requestRef = useRef<number | null>(null);
  // Explicit playback lifecycle phase prevents Pause->Resume or DebugMenu toggles
  // from re-triggering a start-from-0 reset.
  const playbackPhaseRef = useRef<'idle' | 'starting' | 'running' | 'paused' | 'resuming'>('idle');

  // Velocity tracking (computed on new pose frames using blade midpoints so
  // inter-pose render frames never zero out slash velocity)
  const prevLeftPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const prevRightPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const leftVelVector = useRef<THREE.Vector3>(new THREE.Vector3());
  const rightVelVector = useRef<THREE.Vector3>(new THREE.Vector3());
  const lastPoseLandmarksRef = useRef<any>(null);
  const lastPoseTimeRef = useRef<number>(0);
  const cutFeedbackRef = useRef<CutFeedback | null>(null);
  const leftTrailHistory = useRef<{base: THREE.Vector3, tip: THREE.Vector3}[]>([]);
  const rightTrailHistory = useRef<{base: THREE.Vector3, tip: THREE.Vector3}[]>([]);
  const prevLeftBladePoints = useRef<THREE.Vector3[]>([]);
  const prevRightBladePoints = useRef<THREE.Vector3[]>([]);

  // Helper functions
  const mapTo3D = (normX: number, normY: number, rawZ: number, forceCompute = false): THREE.Vector3 => {
    return mapTo3DUtil(normX, normY, rawZ, sceneRefs.current.camera, forceCompute);
  };

  const getEffectRefs = (): EffectRefs => ({
    particleMeshes: sceneRefs.current.particleMeshes!,
    debrisMeshes: sceneRefs.current.debrisMeshes!,
    shockwaveMeshes: sceneRefs.current.shockwaveMeshes!,
    slashEffects: sceneRefs.current.slashEffects!,
    camera: sceneRefs.current.camera
  });

  const triggerImpact = (color: number) => {
    if (flashRef.current) {
      const hex = '#' + new THREE.Color(color).getHexString();
      flashRef.current.style.backgroundColor = hex;
      flashRef.current.style.opacity = String(GAME_CONFIG.SCREEN_FLASH.OPACITY);
      setTimeout(() => {
        if (flashRef.current) flashRef.current.style.opacity = '0';
      }, GAME_CONFIG.SCREEN_FLASH.DURATION);
    }
    shakeIntensity.current = GAME_CONFIG.CAMERA_SHAKE.INITIAL_INTENSITY;
  };

  // Initialize game (without starting countdown - that happens after camera & audio are ready)
  const initGame = useCallback((startCountdownImmediately: boolean = false) => {
    blocks.current = [];
    resetStats();
    const now = performance.now();
    lastTime.current = now;
    lastUpdateTime.current = now;
    accumulatedGameTime.current = 0; // Reset accumulated time
    setIsPaused(false);
    nextTrackFlash.current = null;
    shakeIntensity.current = 0;
    
    currentMeasure.current = 0;
    currentBeat.current = 0;
    beatmapCompleted.current = false;
    spawnedBeatIndex.current = 0;
    tickedNoteIndex.current = 0;
    hitTimingErrorsRef.current = [];
    playbackPhaseRef.current = startCountdownImmediately ? 'starting' : 'idle';
    
    if (gameOverDelayTimer.current !== null) {
      clearTimeout(gameOverDelayTimer.current);
      gameOverDelayTimer.current = null;
    }
    
    leftTrailHistory.current = [];
    rightTrailHistory.current = [];
    cutFeedbackRef.current = null;
    
    clearBlockMeshes();
    clearEffects();
    
    // Only start countdown if explicitly requested (e.g., retry when camera & audio are ready)
    if (startCountdownImmediately) {
      startCountdown();
    }
  }, [resetStats, setIsPaused, currentMeasure, currentBeat, clearBlockMeshes, clearEffects, startCountdown]);

  // Spawn block helpers
  const spawnSingleBlock = (note: TimedNote, time: number, currentBeatExact: number) => {
    const trackIndex = getTrackIndexByLabel(note.track);
    const target = TRACK_LAYOUT[trackIndex];
    const type = note.color!;
    const direction = note.direction!;
    
    const id = Math.random().toString(36);
    const mesh = createBlockMesh(type, debugConfig.blockScale, direction);
    const hitbox = mesh.getObjectByName('hitbox');
    if (hitbox) hitbox.visible = debugConfig.showBlockHitboxes;
    
    const target3D = mapTo3D(target.x, target.y, 0, true);
    const spawnZ = getBlockZForBeat(note.beat, currentBeatExact, beatZDistance);
    
    const startX = target3D.x * GAME_CONFIG.SPAWN.SPREAD_FACTOR;
    const startY = target3D.y * GAME_CONFIG.SPAWN.SPREAD_FACTOR;
    const startPos = new THREE.Vector3(startX, startY, spawnZ);

    mesh.position.copy(startPos);
    
    if (sceneRefs.current.scene) sceneRefs.current.scene.add(mesh);
    sceneRefs.current.blockMeshes.set(id, mesh);

    blocks.current.push({
      id,
      type,
      direction,
      targetBeat: note.beat,
      spawnTime: time,
      targetPos: { x: target.x, y: target.y },
      startPos: startPos,
      endPos: target3D,
      position: { x: startPos.x, y: startPos.y, z: startPos.z },
      hit: false,
      missed: false,
      trackIndex
    });
    
    return trackIndex;
  };

  const spawnBlock = (currentBeatExact: number) => {
    if (beatmapCompleted.current) return;

    const gameTime = accumulatedGameTime.current;
    const targetSpawnBeat = currentBeatExact + GAME_CONFIG.SPAWN.LOOKAHEAD_BEATS;

    // spawnedBeatIndex is a pointer into the beat-sorted note list.
    while (spawnedBeatIndex.current < timedNotes.length) {
      const tn = timedNotes[spawnedBeatIndex.current];
      if (tn.beat > targetSpawnBeat) break;
      spawnSingleBlock(tn, gameTime, currentBeatExact);
      spawnedBeatIndex.current++;
    }

    if (spawnedBeatIndex.current >= timedNotes.length) {
      beatmapCompleted.current = true;
    }
  };

  // Main update loop
  const update = useCallback((time: number) => {
    const rawDt = (time - lastUpdateTime.current) / 1000;
    const dt = Math.max(0.0001, Math.min(rawDt, 0.1));
    lastUpdateTime.current = time;
    
    // Advance game time when playing and not paused.
    if (gameStatus === 'playing' && !isPaused && isGameActive.current) {
      if (useAudioMaster && isAudioPlaying()) {
        // Slave the game clock to the audio hardware clock: re-derive the song
        // position each frame instead of accumulating deltas. Frame drops no
        // longer cause drift - a late frame just reads the correct position.
        accumulatedGameTime.current = getAudioTime() * 1000;
      } else if (useYouTubeSync) {
        // Freeze game clock during startup/mid-song YouTube buffering so blocks
        // wait in sync instead of running ahead of the video; while PLAYING,
        // phase-lock smoothly via Soft PLL to eliminate startup & long-term drift.
        if (!youtube.shouldHoldClock()) {
          const ytTimeSec = youtube.getEstimatedTime();
          const ytTimeMs = ytTimeSec !== null ? ytTimeSec * 1000 : null;
          accumulatedGameTime.current = stepSoftPllClock(
            accumulatedGameTime.current,
            dt,
            ytTimeMs
          );
        }
      } else {
        accumulatedGameTime.current += dt * 1000; // Convert to ms
      }
    }
    
    lastTime.current = time;

    let currentLeftPos = new THREE.Vector3();
    let currentRightPos = new THREE.Vector3();
    
    if (rawLandmarks.current) {
      const lm = rawLandmarks.current;
      const avatarData = updateAvatarUtil(lm, sceneRefs.current.avatarParts, sceneRefs.current.camera);

      if (avatarData) {
        currentLeftPos = avatarData.lWrist;
        currentRightPos = avatarData.rWrist;

        if (sceneRefs.current.leftSaber) {
          sceneRefs.current.leftSaber.position.copy(currentLeftPos);
          const dir = new THREE.Vector3().subVectors(avatarData.lPalm, currentLeftPos).normalize();
          sceneRefs.current.leftSaber.lookAt(currentLeftPos.clone().add(dir));
          sceneRefs.current.leftSaber.updateMatrixWorld(true);
        }
        if (sceneRefs.current.rightSaber) {
          sceneRefs.current.rightSaber.position.copy(currentRightPos);
          const dir = new THREE.Vector3().subVectors(avatarData.rPalm, currentRightPos).normalize();
          sceneRefs.current.rightSaber.lookAt(currentRightPos.clone().add(dir));
          sceneRefs.current.rightSaber.updateMatrixWorld(true);
        }

        // Compute velocity only when MediaPipe emits a NEW landmark frame; otherwise
        // inter-pose render frames (60-120fps vs ~30fps webcam) would falsely zero velocity.
        // Track blade midpoint (local z = 2.3; matrixWorld already includes saberScale)
        // so both arm swings and wrist flicks register cleanly.
        const leftMid = sceneRefs.current.leftSaber
          ? new THREE.Vector3(0, 0, 2.3).applyMatrix4(sceneRefs.current.leftSaber.matrixWorld)
          : currentLeftPos;
        const rightMid = sceneRefs.current.rightSaber
          ? new THREE.Vector3(0, 0, 2.3).applyMatrix4(sceneRefs.current.rightSaber.matrixWorld)
          : currentRightPos;

        if (lm !== lastPoseLandmarksRef.current) {
          const poseDt = lastPoseTimeRef.current > 0
            ? Math.max(0.01, Math.min((time - lastPoseTimeRef.current) / 1000, 0.25))
            : dt;
          if (lastPoseTimeRef.current > 0) {
            const instLeftVel = new THREE.Vector3().subVectors(leftMid, prevLeftPos.current).divideScalar(poseDt);
            const instRightVel = new THREE.Vector3().subVectors(rightMid, prevRightPos.current).divideScalar(poseDt);
            leftVelVector.current.lerp(instLeftVel, 0.7);
            rightVelVector.current.lerp(instRightVel, 0.7);
          }
          prevLeftPos.current.copy(leftMid);
          prevRightPos.current.copy(rightMid);
          lastPoseLandmarksRef.current = lm;
          lastPoseTimeRef.current = time;
        } else if (time - lastPoseTimeRef.current > 180) {
          // Decay stale velocity when no new pose updates arrive
          leftVelVector.current.multiplyScalar(0.8);
          rightVelVector.current.multiplyScalar(0.8);
        }
      }
      
      updateTrailUtil(sceneRefs.current.leftTrail, leftTrailHistory.current, sceneRefs.current.leftSaber, debugConfig.saberScale);
      updateTrailUtil(sceneRefs.current.rightTrail, rightTrailHistory.current, sceneRefs.current.rightSaber, debugConfig.saberScale);
      
      if (gameStatus === 'calibration') {
        calibration.updateCalibration(dt, lm);
      }
    }

    // Gameplay
    if (gameStatus === 'playing' && !isPaused && isGameActive.current) {
      const currentBeatExact = getCurrentBeat(accumulatedGameTime.current, effectiveStartDelay, beatmap.bpm);
      spawnBlock(currentBeatExact);

      // Optional audible metronome tick right as each note crosses z = HIT_Z (z = 0),
      // so rhythm sync can be verified by ear independent of 3D depth perception.
      let crossedCount = 0;
      let latestCrossedBeat = -Infinity;
      while (tickedNoteIndex.current < timedNotes.length) {
        const tn = timedNotes[tickedNoteIndex.current];
        if (tn.beat > currentBeatExact) break;
        crossedCount++;
        latestCrossedBeat = tn.beat;
        tickedNoteIndex.current++;
      }
      if (crossedCount > 0 && debugConfig.hitTick && currentBeatExact - latestCrossedBeat < 0.5) {
        audio.playBeatTick(crossedCount > 1);
      }
      
      if (beatmapCompleted.current) {
        const activeBlocks = blocks.current.filter(b => !b.hit && !b.missed);
        if (activeBlocks.length === 0 && gameOverDelayTimer.current === null) {
          gameOverDelayTimer.current = window.setTimeout(() => {
            onGameOver(stats.current.score);
            setGameStatus('gameover');
          }, 1000);
        }
      }

      blocks.current.forEach(block => {
        if (block.hit || block.missed) return;

        // Derive Z directly from the master clock so frame drops / clamped dt
        // never cause permanent drift on in-flight blocks.
        block.position.z = getBlockZForBeat(block.targetBeat, currentBeatExact, beatZDistance);
        const t = getApproachProgress(block.position.z);

        if (block.startPos && block.endPos) {
          const newPos = new THREE.Vector3().lerpVectors(block.startPos, block.endPos, t);
          block.position.x = newPos.x;
          block.position.y = newPos.y;
        }

        const mesh = sceneRefs.current.blockMeshes.get(block.id);
        if (mesh) {
          mesh.position.set(block.position.x, block.position.y, block.position.z);
          
          const hitStartZ = GAME_CONFIG.HIT_Z + GAME_CONFIG.HIT_ZONE.FILL_START_OFFSET;
          const spawnZ = GAME_CONFIG.SPAWN_Z;
          
          let fillProgress = (block.position.z - spawnZ) / (hitStartZ - spawnZ);
          fillProgress = Math.max(0, Math.min(1, fillProgress));

          const core = mesh.getObjectByName('core') as THREE.Mesh;
          const wireframe = mesh.getObjectByName('wireframe') as THREE.LineSegments;
          
          if (core && wireframe) {
            const coreMat = core.material as THREE.MeshBasicMaterial;
            const wireMat = wireframe.material as THREE.LineDashedMaterial;
            
            coreMat.opacity = 0.1 + (fillProgress * 0.5);
            wireMat.dashSize = fillProgress * GAME_CONFIG.BLOCK_SIZE;
            wireMat.gapSize = GAME_CONFIG.BLOCK_SIZE - wireMat.dashSize;
            wireMat.opacity = 0.5 + (fillProgress * 0.5);
          }
        }

        // Miss
        if (block.position.z > GAME_CONFIG.DESPAWN_Z) {
          block.missed = true;
          stats.current.combo = 0;
          if (!debugConfig.godMode) {
            stats.current.health -= GAME_CONFIG.DAMAGE_PER_MISS;
          }
          audio.playSound(150, 'sawtooth', 0.2);
          if (mesh) {
            sceneRefs.current.scene?.remove(mesh);
            disposeObject3D(mesh);
            sceneRefs.current.blockMeshes.delete(block.id);
          }
        }

        // Hit
        if (block.position.z > GAME_CONFIG.HIT_ZONE.MIN_Z && block.position.z < GAME_CONFIG.HIT_ZONE.MAX_Z && !block.hit) {
          let hitBy: 'left' | 'right' | null = null;
          const blockCenter = new THREE.Vector3(block.position.x, block.position.y, block.position.z);
          
          if (sceneRefs.current.leftSaber) {
            if (checkBlockCollisionUtil(sceneRefs.current.leftSaber, blockCenter, prevLeftBladePoints.current, debugConfig.blockScale, debugConfig.saberScale)) {
              hitBy = 'left';
            }
          }
          
          if (!hitBy && sceneRefs.current.rightSaber) {
            if (checkBlockCollisionUtil(sceneRefs.current.rightSaber, blockCenter, prevRightBladePoints.current, debugConfig.blockScale, debugConfig.saberScale)) {
              hitBy = 'right';
            }
          }

          if (hitBy) {
            block.hit = true;
            const isWhite = block.type === 'both';
            const isLeftMatch = hitBy === 'left' && (block.type === 'left' || isWhite);
            const isRightMatch = hitBy === 'right' && (block.type === 'right' || isWhite);
            const isColorMatch = isLeftMatch || isRightMatch;
            const saberVel = hitBy === 'left' ? leftVelVector.current : rightVelVector.current;
            const isDirectionMatch = !debugConfig.checkDirection || checkSlashDirection(block.direction, saberVel);
            
            let debrisColor = GAME_CONFIG.COLORS.WHITE;
            if (block.type === 'left') debrisColor = GAME_CONFIG.COLORS.CYAN;
            if (block.type === 'right') debrisColor = GAME_CONFIG.COLORS.MAGENTA;

            if (isColorMatch && isDirectionMatch) {
              stats.current.score += 100 + (stats.current.combo * 10);
              stats.current.combo++;
              stats.current.maxCombo = Math.max(stats.current.maxCombo, stats.current.combo);
              stats.current.health = Math.min(100, stats.current.health + GAME_CONFIG.HEAL_PER_HIT);
              audio.playSlashSound(isLeftMatch ? 1.0 : 1.2);
              triggerImpact(debrisColor);

              const errMs = getHitTimingErrorMs(
                accumulatedGameTime.current,
                effectiveStartDelay,
                block.targetBeat,
                beatmap.bpm
              );
              hitTimingErrorsRef.current.push(errMs);
              const grade = classifyHitTiming(errMs);
              cutFeedbackRef.current = {
                label: grade,
                detail: `${errMs > 0 ? '+' : ''}${Math.round(errMs)} ms`,
                tone: grade === 'PERFECT' ? 'good' : 'timing',
                at: performance.now(),
              };
            } else {
              stats.current.combo = 0;
              audio.playSound(100, 'square', 0.12);
              cutFeedbackRef.current = {
                label: !isColorMatch ? 'WRONG HAND' : 'WRONG DIR',
                tone: 'bad',
                at: performance.now(),
              };
            }
            
            createDebrisUtil(blockCenter, debrisColor, saberVel, sceneRefs.current.debrisMeshes!);
            createExplosionUtil(blockCenter, debrisColor, getEffectRefs());
            createSlashEffectUtil(blockCenter, debrisColor, saberVel, getEffectRefs());

            if (mesh) {
              sceneRefs.current.scene?.remove(mesh);
              disposeObject3D(mesh);
              sceneRefs.current.blockMeshes.delete(block.id);
            }
          }
        }
      });

      blocks.current = blocks.current.filter(b => !b.hit && !b.missed);

      if (stats.current.health <= 0 && isGameActive.current) {
        setGameStatus('gameover');
        onGameOver(stats.current.score);
      }
    }

    // Update effects
    if (!isPaused) {
      if (sceneRefs.current.particleMeshes) updateParticles(sceneRefs.current.particleMeshes, dt);
      if (sceneRefs.current.shockwaveMeshes) updateShockwaves(sceneRefs.current.shockwaveMeshes, dt);
      if (sceneRefs.current.slashEffects) updateSlashEffects(sceneRefs.current.slashEffects, dt);
      if (sceneRefs.current.debrisMeshes) updateDebris(sceneRefs.current.debrisMeshes, dt);
    }
    
    // Update blade points for sweep detection
    if (sceneRefs.current.leftSaber) {
      prevLeftBladePoints.current = getSaberBladePoints(sceneRefs.current.leftSaber, debugConfig.saberScale);
    }
    if (sceneRefs.current.rightSaber) {
      prevRightBladePoints.current = getSaberBladePoints(sceneRefs.current.rightSaber, debugConfig.saberScale);
    }
  }, [gameStatus, isPaused, debugConfig, calibration, audio, beatZDistance, effectiveStartDelay, stats, isGameActive, onGameOver, setGameStatus, beatmap, timedNotes, useAudioMaster, useYouTubeSync, youtube, isAudioPlaying, getAudioTime]);

  // Render loop
  const renderLoop = useCallback((time: number) => {
    update(time);
    threeScene.render();
    requestRef.current = requestAnimationFrame(renderLoop);
  }, [update, threeScene]);

  // Apply debug config toggles & scales to scene objects
  useEffect(() => {
    if (sceneRefs.current.leftSaber) {
      sceneRefs.current.leftSaber.scale.setScalar(debugConfig.saberScale);
      const hb = sceneRefs.current.leftSaber.getObjectByName('hitbox');
      if (hb) hb.visible = debugConfig.showHitboxes;
    }
    if (sceneRefs.current.rightSaber) {
      sceneRefs.current.rightSaber.scale.setScalar(debugConfig.saberScale);
      const hb = sceneRefs.current.rightSaber.getObjectByName('hitbox');
      if (hb) hb.visible = debugConfig.showHitboxes;
    }
    if (sceneRefs.current.avatarGroup) sceneRefs.current.avatarGroup.visible = debugConfig.showAvatar;
    if (sceneRefs.current.hitPlaneGroup) sceneRefs.current.hitPlaneGroup.visible = debugConfig.showHitPlane;
    if (sceneRefs.current.leftTrail) sceneRefs.current.leftTrail.visible = debugConfig.showTrail;
    if (sceneRefs.current.rightTrail) sceneRefs.current.rightTrail.visible = debugConfig.showTrail;
    
    sceneRefs.current.blockMeshes.forEach((mesh) => {
      mesh.scale.setScalar(debugConfig.blockScale);
      const hb = mesh.getObjectByName('hitbox');
      if (hb) hb.visible = debugConfig.showBlockHitboxes;
    });
  }, [debugConfig, sceneRefs]);

  // Track previous game status to detect transition to 'playing'
  const prevGameStatus = useRef(gameStatus);
  const gameInitialized = useRef(false);
  
  useEffect(() => {
    // Only init game when transitioning TO 'playing' status
    if (gameStatus === 'playing' && prevGameStatus.current !== 'playing') {
      gameInitialized.current = false;
      // Initialize game state but don't start countdown yet (wait for camera & audio)
      initGame(false);
    }
    prevGameStatus.current = gameStatus;
  }, [gameStatus, initGame]);

  // Start countdown when camera is READY (first pose received) AND audio (if any) is decoded.
  const isAudioReady = !useAudioMaster || isAudioLoaded;
  useEffect(() => {
    if (gameStatus === 'playing' && isPoseReady && isAudioReady && !gameInitialized.current) {
      gameInitialized.current = true;
      playbackPhaseRef.current = 'starting';
      startCountdown();
    }
  }, [gameStatus, isPoseReady, isAudioReady, startCountdown]);

  useEffect(() => {
    if (gameStatus === 'playing' || gameStatus === 'calibration') {
      audio.initAudio();
      requestRef.current = requestAnimationFrame(renderLoop);
    } else {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    }
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [gameStatus, renderLoop, audio]);

  // Pose tracking - start/stop based on game status
  useEffect(() => {
    // Don't restart camera if we're exiting
    if (isExiting.current) {
      return;
    }
    
    const shouldPoseBeActive = gameStatus === 'playing' || gameStatus === 'calibration';
    
    if (shouldPoseBeActive && !isPoseActive && !isPoseInitializing) {
      // Start pose tracking when entering playing or calibration
      startPose().then(() => {
        cameraStartedForSession.current = true;
      });
    } else if (!shouldPoseBeActive && isPoseActive) {
      // Stop pose tracking when leaving playing/calibration states
      stopPose();
    }
  }, [gameStatus, isPoseActive, isPoseInitializing, startPose, stopPose]);

  // Handle loading -> menu transition (no camera needed for menu)
  useEffect(() => {
    // Auto-transition from loading to menu after a short delay (no camera needed)
    if (gameStatus === 'loading') {
      const timer = setTimeout(() => {
        setGameStatus('menu');
      }, 500); // Short delay for initial load
      return () => clearTimeout(timer);
    }
  }, [gameStatus, setGameStatus]);

  // Load the beatmap's audio file (if any) so the Web Audio master clock is ready.
  // Depends only on beatmap.audioUrl and the stable loadAudio callback (never on isLoaded).
  useEffect(() => {
    if (!beatmap.audioUrl) return;
    // Resolve bare filenames against the app base (public/ assets live under it).
    const url = /^https?:\/\//.test(beatmap.audioUrl)
      ? beatmap.audioUrl
      : import.meta.env.BASE_URL + beatmap.audioUrl.replace(/^\//, '');
    loadAudio(url).catch((err) => {
      console.error('Audio load failed:', err);
    });
  }, [beatmap.audioUrl, loadAudio]);

  // Keep the music track's volume in sync with the global mute toggle.
  useEffect(() => {
    setAudioVolume(audio.isMuted ? 0 : 1);
  }, [audio.isMuted, setAudioVolume]);

  // Stop music & cancel countdown whenever we leave active play (game over, calibration, exit).
  useEffect(() => {
    if (gameStatus !== 'playing') {
      cancelCountdown();
      playbackPhaseRef.current = 'idle';
      if (useAudioMaster) {
        stopAudio();
      } else if (beatmap.youtubeId) {
        youtube.pauseYouTube();
      }
    }
  }, [gameStatus, useAudioMaster, beatmap.youtubeId, cancelCountdown, stopAudio, youtube]);

  // Start or resume music when countdown finishes.
  // Driven by `playbackPhaseRef` so Pause->Resume continues from pausedAt instead of
  // rewinding to 0, and mid-song state changes (e.g. opening DebugMenu) are no-ops.
  useEffect(() => {
    if (gameStatus !== 'playing' || countdown !== null || !isGameActive.current || isPaused) {
      return;
    }

    const phase = playbackPhaseRef.current;
    if (phase === 'starting') {
      playbackPhaseRef.current = 'running';
      accumulatedGameTime.current = 0;
      lastUpdateTime.current = performance.now();
      spawnedBeatIndex.current = 0;
      tickedNoteIndex.current = 0;
      hitTimingErrorsRef.current = [];
      beatmapCompleted.current = false;

      if (useAudioMaster) {
        playAudio(0);
      } else if (beatmap.youtubeId) {
        youtube.seekTo(0);
        youtube.playYouTube();
      }
    } else if (phase === 'resuming') {
      playbackPhaseRef.current = 'running';
      lastUpdateTime.current = performance.now();

      if (useAudioMaster) {
        // Omit offset to resume from pausedAt recorded during pauseAudio().
        playAudio();
      } else if (beatmap.youtubeId) {
        // Resume playback from current YouTube position without seeking to 0.
        youtube.playYouTube();
      }
    }
  }, [gameStatus, countdown, isPaused, useAudioMaster, beatmap.youtubeId, playAudio, youtube, isGameActive]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Stop pose detection and camera when component unmounts
      stopPose();
      
      if (gameOverDelayTimer.current !== null) {
        clearTimeout(gameOverDelayTimer.current);
        gameOverDelayTimer.current = null;
      }
    };
  }, [stopPose]);

  // Handlers
  const handlePause = useCallback(() => {
    cancelCountdown();
    setIsPaused(true);
    if (playbackPhaseRef.current === 'running') {
      playbackPhaseRef.current = 'paused';
      if (useAudioMaster) pauseAudio();
      else if (beatmap.youtubeId) youtube.pauseYouTube();
    } else if (playbackPhaseRef.current === 'resuming') {
      playbackPhaseRef.current = 'paused';
    }
  }, [cancelCountdown, setIsPaused, useAudioMaster, pauseAudio, beatmap.youtubeId, youtube]);

  const handleResume = useCallback(() => {
    setIsPaused(false);
    // Reset lastUpdateTime to prevent large dt on resume
    lastUpdateTime.current = performance.now();
    if (playbackPhaseRef.current === 'paused') {
      playbackPhaseRef.current = 'resuming';
    }
    startCountdown();
  }, [setIsPaused, startCountdown]);

  const handleRetry = useCallback(() => {
    cancelCountdown();
    setIsPaused(false);
    if (useAudioMaster) stopAudio();
    else if (beatmap.youtubeId) youtube.restartYouTube();
    // On retry, camera & audio are already ready, so start countdown immediately
    initGame(true);
  }, [cancelCountdown, setIsPaused, useAudioMaster, stopAudio, beatmap.youtubeId, youtube, initGame]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && gameStatus === 'playing') {
        if (isPaused) {
          handleResume();
        } else {
          handlePause();
        }
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gameStatus, isPaused, handlePause, handleResume]);

  // Live audio-vs-game-clock drift for the debug readout (ms).
  // The music and the game clock are both anchored to 0 at countdown end, so they
  // should track 1:1. A non-zero value is real drift. Positive = music ahead.
  // With the Web Audio master clock the game clock IS the audio clock, so this
  // reads ~0 by construction (a confirmation that timing is locked).
  // Null when no sync source is available.
  const getAudioDrift = useCallback((): number | null => {
    if (!isGameActive.current || isPaused) return null;
    const gameTimeSec = accumulatedGameTime.current / 1000;
    if (useAudioMaster) {
      if (!isAudioPlaying()) return null;
      return (getAudioTime() - gameTimeSec) * 1000;
    }
    if (!beatmap.youtubeId) return null;
    const ytTime = youtube.getEstimatedTime();
    if (ytTime === null) return null;
    return (ytTime - gameTimeSec) * 1000;
  }, [beatmap.youtubeId, isPaused, youtube, isGameActive, useAudioMaster, isAudioPlaying, getAudioTime]);

  const getSyncStatus = useCallback((): string => {
    if (useAudioMaster) {
      return isAudioPlaying() ? 'Web Audio · Locked' : 'Web Audio';
    }
    if (useYouTubeSync) {
      if (!youtube.hasTelemetry()) {
        return youtube.shouldHoldClock() ? 'YT · Waiting…' : 'YT · Free Clock';
      }
      const st = youtube.getPlayerState();
      if (st === YT_PLAYER_STATE.PLAYING) return 'YT PLL · Playing';
      if (st === YT_PLAYER_STATE.BUFFERING) return 'YT · Buffering…';
      if (st === YT_PLAYER_STATE.PAUSED) return 'YT · Paused';
      if (st === YT_PLAYER_STATE.ENDED) return 'YT · Ended';
      return 'YT · Starting…';
    }
    return 'Free Clock';
  }, [useAudioMaster, isAudioPlaying, useYouTubeSync, youtube]);

  const getHitTimingStats = useCallback(() => {
    return computeTimingStats(hitTimingErrorsRef.current);
  }, []);

  const isYouTubeBuffering = useCallback((): boolean => {
    return (
      useYouTubeSync &&
      gameStatus === 'playing' &&
      !isPaused &&
      isGameActive.current &&
      countdown === null &&
      youtube.shouldHoldClock()
    );
  }, [useYouTubeSync, gameStatus, isPaused, isGameActive, countdown, youtube]);

  const handleExit = useCallback(() => {
    // Set flag to prevent camera restart during exit
    isExiting.current = true;
    cancelCountdown();

    // Stop the music immediately so it doesn't bleed past the navigation delay.
    if (useAudioMaster) stopAudio();
    else if (beatmap.youtubeId) youtube.pauseYouTube();

    // Stop pose detection and camera before navigating away
    console.log('handleExit: stopping pose detection...');
    stopPose();
    
    // Small delay to ensure camera is fully released before navigation
    setTimeout(() => {
      console.log('handleExit: navigating after delay...');
      if (onExit) {
        onExit();
      } else {
        setGameStatus('beatmap-select');
      }
    }, 100);
  }, [cancelCountdown, useAudioMaster, stopAudio, beatmap.youtubeId, youtube, stopPose, onExit, setGameStatus]);

  const activeError = permissionError || (useAudioMaster ? audioLoadError : null);
  const isWaitingForAudio = gameStatus === 'playing' && useAudioMaster && !isAudioLoaded && !audioLoadError;
  const isWaitingForCamera = (isPoseInitializing || (isPoseActive && !isPoseReady)) && (gameStatus === 'playing' || gameStatus === 'calibration');

  return (
    <div className="relative w-full h-full bg-black overflow-hidden">
      <div ref={containerRef} className="absolute inset-0 z-10" />
      
      <div ref={flashRef} className="absolute inset-0 z-30 pointer-events-none opacity-0 transition-opacity duration-75 ease-out mix-blend-add"></div>

      <DebugMenu 
        config={debugConfig} 
        onConfigChange={setDebugConfig} 
        onRecalibrate={() => {
          setIsDebugOpen(false);
          onRecalibrateRequest();
        }}
        isOpen={isDebugOpen}
        setIsOpen={setIsDebugOpen}
        getAudioDrift={getAudioDrift}
        getSyncStatus={getSyncStatus}
        getHitTimingStats={getHitTimingStats}
      />

      {gameStatus === 'calibration' && (
        <CalibrationOverlay 
          leftProgress={calibration.calibrationLeft}
          rightProgress={calibration.calibrationRight}
          isComplete={calibration.calibrationComplete}
        />
      )}

      {countdown !== null && <CountdownOverlay countdown={countdown} />}

      {useYouTubeSync && <YouTubeBufferingBanner isBuffering={isYouTubeBuffering} />}

      {isPaused && (
        <PauseMenu 
          onResume={handleResume}
          onRetry={handleRetry}
          onExit={handleExit}
        />
      )}

      {gameStatus === 'playing' && <GameHUD statsRef={stats} cutFeedbackRef={cutFeedbackRef} />}

      <ControlButtons 
        gameStatus={gameStatus}
        isPaused={isPaused}
        isMuted={audio.isMuted}
        onPause={handlePause}
        onToggleMute={audio.toggleMute}
      />

      {debugConfig.showCameraPreview && isPoseReady && (
        <CameraPreview cameraPreviewRef={cameraPreview.cameraPreviewRef} />
      )}

      {/* Only load YouTube player after pose is ready (and when not using Web Audio master) */}
      {gameStatus === 'playing' && !useAudioMaster && beatmap.youtubeId && isPoseReady && (
        <YouTubePlayer
          beatmap={beatmap}
          youtubePlayerRef={youtube.youtubePlayerRef}
          onLoad={youtube.startListening}
        />
      )}

      {activeError && <ErrorOverlay message={activeError} />}
      
      {/* Initialization overlay - show while camera/pose or audio file is loading */}
      {(isWaitingForCamera || isWaitingForAudio) && !activeError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-[#00f3ff] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
            <p className="text-white font-mono text-lg">
              {isPoseInitializing
                ? 'Initializing Camera...'
                : !isPoseReady
                  ? 'Detecting Pose...'
                  : 'Loading Audio...'}
            </p>
            <p className="text-gray-400 font-mono text-sm mt-2">
              {isPoseInitializing
                ? 'Please allow camera access'
                : !isPoseReady
                  ? 'Please stand in view of the camera'
                  : 'Decoding beatmap audio track'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});

GameCanvas.displayName = 'GameCanvas';

export default GameCanvas;
