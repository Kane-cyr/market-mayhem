// The save loader (vs) in public/index.html decides whether a stored game is kept or thrown away. A loader that rejects a
// valid save silently starts a new game, so this is guarded from CI. The function is extracted from the real page and run
// with its few collaborators stubbed, so the test checks the shipped validation, not a copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} exists in public/index.html`);
  let depth = 0, i = src.indexOf('{', start);
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error('unbalanced function');
}

const vsSource = extractFunction(html, 'vs');
// collaborators: the save version, the random streams, and the migration step (not under test)
const load = new Function('text', `
  const Tr = 1, Hs = [], Ke = () => 1, pe = () => {};
  const kt = class { static fromJSON(x) { return x; } constructor() {} };
  ${vsSource}
  return vs(text);`);

const save = (player, extra = {}) => JSON.stringify({ version: 1, companies: {}, rng: {}, seed: 1, player: { cash: 1e6, holdings: {}, ...player }, ...extra });

test('a save with fractional cash loads (prices carry 1/10,000 of a cent, so cash is fractional after almost any trade)', () => {
  for (const cash of [794091.7599, 0.0001, 123456789.12345, 1e6 + 0.5]) assert.equal(load(save({ cash })).player.cash, cash);
});

test('very large balances load, including ones past 2^53 and a septillion', () => {
  for (const cash of [2 ** 53 + 2, 2.8e26, 9.99e33, Number.MAX_SAFE_INTEGER]) assert.equal(load(save({ cash })).player.cash, cash);
});

test('whole-cent cash and empty or normal holdings still load', () => {
  assert.equal(load(save({ cash: 1000000 })).player.cash, 1000000);
  const p = load(save({ cash: 5, holdings: { NRLT: { shares: 10, cost: 1 }, WOOF: { shares: 2 ** 60, cost: 1 } } })).player;
  assert.equal(p.holdings.NRLT.shares, 10);
  assert.equal(p.holdings.WOOF.shares, 2 ** 60);
});

test('genuinely invalid saves are still refused', () => {
  // the game's own refusals, or a JSON syntax error for text that is not JSON at all: either way the loader throws
  const bad = (text, why) => assert.throws(() => load(text), /Incompatible|Corrupt|JSON/, why);
  bad(save({ cash: -1 }), 'negative cash');
  bad(save({ cash: null }), 'missing cash');
  bad(save({ cash: 'a lot' }), 'text cash');
  bad(save({ cash: 1e6, holdings: { NRLT: { shares: 0 } } }), 'zero-share holding');
  bad(save({ cash: 1e6, holdings: { NRLT: { shares: 1.5 } } }), 'fractional shares');
  bad(save({ cash: 1e6, holdings: { NRLT: { shares: -3 } } }), 'negative shares');
  bad(JSON.stringify({ version: 99, companies: {}, rng: {}, player: { cash: 1 } }), 'unknown version');
  bad('{"broken":', 'truncated json');
});

test('JSON cannot carry NaN or Infinity, so a save never silently turns them into a balance', () => {
  assert.throws(() => load(save({ cash: NaN })), /Corrupt/);
  assert.throws(() => load(save({ cash: Infinity })), /Corrupt/);
});

test('the loader keeps an unreadable save instead of letting a new game overwrite it', () => {
  assert.match(html, /\.unreadable/, 'unreadable saves are copied to a backup key');
  assert.match(html, /bk\+"\.prev"/, 'an older backup is moved aside, not overwritten');
});
