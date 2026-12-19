// Skyhaven Circuit — hand-in program for make.fun's flight game bounty.
// Copies the static game and its screenshots into the output directory and
// writes the dossier the judge reads, using the kit's vendored library.
// Runs on plain Node 22+ with no install and no network; the output is
// byte-for-byte deterministic across runs.

import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// Recursively copy a directory tree, entries in sorted order so the walk
// itself never depends on filesystem ordering.
function copyTree(fromDir: string, toDir: string): number {
  mkdirSync(toDir, { recursive: true });
  let copied = 0;
  const entries = readdirSync(fromDir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const from = join(fromDir, entry.name);
    const to = join(toDir, entry.name);
    if (entry.isDirectory()) {
      copied += copyTree(from, to);
    } else if (entry.isFile()) {
      copyFileSync(from, to);
      copied += 1;
    }
  }
  return copied;
}

mkdirSync(outputDir, { recursive: true });
const gameFiles = copyTree(join(repoRoot, 'game'), join(outputDir, 'game'));
const shots = copyTree(
  join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));

const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);
console.log(
  `Skyhaven Circuit: ${gameFiles} game files, ${shots} screenshots, ` +
  `dossier ${dossier.length} bytes -> ${outputDir}`);
