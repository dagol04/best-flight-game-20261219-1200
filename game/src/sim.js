// sim.js — the Kestrel's flight model and the sortie rules. Pure state
// stepping: main.js feeds it pilot inputs, render.js/hud.js read it.
// Units are metres, metres/second and degrees, converted for the HUD.

import { COURSES, RUNWAY, terrainHeight, isOnRunway } from './world.js';

const DEG = Math.PI / 180;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const wrapDeg = (d) => ((d % 360) + 360) % 360;
// Shortest signed turn from one heading to another, in (-180, 180].
export function headingDelta(from, to) {
  return ((to - from + 540) % 360) - 180;
}

export function createFlight(missionId) {
  const course = COURSES[missionId];
  const s = course.start;
  return {
    missionId, course,
    x: s.x, y: s.y, z: s.z,
    heading: s.heading, pitch: 0, roll: 0,
    speed: s.speed, throttle: 0.62,
    vy: 0, fuel: course.fuel, damage: 0,
    flaps: false, gear: false,
    rings: course.rings.map((r) => ({ ...r, passed: false })),
    nextRing: 0, score: 0, time: 0,
    phase: 'flying',           // flying | landed | crashed | ditched
    message: '', messageAt: -9,
    stall: false, warning: '',
    windFrom: 285, windSpeed: course.wind,
    touchdown: null, bestCombo: 0, combo: 0,
    propAngle: 0, shake: 0,
  };
}

function say(f, text) { f.message = text; f.messageAt = f.time; }

// One physics step. input: {pitch, roll} in [-1,1] (positive pitch = nose
// up, positive roll = bank right), throttleDelta in [-1,1], brake bool.
export function stepFlight(f, input, dt) {
  if (f.phase !== 'flying') return;
  f.time += dt;
  f.propAngle += dt * (6 + f.throttle * 46);

  // --- Controls answer at every speed, but sluggishly when slow. ---
  const authority = clamp(f.speed / 42, 0.35, 1.15);
  const targetRoll = input.roll * 62;
  f.roll += clamp(targetRoll - f.roll, -95 * dt * authority, 95 * dt * authority);
  const targetPitch = input.pitch * 24;
  f.pitch += clamp(targetPitch - f.pitch, -38 * dt * authority, 38 * dt * authority);

  // --- Throttle, fuel and the engine that quits without either. ---
  f.throttle = clamp(f.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  const engineOn = f.fuel > 0;
  // A full tank is roughly eight minutes at cruise: enough for the whole
  // circuit with a margin, not enough to sightsee forever.
  if (engineOn) f.fuel = Math.max(0, f.fuel - dt * (0.05 + f.throttle * 0.16));
  const thrust = engineOn ? f.throttle * 13.5 : 0;

  // --- Energy: thrust fights drag; climbing trades speed for height. ---
  const flapDrag = f.flaps ? 1.6 : 0;
  const gearDrag = f.gear ? 0.9 : 0;
  const drag = 0.0026 * f.speed * f.speed + flapDrag + gearDrag +
    Math.abs(f.roll) * 0.012;
  const gravityAlongPath = 9.81 * Math.sin(f.pitch * DEG);
  f.speed = clamp(f.speed + (thrust - drag - gravityAlongPath) * dt, 0, 118);

  // --- Stall: too slow and too nose-high and the wing lets go. ---
  const stallSpeed = f.flaps ? 21 : 26;
  f.stall = f.speed < stallSpeed && f.pitch > 4;
  const sink = f.stall ? 13 : Math.max(0, (stallSpeed + 6 - f.speed)) * 0.55;

  // --- Turn coordination: bank makes the turn, speed sets its rate. ---
  const turnRate = (9.81 * Math.tan(f.roll * DEG)) / Math.max(f.speed, 18);
  f.heading = wrapDeg(f.heading + turnRate / DEG * dt);

  // --- Move through the air, plus a gusty crosswind near the ground. ---
  const gust = Math.sin(f.time * 0.7) * 0.4 + Math.sin(f.time * 1.9 + 2) * 0.25;
  // Wind is quoted in knots on the HUD; the air moves in metres/second.
  const wind = f.windSpeed * 0.514 * (1 + gust * 0.35);
  const windX = Math.sin((f.windFrom + 180) * DEG) * wind;
  const windZ = -Math.cos((f.windFrom + 180) * DEG) * wind;
  const fx = Math.sin(f.heading * DEG), fz = -Math.cos(f.heading * DEG);
  f.vy = f.speed * Math.sin(f.pitch * DEG) - sink;
  f.x += (fx * f.speed * Math.cos(f.pitch * DEG) + windX) * dt;
  f.z += (fz * f.speed * Math.cos(f.pitch * DEG) + windZ) * dt;
  f.y += f.vy * dt;
  f.shake = f.stall ? 1 : Math.max(0, f.shake - dt * 2.2);

  f.warning = f.stall ? 'STALL — nose down, add power'
    : f.fuel <= 0 ? 'ENGINE OUT — glide her home'
    : f.fuel < 12 ? 'LOW FUEL'
    : '';

  checkRings(f);
  checkGround(f, input);
}

function checkRings(f) {
  const ring = f.rings[f.nextRing];
  if (!ring) return;
  const dx = f.x - ring.x, dy = f.y - ring.y, dz = f.z - ring.z;
  const dist = Math.hypot(dx, dy, dz);
  // Passing means crossing the ring's plane inside its radius, roughly
  // along the course direction — brushing the rim still counts, kindly.
  const along = dx * Math.sin(ring.heading * DEG) - dz * Math.cos(ring.heading * DEG);
  // And it must be flown through in the course direction, not brushed
  // sideways or backwards on the way somewhere else.
  const facing = Math.cos(headingDelta(f.heading, ring.heading) * DEG);
  if (Math.abs(along) < 26 && dist < ring.radius + 6 && facing > 0.25) {
    ring.passed = true;
    f.nextRing++;
    f.combo++;
    f.bestCombo = Math.max(f.bestCombo, f.combo);
    const centred = 1 - dist / (ring.radius + 6);
    const points = 400 + Math.round(centred * 350) + (f.combo - 1) * 60;
    f.score += points;
    f.ringFlash = f.time;
    say(f, f.nextRing >= f.rings.length
      ? `Last ring +${points} — now land on runway 36`
      : `Ring ${f.nextRing}/${f.rings.length}  +${points}`);
  }
}

function checkGround(f, input) {
  const ground = terrainHeight(f.x, f.z);
  const gearHeight = f.gear ? 2.1 : 1.1;
  if (f.y > ground + gearHeight) return;

  const onStrip = isOnRunway(f.x, f.z);
  const aligned = Math.abs(headingDelta(f.heading, 0)) < 26 ||
    Math.abs(headingDelta(f.heading, 180)) < 26;
  const gentle = f.vy > -4.2 && Math.abs(f.roll) < 14;

  if (ground < 1 && !onStrip) {
    f.phase = 'ditched';
    f.y = 1.2;
    say(f, 'Ditched in the bay. The harbour launch is on its way.');
    return;
  }
  if (onStrip && aligned && f.gear && gentle && f.speed < 58) {
    // A landing. Score it like a club instructor would: sink, centreline,
    // speed and whether the rings were done first.
    const centre = 1 - Math.abs(f.x - RUNWAY.x) / RUNWAY.halfWidth;
    const softness = clamp(1 + f.vy / 4.2, 0, 1);
    const pace = clamp(1 - Math.abs(f.speed - 30) / 30, 0, 1);
    const landing = Math.round(500 + 700 * softness + 450 * centre + 350 * pace);
    const ringsDone = f.nextRing >= f.rings.length;
    const fuelBonus = Math.round(f.fuel * 6);
    const timeBonus = Math.max(0, Math.round(900 - f.time * 2.2));
    f.score += landing + (ringsDone ? fuelBonus + timeBonus : 0);
    f.touchdown = { sink: f.vy, centre, landing, fuelBonus, timeBonus, ringsDone };
    f.phase = 'landed';
    f.y = RUNWAY.elevation + gearHeight;
    f.pitch = 0; f.roll = 0;
    say(f, softness > 0.82 ? 'Greased it on. The clubhouse applauds.'
      : softness > 0.5 ? 'Firm, but fair. She is home.'
      : 'That one rattled the fillings — but she is home.');
    return;
  }
  if (onStrip && !f.gear && gentle && f.speed < 52) {
    f.phase = 'landed';
    f.damage = Math.min(100, f.damage + 55);
    f.score = Math.max(0, f.score - 600);
    f.touchdown = { sink: f.vy, centre: 0.5, landing: 0, belly: true, ringsDone: false };
    f.y = RUNWAY.elevation + 1.1;
    say(f, 'Belly landing! Gear next time — the prop is a banana now.');
    return;
  }
  if (!onStrip && ground < 42 && f.gear && gentle && f.speed < 48) {
    // A rough-field arrival on the flat: bent, embarrassed, alive.
    f.phase = 'landed';
    f.damage = Math.min(100, f.damage + 30);
    f.score = Math.max(0, f.score - 350);
    f.touchdown = { sink: f.vy, centre: 0, landing: 0, rough: true, ringsDone: false };
    f.y = ground + gearHeight;
    f.pitch = 0; f.roll = 0;
    say(f, 'Down in the rough beside the strip. The sheep are unimpressed.');
    return;
  }
  // Anything else is a crash, with the cause named plainly.
  f.phase = 'crashed';
  f.damage = 100;
  f.y = Math.max(ground + 1, 1);
  say(f, !onStrip ? 'Into the hillside. The island keeps its secrets.'
    : !aligned ? 'Sideways off the strip. Runways prefer straight lines.'
    : f.speed >= 58 ? 'Too fast, too far — through the fence at the end.'
    : 'Heavy arrival. The Kestrel folds her wings.');
}

// Rollout after touchdown: bleed speed with brakes, stay on the centreline
// roughly, and stop. Returns true once fully stopped.
export function stepRollout(f, input, dt) {
  if (f.phase !== 'landed') return false;
  f.propAngle += dt * 4;
  const decel = input.brake ? 7.5 : 2.6;
  f.speed = Math.max(0, f.speed - decel * dt);
  f.throttle = Math.max(0, f.throttle - dt * 1.4);
  f.x += Math.sin(f.heading * DEG) * f.speed * dt;
  f.z += -Math.cos(f.heading * DEG) * f.speed * dt;
  f.y = Math.max(terrainHeight(f.x, f.z), RUNWAY.elevation) +
    (f.gear ? 2.1 : 1.1);
  return f.speed <= 0.05;
}

// Where the pilot should look next: the next ring, else the runway
// threshold. Used by the HUD target marker and the minimap.
export function nextTarget(f) {
  const ring = f.rings[f.nextRing];
  if (ring) return { x: ring.x, y: ring.y, z: ring.z, label: `RING ${f.nextRing + 1}` };
  return { x: RUNWAY.x, y: RUNWAY.elevation + 6, z: RUNWAY.zSouth - 160, label: 'RWY 36' };
}

// The club instructor: a simple autopilot that flies the whole circuit
// hands-off behind the briefing card. It doubles as a standing proof that
// every course can be flown and landed with the controls a pilot has.
export function autopilotInput(f) {
  let target = nextTarget(f);
  const onFinal = f.nextRing >= f.rings.length;
  // Once over the strip, aim down its length rather than back at the
  // threshold point, so the instructor flares instead of turning around.
  if (onFinal && f.z < RUNWAY.zSouth + 500 && Math.abs(f.x - RUNWAY.x) < 260) {
    target = { x: RUNWAY.x, y: RUNWAY.elevation + 4, z: -240 };
  }
  const bearing = (Math.atan2(target.x - f.x, -(target.z - f.z)) / DEG + 360) % 360;
  // On final, add a centreline correction: the crosswind would otherwise
  // set the Kestrel down in the rough beside the strip, every time.
  const centreline = onFinal ? clamp((RUNWAY.x - f.x) / 6, -26, 26) : 0;
  const turn = headingDelta(f.heading, bearing) + centreline;
  const dist = Math.hypot(target.x - f.x, target.z - f.z);
  const wantAlt = !onFinal ? target.y
    : f.z < RUNWAY.zSouth + 60 ? RUNWAY.elevation + 0.5
    : clamp(17 + Math.max(f.z - RUNWAY.zSouth, 0) * 0.085, 18, 190);
  if (onFinal && dist < 1300) { f.gear = true; f.flaps = true; }
  const cruise = onFinal && dist < 1400 ? 38 : 55;
  // Steeper on the glidepath, then a flare in the last few metres so the
  // touchdown sink stays in the "greased it" band.
  const pitchFloor = !onFinal ? -0.5 : f.y < 30 ? -0.12 : -0.42;
  return {
    roll: onFinal ? clamp(turn / 20, -0.7, 0.7) : clamp(turn / 42, -0.85, 0.85),
    pitch: clamp((wantAlt - f.y) / 85, pitchFloor, 0.65),
    throttleDelta: f.speed < cruise - 2 ? 0.7 : f.speed > cruise + 7 ? -0.7 : 0,
    brake: false,
  };
}

export function altitudeFt(f) { return Math.max(0, f.y * 3.28084); }
export function speedKnots(f) { return f.speed * 1.94384; }
export function verticalFpm(f) { return f.vy * 196.85; }
