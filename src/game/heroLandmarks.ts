import type { Map as MapLibreMap } from 'maplibre-gl';
import * as THREE from 'three';
import { LANDMARKS } from '../data/efeler/landmarks';
import { ColliderBox, LandmarkDef } from '../types/game';
import {
  latLngToWorldXZ,
  upsertCustomLandmarkExclusion,
  worldXZToLatLng,
} from './geo/aydinGeo';
import { CityMaterialLibrary } from './materials';
import type { SandboxManager } from './sandboxManager';
import { getWalkableSurfaceHeightAt } from './terrain';

export interface HeroBuiltLandmark {
  def: LandmarkDef;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  colliders: ColliderBox[];
}

export interface HeroLandmarksSystem {
  group: THREE.Group;
  landmarks: HeroBuiltLandmark[];
  /** Scans live MapLibre OSM building polygons to snap ABB onto the exact circular/oval polygon */
  syncFromMap: (map: MapLibreMap) => boolean;
  /** Animates waving flags and fountain water jets with zero per-frame allocations */
  update: (dt: number, elapsed: number) => void;
  /** Syncs backlit shop signs, ABB golden glass warmth, and fountain glow with time of day */
  updateLighting: (lampLevel: number, goldenWarmth: number, nightMix: number) => void;
  dispose: () => void;
}

const _animDummy = new THREE.Object3D();

interface FlagAnimItem {
  mesh: THREE.Mesh;
  phase: number;
  baseRotY: number;
  swayAmp: number;
}

interface FountainJetItem {
  kind: 'center' | 'row' | 'arc';
  tiltX: number;
  tiltZ: number;
  phase: number;
  baseHeight: number;
  radiusScale: number;
  baseX: number;
  baseZ: number;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, Math.max(1, anisotropy));
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Iconic Aydın Büyükşehir Belediyesi golden-amber reflective glass curtain wall texture.
 * Paired with metalness: 0.7, roughness: 0.15 for authentic sunlit champagne-bronze reflection.
 */
function createGoldenGlassTexture(
  anisotropy: number,
  repeatX = 8,
  repeatY = 4
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // Rich warm golden-amber reflective glass base
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#f0ce7a');
  grad.addColorStop(0.28, '#d9a44b');
  grad.addColorStop(0.62, '#b98230');
  grad.addColorStop(0.86, '#936222');
  grad.addColorStop(1, '#6f4818');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Diagonal architectural sunlit reflection band
  const sheen = ctx.createLinearGradient(0, 0, 256, 210);
  sheen.addColorStop(0, 'rgba(255, 248, 224, 0.34)');
  sheen.addColorStop(0.35, 'rgba(255, 232, 170, 0.14)');
  sheen.addColorStop(0.7, 'rgba(92, 54, 14, 0.16)');
  sheen.addColorStop(1, 'rgba(255, 238, 188, 0.18)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 256, 256);

  // Floor spandrel dark-bronze structural bands
  ctx.fillStyle = '#473118';
  ctx.fillRect(0, 0, 256, 28);
  ctx.fillRect(0, 226, 256, 30);

  // Vertical glass panes with subtle warm variation & bronze mullions
  const cols = 6;
  const colW = 256 / cols;
  for (let i = 0; i < cols; i++) {
    const x = i * colW + 4;
    const w = colW - 8;
    const bright = (i * 5 + 2) % 6 < 3;
    ctx.fillStyle = bright ? 'rgba(255, 240, 194, 0.24)' : 'rgba(130, 82, 26, 0.14)';
    ctx.fillRect(x, 36, w, 182);

    // Subtle interior horizontal blind & specular sky highlight
    ctx.fillStyle = 'rgba(255, 248, 226, 0.16)';
    ctx.fillRect(x, 36, w, 34);
    ctx.fillStyle = 'rgba(60, 38, 16, 0.20)';
    ctx.fillRect(x, 126, w, 18);

    // Anodized dark-bronze vertical mullion
    ctx.fillStyle = '#3c2a16';
    ctx.fillRect(i * colW, 0, 4, 256);
    ctx.fillStyle = 'rgba(245, 212, 138, 0.45)';
    ctx.fillRect(i * colW + 4, 0, 1.5, 256);
  }

  // Crisp horizontal champagne-bronze transom lines
  ctx.fillStyle = '#5a3f20';
  ctx.fillRect(0, 28, 256, 4);
  ctx.fillRect(0, 124, 256, 3);
  ctx.fillRect(0, 223, 256, 4);

  return configureTexture(c, anisotropy, repeatX, repeatY);
}

/**
 * Curved rooftop attic fascia sign for ABB:
 * 'T.C. AYDIN BÜYÜKŞEHİR BELEDİYESİ' in crisp architectural lettering.
 */
function createAbbRoofSignTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 160;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 160);
  bg.addColorStop(0, '#2a231c');
  bg.addColorStop(0.5, '#1d1813');
  bg.addColorStop(1, '#261f18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 160);

  // Subtle top & bottom warm gold fascia trims
  ctx.fillStyle = '#d9b15c';
  ctx.fillRect(0, 6, 1024, 6);
  ctx.fillRect(0, 148, 1024, 6);

  // Crisp illuminated architectural lettering
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(255, 220, 140, 0.35)';
  ctx.shadowBlur = 8;
  ctx.fillStyle = '#fff9ea';
  ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('T.C. AYDIN BÜYÜKŞEHİR BELEDİYESİ', 512, 82);
  ctx.shadowBlur = 0;

  return configureTexture(c, anisotropy);
}

function createFlagTexture(kind: 'turkey' | 'abb', anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;

  if (kind === 'turkey') {
    ctx.fillStyle = '#d81620';
    ctx.fillRect(0, 0, 256, 160);
    // Subtle cloth fold shading
    const fold = ctx.createLinearGradient(0, 0, 256, 0);
    fold.addColorStop(0, 'rgba(0,0,0,0.08)');
    fold.addColorStop(0.35, 'rgba(255,255,255,0.06)');
    fold.addColorStop(0.7, 'rgba(0,0,0,0.05)');
    fold.addColorStop(1, 'rgba(255,255,255,0.04)');
    ctx.fillStyle = fold;
    ctx.fillRect(0, 0, 256, 160);

    // Crisp crescent
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(96, 80, 39, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d81620';
    ctx.beginPath();
    ctx.arc(107, 80, 31, 0, Math.PI * 2);
    ctx.fill();

    // 5-pointed star
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    const sx = 149;
    const sy = 80;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 17 : 7;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const px = sx + Math.cos(a) * r;
      const py = sy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#f8f5ee';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#c89b3c';
    ctx.fillRect(0, 0, 256, 16);
    ctx.fillRect(0, 144, 256, 16);
    ctx.fillStyle = '#1b5892';
    ctx.beginPath();
    ctx.arc(128, 80, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#dfae46';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 26px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('ABB', 128, 76);
    ctx.fillStyle = '#f5d684';
    ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('AYDIN', 128, 102);
  }

  return configureTexture(c, anisotropy);
}

/**
 * Airy, modern light-gray & warm-beige limestone paving for Atatürk Kent Meydanı.
 */
function createModernPlazaStoneTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#e2ddd4';
  ctx.fillRect(0, 0, 256, 256);

  const palettes = ['#e6e2da', '#dcd7ce', '#eae5dc', '#d8d3c9'];
  const tileW = 64;
  const tileH = 32;
  for (let row = 0; row < 8; row++) {
    const offset = (row % 2) * 32;
    for (let col = -1; col < 5; col++) {
      const idx = Math.abs(row * 3 + col * 5) % palettes.length;
      ctx.fillStyle = palettes[idx];
      ctx.fillRect(col * tileW + offset + 1, row * tileH + 1, tileW - 2, tileH - 2);
    }
  }

  // Fine architectural stone joints
  ctx.strokeStyle = 'rgba(118, 114, 106, 0.22)';
  ctx.lineWidth = 1;
  for (let row = 0; row <= 8; row++) {
    ctx.beginPath();
    ctx.moveTo(0, row * tileH);
    ctx.lineTo(256, row * tileH);
    ctx.stroke();
  }

  return configureTexture(c, anisotropy, 11, 10);
}

/**
 * Bright reflective Mediterranean turquoise pool tile & shimmer texture.
 */
function createTurquoisePoolTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#3fd6e4');
  grad.addColorStop(0.5, '#1fbcd1');
  grad.addColorStop(1, '#1498b3');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Fine turquoise pool mosaic tiles
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 256; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }

  // Luminous sunlit caustic highlights
  ctx.fillStyle = 'rgba(235, 253, 255, 0.16)';
  for (let i = 0; i < 14; i++) {
    const cx = ((i * 53 + 29) % 220) + 18;
    const cy = ((i * 71 + 17) % 220) + 18;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 24, 10, (i % 4) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTexture(c, anisotropy, 3, 2);
}

/**
 * Natural sunlit park lawn texture for the sloped green-roof terrace arcade.
 */
function createLawnRoofTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#5c9644';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle manicured park grass bands
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(134, 192, 92, 0.22)' : 'rgba(64, 114, 48, 0.18)';
    ctx.fillRect(i * 32, 0, 32, 256);
  }

  // Organic grass grain speckles
  for (let i = 0; i < 900; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137 + ((i * 19) % 31)) % 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(170, 214, 116, 0.24)' : 'rgba(52, 96, 38, 0.22)';
    ctx.fillRect(x, y, 2, 4);
  }

  return configureTexture(c, anisotropy, 6, 3);
}

function createAtaturkPlaqueTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#141619';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#d8b35d';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 244, 116);

  ctx.fillStyle = '#f2d488';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 18px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('MUSTAFA KEMAL', 128, 42);
  ctx.font = '800 24px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('ATATÜRK', 128, 74);
  ctx.fillStyle = '#cbb992';
  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('1881 - 193∞', 128, 104);

  return configureTexture(c, anisotropy);
}

interface StorefrontBrandSpec {
  id: string;
  name: string;
  subtitle: string;
  bgHex: string;
  accentHex: string;
  textHex: string;
  frameHex: number;
  badgeStyle: 'popeyes' | 'burgerking' | 'ustadonerci' | 'cafe';
}

function createStorefrontSignTexture(
  spec: StorefrontBrandSpec,
  anisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 120;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = spec.bgHex;
  ctx.fillRect(0, 0, 512, 120);

  // Sleek top & bottom trim bars
  ctx.fillStyle = spec.accentHex;
  ctx.fillRect(0, 0, 512, 9);
  ctx.fillRect(0, 111, 512, 9);

  if (spec.badgeStyle === 'burgerking') {
    ctx.fillStyle = '#f7ecdc';
    ctx.beginPath();
    ctx.arc(60, 60, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f59f1d';
    ctx.beginPath();
    ctx.arc(60, 50, 20, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(42, 68, 36, 8);
    ctx.fillStyle = '#d62300';
    ctx.font = '900 16px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BK', 60, 60);
  } else if (spec.badgeStyle === 'popeyes') {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(24, 24, 70, 72, 12);
    ctx.fill();
    ctx.fillStyle = '#f26522';
    ctx.font = '900 34px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('P', 59, 61);
  } else if (spec.badgeStyle === 'ustadonerci') {
    ctx.fillStyle = '#f6b71a';
    ctx.beginPath();
    ctx.arc(60, 60, 31, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9e131b';
    ctx.font = '900 20px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('UD', 60, 61);
  } else {
    ctx.fillStyle = '#f4d386';
    ctx.beginPath();
    ctx.arc(60, 60, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#35241e';
    ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('☕', 60, 62);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = spec.textHex;
  ctx.font = '900 40px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(spec.name, 294, 50);

  ctx.fillStyle = spec.badgeStyle === 'burgerking' ? '#ffdf7c' : '#fff4de';
  ctx.font = '700 16px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(spec.subtitle, 294, 88);

  return configureTexture(c, anisotropy);
}

function createShopWindowTexture(accentHex: string, anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#2d2620');
  g.addColorStop(0.45, '#5f4936');
  g.addColorStop(1, '#ba9160');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  // Warm illuminated interior menu screens
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = '#fff5dd';
    ctx.fillRect(22 + i * 76, 16, 60, 30);
    ctx.fillStyle = accentHex;
    ctx.fillRect(22 + i * 76, 16, 60, 7);
  }

  // Modern interior service counter silhouette
  ctx.fillStyle = '#251e1a';
  ctx.fillRect(0, 88, 256, 40);
  ctx.fillStyle = 'rgba(255, 244, 218, 0.22)';
  ctx.fillRect(0, 85, 256, 4);

  // Sleek storefront glazing reflections & vertical mullions
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(0, 0, 4, 128);
  ctx.fillRect(85, 0, 3, 128);
  ctx.fillRect(170, 0, 3, 128);
  ctx.fillRect(252, 0, 4, 128);

  return configureTexture(c, anisotropy);
}

function createDiscoveryRing(x: number, z: number, radius = 3.2): THREE.Mesh {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.72, radius, 32),
    new THREE.MeshStandardMaterial({
      color: 0xe3a84f,
      emissive: 0xe3a84f,
      emissiveIntensity: 0.72,
      side: THREE.DoubleSide,
      roughness: 0.42,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, getWalkableSurfaceHeightAt(x, z) + 0.16, z);
  return ring;
}

/**
 * Builds a grounded multi-part standing bronze Atatürk statue on a black 3-step circular granite pedestal.
 */
function buildStandingAtaturkStatue(params: {
  blackGraniteMat: THREE.MeshStandardMaterial;
  bronzeMat: THREE.MeshStandardMaterial;
  goldTrimMat: THREE.MeshStandardMaterial;
  plaqueMat: THREE.MeshStandardMaterial;
}): THREE.Group {
  const { blackGraniteMat, bronzeMat, goldTrimMat, plaqueMat } = params;
  const g = new THREE.Group();

  // 3-step circular polished black granite base (Siyah 3 basamaklı dairesel kaide)
  const stepRadii = [4.15, 3.4, 2.65];
  const stepH = 0.28;
  for (let s = 0; s < 3; s++) {
    const step = new THREE.Mesh(
      new THREE.CylinderGeometry(stepRadii[s], stepRadii[s] + 0.08, stepH, 32),
      blackGraniteMat
    );
    step.position.y = s * stepH + stepH * 0.5;
    step.castShadow = true;
    step.receiveShadow = true;
    g.add(step);
  }

  // Sleek circular black granite pedestal shaft + top collar
  const shaftBaseY = stepH * 3; // 0.84
  const shaftH = 2.35;
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(1.16, 1.32, shaftH, 28),
    blackGraniteMat
  );
  shaft.position.y = shaftBaseY + shaftH * 0.5;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);

  const goldRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.22, 0.045, 8, 28),
    goldTrimMat
  );
  goldRing.rotation.x = Math.PI / 2;
  goldRing.position.y = shaftBaseY + shaftH - 0.12;
  g.add(goldRing);

  const plinthCap = new THREE.Mesh(
    new THREE.CylinderGeometry(1.36, 1.24, 0.22, 28),
    blackGraniteMat
  );
  plinthCap.position.y = shaftBaseY + shaftH + 0.11;
  plinthCap.castShadow = true;
  g.add(plinthCap);

  // Front engraved gold plaque facing +Z
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.72), plaqueMat);
  plaque.position.set(0, shaftBaseY + shaftH * 0.52, 1.27);
  g.add(plaque);

  // Standing Bronze Atatürk Figure grounded cleanly at top of circular cap (y = 3.41)
  const figY = shaftBaseY + shaftH + 0.22;

  const figBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.78, 0.18, 18),
    bronzeMat
  );
  figBase.position.y = figY + 0.09;
  g.add(figBase);

  // Standing boots & tailored trousers (two poised legs)
  for (const lx of [-0.19, 0.19]) {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 1.18, 10),
      bronzeMat
    );
    leg.position.set(lx, figY + 0.75, lx > 0 ? 0.06 : -0.04);
    leg.castShadow = true;
    g.add(leg);
  }

  // Long formal statesman overcoat / jacket skirt + torso
  const coatSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.48, 0.92, 14),
    bronzeMat
  );
  coatSkirt.position.set(0, figY + 1.48, -0.02);
  coatSkirt.castShadow = true;
  g.add(coatSkirt);

  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.36, 1.05, 14),
    bronzeMat
  );
  torso.position.set(0, figY + 2.28, 0);
  torso.castShadow = true;
  g.add(torso);

  // Tailored shoulders & subtle collar
  const shoulders = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.22, 0.62, 6, 12),
    bronzeMat
  );
  shoulders.rotation.z = Math.PI / 2;
  shoulders.position.set(0, figY + 2.66, 0);
  shoulders.castShadow = true;
  g.add(shoulders);

  // Sculpted head & brow
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.2, 10), bronzeMat);
  neck.position.set(0, figY + 2.9, 0);
  g.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), bronzeMat);
  head.scale.set(0.92, 1.12, 1.0);
  head.position.set(0, figY + 3.16, 0.02);
  head.castShadow = true;
  g.add(head);

  // Dignified standing statesman arms (left hand behind/by coat, right arm poised forward)
  const leftArm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.1, 0.96, 8),
    bronzeMat
  );
  leftArm.position.set(-0.46, figY + 2.16, -0.02);
  leftArm.rotation.z = 0.14;
  g.add(leftArm);

  const rightUpperArm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.1, 0.56, 8),
    bronzeMat
  );
  rightUpperArm.position.set(0.46, figY + 2.38, 0.1);
  rightUpperArm.rotation.set(0.42, 0, -0.25);
  g.add(rightUpperArm);

  const rightForearm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.08, 0.54, 8),
    bronzeMat
  );
  rightForearm.position.set(0.36, figY + 2.08, 0.34);
  rightForearm.rotation.set(1.05, 0, 0.45);
  g.add(rightForearm);

  return g;
}

/**
 * Ottoman/Aegean alternating cut-limestone ashlar & baked terracotta brick masonry
 * ("almaşık duvar") for Tarihi Soğukkuyu Çeşmesi (256x256, zero external assets).
 */
function createAshlarBrickStoneTexture(
  anisotropy: number,
  repeatX = 2,
  repeatY = 2
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // Warm lime mortar base
  ctx.fillStyle = '#c8baa0';
  ctx.fillRect(0, 0, 256, 256);

  const stoneTones = ['#dfd1b6', '#d6c5a7', '#e5d8bf', '#cebda0', '#d9cab0'];
  const brickTones = ['#a94f35', '#99442d', '#b85a3d', '#8e3d28'];

  let y = 0;
  let row = 0;
  while (y < 256) {
    const isBrickBand = row % 3 === 2;
    if (isBrickBand) {
      // Two thin courses of Ottoman flat terracotta bricks
      const bh = 11;
      for (let sub = 0; sub < 2 && y < 256; sub++) {
        const offset = sub === 1 ? 18 : 0;
        for (let x = -offset; x < 256; x += 36) {
          ctx.fillStyle = brickTones[(Math.abs(x + y * 3 + sub) >> 2) % brickTones.length];
          ctx.fillRect(x + 2, y + 1.5, 32, bh - 3);
        }
        y += bh;
      }
    } else {
      // Cut Aydın honey-limestone ashlar blocks with subtle vertical brick spacers
      const sh = 34;
      const offset = row % 2 === 1 ? 26 : 0;
      let bx = -offset;
      let col = 0;
      while (bx < 256) {
        const bw = 54 + ((col * 17 + row * 11) % 22);
        ctx.fillStyle = stoneTones[(col + row * 2) % stoneTones.length];
        ctx.fillRect(bx + 2, y + 2, bw - 4, sh - 4);
        // Subtle weathered edge shading
        ctx.fillStyle = 'rgba(255, 250, 238, 0.24)';
        ctx.fillRect(bx + 2, y + 2, bw - 4, 3);
        ctx.fillStyle = 'rgba(84, 64, 42, 0.14)';
        ctx.fillRect(bx + 2, y + sh - 5, bw - 4, 3);
        bx += bw;
        col++;
      }
      y += sh;
    }
    row++;
  }

  return configureTexture(c, anisotropy, repeatX, repeatY);
}

/**
 * Carved Ottoman marble inscription tablet ("Kitabe") for Tarihi Soğukkuyu Çeşmesi.
 */
function createSogukkuyuKitabeTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#f4efe2');
  grad.addColorStop(0.5, '#e8dfd0');
  grad.addColorStop(1, '#dcd1bd');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Subtle marble veining
  ctx.strokeStyle = 'rgba(138, 122, 102, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(12, 26);
  ctx.bezierCurveTo(84, 14, 152, 48, 242, 34);
  ctx.moveTo(24, 96);
  ctx.bezierCurveTo(108, 76, 174, 114, 238, 88);
  ctx.stroke();

  // Carved double border cartouche
  ctx.strokeStyle = '#7a5a32';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(8, 8, 240, 112);
  ctx.strokeStyle = '#b48a46';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(14, 14, 228, 100);

  // Corner rosette ornaments
  const corners = [
    [22, 22],
    [234, 22],
    [22, 106],
    [234, 106],
  ];
  ctx.fillStyle = '#9a7136';
  for (let i = 0; i < corners.length; i++) {
    ctx.beginPath();
    ctx.arc(corners[i][0], corners[i][1], 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#5c4120';
  ctx.font = '700 13px Georgia, serif';
  ctx.fillText('TARİHİ', 128, 34);

  ctx.fillStyle = '#2d1e0e';
  ctx.font = '700 19px Georgia, serif';
  ctx.fillText('SOĞUKKUYU ÇEŞMESİ', 128, 63);

  ctx.fillStyle = '#7b5526';
  ctx.font = '600 12px Georgia, serif';
  ctx.fillText('CUMA & ORTA MAHALLE · 1894', 128, 92);

  return configureTexture(c, anisotropy);
}

/**
 * Carved marble fountain mirror slab ("Ayna Taşı") with Ottoman floral rosette & arch motif.
 */
function createSogukkuyuAynaTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 192);
  grad.addColorStop(0, '#f2ece0');
  grad.addColorStop(1, '#d8cebc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 192);

  // Pointed inner relief molding
  ctx.strokeStyle = '#8b775b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(14, 178);
  ctx.lineTo(14, 62);
  ctx.quadraticCurveTo(14, 20, 64, 12);
  ctx.quadraticCurveTo(114, 20, 114, 62);
  ctx.lineTo(114, 178);
  ctx.closePath();
  ctx.stroke();

  // Carved sunburst rosette around the bronze spout
  ctx.strokeStyle = '#9a7e56';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(64, 108, 24, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 10, 108 + Math.sin(a) * 10);
    ctx.lineTo(64 + Math.cos(a) * 23, 108 + Math.sin(a) * 23);
    ctx.stroke();
  }

  // Stylized cypress motif above rosette
  ctx.fillStyle = 'rgba(122, 98, 66, 0.25)';
  ctx.beginPath();
  ctx.ellipse(64, 52, 9, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  return configureTexture(c, anisotropy);
}

/**
 * Builds Aydın's flagship bespoke 3D landmarks based on their real-world architecture:
 * 1. Aydın Büyükşehir Belediyesi (ABB) — wide 2-story cylindrical base + tall reflective
 *    golden-amber glass cylindrical main tower, 'T.C. AYDIN BÜYÜKŞEHİR BELEDİYESİ' roof fascia,
 *    and front entrance plaza with standing bronze Atatürk statue on a black 3-step circular pedestal
 *    flanked by tall Turkish flagpoles.
 * 2. Atatürk Kent Meydanı — open light-gray/beige paved pedestrian square, wide reflective turquoise
 *    fountain pool with white water jets, soaring giant Turkish flagpole in front of the pool, and
 *    a single-story green-lawn sloped-roof modern glass arcade housing Popeyes, Burger King,
 *    Usta Dönerci, and Meydan Kafe with outdoor café tables & umbrellas.
 * 3. Tarihi Soğukkuyu Çeşmesi — authentic Ottoman/Aegean stone-and-brick neighborhood fountain
 *    with pointed arch niche, carved marble kitabe & ayna taşı, flowing bronze spout into a stone
 *    yalak basin, wide terracotta-tiled timber eaves, historic stone cold-well ("Soğukkuyu"),
 *    shady plane tree, and vintage neighborhood seating.
 */
export function buildHeroLandmarks(params: {
  mats: CityMaterialLibrary;
  colliders: ColliderBox[];
  anisotropy?: number;
  sandbox?: SandboxManager;
}): HeroLandmarksSystem {
  const { colliders, anisotropy = 4, sandbox } = params;
  const rootGroup = new THREE.Group();
  const landmarks: HeroBuiltLandmark[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const animatedFlags: FlagAnimItem[] = [];
  const eveningGlowMaterials: Array<{
    mat: THREE.MeshStandardMaterial;
    dayEmissive: number;
    nightEmissive: number;
  }> = [];

  // Shared PBR architectural materials (deliberate roughness & metalness contrast)
  const lightStoneMat = new THREE.MeshStandardMaterial({
    color: 0xe6e0d4,
    roughness: 0.78,
    metalness: 0.04,
  });
  const warmGraniteMat = new THREE.MeshStandardMaterial({
    color: 0xd0cac0,
    roughness: 0.68,
    metalness: 0.06,
  });
  const blackGraniteMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d21,
    roughness: 0.26,
    metalness: 0.22,
  });
  const darkBronzeMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c1d,
    roughness: 0.34,
    metalness: 0.74,
  });
  const charcoalSteelMat = new THREE.MeshStandardMaterial({
    color: 0x2a3037,
    roughness: 0.36,
    metalness: 0.68,
  });
  const brushedSilverMat = new THREE.MeshStandardMaterial({
    color: 0xdbe1e6,
    roughness: 0.22,
    metalness: 0.88,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xdfb85f,
    roughness: 0.24,
    metalness: 0.84,
  });
  const bronzeStatueMat = new THREE.MeshStandardMaterial({
    color: 0x7a5936,
    roughness: 0.26,
    metalness: 0.82,
  });
  const teakWoodMat = new THREE.MeshStandardMaterial({
    color: 0x996940,
    roughness: 0.74,
    metalness: 0.04,
  });
  const glassRailMat = new THREE.MeshStandardMaterial({
    color: 0xc8dfe8,
    roughness: 0.12,
    metalness: 0.28,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const shrubMat = new THREE.MeshStandardMaterial({
    color: 0x4f7d3d,
    roughness: 0.9,
    metalness: 0.0,
  });

  disposables.push(
    lightStoneMat,
    warmGraniteMat,
    blackGraniteMat,
    darkBronzeMat,
    charcoalSteelMat,
    brushedSilverMat,
    goldTrimMat,
    bronzeStatueMat,
    teakWoodMat,
    glassRailMat,
    shrubMat
  );

  // Shared Turkish & ABB flag materials
  const trFlagTex = createFlagTexture('turkey', anisotropy);
  const trFlagMat = new THREE.MeshStandardMaterial({
    map: trFlagTex,
    side: THREE.DoubleSide,
    roughness: 0.62,
    metalness: 0.04,
  });
  const abbFlagTex = createFlagTexture('abb', anisotropy);
  const abbFlagMat = new THREE.MeshStandardMaterial({
    map: abbFlagTex,
    side: THREE.DoubleSide,
    roughness: 0.62,
    metalness: 0.04,
  });
  disposables.push(trFlagTex, trFlagMat, abbFlagTex, abbFlagMat);

  // =========================================================================
  // 1. AYDIN BÜYÜKŞEHİR BELEDİYESİ BİNASI (ABB — GERÇEK MİMARİ)
  // Wide 2-story cylindrical base + rising golden-amber reflective glass cylindrical tower
  // + top roof fascia 'T.C. AYDIN BÜYÜKŞEHİR BELEDİYESİ' + front Atatürk statue & flagpoles
  // =========================================================================
  const abbDef = LANDMARKS.find((l) => l.id === 'saribelediye');
  const abbGroup = new THREE.Group();
  let abbCollider: ColliderBox | null = null;
  let abbRing: THREE.Mesh | null = null;
  let abbCurrentExclR = 39;

  if (abbDef) {
    const [abbX, , abbZ] = abbDef.position;
    abbGroup.position.set(abbX, getWalkableSurfaceHeightAt(abbX, abbZ), abbZ);
    // Orient front entrance plaza & Atatürk statue toward Adnan Menderes / Egemenlik junction
    abbGroup.rotation.y = -Math.PI * 0.28;

    const towerGlassTex = createGoldenGlassTexture(anisotropy, 9, 4);
    const baseGlassTex = createGoldenGlassTexture(anisotropy, 11, 2);

    // Warm golden-amber reflective glass PBR (metalness: 0.7, roughness: 0.15)
    const goldenGlassMat = new THREE.MeshStandardMaterial({
      color: 0xf4cf78,
      map: towerGlassTex,
      metalness: 0.7,
      roughness: 0.15,
      emissive: new THREE.Color(0xc98a2e),
      emissiveMap: towerGlassTex,
      emissiveIntensity: 0.12,
    });
    const baseGoldenGlassMat = new THREE.MeshStandardMaterial({
      color: 0xe6be68,
      map: baseGlassTex,
      metalness: 0.7,
      roughness: 0.15,
      emissive: new THREE.Color(0xb87a24),
      emissiveMap: baseGlassTex,
      emissiveIntensity: 0.14,
    });
    const abbRoofSignTex = createAbbRoofSignTexture(anisotropy);
    const abbRoofSignMat = new THREE.MeshStandardMaterial({
      map: abbRoofSignTex,
      roughness: 0.28,
      metalness: 0.22,
      emissive: new THREE.Color(0xfff1cf),
      emissiveMap: abbRoofSignTex,
      emissiveIntensity: 0.42,
    });
    const plaqueTex = createAtaturkPlaqueTexture(anisotropy);
    const plaqueMat = new THREE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.3,
      metalness: 0.25,
    });
    const coveLightMat = new THREE.MeshStandardMaterial({
      color: 0xffefc6,
      emissive: 0xffd27a,
      emissiveIntensity: 0.22,
      roughness: 0.32,
    });
    disposables.push(
      towerGlassTex,
      baseGlassTex,
      goldenGlassMat,
      baseGoldenGlassMat,
      abbRoofSignTex,
      abbRoofSignMat,
      plaqueTex,
      plaqueMat,
      coveLightMat
    );
    eveningGlowMaterials.push(
      { mat: goldenGlassMat, dayEmissive: 0.1, nightEmissive: 0.5 },
      { mat: baseGoldenGlassMat, dayEmissive: 0.12, nightEmissive: 0.56 },
      { mat: abbRoofSignMat, dayEmissive: 0.35, nightEmissive: 1.05 },
      { mat: coveLightMat, dayEmissive: 0.16, nightEmissive: 0.92 }
    );

    const baseR = 16.0;
    const towerR = 11.7;

    // 1A. Clean Circular Stone Forecourt Plaza & Stepped Plinth
    const plazaApronMat = new THREE.MeshStandardMaterial({
      color: 0xe2dcd2,
      roughness: 0.82,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    disposables.push(plazaApronMat);

    const apron = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR + 5.8, baseR + 6.0, 0.14, 44),
      plazaApronMat
    );
    apron.position.y = 0.07;
    apron.receiveShadow = true;
    abbGroup.add(apron);

    // Extending rectangular entrance forecourt apron toward front Atatürk statue (+Z)
    const frontForecourt = new THREE.Mesh(
      new THREE.BoxGeometry(22, 0.14, 15),
      plazaApronMat
    );
    frontForecourt.position.set(0, 0.07, baseR + 4.5);
    frontForecourt.receiveShadow = true;
    abbGroup.add(frontForecourt);

    const podiumStep = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR + 1.0, baseR + 1.45, 0.56, 44),
      warmGraniteMat
    );
    podiumStep.position.y = 0.34;
    podiumStep.castShadow = true;
    podiumStep.receiveShadow = true;
    abbGroup.add(podiumStep);

    // 1B. Wide 2-Story Cylindrical Lower Base (Geniş 2 Katlı Silindirik Alt Baza)
    const baseStartY = 0.62;
    const floor1H = 3.85;
    const floor2H = 3.45;
    const baseTotalH = floor1H + floor2H; // 7.3m

    // Recessed ground-floor golden-amber curtain wall + 2nd floor cylindrical drum
    const baseGlassDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR - 0.65, baseR - 0.65, baseTotalH, 44),
      baseGoldenGlassMat
    );
    baseGlassDrum.position.y = baseStartY + baseTotalH * 0.5;
    baseGlassDrum.castShadow = true;
    baseGlassDrum.receiveShadow = true;
    abbGroup.add(baseGlassDrum);

    // Mid-level horizontal stone & bronze belt between 1st and 2nd floors of the cylindrical base
    const baseMidBelt = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR + 0.25, baseR + 0.25, 0.48, 44),
      lightStoneMat
    );
    baseMidBelt.position.y = baseStartY + floor1H;
    baseMidBelt.castShadow = true;
    baseMidBelt.receiveShadow = true;
    abbGroup.add(baseMidBelt);

    // 20 sleek perimeter structural columns framing the wide 2-story cylindrical base
    const baseColCount = 20;
    const baseColGeo = new THREE.CylinderGeometry(0.32, 0.36, baseTotalH, 10);
    const baseColInst = new THREE.InstancedMesh(baseColGeo, lightStoneMat, baseColCount);
    baseColInst.castShadow = true;
    baseColInst.receiveShadow = true;
    for (let i = 0; i < baseColCount; i++) {
      const a = (i / baseColCount) * Math.PI * 2;
      _animDummy.position.set(
        Math.cos(a) * (baseR + 0.02),
        baseStartY + baseTotalH * 0.5,
        Math.sin(a) * (baseR + 0.02)
      );
      _animDummy.rotation.set(0, 0, 0);
      _animDummy.scale.set(1, 1, 1);
      _animDummy.updateMatrix();
      baseColInst.setMatrixAt(i, _animDummy.matrix);
    }
    baseColInst.instanceMatrix.needsUpdate = true;
    baseColInst.computeBoundingSphere();
    abbGroup.add(baseColInst);

    // Wide 2-story base roof cornice & perimeter glass parapet terrace
    const baseTopY = baseStartY + baseTotalH; // 7.92
    const baseRoofSlab = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR + 0.72, baseR + 0.52, 0.68, 44),
      lightStoneMat
    );
    baseRoofSlab.position.y = baseTopY + 0.34;
    baseRoofSlab.castShadow = true;
    baseRoofSlab.receiveShadow = true;
    abbGroup.add(baseRoofSlab);

    const baseRoofAccent = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR + 0.78, baseR + 0.78, 0.16, 44, 1, true),
      darkBronzeMat
    );
    baseRoofAccent.position.y = baseTopY + 0.62;
    abbGroup.add(baseRoofAccent);

    const baseTerraceRail = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR + 0.45, baseR + 0.45, 0.95, 44, 1, true),
      glassRailMat
    );
    baseTerraceRail.position.y = baseTopY + 1.15;
    abbGroup.add(baseTerraceRail);

    // Sleek Entrance Portal Canopy projecting slightly from the 2-story base (+Z)
    const entryZ = baseR + 0.55;
    const entryCanopy = new THREE.Mesh(
      new THREE.BoxGeometry(11.4, 0.48, 3.8),
      darkBronzeMat
    );
    entryCanopy.position.set(0, baseStartY + floor1H + 0.2, entryZ + 0.8);
    entryCanopy.castShadow = true;
    abbGroup.add(entryCanopy);

    const entryGoldTrim = new THREE.Mesh(
      new THREE.BoxGeometry(11.55, 0.12, 3.92),
      goldTrimMat
    );
    entryGoldTrim.position.set(0, baseStartY + floor1H + 0.48, entryZ + 0.8);
    abbGroup.add(entryGoldTrim);

    for (const px of [-4.6, 4.6]) {
      const ePillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.28, floor1H + 0.2, 12),
        darkBronzeMat
      );
      ePillar.position.set(px, baseStartY + (floor1H + 0.2) * 0.5, entryZ + 2.2);
      ePillar.castShadow = true;
      abbGroup.add(ePillar);
    }

    // 1C. Rising Golden-Amber Reflective Glass Cylindrical Main Tower (Ana Kule)
    const towerStartY = baseTopY + 0.68; // 8.60
    const towerH = 16.4;

    // Recessed dark-bronze shadow reveal collar between base and main tower
    const revealCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(towerR - 0.35, towerR - 0.35, 0.65, 44),
      darkBronzeMat
    );
    revealCollar.position.y = towerStartY + 0.32;
    abbGroup.add(revealCollar);

    // Primary golden-amber reflective glass cylinder
    const mainTower = new THREE.Mesh(
      new THREE.CylinderGeometry(towerR, towerR, towerH, 48),
      goldenGlassMat
    );
    mainTower.position.y = towerStartY + 0.5 + towerH * 0.5;
    mainTower.castShadow = true;
    mainTower.receiveShadow = true;
    abbGroup.add(mainTower);

    // Subtle vertical anodized-bronze curtain-wall fins around the golden cylinder
    const finCount = 24;
    const finGeo = new THREE.BoxGeometry(0.14, towerH, 0.22);
    const finInst = new THREE.InstancedMesh(finGeo, darkBronzeMat, finCount);
    for (let i = 0; i < finCount; i++) {
      const a = (i / finCount) * Math.PI * 2;
      _animDummy.position.set(
        Math.cos(a) * (towerR + 0.04),
        towerStartY + 0.5 + towerH * 0.5,
        Math.sin(a) * (towerR + 0.04)
      );
      _animDummy.rotation.set(0, -a + Math.PI / 2, 0);
      _animDummy.scale.set(1, 1, 1);
      _animDummy.updateMatrix();
      finInst.setMatrixAt(i, _animDummy.matrix);
    }
    finInst.instanceMatrix.needsUpdate = true;
    finInst.computeBoundingSphere();
    abbGroup.add(finInst);

    // Horizontal bronze architectural floor rings articulating the 5 upper tower stories
    for (let s = 1; s <= 4; s++) {
      const ringY = towerStartY + 0.5 + (towerH / 5) * s;
      const belt = new THREE.Mesh(
        new THREE.CylinderGeometry(towerR + 0.1, towerR + 0.1, 0.22, 48, 1, true),
        darkBronzeMat
      );
      belt.position.y = ringY;
      abbGroup.add(belt);
    }

    // 1D. Top Roof Attic Fascia (En Üst Çatı Alınlığı) with 'T.C. AYDIN BÜYÜKŞEHİR BELEDİYESİ'
    const roofBaseY = towerStartY + 0.5 + towerH; // 25.5
    const fasciaH = 2.25;

    const roofFasciaDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(towerR + 0.36, towerR + 0.3, fasciaH, 48),
      darkBronzeMat
    );
    roofFasciaDrum.position.y = roofBaseY + fasciaH * 0.5;
    roofFasciaDrum.castShadow = true;
    abbGroup.add(roofFasciaDrum);

    // Subtle warm crown light strip right under the roof fascia
    const roofGlowStrip = new THREE.Mesh(
      new THREE.CylinderGeometry(towerR + 0.38, towerR + 0.38, 0.14, 48, 1, true),
      coveLightMat
    );
    roofGlowStrip.position.y = roofBaseY + 0.06;
    abbGroup.add(roofGlowStrip);

    // Curved front roof fascia sign: u=0..1 maps cleanly left-to-right across +Z front arc
    const signArcLen = 1.62;
    const roofSignArc = new THREE.Mesh(
      new THREE.CylinderGeometry(
        towerR + 0.44,
        towerR + 0.44,
        1.85,
        32,
        1,
        true,
        -signArcLen * 0.5,
        signArcLen
      ),
      abbRoofSignMat
    );
    roofSignArc.position.y = roofBaseY + fasciaH * 0.5;
    abbGroup.add(roofSignArc);

    // Top roof cornice cap & recessed rooftop mechanical penthouse
    const roofCap = new THREE.Mesh(
      new THREE.CylinderGeometry(towerR + 0.62, towerR + 0.46, 0.34, 48),
      goldTrimMat
    );
    roofCap.position.y = roofBaseY + fasciaH + 0.17;
    abbGroup.add(roofCap);

    const roofMechCore = new THREE.Mesh(
      new THREE.CylinderGeometry(towerR * 0.62, towerR * 0.65, 1.45, 32),
      charcoalSteelMat
    );
    roofMechCore.position.y = roofBaseY + fasciaH + 0.95;
    abbGroup.add(roofMechCore);

    // 1E. Front Entrance Plaza: Black 3-Step Circular Pedestal + Standing Bronze Atatürk Statue
    const statueZ = baseR + 7.2;
    const ataturkStatue = buildStandingAtaturkStatue({
      blackGraniteMat,
      bronzeMat: bronzeStatueMat,
      goldTrimMat,
      plaqueMat,
    });
    ataturkStatue.position.set(0, 0.14, statueZ);
    abbGroup.add(ataturkStatue);

    // 1F. Tall Turkish Flagpoles flanking the Atatürk Statue on the Front Entrance Plaza
    const abbFlagSpecs: Array<{
      x: number;
      z: number;
      height: number;
      kind: 'turkey' | 'abb';
    }> = [
      { x: -7.4, z: statueZ - 0.6, height: 15.6, kind: 'turkey' },
      { x: 7.4, z: statueZ - 0.6, height: 15.6, kind: 'turkey' },
      { x: 10.0, z: statueZ - 2.2, height: 13.8, kind: 'abb' },
    ];

    for (let i = 0; i < abbFlagSpecs.length; i++) {
      const fs = abbFlagSpecs[i];
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.62, 0.34, 14),
        blackGraniteMat
      );
      collar.position.set(fs.x, 0.31, fs.z);
      abbGroup.add(collar);

      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.16, fs.height, 10),
        brushedSilverMat
      );
      pole.position.set(fs.x, 0.48 + fs.height * 0.5, fs.z);
      pole.castShadow = true;
      abbGroup.add(pole);

      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), goldTrimMat);
      finial.position.set(fs.x, 0.48 + fs.height + 0.12, fs.z);
      abbGroup.add(finial);

      const flagW = fs.kind === 'turkey' ? 3.8 : 3.0;
      const flagH = fs.kind === 'turkey' ? 2.4 : 1.9;
      const flagGeo = new THREE.PlaneGeometry(flagW, flagH, 5, 2);
      flagGeo.translate(flagW * 0.5, 0, 0);
      const flagMesh = new THREE.Mesh(
        flagGeo,
        fs.kind === 'turkey' ? trFlagMat : abbFlagMat
      );
      flagMesh.position.set(fs.x, 0.48 + fs.height - flagH * 0.55, fs.z);
      abbGroup.add(flagMesh);

      animatedFlags.push({
        mesh: flagMesh,
        phase: i * 1.4,
        baseRotY: 0.24,
        swayAmp: 0.16,
      });
    }

    rootGroup.add(abbGroup);

    abbCollider = {
      minX: abbX - 17.2,
      maxX: abbX + 17.2,
      minZ: abbZ - 17.2,
      maxZ: abbZ + 17.2,
      maxY: 29,
    };
    colliders.push(abbCollider);

    const doorPos = abbDef.doorPosition ?? [abbX - 18, abbZ + 14];
    abbRing = createDiscoveryRing(doorPos[0], doorPos[1], 3.1);
    rootGroup.add(abbRing);

    sandbox?.registerBuilding({
      id: `landmark:${abbDef.id}`,
      label: abbDef.name,
      category: 'landmark',
      group: abbGroup,
      x: abbX,
      z: abbZ,
      rotY: abbGroup.rotation.y,
      colliders: [abbCollider],
      ringMesh: abbRing,
      footprintW: 36,
      footprintD: 40,
      hitProxyHeight: 26,
      onTransform: (nx, nz) => {
        const ll = worldXZToLatLng(nx, nz);
        abbDef.position = [nx, 0, nz];
        abbDef.latLng = [ll.lat, ll.lng];
        if (abbRing) {
          abbDef.doorPosition = [abbRing.position.x, abbRing.position.z];
        }
        upsertCustomLandmarkExclusion('saribelediye', nx, nz, abbCurrentExclR);
      },
    });

    landmarks.push({
      def: abbDef,
      group: abbGroup,
      ringMesh: abbRing,
      colliders: [abbCollider],
    });
  }

  // =========================================================================
  // 2. ATATÜRK KENT MEYDANI & ÇİM ÇATILI MODERN ALT ÇARŞI
  // Airy light-gray/beige open pedestrian square, central turquoise reflecting pool
  // with white water jets, towering giant Turkish flagpole in front of the pool,
  // and single-story green-lawn sloped-roof glass arcade (Popeyes, Burger King,
  // Usta Dönerci, Meydan Kafe) with outdoor café tables & umbrellas.
  // =========================================================================
  const kmDef = LANDMARKS.find((l) => l.id === 'kentmeydani');
  const kmGroup = new THREE.Group();
  let fountainJetInst: THREE.InstancedMesh | null = null;
  let fountainSplashInst: THREE.InstancedMesh | null = null;
  const fountainJets: FountainJetItem[] = [];

  if (kmDef) {
    const [kmX, , kmZ] = kmDef.position;
    kmGroup.position.set(kmX, getWalkableSurfaceHeightAt(kmX, kmZ), kmZ);

    const plazaTex = createModernPlazaStoneTexture(anisotropy);
    const plazaMat = new THREE.MeshStandardMaterial({
      map: plazaTex,
      roughness: 0.82,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const poolTex = createTurquoisePoolTexture(anisotropy);
    const waterSurfaceMat = new THREE.MeshStandardMaterial({
      color: 0x3ed7e6,
      map: poolTex,
      roughness: 0.08,
      metalness: 0.34,
      emissive: new THREE.Color(0x16a4be),
      emissiveIntensity: 0.18,
    });
    const whiteJetMat = new THREE.MeshStandardMaterial({
      color: 0xf7feff,
      emissive: 0xdff8ff,
      emissiveIntensity: 0.36,
      transparent: true,
      opacity: 0.88,
      roughness: 0.14,
      metalness: 0.05,
    });
    const lawnTex = createLawnRoofTexture(anisotropy);
    const lawnRoofMat = new THREE.MeshStandardMaterial({
      map: lawnTex,
      roughness: 0.92,
      metalness: 0.0,
    });
    const arcadeConcreteMat = new THREE.MeshStandardMaterial({
      color: 0xebe7de,
      roughness: 0.72,
      metalness: 0.04,
    });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d1,
      emissive: 0xffc86a,
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    const soffitGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff1cc,
      emissive: 0xffcf7a,
      emissiveIntensity: 0.22,
      roughness: 0.34,
    });

    disposables.push(
      plazaTex,
      plazaMat,
      poolTex,
      waterSurfaceMat,
      whiteJetMat,
      lawnTex,
      lawnRoofMat,
      arcadeConcreteMat,
      lanternMat,
      soffitGlowMat
    );
    eveningGlowMaterials.push(
      { mat: waterSurfaceMat, dayEmissive: 0.16, nightEmissive: 0.66 },
      { mat: whiteJetMat, dayEmissive: 0.28, nightEmissive: 0.9 },
      { mat: lanternMat, dayEmissive: 0.2, nightEmissive: 1.0 },
      { mat: soffitGlowMat, dayEmissive: 0.18, nightEmissive: 0.88 }
    );

    // Center inside the open Kent Meydanı block east of Adnan Menderes Blv. & north of Egemenlik Blv.
    const plazaCx = 13;
    const plazaCz = -2.5;

    // 2A. Expansive Airy Light-Gray / Warm-Beige Paved Pedestrian Square (52m x 46m)
    const plazaBase = new THREE.Mesh(new THREE.BoxGeometry(52, 0.16, 46), plazaMat);
    plazaBase.position.set(plazaCx, 0.08, plazaCz);
    plazaBase.receiveShadow = true;
    kmGroup.add(plazaBase);

    // Subtle contemporary light-granite architectural walkway accent stripes
    for (const bandZ of [-10.2, 9.2]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(48, 0.02, 0.65), warmGraniteMat);
      band.position.set(plazaCx, 0.17, bandZ);
      band.receiveShadow = true;
      kmGroup.add(band);
    }

    // Minimalist low architectural seating benches along the far eastern edge (keeps center airy!)
    for (const bz of [-3.2, 4.4]) {
      const benchBase = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.42, 5.2), warmGraniteMat);
      benchBase.position.set(plazaCx + 21.8, 0.37, bz);
      benchBase.castShadow = true;
      benchBase.receiveShadow = true;
      kmGroup.add(benchBase);

      const benchTop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 4.9), teakWoodMat);
      benchTop.position.set(plazaCx + 21.8, 0.62, bz);
      kmGroup.add(benchTop);
    }

    // 2B. Wide Reflective Turquoise Central Pool & Crisp White Water Fountains
    const fX = plazaCx;
    const fZ = 1.6;
    const poolW = 19.6;
    const poolD = 11.4;

    // Low sleek contemporary light-granite pool surround
    const poolOuter = new THREE.Mesh(
      new THREE.BoxGeometry(poolW + 1.1, 0.44, poolD + 1.1),
      warmGraniteMat
    );
    poolOuter.position.set(fX, 0.38, fZ);
    poolOuter.castShadow = true;
    poolOuter.receiveShadow = true;
    kmGroup.add(poolOuter);

    const poolInnerLip = new THREE.Mesh(
      new THREE.BoxGeometry(poolW + 0.25, 0.48, poolD + 0.25),
      charcoalSteelMat
    );
    poolInnerLip.position.set(fX, 0.39, fZ);
    kmGroup.add(poolInnerLip);

    // Luminous reflective turquoise water sheet
    const waterSheet = new THREE.Mesh(new THREE.PlaneGeometry(poolW, poolD), waterSurfaceMat);
    waterSheet.rotation.x = -Math.PI / 2;
    waterSheet.position.set(fX, 0.64, fZ);
    waterSheet.receiveShadow = true;
    kmGroup.add(waterSheet);

    // Sleek underwater nozzle manifold bar along center of pool
    const manifoldBar = new THREE.Mesh(
      new THREE.BoxGeometry(14.5, 0.14, 0.45),
      brushedSilverMat
    );
    manifoldBar.position.set(fX, 0.59, fZ);
    kmGroup.add(manifoldBar);

    // Choreography of 19 crisp white water jets:
    // - 3 tall central vertical white plumes
    // - 2 parallel lines of 4 dancing white vertical jets
    // - 8 graceful inward-arching white border jets
    for (let i = -1; i <= 1; i++) {
      fountainJets.push({
        kind: 'center',
        tiltX: 0,
        tiltZ: 0,
        phase: Math.abs(i) * 0.9,
        baseHeight: i === 0 ? 4.6 : 3.7,
        radiusScale: i === 0 ? 1.5 : 1.25,
        baseX: fX + i * 3.8,
        baseZ: fZ,
      });
    }
    for (const rowZ of [-2.4, 2.4]) {
      for (let i = 0; i < 4; i++) {
        const jx = fX - 6.0 + i * 4.0;
        fountainJets.push({
          kind: 'row',
          tiltX: 0,
          tiltZ: 0,
          phase: i * 0.75 + (rowZ > 0 ? 0.5 : 0),
          baseHeight: 2.65,
          radiusScale: 0.95,
          baseX: jx,
          baseZ: fZ + rowZ,
        });
      }
    }
    for (const sideZ of [-4.4, 4.4]) {
      for (let i = 0; i < 4; i++) {
        const jx = fX - 6.6 + i * 4.4;
        fountainJets.push({
          kind: 'arc',
          tiltX: sideZ > 0 ? -0.34 : 0.34,
          tiltZ: 0,
          phase: i * 0.65 + (sideZ > 0 ? 1.1 : 0.2),
          baseHeight: 2.35,
          radiusScale: 0.82,
          baseX: jx,
          baseZ: fZ + sideZ,
        });
      }
    }

    const jetGeo = new THREE.CylinderGeometry(0.07, 0.2, 1.0, 8);
    jetGeo.translate(0, 0.5, 0);
    fountainJetInst = new THREE.InstancedMesh(jetGeo, whiteJetMat, fountainJets.length);
    fountainJetInst.frustumCulled = false;
    kmGroup.add(fountainJetInst);

    const splashGeo = new THREE.TorusGeometry(0.52, 0.08, 6, 14);
    splashGeo.rotateX(Math.PI / 2);
    fountainSplashInst = new THREE.InstancedMesh(splashGeo, whiteJetMat, fountainJets.length);
    fountainSplashInst.frustumCulled = false;
    kmGroup.add(fountainSplashInst);

    // 2C. Towering Sky-High Giant Turkish Flagpole Directly in Front of the Pool
    const giantFlagX = plazaCx;
    const giantFlagZ = fZ + poolD * 0.5 + 4.4; // Right in front (+Z) of the reflecting pool

    const mastStep1 = new THREE.Mesh(
      new THREE.CylinderGeometry(2.35, 2.55, 0.34, 28),
      warmGraniteMat
    );
    mastStep1.position.set(giantFlagX, 0.33, giantFlagZ);
    mastStep1.receiveShadow = true;
    kmGroup.add(mastStep1);

    const mastStep2 = new THREE.Mesh(
      new THREE.CylinderGeometry(1.42, 1.65, 0.42, 24),
      blackGraniteMat
    );
    mastStep2.position.set(giantFlagX, 0.71, giantFlagZ);
    mastStep2.castShadow = true;
    kmGroup.add(mastStep2);

    // Uplight collar ring around the giant mast base
    const mastGlowRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.08, 6, 20),
      soffitGlowMat
    );
    mastGlowRing.rotation.x = Math.PI / 2;
    mastGlowRing.position.set(giantFlagX, 0.94, giantFlagZ);
    kmGroup.add(mastGlowRing);

    const giantMastH = 30.5;
    const giantMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.36, giantMastH, 14),
      brushedSilverMat
    );
    giantMast.position.set(giantFlagX, 0.92 + giantMastH * 0.5, giantFlagZ);
    giantMast.castShadow = true;
    kmGroup.add(giantMast);

    const giantFinial = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), goldTrimMat);
    giantFinial.position.set(giantFlagX, 0.92 + giantMastH + 0.22, giantFlagZ);
    kmGroup.add(giantFinial);

    // Monumental Turkish Flag billowing high above Atatürk Kent Meydanı
    const giantFlagW = 7.8;
    const giantFlagH = 4.9;
    const giantFlagGeo = new THREE.PlaneGeometry(giantFlagW, giantFlagH, 6, 3);
    giantFlagGeo.translate(giantFlagW * 0.5, 0, 0);
    const giantFlagMesh = new THREE.Mesh(giantFlagGeo, trFlagMat);
    giantFlagMesh.position.set(
      giantFlagX,
      0.92 + giantMastH - giantFlagH * 0.54,
      giantFlagZ
    );
    kmGroup.add(giantFlagMesh);
    animatedFlags.push({
      mesh: giantFlagMesh,
      phase: 0.35,
      baseRotY: 0.18,
      swayAmp: 0.19,
    });

    // 2D. Çim Çatılı Modern Alt Çarşı (Single-Story Sloped Green-Lawn Roof Glass Arcade)
    // Positioned cleanly along the rear (north) edge of the pool — low single-story silhouette!
    const storefronts: StorefrontBrandSpec[] = [
      {
        id: 'popeyes',
        name: 'POPEYES',
        subtitle: 'LOUISIANA KITCHEN',
        bgHex: '#f26522',
        accentHex: '#ffb336',
        textHex: '#ffffff',
        frameHex: 0xd95114,
        badgeStyle: 'popeyes',
      },
      {
        id: 'burgerking',
        name: 'BURGER KING',
        subtitle: 'ATEŞ SENİ ÇAĞIRIYOR',
        bgHex: '#d62300',
        accentHex: '#ffab00',
        textHex: '#ffffff',
        frameHex: 0xe6951a,
        badgeStyle: 'burgerking',
      },
      {
        id: 'ustadonerci',
        name: 'USTA DÖNERCİ',
        subtitle: 'KENT MEYDANI · LEZZET',
        bgHex: '#b81d24',
        accentHex: '#f6b71a',
        textHex: '#ffffff',
        frameHex: 0xa1171e,
        badgeStyle: 'ustadonerci',
      },
      {
        id: 'meydankafe',
        name: 'MEYDAN KAFE',
        subtitle: 'KAHVE · TATLI · MEYDAN',
        bgHex: '#35241e',
        accentHex: '#e6b85c',
        textHex: '#fbf2df',
        frameHex: 0xc29346,
        badgeStyle: 'cafe',
      },
    ];

    const arcadeW = 39.2;
    const arcadeFrontH = 4.45; // Sleek single-story height
    const arcadeDepth = 11.8;
    const arcadeCx = plazaCx;
    const arcadeFrontZ = -11.4; // Front glass line facing south (+Z) toward the turquoise pool

    // Custom architectural sloped-roof wedge via ExtrudeGeometry:
    // Profile in 2D: x2d = +Z offset (0 at front, -arcadeDepth at rear), y2d = height
    // When rotated Y = +PI/2: local +Z -> +X, local +X -> -Z, so let's define x2d = depth from front (0..arcadeDepth)
    // so after rotateY(-Math.PI/2): local x2d goes along -Z (rearward) and extrusion z goes along +X!
    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(0, 0);
    wedgeShape.lineTo(0, arcadeFrontH);
    wedgeShape.lineTo(1.5, arcadeFrontH); // Flat front terrace walkway strip
    wedgeShape.lineTo(arcadeDepth - 0.5, 0.35); // Gentle green park lawn slope descending to rear
    wedgeShape.lineTo(arcadeDepth, 0);
    wedgeShape.closePath();

    const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
      depth: arcadeW,
      bevelEnabled: false,
    });
    // Center extrusion along Z, then rotateY(-PI/2) so:
    // local X (0..arcadeDepth) -> world -Z (from frontZ rearward)
    // local Z (-arcadeW/2..+arcadeW/2) -> world +X (-arcadeW/2..+arcadeW/2)
    wedgeGeo.translate(0, 0, -arcadeW * 0.5);
    wedgeGeo.rotateY(Math.PI / 2);
    // Let's verify rotateY(+PI/2): (x, y, z) -> (z, y, -x)!
    // So z in [-arcadeW/2, +arcadeW/2] maps to X in [-arcadeW/2, +arcadeW/2],
    // and x in [0, arcadeDepth] maps to Z in [0, -arcadeDepth] (rearward!). Perfect!

    const arcadeShell = new THREE.Mesh(wedgeGeo, arcadeConcreteMat);
    arcadeShell.position.set(arcadeCx, 0.16, arcadeFrontZ);
    arcadeShell.castShadow = true;
    arcadeShell.receiveShadow = true;
    kmGroup.add(arcadeShell);

    // Lush Sloped Green Grass Lawn Surface (Eğimli Yeşil Çim Teras / Rampa Çatı)
    const slopeRun = arcadeDepth - 2.0; // from z = frontZ - 1.5 to frontZ - 11.3
    const slopeRise = arcadeFrontH - 0.35; // 4.10m rise
    const slopeLen = Math.hypot(slopeRun, slopeRise);
    const slopeAngle = Math.atan2(slopeRise, slopeRun);

    const lawnSlopeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(arcadeW - 1.4, 0.18, slopeLen),
      lawnRoofMat
    );
    lawnSlopeMesh.position.set(
      arcadeCx,
      0.16 + 0.35 + slopeRise * 0.5 + 0.08,
      arcadeFrontZ - 1.5 - slopeRun * 0.5
    );
    lawnSlopeMesh.rotation.x = -slopeAngle;
    lawnSlopeMesh.receiveShadow = true;
    kmGroup.add(lawnSlopeMesh);

    // Front flat green-bordered terrace strip right atop the glass storefronts
    const roofFrontDeck = new THREE.Mesh(
      new THREE.BoxGeometry(arcadeW - 0.8, 0.14, 1.48),
      lawnRoofMat
    );
    roofFrontDeck.position.set(arcadeCx, 0.16 + arcadeFrontH + 0.06, arcadeFrontZ - 0.78);
    roofFrontDeck.receiveShadow = true;
    kmGroup.add(roofFrontDeck);

    // Sleek overhanging white concrete front eaves slab & warm recessed soffit glow strip
    const eavesSlab = new THREE.Mesh(
      new THREE.BoxGeometry(arcadeW + 0.6, 0.28, 2.2),
      arcadeConcreteMat
    );
    eavesSlab.position.set(arcadeCx, 0.16 + arcadeFrontH - 0.02, arcadeFrontZ + 0.55);
    eavesSlab.castShadow = true;
    kmGroup.add(eavesSlab);

    const eavesLightBar = new THREE.Mesh(
      new THREE.BoxGeometry(arcadeW - 1.2, 0.06, 0.16),
      soffitGlowMat
    );
    eavesLightBar.position.set(arcadeCx, 0.16 + arcadeFrontH - 0.17, arcadeFrontZ + 1.15);
    kmGroup.add(eavesLightBar);

    // Frameless glass safety balustrade along the front lip of the green lawn roof terrace
    const roofFrontRail = new THREE.Mesh(
      new THREE.BoxGeometry(arcadeW - 0.6, 0.95, 0.08),
      glassRailMat
    );
    roofFrontRail.position.set(arcadeCx, 0.16 + arcadeFrontH + 0.58, arcadeFrontZ + 0.15);
    kmGroup.add(roofFrontRail);

    // Clean sloped white concrete wing parapets framing left & right edges of the grass ramp
    for (const side of [-1, 1]) {
      const wingParapet = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.52, slopeLen + 0.4),
        arcadeConcreteMat
      );
      wingParapet.position.set(
        arcadeCx + side * (arcadeW * 0.5 - 0.35),
        0.16 + 0.35 + slopeRise * 0.5 + 0.28,
        arcadeFrontZ - 1.5 - slopeRun * 0.5
      );
      wingParapet.rotation.x = -slopeAngle;
      wingParapet.castShadow = true;
      kmGroup.add(wingParapet);
    }

    // Stepped architectural travertine stairs climbing up the eastern edge of the green grass roof
    const stairCount = 10;
    for (let st = 0; st < stairCount; st++) {
      const t = (st + 0.5) / stairCount;
      const sy = 0.16 + 0.35 + slopeRise * (1 - t) + 0.12;
      const sz = arcadeFrontZ - 1.5 - slopeRun * t;
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.24, 1.05), warmGraniteMat);
      step.position.set(arcadeCx + arcadeW * 0.5 - 2.0, sy, sz);
      step.receiveShadow = true;
      kmGroup.add(step);
    }

    // Lush low ornamental shrub accents along the upper lawn terrace edge
    for (let i = 0; i < 6; i++) {
      const sx = arcadeCx - arcadeW * 0.38 + i * (arcadeW * 0.145);
      const bush = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.42, 0.65), shrubMat);
      bush.position.set(sx, 0.16 + arcadeFrontH + 0.32, arcadeFrontZ - 0.9);
      kmGroup.add(bush);
    }

    // 4 Side-by-Side Modern Glass Storefronts & Proportionally Scaled Lit Corporate Signs
    const bayW = arcadeW / storefronts.length;
    for (let i = 0; i < storefronts.length; i++) {
      const sp = storefronts[i];
      const bx = arcadeCx - arcadeW * 0.5 + bayW * (i + 0.5);

      const frameMat = new THREE.MeshStandardMaterial({
        color: sp.frameHex,
        roughness: 0.44,
        metalness: 0.16,
      });
      const signTex = createStorefrontSignTexture(sp, anisotropy);
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        roughness: 0.26,
        metalness: 0.12,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: signTex,
        emissiveIntensity: 0.42,
      });
      const winTex = createShopWindowTexture(sp.accentHex, anisotropy);
      const winMat = new THREE.MeshStandardMaterial({
        map: winTex,
        roughness: 0.15,
        metalness: 0.36,
        emissive: new THREE.Color(0xffe1b0),
        emissiveMap: winTex,
        emissiveIntensity: 0.22,
      });
      disposables.push(frameMat, signTex, signMat, winTex, winMat);
      eveningGlowMaterials.push(
        { mat: signMat, dayEmissive: 0.36, nightEmissive: 1.04 },
        { mat: winMat, dayEmissive: 0.18, nightEmissive: 0.78 }
      );

      // Sleek dark-aluminum bay divider pilasters
      for (const side of [-1, 1]) {
        const pilaster = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, arcadeFrontH - 0.25, 0.34),
          charcoalSteelMat
        );
        pilaster.position.set(
          bx + side * (bayW * 0.485),
          0.16 + (arcadeFrontH - 0.25) * 0.5,
          arcadeFrontZ + 0.14
        );
        kmGroup.add(pilaster);
      }

      // Subtle corporate accent transom strip
      const accentStrip = new THREE.Mesh(
        new THREE.BoxGeometry(bayW - 0.5, 0.12, 0.18),
        frameMat
      );
      accentStrip.position.set(bx, 3.02, arcadeFrontZ + 0.16);
      kmGroup.add(accentStrip);

      // Floor-to-ceiling modern glass shopfront window
      const winMesh = new THREE.Mesh(new THREE.PlaneGeometry(bayW - 0.75, 2.75), winMat);
      winMesh.position.set(bx, 1.56, arcadeFrontZ + 0.08);
      kmGroup.add(winMesh);

      // Sleek aluminum shop entrance door frame
      const doorFrame = new THREE.Mesh(
        new THREE.BoxGeometry(1.65, 2.35, 0.12),
        charcoalSteelMat
      );
      doorFrame.position.set(bx - bayW * 0.24, 1.36, arcadeFrontZ + 0.05);
      kmGroup.add(doorFrame);

      // Proportionally scaled, sleek illuminated corporate lightbox fascia sign
      const signBox = new THREE.Mesh(
        new THREE.BoxGeometry(bayW - 0.85, 1.08, 0.26),
        charcoalSteelMat
      );
      signBox.position.set(bx, 3.68, arcadeFrontZ + 0.24);
      signBox.castShadow = true;
      kmGroup.add(signBox);

      const signFace = new THREE.Mesh(new THREE.PlaneGeometry(bayW - 1.02, 0.96), signMat);
      signFace.position.set(bx, 3.68, arcadeFrontZ + 0.39);
      kmGroup.add(signFace);
    }

    // 2E. Outdoor Café Tables, Bistro Chairs & Market Umbrellas Directly in Front of the Arcade
    // Neat sunlit dining promenade between the glass storefronts (z = -11.4) and the turquoise pool (z = -4.1)
    const tableCoords: Array<[number, number, boolean]> = [
      // Front terrace row directly outside Popeyes, Burger King, Usta Dönerci & Meydan Kafe
      [arcadeCx - 16.0, -8.2, true],
      [arcadeCx - 12.2, -8.2, false],
      [arcadeCx - 6.8, -8.2, true],
      [arcadeCx - 3.0, -8.2, false],
      [arcadeCx + 2.6, -8.2, true],
      [arcadeCx + 6.4, -8.2, false],
      [arcadeCx + 12.0, -8.2, true],
      [arcadeCx + 15.8, -8.2, false],
      // Secondary café umbrella tables closer to the sunlit boulevard edge (west side of square)
      [-6.8, -5.2, true],
      [-6.8, 0.8, true],
      [-6.8, 6.8, true],
      [-2.8, -8.2, true],
    ];

    const tableTopGeo = new THREE.CylinderGeometry(0.66, 0.66, 0.08, 14);
    const tableLegGeo = new THREE.CylinderGeometry(0.07, 0.22, 0.76, 8);
    const chairSeatGeo = new THREE.BoxGeometry(0.45, 0.44, 0.45);
    const lanternGeo = new THREE.CylinderGeometry(0.07, 0.09, 0.2, 8);

    const tableTopInst = new THREE.InstancedMesh(tableTopGeo, lightStoneMat, tableCoords.length);
    const tableLegInst = new THREE.InstancedMesh(tableLegGeo, charcoalSteelMat, tableCoords.length);
    const lanternInst = new THREE.InstancedMesh(lanternGeo, lanternMat, tableCoords.length);
    const chairInst = new THREE.InstancedMesh(chairSeatGeo, teakWoodMat, tableCoords.length * 3);

    tableTopInst.castShadow = true;
    tableTopInst.receiveShadow = true;
    chairInst.castShadow = true;

    let chairIdx = 0;
    const umbrellaSpots: Array<[number, number]> = [];
    for (let i = 0; i < tableCoords.length; i++) {
      const [tx, tz, hasUmbrella] = tableCoords[i];
      const baseY = 0.16;
      if (hasUmbrella) umbrellaSpots.push([tx, tz]);

      _animDummy.position.set(tx, baseY + 0.78, tz);
      _animDummy.rotation.set(0, 0, 0);
      _animDummy.scale.set(1, 1, 1);
      _animDummy.updateMatrix();
      tableTopInst.setMatrixAt(i, _animDummy.matrix);

      _animDummy.position.set(tx, baseY + 0.38, tz);
      _animDummy.updateMatrix();
      tableLegInst.setMatrixAt(i, _animDummy.matrix);

      _animDummy.position.set(tx, baseY + 0.92, tz);
      _animDummy.updateMatrix();
      lanternInst.setMatrixAt(i, _animDummy.matrix);

      for (let c = 0; c < 3; c++) {
        const ang = (c / 3) * Math.PI * 2 + i * 0.45;
        _animDummy.position.set(
          tx + Math.cos(ang) * 0.95,
          baseY + 0.24,
          tz + Math.sin(ang) * 0.95
        );
        _animDummy.rotation.set(0, -ang, 0);
        _animDummy.scale.set(1, 1, 1);
        _animDummy.updateMatrix();
        chairInst.setMatrixAt(chairIdx++, _animDummy.matrix);
      }
    }
    tableTopInst.instanceMatrix.needsUpdate = true;
    tableLegInst.instanceMatrix.needsUpdate = true;
    lanternInst.instanceMatrix.needsUpdate = true;
    chairInst.instanceMatrix.needsUpdate = true;
    tableTopInst.computeBoundingSphere();
    tableLegInst.computeBoundingSphere();
    lanternInst.computeBoundingSphere();
    chairInst.computeBoundingSphere();
    kmGroup.add(tableTopInst, tableLegInst, lanternInst, chairInst);

    // Modern Square Café Umbrellas (Açık Hava Kafe Şemsiyeleri)
    const umbPoleGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.75, 8);
    const umbTopGeo = new THREE.ConeGeometry(2.05, 0.52, 4);
    umbTopGeo.rotateY(Math.PI / 4);
    const umbMat = new THREE.MeshStandardMaterial({ color: 0xf7f1e6, roughness: 0.8 });
    disposables.push(umbMat);

    const umbPoleInst = new THREE.InstancedMesh(umbPoleGeo, charcoalSteelMat, umbrellaSpots.length);
    const umbTopInst = new THREE.InstancedMesh(umbTopGeo, umbMat, umbrellaSpots.length);
    umbTopInst.castShadow = true;
    const umbColors = [
      new THREE.Color(0xf7f2e8),
      new THREE.Color(0xefe3ce),
      new THREE.Color(0xf5ece0),
      new THREE.Color(0xe38b54),
    ];
    for (let i = 0; i < umbrellaSpots.length; i++) {
      const [ux, uz] = umbrellaSpots[i];
      _animDummy.position.set(ux, 1.54, uz);
      _animDummy.rotation.set(0, 0, 0);
      _animDummy.scale.set(1, 1, 1);
      _animDummy.updateMatrix();
      umbPoleInst.setMatrixAt(i, _animDummy.matrix);

      _animDummy.position.set(ux, 2.86, uz);
      _animDummy.updateMatrix();
      umbTopInst.setMatrixAt(i, _animDummy.matrix);
      umbTopInst.setColorAt(i, umbColors[i % umbColors.length]);
    }
    umbPoleInst.instanceMatrix.needsUpdate = true;
    umbTopInst.instanceMatrix.needsUpdate = true;
    if (umbTopInst.instanceColor) umbTopInst.instanceColor.needsUpdate = true;
    umbPoleInst.computeBoundingSphere();
    umbTopInst.computeBoundingSphere();
    kmGroup.add(umbPoleInst, umbTopInst);

    // Re-center kmGroup pivot onto the geometric center of the plaza (plazaCx, plazaCz)
    // so Sandbox dragging and rotation pivot cleanly around the center of Atatürk Kent Meydanı
    const kmInner = new THREE.Group();
    kmInner.position.set(-plazaCx, 0, -plazaCz);
    while (kmGroup.children.length > 0) {
      kmInner.add(kmGroup.children[0]);
    }
    kmGroup.add(kmInner);
    const kmCenterX = kmX + plazaCx;
    const kmCenterZ = kmZ + plazaCz;
    kmGroup.position.set(kmCenterX, getWalkableSurfaceHeightAt(kmCenterX, kmCenterZ), kmCenterZ);

    rootGroup.add(kmGroup);

    // Clean physical colliders for the low green-roof arcade, turquoise pool, and giant flagpole plinth
    const kmColliders: ColliderBox[] = [
      {
        minX: kmX + arcadeCx - arcadeW * 0.5 - 0.5,
        maxX: kmX + arcadeCx + arcadeW * 0.5 + 0.5,
        minZ: kmZ + arcadeFrontZ - arcadeDepth - 0.4,
        maxZ: kmZ + arcadeFrontZ + 0.5,
        maxY: 5.2,
      },
      {
        minX: kmX + fX - poolW * 0.5 - 0.6,
        maxX: kmX + fX + poolW * 0.5 + 0.6,
        minZ: kmZ + fZ - poolD * 0.5 - 0.6,
        maxZ: kmZ + fZ + poolD * 0.5 + 0.6,
        maxY: 1.2,
      },
      {
        minX: kmX + giantFlagX - 2.3,
        maxX: kmX + giantFlagX + 2.3,
        minZ: kmZ + giantFlagZ - 2.3,
        maxZ: kmZ + giantFlagZ + 2.3,
        maxY: 3.5,
      },
    ];
    colliders.push(...kmColliders);

    const doorPos = kmDef.doorPosition ?? [kmX - 9, kmZ + 6];
    const kmRing = createDiscoveryRing(doorPos[0], doorPos[1], 3.3);
    rootGroup.add(kmRing);

    sandbox?.registerBuilding({
      id: `landmark:${kmDef.id}`,
      label: kmDef.name,
      category: 'landmark',
      group: kmGroup,
      x: kmCenterX,
      z: kmCenterZ,
      rotY: 0,
      colliders: kmColliders,
      ringMesh: kmRing,
      footprintW: 54,
      footprintD: 48,
      hitProxyHeight: 9.5,
      onTransform: (nx, nz, nRotY) => {
        const ll = worldXZToLatLng(nx, nz);
        kmDef.position = [nx, 0, nz];
        kmDef.latLng = [ll.lat, ll.lng];
        kmDef.doorPosition = [kmRing.position.x, kmRing.position.z];
        // Compute rotated bounding box for Kent Meydanı's 52m x 46m plaza + clearance
        const cosR = Math.abs(Math.cos(nRotY));
        const sinR = Math.abs(Math.sin(nRotY));
        const halfW = 33.5 * cosR + 30.5 * sinR;
        const halfD = 33.5 * sinR + 30.5 * cosR;
        upsertCustomLandmarkExclusion('kentmeydani', nx, nz, 43, {
          minX: nx - halfW,
          maxX: nx + halfW,
          minZ: nz - halfD,
          maxZ: nz + halfD,
        });
      },
    });

    landmarks.push({
      def: kmDef,
      group: kmGroup,
      ringMesh: kmRing,
      colliders: kmColliders,
    });
  }

  // =========================================================================
  // 3. TARİHİ SOĞUKKUYU ÇEŞMESİ & TAŞ KUYU MEYDANI (CUMA MAH. – ORTA MAHALLE)
  // Authentic Ottoman/Aegean almaşık stone-and-brick neighborhood fountain +
  // carved stone cold-well ("Soğukkuyu"), flowing spring spout, terracotta hipped
  // roof with timber eaves, shady plane tree, benches & warm evening lantern.
  // Designed for near-zero GPU cost (~0.02ms, zero extra dynamic PointLights).
  // =========================================================================
  const skDef = LANDMARKS.find((l) => l.id === 'sogukkuyucesmesi');
  let skWaterStreamMesh: THREE.Mesh | null = null;
  let skWaterRippleMesh: THREE.Mesh | null = null;
  let skWaterSurfaceMesh: THREE.Mesh | null = null;

  if (skDef) {
    const [skX, , skZ] = skDef.position;
    const skGroup = new THREE.Group();
    skGroup.position.set(skX, getWalkableSurfaceHeightAt(skX, skZ), skZ);
    // Orient the fountain front gently toward Orta Mahalle Caddesi / Cuma corner
    skGroup.rotation.y = 0.18;

    const ashlarTex = createAshlarBrickStoneTexture(anisotropy, 2, 2);
    const kitabeTex = createSogukkuyuKitabeTexture(anisotropy);
    const aynaTex = createSogukkuyuAynaTexture(anisotropy);

    const ashlarStoneMat = new THREE.MeshStandardMaterial({
      map: ashlarTex,
      roughness: 0.88,
      metalness: 0.03,
    });
    const carvedStoneMat = new THREE.MeshStandardMaterial({
      color: 0xd9cbb2,
      roughness: 0.82,
      metalness: 0.04,
    });
    const cobblestoneMat = new THREE.MeshStandardMaterial({
      color: 0xc2b6a3,
      roughness: 0.9,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const darkWalnutMat = new THREE.MeshStandardMaterial({
      color: 0x4b311e,
      roughness: 0.78,
      metalness: 0.04,
    });
    const terracottaTileMat = new THREE.MeshStandardMaterial({
      color: 0xb85235,
      roughness: 0.82,
      metalness: 0.04,
    });
    const kitabeMat = new THREE.MeshStandardMaterial({
      map: kitabeTex,
      roughness: 0.42,
      metalness: 0.08,
    });
    const aynaMat = new THREE.MeshStandardMaterial({
      map: aynaTex,
      roughness: 0.38,
      metalness: 0.08,
    });
    const nicheBackMat = new THREE.MeshStandardMaterial({
      color: 0x5c4f41,
      roughness: 0.92,
      metalness: 0.02,
    });
    const springWaterMat = new THREE.MeshStandardMaterial({
      color: 0x4ba8b8,
      roughness: 0.1,
      metalness: 0.25,
      transparent: true,
      opacity: 0.88,
    });
    const flowingStreamMat = new THREE.MeshStandardMaterial({
      color: 0xdff7fc,
      emissive: 0x7fd2e2,
      emissiveIntensity: 0.18,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
    const copperMat = new THREE.MeshStandardMaterial({
      color: 0xb5693c,
      roughness: 0.28,
      metalness: 0.84,
    });
    const lanternGlassMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d0,
      emissive: new THREE.Color(0xffb854),
      emissiveIntensity: 0.25,
      roughness: 0.2,
    });
    const barkMat = new THREE.MeshStandardMaterial({
      color: 0x5f4b3a,
      roughness: 0.94,
      metalness: 0.0,
    });
    const planeCanopyMat = new THREE.MeshStandardMaterial({
      color: 0x4f783d,
      roughness: 0.88,
      metalness: 0.0,
    });
    const planeCanopyLightMat = new THREE.MeshStandardMaterial({
      color: 0x678f4a,
      roughness: 0.86,
      metalness: 0.0,
    });

    disposables.push(
      ashlarTex,
      kitabeTex,
      aynaTex,
      ashlarStoneMat,
      carvedStoneMat,
      cobblestoneMat,
      darkWalnutMat,
      terracottaTileMat,
      kitabeMat,
      aynaMat,
      nicheBackMat,
      springWaterMat,
      flowingStreamMat,
      copperMat,
      lanternGlassMat,
      barkMat,
      planeCanopyMat,
      planeCanopyLightMat
    );
    eveningGlowMaterials.push({ mat: lanternGlassMat, dayEmissive: 0.18, nightEmissive: 1.45 });

    // 3A. Stepped Cobblestone Pocket Square & Perimeter Stone Curb
    const pocketSquare = new THREE.Mesh(
      new THREE.BoxGeometry(13.2, 0.14, 11.2),
      cobblestoneMat
    );
    pocketSquare.position.set(0, 0.07, 0);
    pocketSquare.receiveShadow = true;
    skGroup.add(pocketSquare);

    // Subtle stone perimeter border frame
    const curbLongGeo = new THREE.BoxGeometry(13.4, 0.18, 0.24);
    const curbShortGeo = new THREE.BoxGeometry(0.24, 0.18, 11.4);
    for (const cz of [-5.52, 5.52]) {
      const curb = new THREE.Mesh(curbLongGeo, carvedStoneMat);
      curb.position.set(0, 0.1, cz);
      curb.receiveShadow = true;
      skGroup.add(curb);
    }
    for (const cx of [-6.52, 6.52]) {
      const curb = new THREE.Mesh(curbShortGeo, carvedStoneMat);
      curb.position.set(cx, 0.1, 0);
      curb.receiveShadow = true;
      skGroup.add(curb);
    }

    // Raised stone platform beneath the fountain monument
    const fountainStep = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 0.24, 4.7),
      carvedStoneMat
    );
    fountainStep.position.set(-0.7, 0.24, -0.55);
    fountainStep.receiveShadow = true;
    skGroup.add(fountainStep);

    // 3B. Main Historic Ottoman Fountain Monolith (Centered at x = -0.7, z = -1.1)
    const fBaseX = -0.7;
    const fBaseZ = -1.1;

    // Grounded stone plinth base
    const bodyPlinth = new THREE.Mesh(
      new THREE.BoxGeometry(4.9, 0.42, 2.55),
      carvedStoneMat
    );
    bodyPlinth.position.set(fBaseX, 0.57, fBaseZ);
    bodyPlinth.receiveShadow = true;
    skGroup.add(bodyPlinth);

    // Primary almaşık stone-and-brick fountain monolith
    const fountainBody = new THREE.Mesh(
      new THREE.BoxGeometry(4.55, 3.35, 2.25),
      ashlarStoneMat
    );
    fountainBody.position.set(fBaseX, 2.44, fBaseZ);
    fountainBody.castShadow = true;
    fountainBody.receiveShadow = true;
    skGroup.add(fountainBody);

    // Side corner stone pilasters framing the front facade
    for (const side of [-1, 1]) {
      const pilaster = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 3.38, 0.32),
        carvedStoneMat
      );
      pilaster.position.set(fBaseX + side * 2.12, 2.44, fBaseZ + 1.12);
      pilaster.receiveShadow = true;
      skGroup.add(pilaster);
    }

    // Upper carved stone cornice molding ("silme")
    const upperCornice = new THREE.Mesh(
      new THREE.BoxGeometry(4.92, 0.26, 2.58),
      carvedStoneMat
    );
    upperCornice.position.set(fBaseX, 4.18, fBaseZ);
    upperCornice.receiveShadow = true;
    skGroup.add(upperCornice);

    // Recessed Ottoman Pointed Arch Niche ("Sivri Kemer Nişi") on Front (+Z)
    const archOuter = new THREE.Shape();
    archOuter.moveTo(-1.32, 0);
    archOuter.lineTo(1.32, 0);
    archOuter.lineTo(1.32, 2.38);
    archOuter.lineTo(-1.32, 2.38);
    archOuter.closePath();

    const archHole = new THREE.Path();
    archHole.moveTo(-0.96, 0);
    archHole.lineTo(-0.96, 1.38);
    archHole.quadraticCurveTo(-0.96, 1.98, 0, 2.22);
    archHole.quadraticCurveTo(0.96, 1.98, 0.96, 1.38);
    archHole.lineTo(0.96, 0);
    archHole.closePath();
    archOuter.holes.push(archHole);

    const archFrameGeo = new THREE.ExtrudeGeometry(archOuter, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    const archFrame = new THREE.Mesh(archFrameGeo, carvedStoneMat);
    archFrame.position.set(fBaseX, 0.78, fBaseZ + 1.06);
    archFrame.receiveShadow = true;
    skGroup.add(archFrame);

    // Dark recessed interior backing behind the pointed arch
    const nicheBack = new THREE.Mesh(
      new THREE.BoxGeometry(1.98, 2.25, 0.14),
      nicheBackMat
    );
    nicheBack.position.set(fBaseX, 1.9, fBaseZ + 1.09);
    skGroup.add(nicheBack);

    // Carved white marble Ayna Taşı (fountain mirror panel) inside the niche
    const aynaPanel = new THREE.Mesh(
      new THREE.BoxGeometry(1.22, 1.84, 0.08),
      aynaMat
    );
    aynaPanel.position.set(fBaseX, 1.72, fBaseZ + 1.18);
    skGroup.add(aynaPanel);

    // Turned bronze spout ("Lüle") & decorative rosette escutcheon
    const spoutPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.06, 14),
      goldTrimMat
    );
    spoutPlate.rotation.x = Math.PI / 2;
    spoutPlate.position.set(fBaseX, 1.48, fBaseZ + 1.24);
    skGroup.add(spoutPlate);

    const spoutPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.055, 0.32, 10),
      bronzeStatueMat
    );
    spoutPipe.rotation.x = Math.PI / 2 + 0.18;
    spoutPipe.position.set(fBaseX, 1.45, fBaseZ + 1.38);
    skGroup.add(spoutPipe);

    // Side recessed drinking-cup shelves ("Tas Yuvası") on left and right of the arch
    for (const side of [-1, 1]) {
      const tasNiche = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.56, 0.12),
        nicheBackMat
      );
      tasNiche.position.set(fBaseX + side * 1.56, 1.84, fBaseZ + 1.14);
      skGroup.add(tasNiche);
      const tasSill = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.08, 0.22),
        carvedStoneMat
      );
      tasSill.position.set(fBaseX + side * 1.56, 1.54, fBaseZ + 1.19);
      skGroup.add(tasSill);
    }

    // Carved Ottoman Marble Kitabe Plaque above the pointed arch
    const kitabeFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.42, 0.78, 0.12),
      darkBronzeMat
    );
    kitabeFrame.position.set(fBaseX, 3.55, fBaseZ + 1.18);
    skGroup.add(kitabeFrame);

    const kitabePlaque = new THREE.Mesh(
      new THREE.BoxGeometry(2.26, 0.66, 0.06),
      kitabeMat
    );
    kitabePlaque.position.set(fBaseX, 3.55, fBaseZ + 1.24);
    skGroup.add(kitabePlaque);

    // 3C. Carved Stone Water Basin ("Yalak"), Jug Ledges & Animated Spring Water
    const basinZ = fBaseZ + 1.66;
    const basinBottom = new THREE.Mesh(
      new THREE.BoxGeometry(2.55, 0.42, 1.12),
      carvedStoneMat
    );
    basinBottom.position.set(fBaseX, 0.57, basinZ);
    basinBottom.receiveShadow = true;
    skGroup.add(basinBottom);

    // Front and side carved stone basin rim walls
    const basinFrontWall = new THREE.Mesh(
      new THREE.BoxGeometry(2.55, 0.48, 0.18),
      carvedStoneMat
    );
    basinFrontWall.position.set(fBaseX, 0.88, basinZ + 0.47);
    basinFrontWall.receiveShadow = true;
    skGroup.add(basinFrontWall);

    for (const side of [-1, 1]) {
      const basinSideWall = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.48, 1.12),
        carvedStoneMat
      );
      basinSideWall.position.set(fBaseX + side * 1.185, 0.88, basinZ);
      skGroup.add(basinSideWall);

      // Flanking stone jug resting benches ("Testi Koyma Taşı")
      const jugBench = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.44, 0.86),
        carvedStoneMat
      );
      jugBench.position.set(fBaseX + side * 1.85, 0.58, basinZ - 0.06);
      jugBench.receiveShadow = true;
      skGroup.add(jugBench);
    }

    // Shimmering cool water surface inside the stone yalak
    skWaterSurfaceMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.16, 0.84),
      springWaterMat
    );
    skWaterSurfaceMesh.rotation.x = -Math.PI / 2;
    skWaterSurfaceMesh.position.set(fBaseX, 0.96, basinZ - 0.02);
    skGroup.add(skWaterSurfaceMesh);

    // Animated arching water stream from bronze spout into basin
    const streamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(fBaseX, 1.42, fBaseZ + 1.52),
      new THREE.Vector3(fBaseX, 1.28, fBaseZ + 1.65),
      new THREE.Vector3(fBaseX, 0.96, fBaseZ + 1.72),
    ]);
    skWaterStreamMesh = new THREE.Mesh(
      new THREE.TubeGeometry(streamCurve, 10, 0.026, 6, false),
      flowingStreamMat
    );
    skGroup.add(skWaterStreamMesh);

    // Expanding foam ripple ring where the spring water hits the basin
    skWaterRippleMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.06, 0.14, 16),
      flowingStreamMat
    );
    skWaterRippleMesh.rotation.x = -Math.PI / 2;
    skWaterRippleMesh.position.set(fBaseX, 0.98, fBaseZ + 1.72);
    skGroup.add(skWaterRippleMesh);

    // 3D. Wide Overhanging Walnut Timber Eaves & Alaturka Terracotta Hipped Roof
    const timberEaveBoard = new THREE.Mesh(
      new THREE.BoxGeometry(6.05, 0.18, 3.95),
      darkWalnutMat
    );
    timberEaveBoard.position.set(fBaseX, 4.38, fBaseZ + 0.15);
    timberEaveBoard.castShadow = true;
    skGroup.add(timberEaveBoard);

    // 4 Carved diagonal walnut timber eave brackets ("Eliböğründe")
    for (const bx of [-1.85, -0.65, 0.65, 1.85]) {
      const bracket = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.72, 0.16),
        darkWalnutMat
      );
      bracket.position.set(fBaseX + bx, 4.02, fBaseZ + 1.45);
      bracket.rotation.x = 0.56;
      skGroup.add(bracket);
    }

    // Traditional four-sided Alaturka terracotta hipped roof ("Dört Omuz Kiremit Çatı")
    const hipRoof = new THREE.Mesh(
      new THREE.ConeGeometry(3.85, 1.58, 4),
      terracottaTileMat
    );
    hipRoof.rotation.y = Math.PI / 4;
    hipRoof.scale.set(1.16, 1.0, 0.78);
    hipRoof.position.set(fBaseX, 5.25, fBaseZ + 0.15);
    hipRoof.castShadow = true;
    hipRoof.receiveShadow = true;
    skGroup.add(hipRoof);

    // Traditional brass Ottoman finial ("Alem") at roof apex
    const alemShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.055, 0.72, 8),
      goldTrimMat
    );
    alemShaft.position.set(fBaseX, 6.26, fBaseZ + 0.15);
    skGroup.add(alemShaft);

    const alemSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 10, 8),
      goldTrimMat
    );
    alemSphere.position.set(fBaseX, 6.32, fBaseZ + 0.15);
    skGroup.add(alemSphere);

    // 3E. Iconic Historic Stone Cold Well ("SOĞUKKUYU TAŞ KUYU") beside the Fountain
    const wellX = 3.85;
    const wellZ = 0.55;

    const wellApron = new THREE.Mesh(
      new THREE.CylinderGeometry(1.75, 1.85, 0.2, 20),
      carvedStoneMat
    );
    wellApron.position.set(wellX, 0.22, wellZ);
    wellApron.receiveShadow = true;
    skGroup.add(wellApron);

    // Circular cut-stone well curb ("Kuyu Bileziği")
    const wellCurb = new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.18, 1.08, 18),
      ashlarStoneMat
    );
    wellCurb.position.set(wellX, 0.84, wellZ);
    wellCurb.castShadow = true;
    wellCurb.receiveShadow = true;
    skGroup.add(wellCurb);

    // Carved stone coping ring on top of well curb
    const wellRim = new THREE.Mesh(
      new THREE.TorusGeometry(1.06, 0.13, 8, 18),
      carvedStoneMat
    );
    wellRim.rotation.x = Math.PI / 2;
    wellRim.position.set(wellX, 1.38, wellZ);
    skGroup.add(wellRim);

    // Dark recessed well opening + cool deep spring disc
    const wellHole = new THREE.Mesh(
      new THREE.CircleGeometry(0.92, 16),
      blackGraniteMat
    );
    wellHole.rotation.x = -Math.PI / 2;
    wellHole.position.set(wellX, 1.36, wellZ);
    skGroup.add(wellHole);

    // Wrought-iron overhead arch & wooden windlass roller with hanging copper bucket
    const wellArch = new THREE.Mesh(
      new THREE.TorusGeometry(1.08, 0.045, 7, 18, Math.PI),
      charcoalSteelMat
    );
    wellArch.position.set(wellX, 1.42, wellZ);
    skGroup.add(wellArch);

    const windlassBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 2.08, 8),
      darkWalnutMat
    );
    windlassBar.rotation.z = Math.PI / 2;
    windlassBar.position.set(wellX, 2.02, wellZ);
    skGroup.add(windlassBar);

    const wellRope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.62, 6),
      teakWoodMat
    );
    wellRope.position.set(wellX, 1.72, wellZ);
    skGroup.add(wellRope);

    const copperBucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.13, 0.28, 10),
      copperMat
    );
    copperBucket.position.set(wellX + 0.12, 1.54, wellZ);
    skGroup.add(copperBucket);

    // 3F. Historic Neighborhood Shade Tree (Çınar), Stone-Legged Benches & Vintage Lantern
    const treeX = -4.5;
    const treeZ = -2.2;
    const treeTrunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.42, 3.2, 10),
      barkMat
    );
    treeTrunk.position.set(treeX, 1.7, treeZ);
    treeTrunk.castShadow = true;
    skGroup.add(treeTrunk);

    const canopyOffsets: Array<[number, number, number, number, boolean]> = [
      [0, 4.1, 0, 1.95, true],
      [-1.15, 3.7, 0.75, 1.35, false],
      [1.15, 3.8, -0.65, 1.45, false],
      [0.35, 4.75, 0.6, 1.32, true],
      [-0.75, 4.55, -0.75, 1.25, false],
    ];
    for (let i = 0; i < canopyOffsets.length; i++) {
      const [ox, oy, oz, rad, lightTone] = canopyOffsets[i];
      const crown = new THREE.Mesh(
        new THREE.DodecahedronGeometry(rad, 1),
        lightTone ? planeCanopyLightMat : planeCanopyMat
      );
      crown.scale.set(1.15, 0.78, 1.08);
      crown.position.set(treeX + ox, oy, treeZ + oz);
      if (i === 0) crown.castShadow = true;
      skGroup.add(crown);
    }

    // Two traditional neighborhood stone-and-cedar benches
    const benchSpecs: Array<[number, number, number]> = [
      [-4.1, 2.85, 0.35],
      [3.7, -3.1, -0.45],
    ];
    for (const [bx, bz, rotY] of benchSpecs) {
      const bench = new THREE.Group();
      bench.position.set(bx, 0.14, bz);
      bench.rotation.y = rotY;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.56), teakWoodMat);
      seat.position.y = 0.46;
      bench.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.44, 0.08), teakWoodMat);
      back.position.set(0, 0.76, -0.24);
      back.rotation.x = -0.14;
      bench.add(back);
      for (const lx of [-0.78, 0.78]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.46, 0.48), carvedStoneMat);
        leg.position.set(lx, 0.23, 0);
        bench.add(leg);
      }
      skGroup.add(bench);
    }

    // Vintage Ottoman wrought-iron street lantern (emissive glow at dusk/night, 0 extra lights)
    const lampX = -3.05;
    const lampZ = 1.95;
    const lampPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.095, 3.55, 8),
      charcoalSteelMat
    );
    lampPost.position.set(lampX, 1.9, lampZ);
    skGroup.add(lampPost);

    const lampHead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.16, 0.42, 6),
      lanternGlassMat
    );
    lampHead.position.set(lampX, 3.84, lampZ);
    skGroup.add(lampHead);

    const lampCap = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 0.24, 6),
      charcoalSteelMat
    );
    lampCap.position.set(lampX, 4.16, lampZ);
    skGroup.add(lampCap);

    rootGroup.add(skGroup);

    // Tight physical colliders for the fountain body & historic well curb
    const skColliders: ColliderBox[] = [
      {
        minX: skX - 3.3,
        maxX: skX + 2.1,
        minZ: skZ - 2.6,
        maxZ: skZ + 1.3,
        maxY: 6.5,
      },
      {
        minX: skX + 2.4,
        maxX: skX + 5.3,
        minZ: skZ - 0.9,
        maxZ: skZ + 2.0,
        maxY: 2.8,
      },
    ];
    colliders.push(...skColliders);

    const skDoorPos = skDef.doorPosition ?? [skX, skZ + 7.5];
    const skRing = createDiscoveryRing(skDoorPos[0], skDoorPos[1], 2.5);
    rootGroup.add(skRing);

    sandbox?.registerBuilding({
      id: `landmark:${skDef.id}`,
      label: skDef.name,
      category: 'landmark',
      group: skGroup,
      x: skX,
      z: skZ,
      rotY: skGroup.rotation.y,
      colliders: skColliders,
      ringMesh: skRing,
      footprintW: 13.5,
      footprintD: 11.5,
      hitProxyHeight: 6.5,
      onTransform: (nx, nz) => {
        const ll = worldXZToLatLng(nx, nz);
        skDef.position = [nx, 0, nz];
        skDef.latLng = [ll.lat, ll.lng];
        skDef.doorPosition = [skRing.position.x, skRing.position.z];
        upsertCustomLandmarkExclusion('sogukkuyucesmesi', nx, nz, 15);
      },
    });

    landmarks.push({
      def: skDef,
      group: skGroup,
      ringMesh: skRing,
      colliders: skColliders,
    });
  }

  // =========================================================================
  // Live OSM Circular/Oval Building Auto-Snap for Aydın Büyükşehir Belediyesi
  // =========================================================================
  let abbSnappedToOsm = false;

  const syncFromMap = (map: MapLibreMap): boolean => {
    if (abbSnappedToOsm || !abbDef || !abbCollider || !abbRing) return false;
    if (sandbox?.isBuildingMoved(`landmark:${abbDef.id}`)) {
      // User manually relocated ABB in Sandbox mode — respect saved position
      abbSnappedToOsm = true;
      return false;
    }
    if (!map.isStyleLoaded()) return false;

    try {
      const features = map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' });
      if (!features || features.length === 0) return false;

      const anchorX = 32;
      const anchorZ = 18;
      let bestCandidate: {
        cx: number;
        cz: number;
        rx: number;
        rz: number;
        score: number;
      } | null = null;

      for (let i = 0; i < features.length; i++) {
        const geom = features[i].geometry;
        if (!geom) continue;
        const polys =
          geom.type === 'Polygon'
            ? [geom.coordinates]
            : geom.type === 'MultiPolygon'
              ? geom.coordinates
              : [];

        for (let p = 0; p < polys.length; p++) {
          const outer = polys[p]?.[0];
          if (!outer || outer.length < 10) continue;

          const n = outer.length - 1;
          let cx = 0;
          let cz = 0;
          let minX = Infinity;
          let maxX = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;
          const pts: Array<[number, number]> = [];
          for (let k = 0; k < n; k++) {
            const [wx, wz] = latLngToWorldXZ(outer[k][1], outer[k][0]);
            pts.push([wx, wz]);
            cx += wx;
            cz += wz;
            if (wx < minX) minX = wx;
            if (wx > maxX) maxX = wx;
            if (wz < minZ) minZ = wz;
            if (wz > maxZ) maxZ = wz;
          }
          cx /= n;
          cz /= n;

          if (Math.hypot(cx - anchorX, cz - anchorZ) > 175) continue;
          // Do not steal Kent Meydanı's open plaza
          if (Math.hypot(cx - 13, cz - -2.5) < 28) continue;

          let area2 = 0;
          let perim = 0;
          for (let k = 0; k < n; k++) {
            const [x1, z1] = pts[k];
            const [x2, z2] = pts[(k + 1) % n];
            area2 += x1 * z2 - x2 * z1;
            perim += Math.hypot(x2 - x1, z2 - z1);
          }
          const area = Math.abs(area2) * 0.5;
          if (area < 170 || area > 5000 || perim < 1) continue;

          const circularity = (4 * Math.PI * area) / (perim * perim);
          if (circularity < 0.72) continue;

          const distToJunction = Math.hypot(cx - anchorX, cz - anchorZ);
          const score = circularity * 120 + Math.min(n, 32) * 1.4 - distToJunction * 0.35;
          if (!bestCandidate || score > bestCandidate.score) {
            bestCandidate = {
              cx,
              cz,
              rx: Math.max(10, (maxX - minX) * 0.5),
              rz: Math.max(10, (maxZ - minZ) * 0.5),
              score,
            };
          }
        }
      }

      if (bestCandidate) {
        abbSnappedToOsm = true;
        const { cx, cz, rx, rz } = bestCandidate;
        const groundY = getWalkableSurfaceHeightAt(cx, cz);
        abbGroup.position.set(cx, groundY, cz);

        // Preserve ABB's crisp cylindrical proportions while fitting the live OSM circular footprint
        const avgR = (rx + rz) * 0.5;
        const uniformScale = THREE.MathUtils.clamp(avgR / 16.2, 0.82, 1.24);
        abbGroup.scale.set(uniformScale, 1, uniformScale);

        const padR = Math.max(14.5, 16.0 * uniformScale + 0.4);
        abbCollider.minX = cx - padR;
        abbCollider.maxX = cx + padR;
        abbCollider.minZ = cz - padR;
        abbCollider.maxZ = cz + padR;

        const ll = worldXZToLatLng(cx, cz);
        abbDef.position = [cx, 0, cz];
        abbDef.latLng = [ll.lat, ll.lng];
        const rxDoor = cx - padR - 2.5;
        const rzDoor = cz + padR * 0.55;
        abbDef.doorPosition = [rxDoor, rzDoor];
        abbRing.position.set(rxDoor, getWalkableSurfaceHeightAt(rxDoor, rzDoor) + 0.16, rzDoor);

        // Cover cylindrical tower, circular stone apron, front Atatürk statue forecourt & flagpoles
        const exclR = Math.max(39, Math.ceil(29.5 * uniformScale + 9));
        abbCurrentExclR = exclR;
        upsertCustomLandmarkExclusion('saribelediye', cx, cz, exclR);
        sandbox?.updateBuildingDefaultTransform(
          `landmark:${abbDef.id}`,
          cx,
          cz,
          abbGroup.rotation.y
        );
        return true;
      }
    } catch {
      // Ignore transient tile load errors
    }
    return false;
  };

  // =========================================================================
  // Per-Frame Animation (Flags & Crisp White Fountain Jets, Zero GC)
  // =========================================================================
  let animAccum = 0.032;
  const update = (dt: number, elapsed: number) => {
    animAccum += dt;
    if (animAccum < 0.032) return;
    animAccum = 0;

    // Gentle Mediterranean breeze on ABB & Giant Kent Meydanı Turkish flags
    for (let i = 0; i < animatedFlags.length; i++) {
      const f = animatedFlags[i];
      f.mesh.rotation.y = f.baseRotY + Math.sin(elapsed * 2.35 + f.phase) * f.swayAmp;
      f.mesh.rotation.z = Math.sin(elapsed * 3.6 + f.phase * 1.3) * 0.045;
    }

    // Animated white water jets & shimmering foam rings in the central turquoise pool
    if (fountainJetInst && fountainSplashInst) {
      for (let i = 0; i < fountainJets.length; i++) {
        const j = fountainJets[i];
        const pulse = 0.8 + 0.2 * Math.sin(elapsed * 3.2 + j.phase);
        const h = j.baseHeight * pulse;

        _animDummy.position.set(j.baseX, 0.65, j.baseZ);
        _animDummy.rotation.set(j.tiltX, 0, j.tiltZ);
        _animDummy.scale.set(j.radiusScale, h, j.radiusScale);
        _animDummy.updateMatrix();
        fountainJetInst.setMatrixAt(i, _animDummy.matrix);

        const spScale = 0.72 + 0.36 * ((elapsed * 1.4 + j.phase) % 1);
        _animDummy.position.set(j.baseX, 0.67, j.baseZ);
        _animDummy.rotation.set(0, elapsed * 0.85 + j.phase, 0);
        _animDummy.scale.set(spScale, 1, spScale);
        _animDummy.updateMatrix();
        fountainSplashInst.setMatrixAt(i, _animDummy.matrix);
      }
      fountainJetInst.instanceMatrix.needsUpdate = true;
      fountainSplashInst.instanceMatrix.needsUpdate = true;
    }

    // Subtle animated spring stream & basin ripples at Tarihi Soğukkuyu Çeşmesi (zero GC)
    if (skWaterStreamMesh && skWaterRippleMesh) {
      const shimmer = 0.88 + 0.16 * Math.sin(elapsed * 7.5);
      skWaterStreamMesh.scale.set(shimmer, 1, shimmer);
      const ripPhase = (elapsed * 1.15) % 1;
      const ripScale = 0.55 + ripPhase * 1.45;
      skWaterRippleMesh.scale.set(ripScale, ripScale, 1);
      if (skWaterSurfaceMesh) {
        skWaterSurfaceMesh.position.y = 0.96 + Math.sin(elapsed * 2.8) * 0.006;
      }
    }
  };

  // =========================================================================
  // Time-of-Day Lighting Sync (Evening Shopfront Signs, ABB Golden Glass & Pool)
  // =========================================================================
  let lastLightKey = -1;
  const updateLighting = (lampLevel: number, goldenWarmth: number, nightMix: number) => {
    const key =
      Math.round(lampLevel * 20) * 100 +
      Math.round(goldenWarmth * 10) * 10 +
      Math.round(nightMix * 10);
    if (key === lastLightKey) return;
    lastLightKey = key;

    const glowT = THREE.MathUtils.clamp(
      lampLevel * 0.85 + goldenWarmth * 0.32 + nightMix * 0.3,
      0,
      1
    );
    for (let i = 0; i < eveningGlowMaterials.length; i++) {
      const item = eveningGlowMaterials[i];
      item.mat.emissiveIntensity = THREE.MathUtils.lerp(
        item.dayEmissive,
        item.nightEmissive,
        glowT
      );
    }
  };

  const dispose = () => {
    rootGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
      }
    });
    disposables.forEach((d) => d.dispose());
  };

  return {
    group: rootGroup,
    landmarks,
    syncFromMap,
    update,
    updateLighting,
    dispose,
  };
}
