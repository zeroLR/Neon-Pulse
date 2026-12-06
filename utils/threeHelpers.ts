import * as THREE from 'three';
import { GAME_CONFIG, DIRECTION_ANGLES, TRACK_LAYOUT } from '../constants';
import { BlockType, SlashDirection } from '../types';

// Trail length from config
export const TRAIL_LENGTH = GAME_CONFIG.TRAIL.LENGTH;

/**
 * Recursively dispose geometries and materials on a Three.js Object3D hierarchy
 * to prevent WebGL memory leaks when blocks or effects are removed from the scene.
 */
export const disposeObject3D = (object: THREE.Object3D): void => {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
};

/**
 * Build a front-face slash direction indicator mesh:
 * - `'any'`: glowing center dot
 * - directional (`'up'`, `'down'`, etc.): crisp chevron arrow rotated to DIRECTION_ANGLES[direction]
 */
const createDirectionIndicator = (
  direction: SlashDirection,
  blockSize: number,
  blockType: BlockType
): THREE.Group => {
  const indicatorGroup = new THREE.Group();
  indicatorGroup.name = 'directionIndicator';
  // Sit slightly proud of the front face (+Z) facing the camera to prevent Z-fighting
  indicatorGroup.position.set(0, 0, blockSize / 2 + 0.04);

  const indicatorColor = blockType === 'both' ? 0x111118 : 0xffffff;
  const fgMat = new THREE.MeshBasicMaterial({
    color: indicatorColor,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
  });

  if (direction === 'any') {
    const dotGeo = new THREE.CircleGeometry(blockSize * 0.16, 20);
    const dot = new THREE.Mesh(dotGeo, fgMat);
    indicatorGroup.add(dot);
    return indicatorGroup;
  }

  // Chevron arrow pointing toward +X (right, angle = 0); rotated by DIRECTION_ANGLES[direction].
  const s = blockSize * 0.5;
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(s * 0.62, 0);              // Tip
  arrowShape.lineTo(-s * 0.18, s * 0.54);      // Top wing outer
  arrowShape.lineTo(-s * 0.44, s * 0.34);      // Top wing inner-back
  arrowShape.lineTo(s * 0.06, 0);              // Inner notch
  arrowShape.lineTo(-s * 0.44, -s * 0.34);     // Bottom wing inner-back
  arrowShape.lineTo(-s * 0.18, -s * 0.54);     // Bottom wing outer
  arrowShape.closePath();

  const arrowGeo = new THREE.ShapeGeometry(arrowShape);
  const arrowMesh = new THREE.Mesh(arrowGeo, fgMat);
  arrowMesh.rotation.z = DIRECTION_ANGLES[direction];
  indicatorGroup.add(arrowMesh);

  // For white ('both') blocks, add a crisp white rim behind the dark chevron so it pops at any distance
  if (blockType === 'both') {
    const rimMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const rimMesh = new THREE.Mesh(arrowGeo.clone(), rimMat);
    rimMesh.rotation.z = DIRECTION_ANGLES[direction];
    rimMesh.scale.setScalar(1.18);
    rimMesh.position.z = -0.015;
    indicatorGroup.add(rimMesh);
  }

  return indicatorGroup;
};

/**
 * Create a block mesh with neon wireframe style and directional indicator
 */
export const createBlockMesh = (
  type: BlockType,
  blockScale: number = 1.0,
  direction: SlashDirection = 'any'
): THREE.Group => {
  const group = new THREE.Group();
  const size = GAME_CONFIG.BLOCK_SIZE;
  
  // Geometry
  const geometry = new THREE.BoxGeometry(size, size, size);
  const edges = new THREE.EdgesGeometry(geometry);
  
  // Add lineDistance attribute for dashed material
  const lineDistances = new Float32Array(edges.attributes.position.count);
  for (let i = 0; i < lineDistances.length; i += 2) {
    lineDistances[i] = 0;
    lineDistances[i + 1] = size;
  }
  edges.setAttribute('lineDistance', new THREE.BufferAttribute(lineDistances, 1));

  // Color
  let color = GAME_CONFIG.COLORS.WHITE;
  if (type === 'left') color = GAME_CONFIG.COLORS.CYAN;
  if (type === 'right') color = GAME_CONFIG.COLORS.MAGENTA;

  // 1. Wireframe (The Neon Outline)
  const lineMaterial = new THREE.LineDashedMaterial({ 
    color: 0xffffff,
    linewidth: 3,
    transparent: true, 
    opacity: 1.0,
    dashSize: 0,
    gapSize: size,
    scale: 1.5 
  });
  const wireframe = new THREE.LineSegments(edges, lineMaterial);
  wireframe.name = 'wireframe';
  wireframe.scale.setScalar(1.01); 
  group.add(wireframe);

  // 2. Inner Glow
  const innerMaterial = new THREE.MeshBasicMaterial({ 
    color: color, 
    transparent: true, 
    opacity: 0.1,
    side: THREE.DoubleSide
  });
  const core = new THREE.Mesh(geometry, innerMaterial);
  core.name = 'core';
  group.add(core);

  // 3. Directional Indicator (arrow or center dot on front face)
  group.add(createDirectionIndicator(direction, size, type));

  // 4. Collision Hitbox
  const hbSize = size * 1.1;
  const hbGeo = new THREE.BoxGeometry(hbSize, hbSize, hbSize);
  const hbMat = new THREE.MeshBasicMaterial({ 
    color: 0x00ff00, 
    wireframe: true,
    transparent: true,
    opacity: 0.5
  });
  const hitbox = new THREE.Mesh(hbGeo, hbMat);
  hitbox.name = 'hitbox';
  hitbox.visible = false; 
  group.add(hitbox);

  group.scale.setScalar(blockScale);
  return group;
};

/**
 * Create a saber mesh with handle, blade and hitbox
 */
export const createSaberMesh = (color: number): THREE.Group => {
  const group = new THREE.Group();
  
  // Handle
  const handleGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.3, 16);
  handleGeo.rotateX(Math.PI / 2); 
  handleGeo.translate(0, 0, 0.15);
  const handleMat = new THREE.MeshStandardMaterial({ 
    color: 0x222222, 
    roughness: 0.4, 
    metalness: 0.8 
  });
  const handle = new THREE.Mesh(handleGeo, handleMat);
  group.add(handle);

  // Blade
  const bladeLength = 4.0;
  const bladeGeo = new THREE.CylinderGeometry(0.04, 0.04, bladeLength, 16);
  bladeGeo.rotateX(Math.PI / 2);
  bladeGeo.translate(0, 0, 0.3 + bladeLength / 2);
  const bladeMat = new THREE.MeshStandardMaterial({ 
    color: color, 
    emissive: color, 
    emissiveIntensity: 3.0,
    roughness: 0.0,
    transparent: true,
    opacity: 0.9
  });
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  group.add(blade);
  
  // Hitbox
  const { WIDTH, HEIGHT, LENGTH, OFFSET_Z } = GAME_CONFIG.SABER_HITBOX_CONFIG;
  const hitboxGeo = new THREE.BoxGeometry(WIDTH, HEIGHT, LENGTH);
  const hitboxMat = new THREE.MeshBasicMaterial({ 
    color: color, 
    wireframe: true,
  });
  const hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
  hitbox.name = 'hitbox';
  hitbox.position.set(0, 0, OFFSET_Z);
  hitbox.visible = false;
  hitbox.scale.setScalar(1.25);
  group.add(hitbox);

  return group;
};

/**
 * Create trail mesh for saber
 * @param color - Trail color (hex number)
 */
export const createTrailMesh = (color: number): THREE.Mesh => {
  const trailLength = GAME_CONFIG.TRAIL.LENGTH;
  const vertexCount = trailLength * 2;
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(vertexCount * 3);
  const alphas = new Float32Array(vertexCount);
  
  const indices = [];
  for (let i = 0; i < trailLength - 1; i++) {
    const v = i * 2;
    indices.push(v, v + 1, v + 2);
    indices.push(v + 2, v + 1, v + 3);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('alpha', new THREE.BufferAttribute(alphas, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      color: { value: new THREE.Color(color) }
    },
    vertexShader: `
      attribute float alpha;
      varying float vAlpha;
      void main() {
        vAlpha = alpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(color, vAlpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
};

/**
 * Update trail mesh with current positions
 */
export const updateTrail = (
  mesh: THREE.Mesh | null, 
  history: {base: THREE.Vector3, tip: THREE.Vector3}[],
  saberGroup: THREE.Group | null,
  saberScale: number
): void => {
  if (!mesh || !saberGroup) return;

  const handleLength = 0.3 * saberScale; // Handle offset
  const bladeLength = 4.0 * saberScale;
  
  // Trail starts at blade base (after handle), not at saber origin
  const bladeBaseOffset = new THREE.Vector3(0, 0, handleLength).applyQuaternion(saberGroup.quaternion);
  const base = saberGroup.position.clone().add(bladeBaseOffset);
  
  // Trail ends at blade tip
  const bladeTipOffset = new THREE.Vector3(0, 0, handleLength + bladeLength).applyQuaternion(saberGroup.quaternion);
  const tip = saberGroup.position.clone().add(bladeTipOffset);

  history.unshift({ base, tip });
  const trailLength = GAME_CONFIG.TRAIL.LENGTH;
  if (history.length > trailLength) {
    history.pop();
  }

  const positions = mesh.geometry.attributes.position.array as Float32Array;
  const alphas = mesh.geometry.attributes.alpha.array as Float32Array;
  const baseOpacity = GAME_CONFIG.TRAIL.BASE_OPACITY;
  const fadeExponent = GAME_CONFIG.TRAIL.FADE_EXPONENT;

  for (let i = 0; i < trailLength; i++) {
    const point = history[i] || history[history.length - 1];
    if (!point) continue;

    positions[i * 6 + 0] = point.base.x;
    positions[i * 6 + 1] = point.base.y;
    positions[i * 6 + 2] = point.base.z;
    positions[i * 6 + 3] = point.tip.x;
    positions[i * 6 + 4] = point.tip.y;
    positions[i * 6 + 5] = point.tip.z;

    // Apply fade with configurable exponent and base opacity
    const t = i / trailLength;
    const alpha = Math.pow(1.0 - t, fadeExponent) * baseOpacity;
    alphas[i * 2] = alpha;
    alphas[i * 2 + 1] = alpha;
  }

  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.attributes.alpha.needsUpdate = true;
};

/**
 * Create avatar mesh for pose visualization
 */
export const createAvatarMesh = (): {
  group: THREE.Group;
  parts: {
    head: THREE.Mesh;
    spine: THREE.Line;
    shoulders: THREE.Line;
    leftArm: THREE.Line;
    rightArm: THREE.Line;
    hips: THREE.Line;
  };
} => {
  const group = new THREE.Group();
  const material = new THREE.LineBasicMaterial({ 
    color: 0xffffff, 
    linewidth: 2, 
    transparent: true, 
    opacity: 0.6 
  });
  const blueMat = new THREE.LineBasicMaterial({ 
    color: GAME_CONFIG.COLORS.CYAN, 
    linewidth: 2 
  });
  const redMat = new THREE.LineBasicMaterial({ 
    color: GAME_CONFIG.COLORS.MAGENTA, 
    linewidth: 2 
  });

  // Head
  const headGeo = new THREE.IcosahedronGeometry(0.8, 1);
  const headMat = new THREE.MeshBasicMaterial({ 
    color: 0xffffff, 
    wireframe: true, 
    transparent: true, 
    opacity: 0.5 
  });
  const head = new THREE.Mesh(headGeo, headMat);
  group.add(head);

  // Helper to create line
  const createLine = (mat: THREE.Material, points = 2) => {
    const geo = new THREE.BufferGeometry().setFromPoints(
      new Array(points).fill(new THREE.Vector3(0, 0, 0))
    );
    const line = new THREE.Line(geo, mat);
    group.add(line);
    return line;
  };

  const spine = createLine(material);
  const shoulders = createLine(material);
  const hips = createLine(material);
  const leftArm = createLine(blueMat, 3);
  const rightArm = createLine(redMat, 3);

  group.visible = false;
  
  return {
    group,
    parts: { head, spine, shoulders, hips, leftArm, rightArm }
  };
};

/**
 * Convert normalized 2D coordinates to 3D world position
 */
export const mapTo3D = (
  normX: number, 
  normY: number, 
  rawZ: number, 
  camera: THREE.PerspectiveCamera | null,
  forceCompute = false
): THREE.Vector3 => {
  let cam = camera;
  if (!cam && forceCompute) {
    const width = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const height = (typeof window !== 'undefined' && window.innerHeight) || 720;
    const aspect = width / height;
    cam = new THREE.PerspectiveCamera(60, aspect, 0.1, 100);
    cam.position.set(0, 0, GAME_CONFIG.CAMERA_Z);
  }
  
  if (!cam) return new THREE.Vector3(0, 0, 0);

  const zScale = 6.0; 
  const zBias = 0; 
  const safeZ = Number.isFinite(rawZ) ? rawZ : 0;
  const z = (safeZ * zScale) + zBias;

  const distance = cam.position.z - z;
  const vFov = cam.fov * Math.PI / 180;
  const height = 2 * Math.tan(vFov / 2) * distance;
  
  const aspect = Number.isFinite(cam.aspect) ? cam.aspect : GAME_CONFIG.ASPECT_RATIO;
  const width = height * aspect;

  const safeNormX = Number.isFinite(normX) ? normX : 0.5;
  const safeNormY = Number.isFinite(normY) ? normY : 0.5;

  const x = (safeNormX - 0.5) * width;
  const y = -(safeNormY - 0.5) * height; 
  
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return new THREE.Vector3(0, 0, 0);
  }
  
  return new THREE.Vector3(x, y, z);
};

/**
 * Avatar parts type definition
 */
export interface AvatarParts {
  head: THREE.Mesh;
  spine: THREE.Line;
  shoulders: THREE.Line;
  leftArm: THREE.Line;
  rightArm: THREE.Line;
  hips: THREE.Line;
}

/**
 * Avatar position data returned from updateAvatar
 */
export interface AvatarPositionData {
  lWrist: THREE.Vector3;
  rWrist: THREE.Vector3;
  lElbow: THREE.Vector3;
  rElbow: THREE.Vector3;
  lPalm: THREE.Vector3;
  rPalm: THREE.Vector3;
}

/**
 * NormalizedLandmark type (simplified for this module)
 */
interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
}

/**
 * Update avatar mesh based on pose landmarks
 */
export const updateAvatar = (
  lm: NormalizedLandmark[],
  avatarParts: AvatarParts | null,
  camera: THREE.PerspectiveCamera | null
): AvatarPositionData | null => {
  if (!avatarParts) return null;
  
  const { head, spine, shoulders, hips, leftArm, rightArm } = avatarParts;
  
  const getPos = (idx: number) => mapTo3D(1 - lm[idx].x, lm[idx].y, lm[idx].z, camera);

  const nose = getPos(0);
  const lShoulder = getPos(11);
  const rShoulder = getPos(12);
  const lElbow = getPos(13);
  const rElbow = getPos(14);
  const lWrist = getPos(15);
  const rWrist = getPos(16);
  const lPalm = getPos(19);  // Left index finger base (palm center)
  const rPalm = getPos(20);  // Right index finger base (palm center)
  const lHip = getPos(23);
  const rHip = getPos(24);

  // Head
  head.position.copy(nose);
  
  // Update Lines
  const updateLine = (line: THREE.Line, points: THREE.Vector3[]) => {
    line.geometry.setFromPoints(points);
    line.geometry.attributes.position.needsUpdate = true;
  };

  const midShoulder = new THREE.Vector3().addVectors(lShoulder, rShoulder).multiplyScalar(0.5);
  const midHip = new THREE.Vector3().addVectors(lHip, rHip).multiplyScalar(0.5);

  updateLine(spine, [midShoulder, midHip]);
  updateLine(shoulders, [lShoulder, rShoulder]);
  updateLine(hips, [lHip, rHip]);
  updateLine(leftArm, [lShoulder, lElbow, lWrist]);
  updateLine(rightArm, [rShoulder, rElbow, rWrist]);

  return { lWrist, rWrist, lElbow, rElbow, lPalm, rPalm };
};

/**
 * Create a 3D visual hit-plane guide at `z = GAME_CONFIG.HIT_Z` (z = 0):
 * - Neon outer frame around the 12-track playfield + bright corner brackets
 * - High-contrast floor hit line across z = 0
 * - Subtle depth rails from SPAWN_Z to HIT_Z for spatial depth perception
 */
export const createHitPlaneGuide = (camera: THREE.PerspectiveCamera | null): THREE.Group => {
  const group = new THREE.Group();
  group.name = 'hitPlaneGuide';

  // Compute world-space bounds of the 12-track layout at z = HIT_Z
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const track of TRACK_LAYOUT) {
    const p = mapTo3D(track.x, track.y, 0, camera, true);
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const pad = GAME_CONFIG.BLOCK_SIZE * 0.65;
  minX -= pad;
  maxX += pad;
  minY -= pad;
  maxY += pad;
  const hitZ = GAME_CONFIG.HIT_Z;

  // 1. Main hit-plane perimeter frame at z = HIT_Z
  const framePoints = [
    new THREE.Vector3(minX, maxY, hitZ),
    new THREE.Vector3(maxX, maxY, hitZ),
    new THREE.Vector3(maxX, minY, hitZ),
    new THREE.Vector3(minX, minY, hitZ),
    new THREE.Vector3(minX, maxY, hitZ),
  ];
  const frameGeo = new THREE.BufferGeometry().setFromPoints(framePoints);
  const frameMat = new THREE.LineBasicMaterial({
    color: GAME_CONFIG.COLORS.CYAN,
    transparent: true,
    opacity: 0.38,
  });
  group.add(new THREE.Line(frameGeo, frameMat));

  // 2. Bright corner brackets at z = HIT_Z so the plane stands out cleanly
  const bLen = Math.min((maxX - minX) * 0.16, (maxY - minY) * 0.22);
  const corners: Array<[number, number, number, number]> = [
    [minX, maxY, 1, -1],
    [maxX, maxY, -1, -1],
    [maxX, minY, -1, 1],
    [minX, minY, 1, 1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    const pts = [
      new THREE.Vector3(cx + dx * bLen, cy, hitZ),
      new THREE.Vector3(cx, cy, hitZ),
      new THREE.Vector3(cx, cy + dy * bLen, hitZ),
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
    });
    group.add(new THREE.Line(geo, mat));
  }

  // 3. Floor hit line across z = HIT_Z (glowing reference bar on the grid floor)
  const floorY = GAME_CONFIG.GRID.POSITION_Y + 0.05;
  const floorHalfWidth = Math.max(maxX * 2.2, 16);
  const floorBarGeo = new THREE.PlaneGeometry(floorHalfWidth * 2, 0.22);
  floorBarGeo.rotateX(-Math.PI / 2);
  const floorBarMat = new THREE.MeshBasicMaterial({
    color: GAME_CONFIG.COLORS.CYAN,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  });
  const floorBar = new THREE.Mesh(floorBarGeo, floorBarMat);
  floorBar.position.set(0, floorY, hitZ);
  group.add(floorBar);

  // 4. Subtle perspective depth rails from SPAWN_Z -> HIT_Z at the 4 frame corners
  const spawnZ = GAME_CONFIG.SPAWN_Z;
  const spread = GAME_CONFIG.SPAWN.SPREAD_FACTOR;
  const railCorners: Array<[number, number]> = [
    [minX, maxY],
    [maxX, maxY],
    [maxX, minY],
    [minX, minY],
  ];
  for (const [cx, cy] of railCorners) {
    const pts = [
      new THREE.Vector3(cx * spread, cy * spread, spawnZ),
      new THREE.Vector3(cx, cy, hitZ),
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: GAME_CONFIG.COLORS.CYAN,
      transparent: true,
      opacity: 0.14,
    });
    group.add(new THREE.Line(geo, mat));
  }

  return group;
};
