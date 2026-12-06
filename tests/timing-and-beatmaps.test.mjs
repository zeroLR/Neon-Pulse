import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let server;
let constants;
let timing;
let storage;
let collision;
let threeHelpers;

before(async () => {
  server = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  constants = await server.ssrLoadModule('/constants.ts');
  timing = await server.ssrLoadModule('/utils/timing.ts');
  storage = await server.ssrLoadModule('/services/beatmapStorage.ts');
  collision = await server.ssrLoadModule('/utils/collision.ts');
  threeHelpers = await server.ssrLoadModule('/utils/threeHelpers.ts');
});

after(async () => {
  await server?.close();
});

describe('Geometry & HIT_Z alignment', () => {
  it('places HIT_Z at z=0 centered inside HIT_ZONE and before DESPAWN_Z/CAMERA_Z', () => {
    const { GAME_CONFIG } = constants;
    assert.equal(GAME_CONFIG.HIT_Z, 0);
    assert.ok(GAME_CONFIG.SPAWN_Z < GAME_CONFIG.HIT_ZONE.MIN_Z);
    assert.ok(GAME_CONFIG.HIT_ZONE.MIN_Z < GAME_CONFIG.HIT_Z);
    assert.ok(GAME_CONFIG.HIT_Z < GAME_CONFIG.HIT_ZONE.MAX_Z);
    assert.ok(GAME_CONFIG.HIT_ZONE.MAX_Z < GAME_CONFIG.DESPAWN_Z);
    assert.ok(GAME_CONFIG.DESPAWN_Z < GAME_CONFIG.CAMERA_Z);
  });
});

describe('Clock-locked block timing (zero drift)', () => {
  it('lands every sync-test note at z=0 on its exact beat timestamp', () => {
    const syncTest = constants.BEATMAPS.find((b) => b.id === 'sync-test');
    assert.ok(syncTest, 'sync-test beatmap should exist');
    assert.equal(syncTest.bpm, 120);
    assert.equal(syncTest.startDelay, 0);

    const notes = constants.normalizeToNotes(syncTest);
    assert.equal(notes.length, 24);

    const beatInterval = timing.getBeatIntervalMs(syncTest.bpm); // 500 ms
    const beatZDist = timing.getBeatZDistance(); // 60 units

    for (const note of notes) {
      const exactArrivalMs = syncTest.startDelay + note.beat * beatInterval;
      const currentBeatAtArrival = timing.getCurrentBeat(exactArrivalMs, syncTest.startDelay, syncTest.bpm);
      const zAtArrival = timing.getBlockZForBeat(note.beat, currentBeatAtArrival, beatZDist);
      assert.ok(Math.abs(zAtArrival - 0) < 1e-9, `beat ${note.beat} should hit z=0, got ${zAtArrival}`);

      // Approach progress t reaches 1.0 right at z=0
      assert.equal(timing.getApproachProgress(zAtArrival), 1);

      // 1 beat before arrival, block is at SPAWN_Z (-60) and t === 0
      const oneBeatEarlyMs = exactArrivalMs - beatInterval;
      const beatEarly = timing.getCurrentBeat(oneBeatEarlyMs, syncTest.startDelay, syncTest.bpm);
      const zEarly = timing.getBlockZForBeat(note.beat, beatEarly, beatZDist);
      assert.ok(Math.abs(zEarly - constants.GAME_CONFIG.SPAWN_Z) < 1e-9);
      assert.equal(timing.getApproachProgress(zEarly), 0);
    }
  });

  it('accumulates zero drift across simulated 350ms frame drops', () => {
    const bpm = 120;
    const startDelay = 0;
    const noteBeat = 16.5; // exact arrival: 8250ms
    const beatZDist = timing.getBeatZDistance();

    // Simulate irregular frame timestamps including multiple >100ms stalls
    const timestampsMs = [0, 16, 33, 383, 400, 750, 2100, 5000, 8250];
    let lastZ = -Infinity;
    for (const t of timestampsMs) {
      const currentBeat = timing.getCurrentBeat(t, startDelay, bpm);
      const z = timing.getBlockZForBeat(noteBeat, currentBeat, beatZDist);
      assert.ok(z > lastZ, 'block should advance monotonically with audio time');
      lastZ = z;
    }
    assert.ok(Math.abs(lastZ - 0) < 1e-9, `expected exact z=0 at 8250ms after stalls, got ${lastZ}`);
  });

  it('keeps pause/resume continuous with no position jump', () => {
    const bpm = 120;
    const startDelay = 0;
    const noteBeat = 10;
    const pauseTimeMs = 4250; // beat 8.5 -> 1.5 beats away -> z = -90

    const zBeforePause = timing.getBlockZForBeat(
      noteBeat,
      timing.getCurrentBeat(pauseTimeMs, startDelay, bpm)
    );
    const zAtResume = timing.getBlockZForBeat(
      noteBeat,
      timing.getCurrentBeat(pauseTimeMs, startDelay, bpm)
    );
    assert.equal(zBeforePause, -90);
    assert.equal(zAtResume, zBeforePause);
  });

  it('supports pre-startDelay lookahead spawning for beat-0 notes', () => {
    const bpm = 90;
    const startDelay = 1000;
    const currentBeatAtZero = timing.getCurrentBeat(0, startDelay, bpm);
    assert.ok(currentBeatAtZero < 0);
    // Lookahead window includes beat 0 immediately at t=0
    assert.ok(currentBeatAtZero + constants.GAME_CONFIG.SPAWN.LOOKAHEAD_BEATS > 0);
    // And beat 0 arrives at z=0 at t=1000ms
    const zAtStartDelay = timing.getBlockZForBeat(
      0,
      timing.getCurrentBeat(startDelay, startDelay, bpm)
    );
    assert.ok(Math.abs(zAtStartDelay) < 1e-9);
  });
});

describe('Beatmap normalization, round-trip, and note counting', () => {
  it('normalizes legacy faded beatmap to 126 beat-sorted notes', () => {
    const faded = constants.BEATMAPS.find((b) => b.id === 'faded');
    assert.ok(faded);
    const notes = constants.normalizeToNotes(faded);
    assert.equal(notes.length, 126);
    for (let i = 1; i < notes.length; i++) {
      assert.ok(notes[i].beat >= notes[i - 1].beat);
    }
    // beatmapStorage.processBeatmap must agree with normalizeToNotes count
    const processed = storage.processBeatmap(faded);
    assert.equal(processed.noteCount, 126);
  });

  it('counts NoteGroup simultaneous notes accurately in beatmapStorage.processBeatmap', () => {
    const raw = {
      id: 'group-test',
      title: 'Group Test',
      artist: 'Test',
      bpm: 120,
      difficulty: 'normal',
      difficultyRating: 5,
      startDelay: 0,
      data: [
        [
          'L1',
          { notes: ['L2', 'R2'] },
          ['L3', { notes: ['T1', 'T2'] }],
          null,
        ],
      ],
    };
    const processed = storage.processBeatmap(raw);
    const normalized = constants.normalizeToNotes(processed);
    assert.equal(normalized.length, 6);
    assert.equal(processed.noteCount, 6);
    assert.equal(processed.startDelay, 0);
  });

  it('round-trips sync-test notes through notesToMeasures and back identically', () => {
    const syncTest = constants.BEATMAPS.find((b) => b.id === 'sync-test');
    const original = constants.normalizeToNotes(syncTest);
    const grid = constants.notesToMeasures(syncTest.notes);
    const roundTripped = constants.normalizeToNotes({ ...syncTest, notes: undefined, data: grid });

    assert.equal(roundTripped.length, original.length);
    for (let i = 0; i < original.length; i++) {
      assert.ok(Math.abs(roundTripped[i].beat - original[i].beat) < 1e-6);
      assert.equal(roundTripped[i].track, original[i].track);
      assert.equal(roundTripped[i].direction, original[i].direction);
      assert.equal(roundTripped[i].color, original[i].color);
    }
  });
});

describe('Directional slash validation (checkSlashDirection)', () => {
  it('accepts any velocity (including zero) for dot blocks ("any")', () => {
    assert.equal(collision.checkSlashDirection('any', { x: 0, y: 0 }), true);
    assert.equal(collision.checkSlashDirection('any', { x: -10, y: 5 }), true);
  });

  it('rejects stationary or too-slow hands on directional blocks', () => {
    assert.equal(collision.checkSlashDirection('down', { x: 0, y: 0 }), false);
    assert.equal(collision.checkSlashDirection('down', { x: 0, y: -0.5 }), false);
    assert.equal(collision.checkSlashDirection('down', { x: NaN, y: -10 }), false);
  });

  it('accepts exact and within-±60° swings across all 8 directions and rejects orthogonal/opposite swings', () => {
    const cases = [
      ['right',      { x:  10, y:   0 }],
      ['up-right',   { x:  10, y:  10 }],
      ['up',         { x:   0, y:  10 }],
      ['up-left',    { x: -10, y:  10 }],
      ['left',       { x: -10, y:   0 }],
      ['down-left',  { x: -10, y: -10 }],
      ['down',       { x:   0, y: -10 }],
      ['down-right', { x:  10, y: -10 }],
    ];

    for (const [dir, vec] of cases) {
      assert.equal(collision.checkSlashDirection(dir, vec), true, `${dir} should accept exact vector`);
      // Opposite vector (180° off) must be rejected
      assert.equal(
        collision.checkSlashDirection(dir, { x: -vec.x, y: -vec.y }),
        false,
        `${dir} should reject opposite vector`
      );
      // Orthogonal vector (90° off) must be rejected
      assert.equal(
        collision.checkSlashDirection(dir, { x: -vec.y, y: vec.x }),
        false,
        `${dir} should reject orthogonal vector`
      );
    }
  });

  it('handles angle wrap-around across ±π boundary cleanly', () => {
    // 'left' target is π; +175° and -175° are both only 5° off
    const rad175 = (175 * Math.PI) / 180;
    assert.equal(collision.checkSlashDirection('left', { x: Math.cos(rad175) * 10, y: Math.sin(rad175) * 10 }), true);
    assert.equal(collision.checkSlashDirection('left', { x: Math.cos(-rad175) * 10, y: Math.sin(-rad175) * 10 }), true);

    // 55° off should pass, 65° off should fail (default tolerance ±60°)
    const rad55 = (55 * Math.PI) / 180;
    const rad65 = (65 * Math.PI) / 180;
    assert.equal(collision.checkSlashDirection('right', { x: Math.cos(rad55) * 10, y: Math.sin(rad55) * 10 }), true);
    assert.equal(collision.checkSlashDirection('right', { x: Math.cos(-rad55) * 10, y: Math.sin(-rad55) * 10 }), true);
    assert.equal(collision.checkSlashDirection('right', { x: Math.cos(rad65) * 10, y: Math.sin(rad65) * 10 }), false);
    assert.equal(collision.checkSlashDirection('right', { x: Math.cos(-rad65) * 10, y: Math.sin(-rad65) * 10 }), false);
  });

  it('attaches a directionIndicator front-face mesh with expected rotation to 3D blocks', () => {
    const downBlock = threeHelpers.createBlockMesh('left', 1.0, 'down');
    const indicator = downBlock.getObjectByName('directionIndicator');
    assert.ok(indicator, 'block should include directionIndicator group');
    assert.ok(indicator.position.z > constants.GAME_CONFIG.BLOCK_SIZE / 2);
    assert.equal(indicator.children[0].rotation.z, constants.DIRECTION_ANGLES.down);

    const anyBlock = threeHelpers.createBlockMesh('both', 1.0, 'any');
    const anyIndicator = anyBlock.getObjectByName('directionIndicator');
    assert.ok(anyIndicator, 'dot block should include directionIndicator group');

    threeHelpers.disposeObject3D(downBlock);
    threeHelpers.disposeObject3D(anyBlock);
  });
});

describe('YouTube Soft PLL clock & Global Audio Offset', () => {
  it('ignores tiny IPC jitter inside the ±15ms deadband', () => {
    const dt = 1 / 60;
    const current = 1000;
    const predicted = current + dt * 1000;
    // +10ms and -10ms jitter should leave predicted untouched
    assert.equal(timing.stepSoftPllClock(current, dt, predicted + 10), predicted);
    assert.equal(timing.stepSoftPllClock(current, dt, predicted - 10), predicted);
  });

  it('smoothly pulls moderate positive and negative drift into the deadband without moving backwards', () => {
    const dt = 1 / 60;

    // Positive drift (+120ms: YouTube ahead of game clock)
    let gameMs = 5000;
    let ytMs = 5120;
    for (let f = 0; f < 45; f++) { // 0.75s
      ytMs += dt * 1000;
      const next = timing.stepSoftPllClock(gameMs, dt, ytMs);
      assert.ok(next >= gameMs, 'clock must advance monotonically');
      gameMs = next;
    }
    assert.ok(Math.abs(ytMs - gameMs) <= 15, `expected residual drift <= 15ms, got ${ytMs - gameMs}`);

    // Negative drift (-180ms: game clock ahead of YouTube)
    gameMs = 5180;
    ytMs = 5000;
    for (let f = 0; f < 45; f++) {
      ytMs += dt * 1000;
      const next = timing.stepSoftPllClock(gameMs, dt, ytMs);
      assert.ok(next >= gameMs, 'clock must never step backwards during smooth pull-in');
      gameMs = next;
    }
    assert.ok(Math.abs(ytMs - gameMs) <= 15, `expected residual drift <= 15ms, got ${ytMs - gameMs}`);
  });

  it('hard-snaps immediately when drift >= 250ms (startup delay / buffering recovery)', () => {
    const dt = 1 / 60;
    const snapped = timing.stepSoftPllClock(0, dt, 600);
    assert.equal(snapped, 600);

    const snappedBack = timing.stepSoftPllClock(5000, dt, 4000);
    assert.equal(snappedBack, 4000);
  });

  it('free-runs by dt when external telemetry is null', () => {
    const next = timing.stepSoftPllClock(2000, 0.02, null);
    assert.equal(next, 2020);
  });

  it('shifts exact hit arrival timestamp by global audioOffsetMs', () => {
    const bpm = 120; // 500ms/beat
    const startDelay = 1000;
    const noteBeat = 8; // base arrival: 1000 + 4000 = 5000ms

    // +120ms offset (Bluetooth/YT audio latency): block hits z=0 at 5120ms
    const btOffset = 120;
    const zAt5120 = timing.getBlockZForBeat(
      noteBeat,
      timing.getCurrentBeat(5120, startDelay + btOffset, bpm)
    );
    assert.ok(Math.abs(zAt5120) < 1e-9);

    // -50ms offset: block hits z=0 at 4950ms
    const earlyOffset = -50;
    const zAt4950 = timing.getBlockZForBeat(
      noteBeat,
      timing.getCurrentBeat(4950, startDelay + earlyOffset, bpm)
    );
    assert.ok(Math.abs(zAt4950) < 1e-9);
  });
});

describe('Hit timing measurement, Hit Plane Guide, and Faded chord alignment', () => {
  it('computes signed early/late hit error, grades, and aggregate mean/SD stats', () => {
    // 120 BPM (500ms/beat), startDelay 1000ms, beat 8 -> exact target = 5000ms
    assert.equal(timing.getHitTimingErrorMs(5000, 1000, 8, 120), 0);
    assert.equal(timing.getHitTimingErrorMs(4960, 1000, 8, 120), -40);
    assert.equal(timing.getHitTimingErrorMs(5050, 1000, 8, 120), 50);

    assert.equal(timing.classifyHitTiming(0), 'PERFECT');
    assert.equal(timing.classifyHitTiming(-35), 'PERFECT');
    assert.equal(timing.classifyHitTiming(-36), 'EARLY');
    assert.equal(timing.classifyHitTiming(36), 'LATE');

    assert.equal(timing.computeTimingStats([]), null);
    const stats = timing.computeTimingStats([-20, 0, 20]);
    assert.equal(stats.count, 3);
    assert.equal(stats.meanMs, 0);
    assert.ok(Math.abs(stats.sdMs - Math.sqrt(800 / 3)) < 1e-9);
  });

  it('builds a z=0 3D hit plane guide cleanly without errors', () => {
    const guide = threeHelpers.createHitPlaneGuide(null);
    assert.equal(guide.name, 'hitPlaneGuide');
    // 1 perimeter frame + 4 corner brackets + 1 floor bar + 4 depth rails = 10 children
    assert.equal(guide.children.length, 10);
    threeHelpers.disposeObject3D(guide);
  });

  it('places all 126 notes in faded.json on exact integer beats with simultaneous chords intact', () => {
    const faded = constants.BEATMAPS.find((b) => b.id === 'faded');
    const notes = constants.normalizeToNotes(faded);
    assert.equal(notes.length, 126);
    // Every note in faded.json should now land cleanly on an integer beat (no accidental 0.5/0.25 splits)
    for (const n of notes) {
      assert.equal(n.beat, Math.round(n.beat), `expected integer beat for ${n.track}, got ${n.beat}`);
    }
    // Finale chord (last 4 notes) should share the exact same beat
    const last4 = notes.slice(-4);
    assert.ok(last4.every((n) => n.beat === last4[0].beat));
  });
});
