// main.js — Skyhaven Circuit glue: input (keyboard + mouse), the mission
// briefing/debrief flow, the frame loop, and a gentle autopilot that flies
// the backdrop behind the briefing card. The simulation, renderer, HUD and
// sound each live in their own module; this file only conducts.

import {
  createFlight, stepFlight, stepRollout, autopilotInput, clamp,
} from './sim.js'; // simulation, instructor autopilot, small helpers
import { makeCamera, drawScene } from './render.js';
import { drawHud } from './hud.js';
import { SoundKit } from './audio.js';
import { RUNWAY } from './world.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const briefing = document.getElementById('briefing');
const debrief = document.getElementById('debrief');
const toast = document.getElementById('toast');
const sound = new SoundKit();

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot'); // deterministic poses for screenshots

let missionId = 'rings';
let flight = createFlight(missionId);
let cameraMode = 'chase';
let playing = false;
let paused = false;
let endTimer = 0;
let lastRingCount = 0;
let lastPhase = 'flying';
let toastTimer = 0;

const keys = new Set();
const mouse = { x: 0, y: 0, active: false, seenAt: -99 };
let clock = 0;

function showToast(text) {
  toast.textContent = text;
  toast.classList.add('show');
  toastTimer = 1.6;
}

// --- Screenshot poses -------------------------------------------------------
// ?shot=cover|cockpit|ring|landing parks the Kestrel in a composed,
 // deterministic pose (fixed clock, no physics) so the maker's screenshots
// are real renders of exactly the game a pilot plays.
function poseForShot(name) {
  if (name === 'cover') {
    flight = createFlight('approach');
    Object.assign(flight, {
      x: -118, y: 224, z: 1560, heading: 352, pitch: 2.5, roll: -16,
      speed: 52, throttle: 0.82, fuel: 78, score: 2450, time: 96,
      message: 'Through the gold ring, then runway 36', messageAt: 94,
    });
    cameraMode = 'chase';
  } else if (name === 'cockpit') {
    flight = createFlight('approach');
    Object.assign(flight, {
      x: RUNWAY.x + 24, y: 196, z: 1560, heading: 358, pitch: -2, roll: 6,
      speed: 41, throttle: 0.48, fuel: 64, score: 1180, time: 54,
      gear: true, flaps: true,
      message: 'Gear down, flaps set — runway 36 ahead', messageAt: 52,
    });
    cameraMode = 'cockpit';
  } else if (name === 'ring') {
    flight = createFlight('rings');
    flight.rings[0].passed = true;
    flight.rings[1].passed = true;
    flight.nextRing = 2;
    Object.assign(flight, {
      x: 1046, y: 344, z: -1322, heading: 128, pitch: 1, roll: 26,
      speed: 56, throttle: 0.88, fuel: 71, score: 1980, time: 121, combo: 2,
      message: 'Ring 2/8  +760 — bank for the ridge ring', messageAt: 119,
    });
    cameraMode = 'chase';
  } else if (name === 'landing') {
    flight = createFlight('rings');
    flight.rings.forEach((r) => { r.passed = true; });
    flight.nextRing = flight.rings.length;
    Object.assign(flight, {
      x: RUNWAY.x + 30, y: 92, z: 880, heading: 357, pitch: -3.5, roll: -5,
      speed: 34, throttle: 0.34, fuel: 43, score: 6120, time: 238,
      gear: true, flaps: true,
      message: 'Short final — ease her onto the numbers', messageAt: 236,
    });
    cameraMode = 'chase';
  }
  flight.propAngle = 0.7;
  clock = flight.time;
  playing = true;
  briefing.hidden = true;
}

// --- Flight flow ------------------------------------------------------------

function launch(id) {
  missionId = id;
  flight = createFlight(id);
  cameraMode = 'chase';
  playing = true;
  paused = false;
  endTimer = 0;
  lastRingCount = 0;
  lastPhase = 'flying';
  clock = 0;
  briefing.hidden = true;
  debrief.hidden = true;
  sound.wake();
  showToast(`${flight.course.label} — good flying, pilot`);
}

function finishFlight() {
  const f = flight;
  const title = document.getElementById('debrief-title');
  const body = document.getElementById('debrief-body');
  const stats = document.getElementById('debrief-stats');
  document.getElementById('debrief-kicker').textContent =
    `${f.course.label.toUpperCase()} · DEBRIEF`;
  if (f.phase === 'landed' && f.touchdown?.belly) {
    title.textContent = 'Down, but bent';
    body.textContent = 'A belly landing on the strip. The club mechanic sends ' +
      'his regards, and an invoice. Gear down next time and she is yours again.';
  } else if (f.phase === 'landed') {
    title.textContent = f.touchdown.ringsDone ? 'Circuit complete!' : 'Home safe';
    body.textContent = f.message + (f.touchdown.ringsDone
      ? ` Landing +${f.touchdown.landing}, fuel bonus +${f.touchdown.fuelBonus},` +
        ` time bonus +${f.touchdown.timeBonus}.`
      : ' The rings are still out there whenever you fancy another go.');
  } else if (f.phase === 'ditched') {
    title.textContent = 'Swimming home';
    body.textContent = f.message + ' The Kestrel will be dried out by Thursday.';
  } else {
    title.textContent = 'The island wins this one';
    body.textContent = f.message + ' Walk away, learn, and fly the circuit again.';
  }
  const mins = Math.floor(f.time / 60), secs = Math.floor(f.time % 60);
  stats.innerHTML = [
    [f.score.toLocaleString('en-GB'), 'SCORE'],
    [`${f.nextRing}/${f.rings.length}`, 'RINGS'],
    [`${mins}:${String(secs).padStart(2, '0')}`, 'TIME'],
    [`${Math.round(f.fuel)}`, 'FUEL LEFT'],
  ].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  debrief.hidden = false;
  playing = false;
}

// --- Input ------------------------------------------------------------------

function pilotInput() {
  let roll = 0, pitch = 0, throttleDelta = 0;
  if (keys.has('arrowleft') || keys.has('a')) roll -= 1;
  if (keys.has('arrowright') || keys.has('d')) roll += 1;
  if (keys.has('arrowup')) pitch += 1;
  if (keys.has('arrowdown')) pitch -= 1;
  // Mouse steers like a yoke you pull toward where you want to go:
  // pointer above centre climbs, left/right banks. Keys add on top.
  if (mouse.active && clock - mouse.seenAt < 6) {
    roll += clamp(mouse.x * 1.5, -1, 1);
    pitch += clamp(-mouse.y * 1.35, -1, 1);
  }
  if (keys.has('w') || keys.has('shift')) throttleDelta += 1;
  if (keys.has('s') || keys.has('control')) throttleDelta -= 1;
  return {
    roll: clamp(roll, -1, 1),
    pitch: clamp(pitch, -1, 1),
    throttleDelta,
    brake: keys.has(' ') || keys.has('b'),
  };
}

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
    e.preventDefault();
  }
  if (e.repeat) return;
  keys.add(key);
  sound.wake();
  if (!playing) {
    if (key === '1') pickMission('rings');
    if (key === '2') pickMission('coast');
    if (key === '3') pickMission('approach');
    if (key === 'enter' && !briefing.hidden) launch(missionId);
    return;
  }
  if (key === 'f') {
    flight.flaps = !flight.flaps;
    showToast(flight.flaps ? 'Flaps down — slower, draggier, kinder' : 'Flaps up');
    sound.click();
  }
  if (key === 'g') {
    flight.gear = !flight.gear;
    showToast(flight.gear ? 'Gear down — three greens' : 'Gear up');
    sound.click();
  }
  if (key === 'c') {
    cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
    showToast(cameraMode === 'cockpit' ? 'Cockpit view' : 'Chase view');
  }
  if (key === 'p') paused = !paused;
  if (key === 'm') {
    sound.setMuted(!sound.muted);
    showToast(sound.muted ? 'Sound off' : 'Sound on');
  }
  if (key === 'r') launch(missionId);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = ((e.clientY - rect.top) / rect.height) * 2 - 1;
  mouse.active = true;
  mouse.seenAt = clock;
});
canvas.addEventListener('pointerdown', () => sound.wake());
// Mouse wheel trims the throttle, for pilots who fly one-handed.
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (playing) flight.throttle = clamp(flight.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: false });

// --- Briefing buttons -------------------------------------------------------

const missionButtons = [...document.querySelectorAll('.mission')];
const launchButton = document.getElementById('launch');
function pickMission(id) {
  missionId = id;
  missionButtons.forEach((b) => b.classList.toggle('picked', b.dataset.mission === id));
  const names = { rings: 'Ring Run', coast: 'Coast Patrol', approach: 'Final Approach' };
  launchButton.textContent = `Take off — ${names[id]}`;
  sound.click();
}
missionButtons.forEach((b) => {
  b.addEventListener('click', () => { sound.wake(); pickMission(b.dataset.mission); });
  b.addEventListener('dblclick', () => launch(b.dataset.mission));
});
launchButton.addEventListener('click', () => launch(missionId));
document.getElementById('again').addEventListener('click', () => launch(missionId));
document.getElementById('tomenu').addEventListener('click', () => {
  debrief.hidden = true;
  briefing.hidden = false;
  flight = createFlight(missionId);
  playing = false;
  clock = 0;
});
pickMission('rings');

// --- Frame loop -------------------------------------------------------------

let previous = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - previous) / 1000, 0, 0.05);
  previous = now;
  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) toast.classList.remove('show');
  }

  if (shotMode) {
    // Frozen, composed, deterministic: render the pose exactly as set.
    const cam = makeCamera(flight, cameraMode, W, H, clock);
    drawScene(ctx, W, H, flight, cam, clock);
    drawHud(ctx, W, H, flight, cam, clock, { cockpit: cameraMode === 'cockpit' });
    return;
  }

  if (!paused) {
    clock += dt;
    if (playing) {
      const input = pilotInput();
      if (flight.phase === 'flying') stepFlight(flight, input, dt);
      else if (flight.phase === 'landed') stepRollout(flight, input, dt);

      if (flight.nextRing !== lastRingCount) {
        lastRingCount = flight.nextRing;
        sound.ringChime(flight.combo);
      }
      if (flight.phase !== lastPhase) {
        if (flight.phase === 'landed') {
          sound.touchdown((flight.touchdown?.sink ?? -3) > -2.2);
        } else if (flight.phase !== 'flying') sound.thud();
        lastPhase = flight.phase;
      }
      if (flight.phase !== 'flying') {
        endTimer += dt;
        const stopped = flight.phase !== 'landed' || flight.speed < 2.5;
        if ((flight.phase === 'landed' && stopped && endTimer > 1.4) ||
            (flight.phase !== 'landed' && endTimer > 1.8)) {
          finishFlight();
        }
      }
    } else {
      // Briefing backdrop: the instructor flies, resetting after landing.
      if (flight.phase === 'flying') stepFlight(flight, autopilotInput(flight), dt);
      else {
        endTimer += dt;
        if (endTimer > 2.5) { flight = createFlight(missionId); endTimer = 0; }
      }
    }
  }

  const cam = makeCamera(flight, cameraMode, W, H, clock);
  drawScene(ctx, W, H, flight, cam, clock);
  if (playing || shotMode) {
    drawHud(ctx, W, H, flight, cam, clock, {
      cockpit: cameraMode === 'cockpit', paused,
    });
  }
  sound.update(flight, playing && flight.phase === 'flying' && !paused);
}

if (shotMode) poseForShot(shotMode);
requestAnimationFrame(frame);
