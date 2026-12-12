import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { URL, fileURLToPath } from 'node:url';
import test from 'node:test';

/**
 * The product shots the home page shows, held to what `pnpm site:shots` promises: every
 * scene in both themes, at 2x of a 1440x900 viewport, small enough to ship, and stamped
 * with the commit it shows.
 */
const shots = fileURLToPath(new URL('../public/shots/', import.meta.url));
// Lossless PNG at 2x of a dense UI, with no image encoder on the host; only the theme-matching first shot loads eagerly, and LCP is measured in a later task.
const BUDGET = 1024 * 1024;
const THEMES = ['light', 'dark'];

// The phone-size candidate: 1440x900 at 1x. Asserted only for scenes the manifest marks `sm`, so the suite goes green-to-stricter when the recapture records them.
const SM_BUDGET = 350 * 1024;

/** @returns {{ appCommit: unknown; capturedAt: unknown; shots: Array<{ id: string; route: string; themes: string[]; sm?: boolean }> }} */
const manifest = () => JSON.parse(readFileSync(`${shots}manifest.json`, 'utf8'));

/** Width and height from the IHDR chunk, which a PNG always carries first. */
function pngSize(file) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('latin1', 1, 4), 'PNG', `${file} is not a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('the manifest names its commit, its date, and the three scenes in both themes', () => {
  const { appCommit, capturedAt, shots: list } = manifest();
  assert.match(String(appCommit), /^[0-9a-f]{40}$/);
  assert.equal(typeof capturedAt, 'string');
  assert.ok(!Number.isNaN(Date.parse(String(capturedAt))), `capturedAt ${String(capturedAt)}`);
  assert.equal(new Date(String(capturedAt)).toISOString(), capturedAt);
  assert.deepEqual(
    list.map((shot) => shot.id),
    ['verdict', 'tests', 'health'],
  );
  for (const shot of list) {
    assert.deepEqual(shot.themes, THEMES, shot.id);
    assert.match(shot.route, /^\/dashboard\//, shot.id);
  }
});

test('every shot exists in each theme, at 2880x1800, within the budget', () => {
  for (const shot of manifest().shots) {
    for (const theme of shot.themes) {
      const file = `${shots}${shot.id}-${theme}.png`;
      assert.ok(existsSync(file), file);
      assert.deepEqual(pngSize(file), { width: 2880, height: 1800 }, file);
      const size = statSync(file).size;
      assert.ok(size <= BUDGET, `${file} is ${String(size)} bytes, over ${String(BUDGET)}`);
    }
  }
});

test('every scene the manifest marks sm has its -sm shots at 1440x900, within the sm budget', () => {
  for (const shot of manifest().shots.filter((entry) => entry.sm === true)) {
    for (const theme of shot.themes) {
      const file = `${shots}${shot.id}-${theme}-sm.png`;
      assert.ok(existsSync(file), file);
      assert.deepEqual(pngSize(file), { width: 1440, height: 900 }, file);
      const size = statSync(file).size;
      assert.ok(size <= SM_BUDGET, `${file} is ${String(size)} bytes, over ${String(SM_BUDGET)}`);
    }
  }
});

test('no image in the folder without a manifest row', () => {
  const expected = new Set(
    manifest().shots.flatMap((shot) =>
      shot.themes.flatMap((theme) => [
        `${shot.id}-${theme}.png`,
        ...(shot.sm === true ? [`${shot.id}-${theme}-sm.png`] : []),
      ]),
    ),
  );
  const present = readdirSync(shots).filter((name) => name !== 'manifest.json');
  assert.deepEqual(present.sort(), [...expected].sort());
});
