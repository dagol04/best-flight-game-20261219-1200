// hud.js — the glass in front of the pilot: compass tape, speed and
// altitude tapes, artificial horizon, engine/fuel bars, minimap and the
// target marker. Everything the brief asked for — altitude, speed and
// heading — is readable at a glance, even shrunk into a contact sheet.

import { RUNWAY, terrainHeight } from './world.js';
import {
  clamp, headingDelta, nextTarget, altitudeFt, speedKnots, verticalFpm,
} from './sim.js';

const DEG = Math.PI / 180;
const PANEL = 'rgba(8,30,50,0.62)';
const EDGE = 'rgba(125,211,252,0.55)';
const INK = '#eaf6ff';
const DIM = '#9fc6e2';
const GOLD = '#fbbf24';

function panel(ctx, x, y, w, h, r = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function label(ctx, text, x, y, size = 11, colour = DIM, align = 'center') {
  ctx.fillStyle = colour;
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
}

function value(ctx, text, x, y, size = 26, colour = INK, align = 'center') {
  ctx.fillStyle = colour;
  ctx.font = `800 ${size}px ui-monospace, SFMono-Regular, monospace`;
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
}

// Compass tape across the top, with the target bearing bug in gold.
function drawCompass(ctx, w, f) {
  const cw = Math.min(520, w * 0.46), cx = w / 2 - cw / 2, cy = 14;
  panel(ctx, cx, cy, cw, 46);
  const pxPerDeg = cw / 110;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(cx + 3, cy + 3, cw - 6, 40, 8); ctx.clip();
  for (let d = -60; d <= 60; d += 5) {
    const heading = Math.round((f.heading + d) / 5) * 5;
    const off = headingDelta(f.heading, ((heading % 360) + 360) % 360);
    const x = w / 2 + off * pxPerDeg;
    const major = ((heading % 30) + 360) % 30 === 0;
    ctx.strokeStyle = major ? INK : DIM;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, cy + 30);
    ctx.lineTo(x, cy + (major ? 18 : 24));
    ctx.stroke();
    if (major) {
      const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      const norm = ((heading % 360) + 360) % 360;
      label(ctx, names[norm] || String(norm / 10).padStart(2, '0'),
        x, cy + 15, 12, names[norm] ? GOLD : INK);
    }
  }
  // Target bug.
  const target = nextTarget(f);
  const bearing = (Math.atan2(target.x - f.x, -(target.z - f.z)) / DEG + 360) % 360;
  const bugOff = clamp(headingDelta(f.heading, bearing), -54, 54);
  const bx = w / 2 + bugOff * pxPerDeg;
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(bx - 7, cy + 42); ctx.lineTo(bx + 7, cy + 42); ctx.lineTo(bx, cy + 32);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // Centre caret + digital heading.
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 8, cy + 2); ctx.lineTo(w / 2 + 8, cy + 2); ctx.lineTo(w / 2, cy + 12);
  ctx.closePath(); ctx.fill();
  value(ctx, String(Math.round(f.heading) % 360).padStart(3, '0') + '°',
    w / 2, cy + 66, 21, GOLD);
}

// Vertical tape (speed left, altitude right) with a boxed current value.
function drawTape(ctx, x, y, hgt, current, step, title, unit, colour) {
  const wdt = 86;
  panel(ctx, x, y, wdt, hgt);
  label(ctx, title, x + wdt / 2, y + 18, 10.5);
  const midY = y + hgt / 2;
  const pxPerUnit = (hgt - 70) / (step * 6);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 24, wdt - 6, hgt - 48, 7); ctx.clip();
  const first = Math.floor((current - step * 3.4) / step) * step;
  for (let v = first; v < current + step * 3.6; v += step) {
    if (v < 0) continue;
    const yy = midY - (v - current) * pxPerUnit;
    ctx.strokeStyle = DIM; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x + 12, yy); ctx.lineTo(x + 26, yy);
    ctx.moveTo(x + wdt - 26, yy); ctx.lineTo(x + wdt - 12, yy);
    ctx.stroke();
    if (Math.abs(v - current) > step * 0.62 && yy > y + 36 && yy < y + hgt - 30) {
      value(ctx, String(Math.round(v)), x + wdt / 2, yy + 5, 14, DIM);
    }
  }
  ctx.restore();
  // Current value box.
  ctx.beginPath();
  ctx.roundRect(x + 6, midY - 19, wdt - 12, 38, 8);
  ctx.fillStyle = 'rgba(6,24,42,0.92)'; ctx.fill();
  ctx.strokeStyle = colour; ctx.lineWidth = 1.8; ctx.stroke();
  value(ctx, String(Math.round(current)), x + wdt / 2, midY + 2, 25, INK);
  label(ctx, unit, x + wdt / 2, midY + 15, 9, colour);
}

function drawHorizon(ctx, x, y, r, f) {
  panel(ctx, x - r - 12, y - r - 26, (r + 12) * 2, (r + 12) * 2 + 14, 12);
  label(ctx, 'ATTITUDE', x, y - r - 9, 10);
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-f.roll * DEG);
  const pitchPx = clamp(f.pitch, -30, 30) * 1.7;
  ctx.fillStyle = '#3d8fd1';
  ctx.fillRect(-r * 1.7, -r * 1.7 + pitchPx, r * 3.4, r * 1.7);
  ctx.fillStyle = '#8a5a33';
  ctx.fillRect(-r * 1.7, pitchPx, r * 3.4, r * 1.7);
  ctx.fillStyle = '#fff';
  ctx.fillRect(-r * 1.7, pitchPx - 1.1, r * 3.4, 2.2);
  for (const p of [-20, -10, 10, 20]) {
    const yy = pitchPx - p * 1.7;
    ctx.fillRect(-r * 0.34, yy - 1, r * 0.68, 2);
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = EDGE; ctx.lineWidth = 1.4; ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = GOLD; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.62, y); ctx.lineTo(x - r * 0.2, y); ctx.lineTo(x - r * 0.2, y + 7);
  ctx.moveTo(x + r * 0.62, y); ctx.lineTo(x + r * 0.2, y); ctx.lineTo(x + r * 0.2, y + 7);
  ctx.stroke(); ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2);
  ctx.fillStyle = GOLD; ctx.fill();
}

function bar(ctx, x, y, wdt, frac, colour, text) {
  ctx.beginPath();
  ctx.roundRect(x, y, wdt, 13, 6);
  ctx.fillStyle = 'rgba(10,36,58,0.85)'; ctx.fill();
  ctx.strokeStyle = EDGE; ctx.lineWidth = 1; ctx.stroke();
  if (frac > 0.01) {
    ctx.beginPath();
    ctx.roundRect(x + 1.5, y + 1.5, (wdt - 3) * clamp(frac, 0, 1), 10, 5);
    ctx.fillStyle = colour; ctx.fill();
  }
  label(ctx, text, x + wdt + 8, y + 11, 11, INK, 'left');
}

// Minimap: island outline, runway, rings, and the Kestrel as an arrow.
function drawMinimap(ctx, x, y, size, f, time) {
  panel(ctx, x, y, size, size + 24, 12);
  label(ctx, 'SKYHAVEN', x + size / 2, y + 17, 10.5);
  const mx = x + size / 2, my = y + 24 + size / 2;
  const scale = (size / 2 - 8) / 2500;
  const px = (wx) => mx + wx * scale;
  const pz = (wz) => my + wz * scale;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 4, y + 22, size - 8, size - 4, 9); ctx.clip();
  ctx.fillStyle = '#1d6f92';
  ctx.fillRect(x, y + 20, size, size);
  // Island blob from the real heightfield, sampled coarsely once per frame
  // is wasteful; a fixed blobby path reads the same at this size.
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const rr = 2050 + Math.sin(a * 3 + 1.2) * 260 + Math.cos(a * 5) * 150;
    const wx = Math.cos(a) * rr * 1.08, wz = Math.sin(a) * rr * 0.94;
    if (i === 0) ctx.moveTo(px(wx), pz(wz)); else ctx.lineTo(px(wx), pz(wz));
  }
  ctx.closePath();
  ctx.fillStyle = '#5da85e'; ctx.fill();
  ctx.strokeStyle = '#eed69c'; ctx.lineWidth = 3; ctx.stroke();
  // Runway.
  ctx.strokeStyle = '#2b3138'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px(RUNWAY.x), pz(RUNWAY.zSouth));
  ctx.lineTo(px(RUNWAY.x), pz(RUNWAY.zNorth));
  ctx.stroke(); ctx.lineCap = 'butt';
  // Rings.
  f.rings.forEach((ring, i) => {
    const isNext = i === f.nextRing;
    ctx.beginPath();
    ctx.arc(px(ring.x), pz(ring.z), isNext ? 6 + Math.sin(time * 5) * 1.6 : 4.4, 0, Math.PI * 2);
    ctx.fillStyle = ring.passed ? '#4ade80' : isNext ? GOLD : 'rgba(45,212,191,0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,24,42,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
  });
  // The Kestrel.
  ctx.save();
  ctx.translate(px(f.x), pz(f.z));
  ctx.rotate(f.heading * DEG);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#c8402e'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.4); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  // North arrow.
  label(ctx, 'N', x + size - 14, y + 38, 12, GOLD);
  ctx.restore();
}

export function drawHud(ctx, w, h, f, cam, time, opts = {}) {
  ctx.textBaseline = 'alphabetic';
  drawCompass(ctx, w, f);
  const tapeY = h * 0.30, tapeH = h * 0.40;
  drawTape(ctx, 16, tapeY, tapeH, speedKnots(f), 20, 'SPEED', 'KNOTS', '#7dd3fc');
  drawTape(ctx, w - 102, tapeY, tapeH, altitudeFt(f), 200, 'ALTITUDE', 'FEET', '#4ade80');
  // Vertical speed beside the minimap, clear of the altitude tape.
  const vs = verticalFpm(f);
  if (!opts.cockpit) {
    panel(ctx, w - 300, h - 224, 92, 52);
    label(ctx, 'VERT FT/MIN', w - 254, h - 206, 9);
    value(ctx, (vs >= 0 ? '+' : '') + Math.round(vs / 10) * 10,
      w - 254, h - 182, 19, vs < -700 ? '#ff8a7a' : INK);
  }

  // In the cockpit the panel's own gauges do this work; the glass stays
  // clean so the lit instruments are what the pilot reads.
  if (!opts.cockpit) drawHorizon(ctx, 92, h - 104, 54, f);
  // Engine cluster beside the horizon (chase view only, as above).
  if (!opts.cockpit) {
  const ex = 176, ey = h - 158;
  panel(ctx, ex - 12, ey - 24, 238, 118, 12);
  label(ctx, 'ENGINE · KESTREL 180', ex + 107, ey - 7, 10);
  bar(ctx, ex, ey + 4, 128, f.throttle, '#4ade80',
    `THR ${Math.round(f.throttle * 100)}%`);
  bar(ctx, ex, ey + 28, 128, f.fuel / 100, f.fuel < 15 ? '#ff6b5e' : GOLD,
    `FUEL ${Math.round(f.fuel)}`);
  bar(ctx, ex, ey + 52, 128, 1 - f.damage / 100,
    f.damage > 40 ? '#ff6b5e' : '#7dd3fc', `HULL ${Math.round(100 - f.damage)}%`);
  const flags = [
    f.gear ? 'GEAR ▼' : 'GEAR ▲',
    f.flaps ? 'FLAPS ▼' : 'FLAPS ▲',
    `WIND ${f.windFrom}°/${f.windSpeed}kt`,
  ].join('   ');
  label(ctx, flags, ex + 107, ey + 84, 11.5, f.gear ? '#4ade80' : DIM);

  drawMinimap(ctx, w - 196, h - 224, 180, f, time);
  }

  // Mission card, top-left: score, rings, clock.
  panel(ctx, 16, 14, 238, 92, 12);
  label(ctx, f.course.label.toUpperCase(), 32, 38, 11, GOLD, 'left');
  value(ctx, String(f.score).padStart(6, '0'), 32, 70, 29, INK, 'left');
  const mins = Math.floor(f.time / 60), secs = Math.floor(f.time % 60);
  label(ctx, `RINGS ${f.nextRing}/${f.rings.length}   ·   ${mins}:${String(secs).padStart(2, '0')}` +
    (f.combo > 1 ? `   ·   COMBO ×${f.combo}` : ''), 32, 93, 12, DIM, 'left');

  // Target marker projected into the world, clamped to the screen edge.
  if (f.phase === 'flying') {
    const target = nextTarget(f);
    const dist = Math.hypot(target.x - f.x, target.y - f.y, target.z - f.z);
    const p = cam.project(target.x, target.y, target.z);
    let mx, my, onScreen = false;
    if (p) {
      mx = clamp(p.x, 130, w - 130);
      my = clamp(p.y, 120, h - 250);
      onScreen = mx === p.x && my === p.y;
    } else {
      const bearing = (Math.atan2(target.x - f.x, -(target.z - f.z)) / DEG + 360) % 360;
      const rel = headingDelta(f.heading, bearing);
      mx = clamp(w / 2 + rel * 6, 130, w - 130);
      my = 150;
    }
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.6;
    ctx.strokeRect(-11, -11, 22, 22);
    ctx.restore();
    ctx.beginPath(); ctx.arc(mx, my, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = GOLD; ctx.fill();
    if (!onScreen) {
      // Edge arrow pointing the way to turn.
      const rel = headingDelta(f.heading,
        (Math.atan2(target.x - f.x, -(target.z - f.z)) / DEG + 360) % 360);
      ctx.fillStyle = GOLD;
      ctx.save();
      ctx.translate(mx, my - 30);
      ctx.rotate(clamp(rel, -90, 90) * DEG);
      ctx.beginPath();
      ctx.moveTo(0, -10); ctx.lineTo(7, 6); ctx.lineTo(-7, 6);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    panel(ctx, mx - 62, my + 20, 124, 34, 8);
    label(ctx, target.label, mx, my + 35, 10, GOLD);
    value(ctx, dist > 950 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`,
      mx, my + 50, 14, INK);
  }

  // Flight-path marker at centre: where the nose is actually going.
  if (!opts.cockpit) {
    ctx.strokeStyle = 'rgba(125,211,252,0.9)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(w / 2, h / 2 - 26, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w / 2 - 22, h / 2 - 26); ctx.lineTo(w / 2 - 10, h / 2 - 26);
    ctx.moveTo(w / 2 + 10, h / 2 - 26); ctx.lineTo(w / 2 + 22, h / 2 - 26);
    ctx.moveTo(w / 2, h / 2 - 36); ctx.lineTo(w / 2, h / 2 - 45);
    ctx.stroke();
  }

  // Radio-style message line and warnings.
  if (f.message && time - f.messageAt < 4.2) {
    ctx.font = '800 19px system-ui, sans-serif';
    const tw = ctx.measureText(f.message).width;
    const my = opts.cockpit ? h * 0.665 : h - 64;
    panel(ctx, w / 2 - tw / 2 - 18, my, tw + 36, 40, 999);
    label(ctx, f.message, w / 2, my + 26, 19, '#fde68a');
  }
  if (f.warning && f.phase === 'flying' && Math.sin(time * 8) > -0.55) {
    ctx.font = '900 24px system-ui, sans-serif';
    const tw = ctx.measureText(f.warning).width;
    ctx.beginPath();
    ctx.roundRect(w / 2 - tw / 2 - 20, 104, tw + 40, 42, 10);
    ctx.fillStyle = 'rgba(120,18,10,0.82)'; ctx.fill();
    ctx.strokeStyle = '#ff8a7a'; ctx.lineWidth = 1.6; ctx.stroke();
    label(ctx, f.warning, w / 2, 132, 24, '#ffe1da');
  }
  if (opts.paused) {
    ctx.fillStyle = 'rgba(6,24,42,0.45)';
    ctx.fillRect(0, 0, w, h);
    value(ctx, 'PAUSED', w / 2, h / 2, 54, GOLD);
    label(ctx, 'Press P to keep flying', w / 2, h / 2 + 34, 17, INK);
  }
  void terrainHeight;
}
