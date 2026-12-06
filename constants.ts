
import { BlockNote, BlockType, SlashDirection, BeatData, Beatmap, NoteGroup, SingleNote, BeatItem, Note } from './types';

export const GAME_CONFIG = {
  ASPECT_RATIO: 16 / 9,
  
  // 3D World Constants
  CAMERA_Z: 12, // Moved back for TPS
  SPAWN_Z: -60, // Much deeper spawn for more immersion
  HIT_Z: 0, // Center of HIT_ZONE ([-5, 5]) and player hand plane
  DESPAWN_Z: 10, 
  
  // Camera Settings
  CAMERA: {
    FOV: 60,
    NEAR: 0.1,
    FAR: 1000, // Extended to see lookahead blocks
    POSITION_Y: 2,
    LOOK_AT_Z: -20,
  },
  
  // Grid (Floor) Settings
  GRID: {
    SIZE: 200, // Extended for longer view
    DIVISIONS: 100,
    POSITION_Y: -6,
    POSITION_Z: -80,
    COLOR_CENTER: 0x444455, // Brighter center
    COLOR_GRID: 0x111122, // Subtle grid lines
  },
  
  // Lighting
  LIGHTS: {
    AMBIENT_INTENSITY: 0.5,
    POINT_INTENSITY: 1,
    POINT_DISTANCE: 100,
    POINT_POSITION: { x: 0, y: 10, z: 10 },
  },
  
  // Gameplay
  BLOCK_SPEED: 10, // Faster to cover the longer distance
  HIT_THRESHOLD: 2.0, // Legacy radius check
  VELOCITY_THRESHOLD: 0.1, // Reduced threshold for 3D velocity
  INITIAL_SPAWN_DELAY: 0, // ms before first block spawns
  RETRY_DELAY: 300, // ms before restarting after game over
  
  // Hit Detection Zone
  HIT_ZONE: {
    MIN_Z: -5,
    MAX_Z: 5,
    FILL_START_OFFSET: -3.5, // Relative to HIT_Z
  },

  // Directional Slash Validation
  SLASH_DIRECTION: {
    MAX_ANGLE_DEG: 60, // Allowed angular tolerance (±60°) from target arrow direction
    MIN_SPEED: 1.5,    // Minimum 2D saber velocity (world units/sec) for directional cuts
  },

  // YouTube Soft-PLL Clock Synchronization
  YOUTUBE_SYNC: {
    DEADBAND_MS: 15,         // Ignore tiny IPC jitter within ±15ms
    SNAP_THRESHOLD_MS: 250,  // Hard-snap when drift >= 250ms (startup, seek, stall)
    CORRECTION_RATE: 4.5,    // Exponential pull-in rate (1/sec); ~68% absorbed in 250ms
    START_FALLBACK_MS: 2500, // Fallback to free-running dt if iframe telemetry never arrives
  },

  // Global Audio Offset Calibration (persisted in localStorage)
  AUDIO_OFFSET: {
    MIN_MS: -250,
    MAX_MS: 250,
    STEP_MS: 5,
    STORAGE_KEY: 'neon-pulse-audio-offset-ms',
  },
  
  // Block Spawn
  SPAWN: {
    SPREAD_FACTOR: 1.3, // How much blocks spread out at spawn
    TRACK_FLASH_DURATION: 300, // ms
    LOOKAHEAD_BEATS: 8, // How many beats ahead to spawn blocks
  },
  
  // Visuals & Hitbox
  BLOCK_SIZE: 3, // Visual size (increased from 1.0)
  BLOCK_HITBOX_SIZE: 2.5, // Physical collision size (Increased from 1.6)
  
  // Physics (Debris)
  GRAVITY: 60.0,
  DEBRIS_LIFE: 0.8, // Seconds
  DEBRIS_EXPLOSION_FORCE: 5.0,

  // Visual Cues
  APPROACH_RING_START_SCALE: 2.5, // The ring starts 2.5x larger than the block
  
  // Saber Hitbox (Local Dimensions)
  SABER_HITBOX_CONFIG: {
    WIDTH: 1,  // Width of the cut zone (Increased to catch corners)
    HEIGHT: 1, // Height of the cut zone
    LENGTH: 8.0, // Length of the blade coverage (Increased)
    OFFSET_Z: 2.5 // Shift forward to center box on blade
  },
  
  // Default Saber Scale
  DEFAULT_SABER_SCALE: 3,
  
  // Trail Configuration
  TRAIL: {
    LENGTH: 3,           // Number of trail segments (higher = longer trail)
    BASE_OPACITY: 0.9,    // Maximum opacity at the newest point (0-1)
    FADE_EXPONENT: 1.0,   // Controls how quickly trail fades (higher = faster fade)
    LEFT_COLOR: 0x00f3ff, // Cyan for left saber
    RIGHT_COLOR: 0xff00ff, // Magenta for right saber
  },
  
  // Default Trail Visibility
  DEFAULT_SHOW_TRAIL: true,
  
  // Default Camera Preview
  DEFAULT_SHOW_CAMERA_PREVIEW: false,
  
  // Camera Shake
  CAMERA_SHAKE: {
    INITIAL_INTENSITY: 0.4,
    DECAY_RATE: 0.9,
    THRESHOLD: 0.01,
  },
  
  // Screen Flash
  SCREEN_FLASH: {
    OPACITY: 0.03,
    DURATION: 60, // ms
  },
  
  // Camera Preview Window
  CAMERA_PREVIEW: {
    WIDTH: 240,
    HEIGHT: 180,
  },

  COLORS: {
    CYAN: 0x00f3ff,
    MAGENTA: 0xff00ff,
    WHITE: 0xffffff,
    GRAY: 0x333333,
    TRACK_FLASH: 0x555555,
  },
  BPM: 128,
  MAX_HEALTH: 100,
  DAMAGE_PER_MISS: 10,
  HEAL_PER_HIT: 5,
};

// Calibration Settings
export const CALIBRATION_CONFIG = {
  TOLERANCE: 0.15,
  PROGRESS_RATE: 100, // Units per second when in zone
  DECAY_RATE: 200, // Units per second when out of zone
  COMPLETION_DELAY: 1500, // ms before transitioning after complete
  LEFT_ZONE: { x: 0.8, y: 0.5 },
  RIGHT_ZONE: { x: 0.2, y: 0.5 },
};

// 12-Track Rectangular Frame Layout (Centric)
// X range: 0.35 (Left) to 0.65 (Right) -> Closer to center
// Y range: 0.25 (Top) to 0.75 (Bottom)
export const TRACK_LAYOUT = [
  // Left Column
  { id: 0, label: 'L1', x: 0.35, y: 0.25 },
  { id: 1, label: 'L2', x: 0.35, y: 0.42 },
  { id: 2, label: 'L3', x: 0.35, y: 0.58 },
  { id: 3, label: 'L4', x: 0.35, y: 0.75 },
  
  // Right Column
  { id: 4, label: 'R1', x: 0.65, y: 0.25 },
  { id: 5, label: 'R2', x: 0.65, y: 0.42 },
  { id: 6, label: 'R3', x: 0.65, y: 0.58 },
  { id: 7, label: 'R4', x: 0.65, y: 0.75 },
  
  // Top Row (Middle 2)
  { id: 8, label: 'T1', x: 0.45, y: 0.25 },
  { id: 9, label: 'T2', x: 0.55, y: 0.25 },
  
  // Bottom Row (Middle 2)
  { id: 10, label: 'B1', x: 0.45, y: 0.75 },
  { id: 11, label: 'B2', x: 0.55, y: 0.75 },
];

// Beatmap Definition (Extended Format)
// Each row = one measure (4 beats at BPM)
// Each beat can be:
//   - null: no block (rest)
//   - string: simple track label (e.g., 'L1', 'R2') - direction defaults to 'any'
//   - BlockNote object: { track: 'L1', direction: 'down', color: 'left' }
//   - array: multiple blocks spawn simultaneously
//
// Track labels: L1-L4 (left column), R1-R4 (right column), T1-T2 (top), B1-B2 (bottom)
// Directions: 'up', 'down', 'left', 'right', 'up-left', 'up-right', 'down-left', 'down-right', 'any'
// Colors: 'left' (cyan), 'right' (magenta), 'both' (white)

// Helper to get track type (left/right/both) based on track label
export const getTrackType = (label: string): BlockType => {
  if (label.startsWith('L')) return 'left';
  if (label.startsWith('R')) return 'right';
  // T and B tracks can be hit by either hand
  return 'both';
};

// Helper to get track index from label
export const getTrackIndexByLabel = (label: string): number => {
  const track = TRACK_LAYOUT.find(t => t.label === label);
  return track ? track.id : 0;
};

// Helper to parse beat data into normalized BlockNote format
export const parseBeatNote = (data: string | BlockNote): BlockNote => {
  if (typeof data === 'string') {
    return {
      track: data,
      direction: 'any',
      color: getTrackType(data)
    };
  }
  return {
    track: data.track,
    direction: data.direction || 'any',
    color: data.color || getTrackType(data.track)
  };
};

// Helper to check if an item is a NoteGroup (simultaneous notes)
export const isNoteGroup = (item: BeatItem): item is NoteGroup => {
  return typeof item === 'object' && item !== null && 'notes' in item && Array.isArray((item as NoteGroup).notes);
};

// Helper to get all notes from a BeatItem (handles both single notes and groups)
export const getNotesFromBeatItem = (item: BeatItem): BlockNote[] => {
  if (isNoteGroup(item)) {
    return item.notes.map(n => parseBeatNote(n));
  }
  return [parseBeatNote(item as SingleNote)];
};

// A note resolved to an absolute beat with color/direction filled in.
// This is the single internal representation the runtime spawns from.
export interface TimedNote extends BlockNote {
  beat: number; // Absolute beat from start (float)
}

// Normalize either beatmap format into a flat, beat-sorted list of notes.
// - New float-beat format (`notes`) takes precedence.
// - Legacy measure/beat `data` is flattened: each slot is one beat, arrays are
//   spread evenly across sub-beats (1/n), and note groups land on the same beat.
// This reproduces the exact timing the legacy spawn logic produced.
export const normalizeToNotes = (beatmap: Beatmap): TimedNote[] => {
  if (beatmap.notes && beatmap.notes.length > 0) {
    return beatmap.notes
      .map((n: Note): TimedNote => ({ ...parseBeatNote(n), beat: n.beat }))
      .sort((a, b) => a.beat - b.beat);
  }

  const out: TimedNote[] = [];
  let globalBeat = 0;
  for (const measure of beatmap.data) {
    for (const beatData of measure) {
      if (beatData !== null) {
        if (Array.isArray(beatData)) {
          const subBeatOffset = 1 / beatData.length;
          beatData.forEach((item, i) => {
            for (const note of getNotesFromBeatItem(item as BeatItem)) {
              out.push({ ...note, beat: globalBeat + i * subBeatOffset });
            }
          });
        } else {
          for (const note of getNotesFromBeatItem(beatData as BeatItem)) {
            out.push({ ...note, beat: globalBeat });
          }
        }
      }
      globalBeat++;
    }
  }
  out.sort((a, b) => a.beat - b.beat);
  return out;
};

// Total number of beat slots in a beatmap (legacy measure/beat length sum).
export const getTotalBeatSlots = (beatmap: Beatmap): number =>
  beatmap.data.reduce((sum, measure) => sum + measure.length, 0);

// Convert a float-beat note list back into the legacy measure/beat grid so the
// (measure-based) editor can display/edit it. On-beat notes become a single note
// or NoteGroup; evenly-subdivided notes (1/2, 1/3, 1/4...) become an array. This
// is a pragmatic inverse of normalizeToNotes: it round-trips cleanly tiled beats;
// any beat whose offsets don't evenly tile from 0 is collapsed onto the beat
// start (lossy but safe) - the grid editor can't represent arbitrary offsets yet.
export const notesToMeasures = (notes: Note[]): BeatData[][] => {
  if (!notes || notes.length === 0) return [[null, null, null, null]];
  const maxBeat = notes.reduce((m, n) => Math.max(m, n.beat), 0);
  const totalSlots = Math.max(4, Math.ceil((Math.floor(maxBeat) + 1) / 4) * 4);

  const groups: Note[][] = Array.from({ length: totalSlots }, () => []);
  for (const n of notes) {
    const slot = Math.floor(n.beat + 1e-6);
    if (slot >= 0 && slot < totalSlots) groups[slot].push(n);
  }

  const fracOf = (n: Note) => n.beat - Math.floor(n.beat + 1e-6);

  const beats: BeatData[] = groups.map((group): BeatData => {
    if (group.length === 0) return null;
    if (group.every(n => fracOf(n) < 1e-3)) {
      const bns = group.map(n => parseBeatNote(n));
      return bns.length === 1 ? bns[0] : { notes: bns };
    }
    // Sub-beats: one array slot per distinct offset, only if they tile evenly.
    const offsets = [...new Set(group.map(n => Math.round(fracOf(n) * 12) / 12))].sort((a, b) => a - b);
    const tilesEvenly = offsets.every((off, i) => Math.abs(off - i / offsets.length) < 1 / 24);
    if (!tilesEvenly) {
      return { notes: group.map(n => parseBeatNote(n)) };
    }
    return offsets.map((off): BeatItem => {
      const here = group.filter(n => Math.abs(fracOf(n) - off) < 1 / 24).map(n => parseBeatNote(n));
      return here.length === 1 ? here[0] : { notes: here };
    });
  });

  const measures: BeatData[][] = [];
  for (let i = 0; i < beats.length; i += 4) measures.push(beats.slice(i, i + 4));
  return measures;
};

// Direction arrow mapping for UI display
export const DIRECTION_ARROWS: Record<SlashDirection, string> = {
  'up': '↑',
  'down': '↓',
  'left': '←',
  'right': '→',
  'up-left': '↖',
  'up-right': '↗',
  'down-left': '↙',
  'down-right': '↘',
  'any': '●'
};

// Direction to angle mapping (radians, 0 = right, counterclockwise)
export const DIRECTION_ANGLES: Record<SlashDirection, number> = {
  'right': 0,
  'up-right': Math.PI / 4,
  'up': Math.PI / 2,
  'up-left': (3 * Math.PI) / 4,
  'left': Math.PI,
  'down-left': (5 * Math.PI) / 4,
  'down': (3 * Math.PI) / 2,
  'down-right': (7 * Math.PI) / 4,
  'any': 0 // No specific angle for 'any'
};

// Import beatmaps from JSON files
import fadedBeatmap from './beatmaps/faded.json';

// Helper to count notes in a beatmap
export const countNotes = (data: BeatData[][]): number => {
  let count = 0;
  for (const measure of data) {
    for (const beat of measure) {
      if (beat === null) continue;
      if (Array.isArray(beat)) {
        // Array of items - count notes in each item
        for (const item of beat) {
          if (isNoteGroup(item as BeatItem)) {
            count += (item as NoteGroup).notes.length;
          } else {
            count += 1;
          }
        }
      } else if (isNoteGroup(beat)) {
        // Single NoteGroup
        count += beat.notes.length;
      } else {
        // Single note
        count += 1;
      }
    }
  }
  return count;
};

// Calculate duration based on BPM and measures
const calculateDuration = (measures: number, bpm: number): string => {
  const beatsPerMeasure = 4;
  const totalBeats = measures * beatsPerMeasure;
  return formatDuration((totalBeats / bpm) * 60);
};

// Format a number of seconds as "m:ss".
const formatDuration = (totalSeconds: number): string => {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

// Process raw beatmap JSON into full Beatmap type
const processBeatmap = (raw: any): Beatmap => {
  // Float-beat format: derive metadata from the note list.
  if (raw.notes && raw.notes.length > 0) {
    const lastBeat = raw.notes.reduce((max: number, n: Note) => Math.max(max, n.beat), 0);
    return {
      ...raw,
      data: raw.data ?? [],
      duration: formatDuration(((lastBeat + 1) / raw.bpm) * 60),
      noteCount: raw.notes.length,
    };
  }
  return {
    ...raw,
    duration: calculateDuration(raw.data.length, raw.bpm),
    noteCount: countNotes(raw.data),
  };
};

// Import beatmaps from JSON files
import syncTestBeatmap from './beatmaps/sync-test.json';

// Beatmap Collection - loaded from JSON files
export const BEATMAPS: Beatmap[] = [
  processBeatmap(fadedBeatmap),
  processBeatmap(syncTestBeatmap),
];

// Default beatmap (for backwards compatibility)
export const DEFAULT_BEATMAP = BEATMAPS.find(b => b.id === 'faded')!;

// Legacy export for compatibility
export const BEAT_MAP = DEFAULT_BEATMAP.data;
