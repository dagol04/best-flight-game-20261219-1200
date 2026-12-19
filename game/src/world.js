// world.js — Skyhaven island: terrain height field, runway, ring courses
// and the fixed landmarks. Everything is procedural and deterministic:
// the same coordinates always give the same island, on every machine.
//
// Coordinates: x = metres east, z = metres south, y = metres up.
// Heading 0 is north (-z), 90 is east (+x), like a real compass.

export const SEA_LEVEL = 0;
export const RUNWAY = {
  // A north-south strip west of the town. Land heading north (runway 36):
  // threshold at the south end, rolling out toward the headland.
  x: -260, zSouth: 420, zNorth: -780, halfWidth: 23, elevation: 14,
};
export const TOWN = { x: 420, z: 620 };
export const LIGHTHOUSE = { x: -1560, z: -980 };
export const HARBOUR = { x: 1180, z: 980 };

// Small deterministic hash -> [0,1). Used for trees, houses, clouds so the
// island is identical for every pilot without shipping any asset files.
export function hash01(n) {
  let h = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Layered sine ridges: cheap, smooth, and recognisably hilly. Two octaves
// of broad swells plus a finer ripple for texture near the ground.
function hills(x, z) {
  return (
    58 * Math.sin(x * 0.0016 + 1.7) * Math.cos(z * 0.0013 - 0.6) +
    34 * Math.sin(x * 0.0038 - z * 0.0021 + 4.0) +
    15 * Math.sin(x * 0.009 + 0.8) * Math.sin(z * 0.0075 - 2.2) +
    5 * Math.sin(x * 0.028) * Math.cos(z * 0.024)
  );
}

// The island is an elliptical dome with a high north-east ridge (where the
// turbines stand) falling away to beaches and then the sea floor.
export function terrainHeight(x, z) {
  const ex = x / 2350, ez = z / 2050;
  const r2 = ex * ex + ez * ez;
  let h = 205 * Math.exp(-r2 * 1.55) - 26 + hills(x, z) * Math.exp(-r2 * 0.8);
  // North-east ridge, a long shoulder running toward the turbines.
  const ridge = Math.exp(-(((x - 1150) / 780) ** 2 + ((z + 1050) / 620) ** 2));
  h += 150 * ridge;
  // A sheltered bay bites into the south-east coast by the harbour.
  const bay = Math.exp(-(((x - 1500) / 620) ** 2 + ((z - 1250) / 560) ** 2));
  h -= 95 * bay;
  // Flatten the airfield plateau and the town shelf so buildings sit level.
  // The plateau reaches well past both thresholds, and a shallow valley
  // runs south from runway 36 so the final approach is over low ground,
  // the way a real club field is sited.
  h = flatten(h, x, z, RUNWAY.x, -120, 430, 1180, RUNWAY.elevation);
  h = flatten(h, x, z, RUNWAY.x, 1180, 510, 820, 22);
  h = flatten(h, x, z, TOWN.x, TOWN.z, 560, 470, 26);
  h = flatten(h, x, z, LIGHTHOUSE.x, LIGHTHOUSE.z, 150, 150, 21);
  return h;
}

function flatten(h, x, z, cx, cz, rx, rz, level) {
  const d = Math.max(Math.abs(x - cx) / rx, Math.abs(z - cz) / rz);
  const t = smoothstep(1.0, 0.55, d); // 1 inside, 0 outside
  return h * (1 - t) + level * t;
}

export function isOnRunway(x, z) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth &&
    z <= RUNWAY.zSouth && z >= RUNWAY.zNorth;
}

// Colour ramp for a terrain quad, by height and steepness. Returns an
// [r,g,b] triple; the renderer shades it for distance haze.
export function terrainColour(h, slope, x, z) {
  if (h < 1.5) {
    // Shallow water over sand near the shore, deepening offshore.
    const t = Math.min(1, Math.max(0, -h / 34));
    return [64 + 10 * t, 178 - 74 * t, 196 - 52 * t];
  }
  if (h < 7) return [238, 214, 156];                    // beach sand
  const patch = hash01(Math.floor(x / 130) * 57 + Math.floor(z / 130) * 131);
  let c;
  if (h < 55) c = patch > 0.72 ? [150, 188, 92] : [104, 172, 84];   // fields
  else if (h < 130) c = patch > 0.6 ? [72, 148, 78] : [54, 128, 70]; // pasture/woods
  else if (h < 215) c = [88, 132, 76];                               // high moor
  else if (h < 285) c = [128, 122, 110];                             // rock
  else c = [232, 238, 242];                                          // snow cap
  if (slope > 1.35 && h >= 7) c = [116, 122, 88];                    // steep moor
  return c;
}

// Ring courses. Each ring: centre, radius, and the heading you should be
// flying as you pass through it (the ring faces that way).
function ring(x, y, z, heading, radius = 46) {
  return { x, y, z, heading, radius, passed: false };
}

export const COURSES = {
  rings: {
    label: 'Ring Run',
    fuel: 100, wind: 3,
    start: { x: RUNWAY.x, y: 190, z: 1560, heading: 0, speed: 52 },
    rings: [
      ring(RUNWAY.x, 175, -1080, 0),
      ring(620, 235, -1560, 78),
      ring(1460, 320, -980, 128),
      ring(1680, 275, 60, 178),
      ring(1180, 215, 1020, 232),
      ring(240, 185, 1520, 272),
      ring(-920, 220, 1520, 330),
      ring(RUNWAY.x, 150, 980, 55),
    ],
  },
  coast: {
    label: 'Coast Patrol',
    fuel: 62, wind: 6,
    start: { x: -900, y: 150, z: 1500, heading: 332, speed: 54 },
    rings: [
      ring(-1420, 130, 420, 348, 52),
      ring(LIGHTHOUSE.x + 130, 120, LIGHTHOUSE.z + 60, 24, 52),
      ring(-420, 230, -1680, 84, 52),
      ring(1050, 360, -1180, 112, 52),
      ring(HARBOUR.x, 120, HARBOUR.z, 205, 52),
      ring(300, 185, 1520, 298, 52),
      ring(RUNWAY.x, 150, 980, 0, 52),
    ],
  },
  approach: {
    label: 'Final Approach',
    fuel: 45, wind: 11,
    start: { x: RUNWAY.x + 150, y: 240, z: 2350, heading: 352, speed: 46 },
    rings: [ring(RUNWAY.x, 128, 1080, 0, 40)],
  },
};

// --- Landmarks, generated once -------------------------------------------

export const TREES = [];
for (let i = 0; i < 900; i++) {
  const x = (hash01(i * 3 + 1) - 0.5) * 4300;
  const z = (hash01(i * 3 + 2) - 0.5) * 3900;
  const h = terrainHeight(x, z);
  if (h < 12 || h > 175) continue;
  if (Math.abs(x - RUNWAY.x) < 190 && z < 700 && z > -1100) continue;
  if (Math.abs(x - TOWN.x) < 430 && Math.abs(z - TOWN.z) < 360) continue;
  TREES.push({ x, z, y: h, s: 0.75 + hash01(i * 7) * 0.9, pine: hash01(i * 11) > 0.45 });
}

export const HOUSES = [];
for (let i = 0; i < 64; i++) {
  const gx = i % 8, gz = Math.floor(i / 8);
  const x = TOWN.x - 330 + gx * 92 + (hash01(i * 13) - 0.5) * 34;
  const z = TOWN.z - 280 + gz * 78 + (hash01(i * 17) - 0.5) * 26;
  if (hash01(i * 19) < 0.16) continue; // a few empty plots / gardens
  HOUSES.push({
    x, z, y: terrainHeight(x, z),
    w: 26 + hash01(i * 23) * 18, d: 22 + hash01(i * 29) * 14,
    h: 13 + hash01(i * 31) * 15,
    wall: ['#f3e5cf', '#e8d3b8', '#dfe9ee', '#f0d9c9', '#e6e2cf'][i % 5],
    roof: ['#b5523c', '#8c4a3a', '#5d6d7e', '#a35d41'][i % 4],
  });
}

export const TURBINES = [
  { x: 980, z: -1240 }, { x: 1240, z: -1080 }, { x: 1480, z: -860 },
].map((t) => ({ ...t, y: terrainHeight(t.x, t.z) }));

export const CLOUDS = [];
for (let i = 0; i < 46; i++) {
  CLOUDS.push({
    x: (hash01(i * 41 + 3) - 0.5) * 7600,
    z: (hash01(i * 41 + 5) - 0.5) * 6800,
    y: 470 + hash01(i * 41 + 7) * 260,
    s: 130 + hash01(i * 41 + 9) * 240,
  });
}

// Boats anchored in the harbour bay, sails up, going nowhere slowly.
export const BOATS = [];
for (let i = 0; i < 9; i++) {
  BOATS.push({
    x: HARBOUR.x - 260 + hash01(i * 53) * 620,
    z: HARBOUR.z + 60 + hash01(i * 59) * 420,
    a: hash01(i * 61) * Math.PI * 2,
  });
}
