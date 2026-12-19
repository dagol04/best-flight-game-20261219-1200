// render.js — the painter. A hand-rolled perspective renderer on Canvas2D:
// sky, sea, a heightfield island, runway, landmarks, golden rings and the
// Kestrel herself, drawn far-to-near every frame. No images, no libraries.

import {
  RUNWAY, TOWN, LIGHTHOUSE, HARBOUR, TREES, HOUSES, TURBINES, CLOUDS, BOATS,
  terrainHeight, terrainColour, hash01,
} from './world.js';
import { clamp } from './sim.js';

const DEG = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (c, t, k) => [
  c[0] + (t[0] - c[0]) * k, c[1] + (t[1] - c[1]) * k, c[2] + (t[2] - c[2]) * k,
];
const css = (c, a = 1) =>
  `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const HAZE = [199, 229, 244];

// Build the camera for this frame. Chase sits behind and above the Kestrel
// and rolls a little with her; cockpit sits at the pilot's eyes.
export function makeCamera(f, mode, w, h, time) {
  const fx = Math.sin(f.heading * DEG), fz = -Math.cos(f.heading * DEG);
  const rx = Math.cos(f.heading * DEG), rz = Math.sin(f.heading * DEG);
  let pos, look;
  if (mode === 'cockpit') {
    pos = [f.x + fx * 1.2, f.y + 2.0, f.z + fz * 1.2];
    const pitch = f.pitch * DEG;
    look = [
      pos[0] + fx * Math.cos(pitch) * 400,
      pos[1] + Math.sin(pitch) * 400 - 14,
      pos[2] + fz * Math.cos(pitch) * 400,
    ];
  } else {
    const back = 31, up = 10.5;
    pos = [f.x - fx * back, f.y + up, f.z - fz * back];
    // Never let the chase camera dip into a hillside.
    const floor = terrainHeight(pos[0], pos[2]) + 4;
    if (pos[1] < floor) pos[1] = floor;
    look = [f.x + fx * 150, f.y + 1 - f.pitch * 0.55, f.z + fz * 150];
  }
  const fwd = norm(sub(look, pos));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const focal = h * 0.98;
  const rollScreen = mode === 'cockpit' ? -f.roll * DEG : -f.roll * 0.38 * DEG;
  const shakeX = f.shake ? Math.sin(time * 61) * 3 * f.shake : 0;
  const shakeY = f.shake ? Math.cos(time * 53) * 3 * f.shake : 0;
  const cosR = Math.cos(rollScreen), sinR = Math.sin(rollScreen);

  function project(x, y, z) {
    const d = [x - pos[0], y - pos[1], z - pos[2]];
    const depth = dot(d, fwd);
    if (depth < 2.2) return null;
    let sx = (dot(d, right) / depth) * focal;
    let sy = -(dot(d, up) / depth) * focal;
    const rx2 = sx * cosR - sy * sinR;
    const ry2 = sx * sinR + sy * cosR;
    return {
      x: w / 2 + rx2 + shakeX,
      y: h / 2 + ry2 + shakeY,
      depth,
      scale: focal / depth,
    };
  }
  return { pos, fwd, right, up, project, mode, fx, fz, rx, rz };
}

function poly(ctx, pts, fill, stroke) {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
}

// Project a list of world points; null if any is behind the camera.
function projAll(cam, pts) {
  const out = [];
  for (const p of pts) {
    const q = cam.project(p[0], p[1], p[2]);
    if (!q) return null;
    out.push(q);
  }
  return out;
}

// --- Sky, sun, clouds, sea -------------------------------------------------

function drawSky(ctx, w, h, cam, time) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#4aa3e8');
  grad.addColorStop(0.42, '#8fd0f5');
  grad.addColorStop(0.62, '#cdeefb');
  grad.addColorStop(0.78, '#ffe7bd');
  grad.addColorStop(1, '#ffd9a0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Late-afternoon sun in the west, with a soft halo.
  const sun = cam.project(cam.pos[0] - 5200, 1500, cam.pos[2] - 2600);
  if (sun) {
    const halo = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 190);
    halo.addColorStop(0, 'rgba(255,246,200,0.95)');
    halo.addColorStop(0.18, 'rgba(255,224,150,0.55)');
    halo.addColorStop(1, 'rgba(255,224,150,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sun.x - 200, sun.y - 200, 400, 400);
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, 30, 0, Math.PI * 2);
    ctx.fillStyle = '#fff7d6';
    ctx.fill();
  }

  // Puffy trade-wind clouds: overlapping ellipses, far ones first.
  const clouds = CLOUDS
    .map((c) => ({ c, p: cam.project(c.x, c.y, c.z) }))
    .filter((o) => o.p && o.p.depth < 9000)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { c, p } of clouds) {
    const s = Math.min(c.s * p.scale, 300);
    if (s < 6 || p.depth < 850 || p.x < -s * 2 || p.x > w + s * 2) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    for (let i = 0; i < 5; i++) {
      const ox = (hash01(c.x + i * 3) - 0.5) * s * 1.5;
      const oy = (hash01(c.z + i * 5) - 0.5) * s * 0.34;
      const r = s * (0.34 + hash01(c.x * 0.1 + i) * 0.3);
      ctx.beginPath();
      ctx.ellipse(p.x + ox, p.y + oy, r, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(214,233,246,0.55)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + s * 0.16, s * 0.85, s * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sea to the horizon beneath everything; terrain paints over the island.
  const horizon = cam.project(
    cam.pos[0] + cam.fx * 9000, 0, cam.pos[2] + cam.fz * 9000);
  const hy = horizon ? clamp(horizon.y, h * 0.2, h) : h * 0.55;
  const sea = ctx.createLinearGradient(0, hy, 0, h);
  sea.addColorStop(0, '#7fc9d8');
  sea.addColorStop(0.25, '#3d9db8');
  sea.addColorStop(1, '#1d6f92');
  ctx.fillStyle = sea;
  ctx.fillRect(0, hy, w, h - hy);
  // Sun glitter path on the water: short broken dashes, never a ladder.
  ctx.fillStyle = 'rgba(255,240,190,0.13)';
  for (let i = 0; i < 34; i++) {
    const yy = hy + ((i + hash01(i * 7)) / 34) * (h - hy);
    const ww = 14 + hash01(i * 11) * 46 + i * 1.6;
    const xx = w * 0.3 + (hash01(i * 13) - 0.5) * (90 + i * 7) +
      Math.sin(time * 1.6 + i * 2.4) * 7;
    ctx.fillRect(xx - ww / 2, yy, ww, 2);
  }
}

// --- Terrain heightfield ---------------------------------------------------

const heightCache = new Map();
function cachedHeight(x, z) {
  const key = `${x},${z}`;
  let v = heightCache.get(key);
  if (v === undefined) {
    if (heightCache.size > 60000) heightCache.clear();
    v = terrainHeight(x, z);
    heightCache.set(key, v);
  }
  return v;
}

function drawTerrain(ctx, w, h, cam) {
  const STEP = 64, HALF = 34;
  const cx = Math.round(cam.pos[0] / STEP) * STEP;
  const cz = Math.round(cam.pos[2] / STEP) * STEP;
  // Vertex grid with projected points, reused by neighbouring quads.
  const verts = [];
  for (let j = -HALF; j <= HALF; j++) {
    const row = [];
    for (let i = -HALF; i <= HALF; i++) {
      const x = cx + i * STEP, z = cz + j * STEP;
      const y = cachedHeight(x, z);
      row.push({ x, y, z, p: cam.project(x, Math.max(y, -2), z) });
    }
    verts.push(row);
  }
  const quads = [];
  for (let j = 0; j < HALF * 2; j++) {
    for (let i = 0; i < HALF * 2; i++) {
      const a = verts[j][i], b = verts[j][i + 1];
      const c = verts[j + 1][i + 1], d = verts[j + 1][i];
      if (!a.p || !b.p || !c.p || !d.p) continue;
      const depth = (a.p.depth + b.p.depth + c.p.depth + d.p.depth) / 4;
      if (depth > 4600) continue;
      // Skip quads wholly off-screen.
      const minX = Math.min(a.p.x, b.p.x, c.p.x, d.p.x);
      const maxX = Math.max(a.p.x, b.p.x, c.p.x, d.p.x);
      const minY = Math.min(a.p.y, b.p.y, c.p.y, d.p.y);
      const maxY = Math.max(a.p.y, b.p.y, c.p.y, d.p.y);
      if (maxX < -40 || minX > w + 40 || maxY < -40 || minY > h + 40) continue;
      quads.push({ a, b, c, d, depth });
    }
  }
  quads.sort((p, q) => q.depth - p.depth);
  for (const { a, b, c, d, depth } of quads) {
    const hAvg = (a.y + b.y + c.y + d.y) / 4;
    const slope = Math.max(
      Math.abs(b.y - a.y), Math.abs(d.y - a.y)) / STEP;
    let col = terrainColour(hAvg, slope, a.x, a.z);
    // Cheap sun shading: east-facing slopes catch the light.
    const shade = clamp(1 + ((a.y - b.y) / STEP) * 0.5, 0.72, 1.18);
    col = [col[0] * shade, col[1] * shade, col[2] * shade];
    if (hAvg < 1.5 && hash01(a.x * 0.31 + a.z * 0.17) > 0.86) {
      col = mix(col, [210, 245, 250], 0.35); // wave sparkle
    }
    const hazeK = clamp((depth - 900) / 3400, 0, 0.78);
    col = mix(col, HAZE, hazeK);
    poly(ctx, [a.p, b.p, c.p, d.p], css(col));
  }
}

// --- Runway and airfield ---------------------------------------------------

function flatQuad(ctx, cam, x1, z1, x2, z2, y, fill) {
  const pts = projAll(cam, [[x1, y, z1], [x2, y, z1], [x2, y, z2], [x1, y, z2]]);
  if (pts) poly(ctx, pts, fill);
  return pts;
}

function drawRunway(ctx, cam, f, time) {
  const y = RUNWAY.elevation + 0.35;
  const x0 = RUNWAY.x - RUNWAY.halfWidth, x1 = RUNWAY.x + RUNWAY.halfWidth;
  // Apron and taxiway first, then the strip itself.
  flatQuad(ctx, cam, x1, 120, x1 + 190, -60, y - 0.1, '#9aa3a8');
  flatQuad(ctx, cam, x1, 60, x1 + 90, 10, y - 0.05, '#8d969c');
  flatQuad(ctx, cam, x0 - 7, RUNWAY.zSouth + 26, x1 + 7, RUNWAY.zNorth - 26, y, '#6b7178');
  flatQuad(ctx, cam, x0, RUNWAY.zSouth, x1, RUNWAY.zNorth, y + 0.05, '#3c4147');

  // Threshold piano keys at both ends.
  for (const zEnd of [RUNWAY.zSouth - 8, RUNWAY.zNorth + 8]) {
    const dir = zEnd > 0 ? -1 : 1;
    for (let i = 0; i < 6; i++) {
      const kx = x0 + 4 + i * ((RUNWAY.halfWidth * 2 - 8) / 6);
      flatQuad(ctx, cam, kx, zEnd, kx + 4.4, zEnd + dir * 34, y + 0.12, '#f4f6f7');
    }
  }
  // Centreline dashes and edge lines.
  for (let z = RUNWAY.zSouth - 90; z > RUNWAY.zNorth + 60; z -= 74) {
    flatQuad(ctx, cam, RUNWAY.x - 0.9, z, RUNWAY.x + 0.9, z - 36, y + 0.12, '#f4f6f7');
  }
  flatQuad(ctx, cam, x0 + 1, RUNWAY.zSouth, x0 + 2.2, RUNWAY.zNorth, y + 0.1, '#e8ecee');
  flatQuad(ctx, cam, x1 - 2.2, RUNWAY.zSouth, x1 - 1, RUNWAY.zNorth, y + 0.1, '#e8ecee');

  // Runway numbers, painted flat and read on approach.
  const num = cam.project(RUNWAY.x, y + 0.2, RUNWAY.zSouth - 118);
  if (num && num.depth < 2400) {
    ctx.save();
    ctx.translate(num.x, num.y);
    const s = num.scale;
    ctx.scale(s, s * 0.62);
    ctx.fillStyle = 'rgba(244,246,247,0.92)';
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('36', 0, 0);
    ctx.restore();
  }

  // Edge lights: warm dots marching down both sides, brighter at dusk-ish
  // angles and always lit, because Skyhaven is proud of them.
  for (let z = RUNWAY.zSouth; z >= RUNWAY.zNorth; z -= 100) {
    for (const lx of [x0 - 4, x1 + 4]) {
      const p = cam.project(lx, y + 1.1, z);
      if (!p || p.depth > 3200) continue;
      const r = clamp(2.6 * p.scale * 8, 1.2, 5);
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.1, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,196,86,0.28)'; ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd98a'; ctx.fill();
    }
  }
  // PAPI lights beside the 36 threshold: white/white = on the glidepath.
  const glide = Math.atan2(Math.max(f.y - y, 0), Math.max(f.z - RUNWAY.zSouth, 1)) / DEG;
  for (let i = 0; i < 4; i++) {
    const p = cam.project(x0 - 14 - i * 7, y + 1.4, RUNWAY.zSouth - 130);
    if (!p) continue;
    const white = glide > 2.4 + i * 0.55;
    ctx.beginPath();
    ctx.arc(p.x, p.y, clamp(3 * p.scale * 8, 1.6, 6), 0, Math.PI * 2);
    ctx.fillStyle = white ? '#ffffff' : '#ff4b3e';
    ctx.fill();
  }
  // Windsock, orange and honest about the crosswind.
  const sockBase = cam.project(x1 + 42, y, 300);
  const sockTop = cam.project(x1 + 42, y + 13, 300);
  if (sockBase && sockTop) {
    ctx.strokeStyle = '#e8ecee'; ctx.lineWidth = Math.max(1.4, sockTop.scale * 2);
    ctx.beginPath(); ctx.moveTo(sockBase.x, sockBase.y);
    ctx.lineTo(sockTop.x, sockTop.y); ctx.stroke();
    const flap = Math.sin(time * 6) * 0.14;
    const tip = cam.project(
      x1 + 42 + Math.sin((f.windFrom + 180) * DEG) * 11,
      y + 12.2 + flap * 4,
      300 - Math.cos((f.windFrom + 180) * DEG) * 11);
    if (tip) {
      ctx.strokeStyle = '#ff7a29';
      ctx.lineWidth = Math.max(2.4, sockTop.scale * 5);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sockTop.x, sockTop.y);
      ctx.lineTo(tip.x, tip.y); ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }
}

// A yaw-aligned box with three visible-ish faces, painter-sorted by caller.
function drawBox(ctx, cam, cx, cy, cz, w, hgt, d, wall, roof, yaw = 0) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const corner = (lx, ly, lz) => [
    cx + lx * cos - lz * sin, cy + ly, cz + lx * sin + lz * cos,
  ];
  const hw = w / 2, hd = d / 2;
  const faces = [
    { pts: [corner(-hw, 0, hd), corner(hw, 0, hd), corner(hw, hgt, hd), corner(-hw, hgt, hd)], c: wall, s: 0.92 },
    { pts: [corner(hw, 0, -hd), corner(-hw, 0, -hd), corner(-hw, hgt, -hd), corner(hw, hgt, -hd)], c: wall, s: 0.74 },
    { pts: [corner(hw, 0, hd), corner(hw, 0, -hd), corner(hw, hgt, -hd), corner(hw, hgt, hd)], c: wall, s: 0.82 },
    { pts: [corner(-hw, 0, -hd), corner(-hw, 0, hd), corner(-hw, hgt, hd), corner(-hw, hgt, -hd)], c: wall, s: 1.0 },
  ];
  const drawn = [];
  for (const face of faces) {
    const pts = projAll(cam, face.pts);
    if (!pts) continue;
    const depth = pts.reduce((s, p) => s + p.depth, 0) / 4;
    drawn.push({ pts, depth, c: face.c, s: face.s });
  }
  drawn.sort((a, b) => b.depth - a.depth);
  for (const face of drawn) {
    const base = hexRgb(face.c);
    poly(ctx, face.pts, css(mix([base[0] * face.s, base[1] * face.s, base[2] * face.s],
      HAZE, clamp((face.depth - 1000) / 3600, 0, 0.7))));
  }
  // Roof: a shallow prism cap.
  const ridge = hgt + Math.min(w, d) * 0.34;
  const roofFaces = [
    [corner(-hw - 1.5, hgt, hd + 1.5), corner(hw + 1.5, hgt, hd + 1.5), corner(hw + 1.5, ridge, 0), corner(-hw - 1.5, ridge, 0)],
    [corner(hw + 1.5, hgt, -hd - 1.5), corner(-hw - 1.5, hgt, -hd - 1.5), corner(-hw - 1.5, ridge, 0), corner(hw + 1.5, ridge, 0)],
  ];
  for (const rf of roofFaces) {
    const pts = projAll(cam, rf);
    if (pts) poly(ctx, pts, roof);
  }
}

const hexCache = new Map();
function hexRgb(hex) {
  let v = hexCache.get(hex);
  if (!v) {
    v = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16)];
    hexCache.set(hex, v);
  }
  return v;
}

// --- Landmarks: town, trees, turbines, lighthouse, boats -------------------

function drawLandmarks(ctx, cam, time) {
  const items = [];
  const add = (x, y, z, draw) => {
    const p = cam.project(x, y, z);
    if (p && p.depth < 4200) items.push({ depth: p.depth, p, draw });
  };

  for (const t of TREES) {
    add(t.x, t.y, t.z, (p) => {
      if (p.depth > 2600) return;
      const s = p.scale * t.s;
      const trunkH = 7 * s, crownW = 11 * s, crownH = 21 * s;
      ctx.strokeStyle = '#6b4a2f';
      ctx.lineWidth = Math.max(1, 1.7 * s);
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y - trunkH); ctx.stroke();
      if (t.pine) {
        ctx.fillStyle = '#2e6b3e';
        for (let i = 0; i < 3; i++) {
          const wdt = crownW * (1 - i * 0.26), y0 = p.y - trunkH - i * crownH * 0.3;
          ctx.beginPath();
          ctx.moveTo(p.x - wdt / 2, y0);
          ctx.lineTo(p.x + wdt / 2, y0);
          ctx.lineTo(p.x, y0 - crownH * 0.55);
          ctx.closePath(); ctx.fill();
        }
      } else {
        ctx.fillStyle = '#3f8a47';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - trunkH - crownH * 0.42, crownW * 0.58, crownH * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,210,0.20)';
        ctx.beginPath();
        ctx.ellipse(p.x - crownW * 0.18, p.y - trunkH - crownH * 0.58,
          crownW * 0.3, crownH * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  for (const hs of HOUSES) {
    add(hs.x, hs.y, hs.z, () => {
      drawBox(ctx, cam, hs.x, hs.y - 1, hs.z, hs.w, hs.h, hs.d, hs.wall, hs.roof);
    });
  }
  // Church spire in the middle of town, the VFR landmark every local uses.
  add(TOWN.x, 26, TOWN.z, () => {
    drawBox(ctx, cam, TOWN.x, 25, TOWN.z, 30, 34, 44, '#f6efe0', '#7a4a3a');
    const tip = cam.project(TOWN.x, 25 + 74, TOWN.z);
    const bl = cam.project(TOWN.x - 13, 25 + 34, TOWN.z);
    const br = cam.project(TOWN.x + 13, 25 + 34, TOWN.z);
    if (tip && bl && br) poly(ctx, [bl, br, tip], '#5d6d7e');
  });
  // Airfield hangars + control tower.
  add(RUNWAY.x + 150, RUNWAY.elevation, 40, () => {
    drawBox(ctx, cam, RUNWAY.x + 150, RUNWAY.elevation, 40, 74, 24, 52, '#c8d2d8', '#8c4a3a');
    drawBox(ctx, cam, RUNWAY.x + 150, RUNWAY.elevation, -70, 60, 20, 44, '#b9c6cd', '#5d6d7e');
  });
  add(RUNWAY.x + 105, RUNWAY.elevation, 170, () => {
    drawBox(ctx, cam, RUNWAY.x + 105, RUNWAY.elevation, 170, 17, 46, 17, '#eef2f3', '#33424f');
    const cab = cam.project(RUNWAY.x + 105, RUNWAY.elevation + 50, 170);
    if (cab) {
      const s = cab.scale;
      ctx.fillStyle = '#1d3a4d';
      ctx.fillRect(cab.x - 13 * s, cab.y - 7 * s, 26 * s, 13 * s);
      ctx.fillStyle = 'rgba(160,225,255,0.85)';
      ctx.fillRect(cab.x - 11 * s, cab.y - 5 * s, 22 * s, 6 * s);
    }
  });

  for (let i = 0; i < TURBINES.length; i++) {
    const t = TURBINES[i];
    add(t.x, t.y, t.z, (p) => {
      const hub = cam.project(t.x, t.y + 86, t.z);
      if (!hub) return;
      ctx.strokeStyle = '#eef2f3';
      ctx.lineWidth = Math.max(1.4, p.scale * 2.6);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(hub.x, hub.y); ctx.stroke();
      const blade = 31 * hub.scale;
      ctx.lineWidth = Math.max(1.2, hub.scale * 1.15);
      ctx.lineCap = 'round';
      for (let b = 0; b < 3; b++) {
        const a = time * 1.5 + i * 2.1 + b * (Math.PI * 2 / 3);
        ctx.beginPath(); ctx.moveTo(hub.x, hub.y);
        ctx.lineTo(hub.x + Math.cos(a) * blade, hub.y + Math.sin(a) * blade);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    });
  }

  // Lighthouse on the point, stripes and a slow sweeping beam.
  add(LIGHTHOUSE.x, 21, LIGHTHOUSE.z, (p) => {
    const top = cam.project(LIGHTHOUSE.x, 21 + 58, LIGHTHOUSE.z);
    if (!top) return;
    const wBase = 13 * p.scale, wTop = 8 * top.scale;
    for (let i = 0; i < 4; i++) {
      const y0 = p.y + (top.y - p.y) * (i / 4);
      const y1 = p.y + (top.y - p.y) * ((i + 1) / 4);
      const w0 = wBase + (wTop - wBase) * (i / 4);
      const w1 = wBase + (wTop - wBase) * ((i + 1) / 4);
      poly(ctx, [
        { x: p.x - w0 / 2, y: y0 }, { x: p.x + w0 / 2, y: y0 },
        { x: top.x + w1 / 2, y: y1 }, { x: top.x - w1 / 2, y: y1 },
      ], i % 2 ? '#f4f6f7' : '#c8402e');
    }
    ctx.fillStyle = '#22303c';
    ctx.fillRect(top.x - wTop * 0.62, top.y - 9 * top.scale, wTop * 1.24, 9 * top.scale);
    const lampY = top.y - 13 * top.scale;
    ctx.beginPath(); ctx.arc(top.x, lampY, Math.max(2.4, 4.6 * top.scale), 0, Math.PI * 2);
    ctx.fillStyle = '#fff2b0'; ctx.fill();
    const beamA = time * 0.45;
    const beamLen = Math.min(230 * top.scale * 8, 300);
    ctx.fillStyle = 'rgba(255,242,176,0.12)';
    ctx.beginPath();
    ctx.moveTo(top.x, lampY);
    ctx.lineTo(top.x + Math.cos(beamA) * beamLen,
      lampY + Math.sin(beamA) * beamLen * 0.13 - 9);
    ctx.lineTo(top.x + Math.cos(beamA) * beamLen,
      lampY + Math.sin(beamA) * beamLen * 0.13 + 17);
    ctx.closePath(); ctx.fill();
  });

  for (const b of BOATS) {
    add(b.x, 0, b.z, (p) => {
      if (p.depth > 3000) return;
      const s = p.scale;
      const bob = Math.sin(time * 1.3 + b.a * 7) * 0.5 * s;
      ctx.fillStyle = '#7a4a3a';
      ctx.beginPath();
      ctx.moveTo(p.x - 11 * s, p.y + bob);
      ctx.lineTo(p.x + 11 * s, p.y + bob);
      ctx.lineTo(p.x + 7 * s, p.y + 4.4 * s + bob);
      ctx.lineTo(p.x - 7 * s, p.y + 4.4 * s + bob);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 26 * s + bob);
      ctx.lineTo(p.x, p.y + bob);
      ctx.lineTo(p.x + 13 * s, p.y + bob);
      ctx.closePath(); ctx.fill();
    });
  }

  items.sort((a, b) => b.depth - a.depth);
  for (const item of items) item.draw(item.p);
}

// --- Rings -----------------------------------------------------------------

function drawRings(ctx, cam, f, time) {
  const ordered = f.rings
    .map((ring, i) => ({ ring, i, p: cam.project(ring.x, ring.y, ring.z) }))
    .filter((o) => o.p)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { ring, i, p } of ordered) {
    // A ring just flown through is behind you; never let it fill the frame.
    if (ring.passed && p.depth < 320) continue;
    const isNext = i === f.nextRing && f.phase === 'flying';
    const fx = Math.sin(ring.heading * DEG), fz = -Math.cos(ring.heading * DEG);
    const rx = Math.cos(ring.heading * DEG), rz = Math.sin(ring.heading * DEG);
    // Beacon column under the next ring so it can be found from afar.
    if (isNext) {
      const groundY = Math.max(terrainHeight(ring.x, ring.z), 0);
      const top = cam.project(ring.x, ring.y, ring.z);
      const bot = cam.project(ring.x, groundY, ring.z);
      if (top && bot) {
        const grad = ctx.createLinearGradient(0, top.y, 0, bot.y);
        grad.addColorStop(0, 'rgba(255,196,64,0.30)');
        grad.addColorStop(1, 'rgba(255,196,64,0.02)');
        ctx.fillStyle = grad;
        const bw = Math.max(3, 26 * p.scale);
        ctx.fillRect(top.x - bw / 2, top.y, bw, bot.y - top.y);
      }
    }
    const pts = [];
    for (let sIdx = 0; sIdx <= 44; sIdx++) {
      const a = (sIdx / 44) * Math.PI * 2;
      const lx = Math.cos(a) * ring.radius, ly = Math.sin(a) * ring.radius;
      const q = cam.project(
        ring.x + rx * lx, ring.y + ly, ring.z + rz * lx);
      if (!q) { pts.length = 0; break; }
      pts.push(q);
    }
    if (!pts.length) continue;
    const pulse = isNext ? 1 + Math.sin(time * 4.2) * 0.16 : 1;
    const width = clamp(5.2 * p.scale * pulse, 1.6, 17);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const q of pts) ctx.lineTo(q.x, q.y);
    ctx.closePath();
    ctx.lineWidth = width * 2.5;
    ctx.strokeStyle = ring.passed ? 'rgba(74,222,128,0.16)'
      : isNext ? 'rgba(255,176,32,0.30)' : 'rgba(45,212,191,0.16)';
    ctx.stroke();
    ctx.lineWidth = width;
    ctx.strokeStyle = ring.passed ? 'rgba(74,222,128,0.55)'
      : isNext ? '#ffb020' : 'rgba(45,212,191,0.8)';
    ctx.stroke();
    // Chevron at the top of the next ring, bobbing: "through here".
    if (isNext && p.depth < 2600) {
      const top = cam.project(ring.x, ring.y + ring.radius + 15 + Math.sin(time * 3) * 3, ring.z);
      if (top) {
        const s = clamp(15 * p.scale, 7, 30);
        ctx.fillStyle = '#ffb020';
        ctx.beginPath();
        ctx.moveTo(top.x - s, top.y - s * 0.7);
        ctx.lineTo(top.x + s, top.y - s * 0.7);
        ctx.lineTo(top.x, top.y + s * 0.55);
        ctx.closePath(); ctx.fill();
      }
    }
    void fx; void fz;
  }
}

// --- The Kestrel -----------------------------------------------------------
// Local axes: x right, y up, z toward the nose. Cream fuselage, red trim,
// high wing, spatted gear — a club trainer with pride.

function planeBasis(f) {
  const fx = Math.sin(f.heading * DEG), fz = -Math.cos(f.heading * DEG);
  const pitch = f.pitch * DEG, roll = f.roll * DEG;
  const fwd = [fx * Math.cos(pitch), Math.sin(pitch), fz * Math.cos(pitch)];
  const right0 = [Math.cos(f.heading * DEG), 0, Math.sin(f.heading * DEG)];
  const up0 = cross(right0, fwd);
  const right = [
    right0[0] * Math.cos(roll) - up0[0] * Math.sin(roll),
    right0[1] * Math.cos(roll) - up0[1] * Math.sin(roll),
    right0[2] * Math.cos(roll) - up0[2] * Math.sin(roll),
  ];
  const up = [
    up0[0] * Math.cos(roll) + right0[0] * Math.sin(roll),
    up0[1] * Math.cos(roll) + right0[1] * Math.sin(roll),
    up0[2] * Math.cos(roll) + right0[2] * Math.sin(roll),
  ];
  return { fwd, right, up };
}

function drawPlane(ctx, cam, f, time) {
  const { fwd, right, up } = planeBasis(f);
  const origin = [f.x, f.y, f.z];
  const at = (lx, ly, lz) => [
    origin[0] + right[0] * lx + up[0] * ly + fwd[0] * lz,
    origin[1] + right[1] * lx + up[1] * ly + fwd[1] * lz,
    origin[2] + right[2] * lx + up[2] * ly + fwd[2] * lz,
  ];
  const faces = [];
  const face = (pts, fill, depthBias = 0) => {
    const projected = projAll(cam, pts.map((p) => at(p[0], p[1], p[2])));
    if (!projected) return;
    const depth = projected.reduce((s, p) => s + p.depth, 0) / projected.length + depthBias;
    faces.push({ pts: projected, fill, depth });
  };

  const CREAM = '#f7ead2', CREAM_D = '#e2cda6', RED = '#c8402e', RED_D = '#9c2f21';
  // Fuselage as tapered sections from tail (z=-6.4) to nose (z=5.6).
  const sections = [
    [-6.4, 0.42, 0.55, 0.55], [-4.4, 0.78, 0.95, 0.42],
    [-1.6, 1.12, 1.28, 0.3], [1.2, 1.18, 1.32, 0.28],
    [3.4, 1.05, 1.16, 0.24], [5.2, 0.82, 0.92, 0.2], [5.9, 0.4, 0.5, 0.22],
  ];
  for (let i = 0; i < sections.length - 1; i++) {
    const [z0, w0, h0, y0] = sections[i];
    const [z1, w1, h1, y1] = sections[i + 1];
    face([[-w0, y0 + h0, z0], [w0, y0 + h0, z0], [w1, y1 + h1, z1], [-w1, y1 + h1, z1]], CREAM); // top
    face([[w0, y0 + h0, z0], [w0, y0 - h0, z0], [w1, y1 - h1, z1], [w1, y1 + h1, z1]], CREAM_D); // right
    face([[-w0, y0 - h0, z0], [-w0, y0 + h0, z0], [-w1, y1 + h1, z1], [-w1, y1 - h1, z1]], CREAM_D); // left
    face([[-w0, y0 - h0, z0], [w0, y0 - h0, z0], [w1, y1 - h1, z1], [-w1, y1 - h1, z1]], '#c9b18a'); // belly
    // Red cheatline along the flank.
    face([[w0 + 0.02, y0 + 0.12, z0], [w0 + 0.02, y0 - 0.34, z0],
      [w1 + 0.02, y1 - 0.34, z1], [w1 + 0.02, y1 + 0.12, z1]], RED, -0.05);
    face([[-w0 - 0.02, y0 - 0.34, z0], [-w0 - 0.02, y0 + 0.12, z0],
      [-w1 - 0.02, y1 + 0.12, z1], [-w1 - 0.02, y1 - 0.34, z1]], RED, -0.05);
  }
  // High wing with red tips, slight dihedral, flaps that droop when set.
  const flapDrop = f.flaps ? 0.55 : 0.06;
  for (const side of [1, -1]) {
    const tipY = 1.72, rootY = 1.42;
    face([[0.4 * side, rootY, 1.9], [8.6 * side, tipY, 1.35],
      [8.6 * side, tipY, -0.7], [0.4 * side, rootY, -0.55]], CREAM); // top
    face([[0.4 * side, rootY - 0.22, -0.55], [8.6 * side, tipY - 0.22, -0.7],
      [8.6 * side, tipY - 0.22 - flapDrop, -1.35], [0.4 * side, rootY - 0.22 - flapDrop, -1.2]], CREAM_D);
    face([[6.7 * side, tipY + 0.03, 1.42], [8.6 * side, tipY + 0.03, 1.35],
      [8.6 * side, tipY + 0.03, -0.7], [6.7 * side, tipY + 0.03, -0.62]], RED, -0.06);
    // Wing strut down to the fuselage.
    face([[3.4 * side, rootY - 0.1, 0.9], [3.7 * side, rootY - 0.1, 0.55],
      [0.95 * side, -0.7, 0.75], [0.8 * side, -0.7, 1.05]], '#8a7a5c');
  }
  // Tailplane and fin with a red flash.
  for (const side of [1, -1]) {
    face([[0.3 * side, 0.72, -5.2], [3.3 * side, 0.86, -5.5],
      [3.3 * side, 0.86, -6.7], [0.3 * side, 0.72, -6.6]], CREAM);
    face([[2.45 * side, 0.9, -5.45], [3.3 * side, 0.9, -5.5],
      [3.3 * side, 0.9, -6.7], [2.45 * side, 0.9, -6.65]], RED, -0.05);
  }
  face([[0, 0.7, -4.7], [0, 3.05, -5.9], [0, 3.0, -6.8], [0, 0.75, -6.7]], RED);
  face([[0.06, 1.5, -5.35], [0.06, 2.9, -6.0], [0.06, 2.86, -6.62], [0.06, 1.5, -6.35]], CREAM, -0.05);
  face([[-0.06, 2.9, -6.0], [-0.06, 1.5, -5.35], [-0.06, 1.5, -6.35], [-0.06, 2.86, -6.62]], CREAM, -0.05);
  // Canopy: tinted glass with a sky reflection streak.
  face([[-0.82, 1.35, 2.5], [0.82, 1.35, 2.5], [0.7, 2.05, 0.9], [-0.7, 2.05, 0.9]], 'rgba(64,140,190,0.88)');
  face([[-0.7, 2.05, 0.9], [0.7, 2.05, 0.9], [0.62, 1.8, -0.9], [-0.62, 1.8, -0.9]], 'rgba(96,168,214,0.9)');
  face([[-0.5, 1.42, 2.42], [-0.08, 1.42, 2.42], [-0.2, 1.98, 1.1], [-0.46, 1.98, 1.1]], 'rgba(230,248,255,0.75)', -0.08);
  // Cowling intakes.
  face([[0.45, -0.15, 5.85], [0.85, -0.15, 5.5], [0.85, -0.75, 5.5], [0.45, -0.75, 5.85]], '#33302c');
  face([[-0.85, -0.15, 5.5], [-0.45, -0.15, 5.85], [-0.45, -0.75, 5.85], [-0.85, -0.75, 5.5]], '#33302c');

  faces.sort((a, b) => b.depth - a.depth);
  for (const fc of faces) poly(ctx, fc.pts, fc.fill);

  // Landing gear: legs, spats and wheels, only when down.
  if (f.gear) {
    ctx.strokeStyle = '#4a4238';
    ctx.lineCap = 'round';
    for (const side of [1, -1]) {
      const hip = cam.project(...at(0.95 * side, -0.8, 1.5));
      const axle = cam.project(...at(1.55 * side, -2.35, 1.7));
      if (hip && axle) {
        ctx.lineWidth = Math.max(2, axle.scale * 0.42);
        ctx.beginPath(); ctx.moveTo(hip.x, hip.y); ctx.lineTo(axle.x, axle.y); ctx.stroke();
        ctx.fillStyle = '#26221e';
        ctx.beginPath();
        ctx.ellipse(axle.x, axle.y, 0.62 * axle.scale, 0.78 * axle.scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d8d2c4';
        ctx.beginPath();
        ctx.arc(axle.x, axle.y, 0.3 * axle.scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tailWheel = cam.project(...at(0, -0.15, -6.2));
    if (tailWheel) {
      ctx.fillStyle = '#26221e';
      ctx.beginPath();
      ctx.arc(tailWheel.x, tailWheel.y, 0.34 * tailWheel.scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineCap = 'butt';
  }

  // Propeller: translucent disc, two blurred blades, red spinner.
  const hub = cam.project(...at(0, 0.22, 6.15));
  if (hub) {
    const r = 2.3 * hub.scale;
    ctx.beginPath();
    ctx.ellipse(hub.x, hub.y, r, r * 0.96, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40,36,32,0.10)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,36,32,0.35)';
    ctx.lineWidth = Math.max(1, hub.scale * 0.16);
    ctx.stroke();
    for (let b = 0; b < 2; b++) {
      const a = f.propAngle + b * Math.PI;
      ctx.strokeStyle = 'rgba(52,42,34,0.55)';
      ctx.lineWidth = Math.max(2, hub.scale * 0.34);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hub.x - Math.cos(a) * r * 0.92, hub.y - Math.sin(a) * r * 0.92);
      ctx.lineTo(hub.x + Math.cos(a) * r * 0.92, hub.y + Math.sin(a) * r * 0.92);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, Math.max(2.5, 0.42 * hub.scale), 0, Math.PI * 2);
    ctx.fillStyle = RED;
    ctx.fill();
  }

  // Navigation lights, strobes and the red beacon: lit instruments' cousins.
  const light = (lx, ly, lz, colour, r) => {
    const p = cam.project(...at(lx, ly, lz));
    if (!p) return;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2);
    ctx.fillStyle = colour + '44'; ctx.fill();
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = colour; ctx.fill();
  };
  light(-8.6, 1.72, 0.3, '#ff3b30', 3.4);   // port red
  light(8.6, 1.72, 0.3, '#2ee66b', 3.4);   // starboard green
  if (Math.sin(time * 7) > 0.86) light(0, 0.8, -6.75, '#ffffff', 4);
  if (Math.sin(time * 4.4) > 0.2) light(0, 3.1, -6.1, '#ff3b30', 3);

  // Wingtip vapour in a hard turn, and speed streaks when fast.
  if (Math.abs(f.roll) > 34 && f.speed > 44) {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (const side of [1, -1]) {
      const tip = cam.project(...at(8.6 * side, 1.72, -0.6));
      const trail = cam.project(...at(8.6 * side, 1.72, -15));
      if (tip && trail) {
        ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.lineTo(trail.x, trail.y); ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
  }

  // Ground shadow: the pilot's height cue on final. Sized from the
  // aircraft's own screen scale, not the ground point's, so it stays a
  // shadow and never becomes a second, darker aeroplane.
  const groundY = Math.max(terrainHeight(f.x, f.z), 0);
  const shadow = cam.project(f.x + 6, groundY + 0.6, f.z + 3);
  const agl = f.y - groundY;
  if (shadow && agl < 220) {
    const s = Math.min(shadow.scale, 5.2) * clamp(1.25 - agl / 260, 0.55, 1.25);
    ctx.fillStyle = `rgba(20,40,30,${clamp(0.30 - agl * 0.0011, 0.04, 0.30)})`;
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, 9.5 * s, 2.4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// --- Cockpit ---------------------------------------------------------------
// Dashboard with lit round gauges, glareshield, pillars and the nose with
// its prop disc — drawn over the world when the pilot presses C.

function gauge(ctx, x, y, r, label, value01, text, colour = '#7dd3fc') {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#101c28'; ctx.fill();
  ctx.lineWidth = 2.4; ctx.strokeStyle = '#3d5a73'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r - 3, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(125,211,252,0.25)'; ctx.lineWidth = 1; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.strokeStyle = i % 5 === 0 ? '#e8f6ff' : '#7fa6c4';
    ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 7), y + Math.sin(a) * (r - 7));
    ctx.lineTo(x + Math.cos(a) * (r - 13), y + Math.sin(a) * (r - 13));
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(value01, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = colour; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(a) * (r - 11), y + Math.sin(a) * (r - 11));
  ctx.stroke(); ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(x, y, 3.6, 0, Math.PI * 2);
  ctx.fillStyle = '#e8f6ff'; ctx.fill();
  ctx.fillStyle = '#9fc6e2';
  ctx.font = '700 9.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r * 0.52);
  ctx.fillStyle = '#fde68a';
  ctx.font = '800 13px ui-monospace, monospace';
  ctx.fillText(text, x, y + r * 0.52 + 15);
}

function drawCockpit(ctx, w, h, f, time) {
  // Nose and prop disc ahead, low in the frame.
  const noseY = h * 0.78;
  ctx.fillStyle = '#c8402e';
  ctx.beginPath();
  ctx.moveTo(w * 0.40, h);
  ctx.quadraticCurveTo(w * 0.44, noseY, w * 0.5, noseY - 6);
  ctx.quadraticCurveTo(w * 0.56, noseY, w * 0.60, h);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(247,234,210,0.9)';
  ctx.beginPath();
  ctx.moveTo(w * 0.465, h);
  ctx.quadraticCurveTo(w * 0.48, noseY + 8, w * 0.5, noseY + 2);
  ctx.quadraticCurveTo(w * 0.52, noseY + 8, w * 0.535, h);
  ctx.closePath(); ctx.fill();
  const hubX = w / 2, hubY = noseY - 16, propR = h * 0.21;
  ctx.beginPath();
  ctx.ellipse(hubX, hubY, propR, propR * 0.98, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40,36,32,0.13)'; ctx.fill();
  ctx.strokeStyle = 'rgba(40,36,32,0.3)'; ctx.lineWidth = 2; ctx.stroke();
  for (let b = 0; b < 2; b++) {
    const a = f.propAngle + b * Math.PI;
    ctx.strokeStyle = 'rgba(52,42,34,0.8)';
    ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hubX - Math.cos(a) * propR * 0.94, hubY - Math.sin(a) * propR * 0.94);
    ctx.lineTo(hubX + Math.cos(a) * propR * 0.94, hubY + Math.sin(a) * propR * 0.94);
    ctx.stroke(); ctx.lineCap = 'butt';
  }
  ctx.beginPath(); ctx.arc(hubX, hubY, 13, 0, Math.PI * 2);
  ctx.fillStyle = '#c8402e'; ctx.fill();

  // Window pillars and glareshield.
  ctx.fillStyle = '#26313d';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(w * 0.075, 0); ctx.lineTo(w * 0.16, h * 0.72);
  ctx.lineTo(0, h * 0.78); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(w, 0); ctx.lineTo(w * 0.925, 0); ctx.lineTo(w * 0.84, h * 0.72);
  ctx.lineTo(w, h * 0.78); ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, w, h * 0.045);

  // Instrument panel: dark, lit, and proud of it.
  const panelY = h * 0.735;
  const panel = ctx.createLinearGradient(0, panelY, 0, h);
  panel.addColorStop(0, '#2b3a49');
  panel.addColorStop(0.12, '#1b2836');
  panel.addColorStop(1, '#101a26');
  ctx.fillStyle = panel;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, panelY + 26);
  ctx.quadraticCurveTo(w * 0.5, panelY - 30, w, panelY + 26);
  ctx.lineTo(w, h);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(125,211,252,0.35)';
  ctx.lineWidth = 1.6; ctx.stroke();

  const gy = h * 0.875, gr = h * 0.082;
  gauge(ctx, w * 0.155, gy, gr, 'AIRSPEED KT', f.speed * 1.944 / 220,
    String(Math.round(f.speed * 1.944)));
  // Artificial horizon in the middle.
  const hx = w * 0.315, hy = gy, hr = gr;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.clip();
  ctx.translate(hx, hy);
  ctx.rotate(-f.roll * DEG);
  const pitchPx = f.pitch * 2.1;
  ctx.fillStyle = '#3d8fd1'; ctx.fillRect(-hr * 1.6, -hr * 1.6 + pitchPx, hr * 3.2, hr * 1.6);
  ctx.fillStyle = '#8a5a33'; ctx.fillRect(-hr * 1.6, pitchPx, hr * 3.2, hr * 1.6);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-hr * 1.6, pitchPx - 1.2, hr * 3.2, 2.4);
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2);
  ctx.lineWidth = 2.4; ctx.strokeStyle = '#3d5a73'; ctx.stroke();
  ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hx - hr * 0.55, hy); ctx.lineTo(hx - hr * 0.18, hy);
  ctx.lineTo(hx - hr * 0.18, hy + 6);
  ctx.moveTo(hx + hr * 0.55, hy); ctx.lineTo(hx + hr * 0.18, hy);
  ctx.lineTo(hx + hr * 0.18, hy + 6);
  ctx.stroke(); ctx.lineCap = 'butt';
  ctx.fillStyle = '#9fc6e2'; ctx.font = '700 9.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', hx, hy + hr * 0.62);

  gauge(ctx, w * 0.475, gy, gr, 'ALTITUDE FT', (f.y * 3.281 % 1000) / 1000,
    String(Math.round(f.y * 3.281)));
  gauge(ctx, w * 0.635, gy, gr, 'HEADING', f.heading / 360,
    String(Math.round(f.heading)).padStart(3, '0') + '°', '#fbbf24');
  gauge(ctx, w * 0.795, gy, gr, 'RPM x100', f.throttle,
    String(Math.round(6 + f.throttle * 19)), '#4ade80');
  gauge(ctx, w * 0.925, gy, gr * 0.82, 'FUEL', f.fuel / 100,
    String(Math.round(f.fuel)), f.fuel < 15 ? '#ff6b5e' : '#7dd3fc');

  // Warning lamps row.
  const lamps = [
    ['STALL', f.stall, '#ff4b3e'],
    ['GEAR', f.gear, '#4ade80'],
    ['FLAPS', f.flaps, '#fbbf24'],
    ['FUEL', f.fuel < 15, '#ff6b5e'],
  ];
  lamps.forEach(([label, on, colour], i) => {
    const lx = w * 0.42 + i * w * 0.055, ly = h * 0.762;
    const lit = on && (label !== 'STALL' || Math.sin(time * 9) > -0.2);
    ctx.fillStyle = lit ? colour : 'rgba(90,110,130,0.4)';
    ctx.beginPath();
    ctx.roundRect(lx - 26, ly - 10, 52, 20, 5);
    ctx.fill();
    ctx.fillStyle = lit ? '#14202e' : '#5f7a92';
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, lx, ly + 0.5);
    ctx.textBaseline = 'alphabetic';
  });
}

// --- Scene assembly --------------------------------------------------------

export function drawScene(ctx, w, h, f, cam, time) {
  drawSky(ctx, w, h, cam, time);
  drawTerrain(ctx, w, h, cam);
  drawRunway(ctx, cam, f, time);
  drawLandmarks(ctx, cam, time);
  drawRings(ctx, cam, f, time);
  if (cam.mode === 'cockpit') drawCockpit(ctx, w, h, f, time);
  else drawPlane(ctx, cam, f, time);
}
