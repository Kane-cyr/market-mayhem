// Run with the local server up (node tools/dev-web.js) and Playwright available:  node tools/e2e/restore.cjs [brokenIndex.html]
// Reproduces the wipe with the broken build, then loads the fixed build and restores from the browser backup.
//   node tools/e2e/restore.cjs /path/to/broken-index.html   (git show a56663f:public/index.html > broken-index.html)
const { chromium } = require('playwright'); const fs = require('fs'); const B = process.env.BASE || 'http://localhost:8787';
const brokenFile = process.argv[2]; if (!brokenFile) { console.log('usage: node tools/e2e/restore.cjs <broken-index.html>'); process.exit(2); }
let fails = 0; const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
const KEY = 'marketmayhem.save.v1';
const snap = () => { const M = window.__mm, P = M.G.S.player; return JSON.stringify({ cash: P.cash, holdings: P.holdings, orders: P.orders, loans: P.loans, level: P.level, t: M.G.S.t }); };
(async () => {
  const br = await chromium.launch(); const ctx = await br.newContext(); await ctx.addInitScript(() => localStorage.setItem('mm.guide.seen', '1'));
  let useBroken = true;
  // the broken build is served for the page itself; its scripts come from the server as usual
  await ctx.route(B + '/', r => useBroken ? r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(brokenFile, 'utf8') }) : r.continue());
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(B + '/'); await p.waitForTimeout(1500);
  const s = p.locator('[data-act="start"]'); if (await s.count()) await s.first().click(); await p.waitForTimeout(300);

  // 1. a player builds a game on the broken build (cash becomes fractional)
  const original = await p.evaluate(async () => {
    const M = window.__mm, S = () => M.G.S, sleep = ms => new Promise(r => setTimeout(r, ms));
    const tks = Object.values(S().companies).filter(c => c.status === 'active').map(c => c.ticker);
    for (const t of tks.slice(0, 4)) M.act('buy', t, 5 + Math.floor(Math.random() * 40));
    for (let i = 0; i < 24; i++) { M.run(6); await sleep(30); }
    M.act('buy', 'WOOF', 321); M.act('borrow', 'vinnie', 250000, []); M.save();
    const P = S().player; return { snap: JSON.stringify({ cash: P.cash, holdings: P.holdings, orders: P.orders, loans: P.loans, level: P.level, t: S().t }), cash: P.cash, nw: M.nw().total, frac: !Number.isInteger(P.cash) };
  });
  check(original.frac, `built a game with fractional cash on the broken build (cash ${original.cash}, net worth ${Math.round(original.nw)})`);

  // 2. reload on the broken build: the wipe
  await p.reload(); await p.waitForTimeout(1800);
  const wiped = await p.evaluate(() => ({ cash: window.__mm.G.S.player.cash, backup: (localStorage.getItem('marketmayhem.save.v1.unreadable') || '').length }));
  check(wiped.cash === 1000000, `reload on the broken build wiped the game to $10,000 (cash ${wiped.cash})`);
  check(wiped.backup > 1000, `the old game was kept in the unreadable-backup slot (${wiped.backup} characters)`);
  await p.evaluate(() => window.__mm.save()); // the new game autosaves over the main key, as it does in real play

  // 3. the fixed build: the player is offered the old game, and "Not now" changes nothing
  useBroken = false; await p.reload(); await p.waitForTimeout(3500);
  check(await p.locator('[aria-label="Restore your previous game"]').count() === 1, 'the fixed build offers to restore the previous game');
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  const text = await p.locator('[aria-label="Restore your previous game"]').innerText();
  check(/Restore previous game/.test(text) && /Net worth/.test(text), 'the prompt compares the previous game with the current one');
  await p.locator('[data-r="no"]').click();
  const kept = await p.evaluate(() => ({ cash: window.__mm.G.S.player.cash, backup: !!localStorage.getItem('marketmayhem.save.v1.unreadable'), replaced: !!localStorage.getItem('marketmayhem.save.v1.replaced') }));
  check(kept.cash === 1000000 && kept.backup && !kept.replaced, '"Not now" leaves the current game and the backup untouched');

  // 4. restore
  await p.reload(); await p.waitForTimeout(3500);
  await p.locator('[data-r="yes"]').click(); await p.waitForTimeout(1800);
  const restored = await p.evaluate(snap);
  check(restored === original.snap, 'restore brings back the exact previous game (cash, positions, loan, level, game clock)');
  const rep = await p.evaluate(() => { const r = localStorage.getItem('marketmayhem.save.v1.replaced'); return r ? JSON.parse(r).player.cash : null; });
  check(rep === 1000000, 'the replaced $10,000 game was kept as a separate backup');

  // 5. it sticks across a reload and is not offered again
  await p.reload(); await p.waitForTimeout(3500);
  check(await p.evaluate(snap) === original.snap, 'the restored game survives a reload');
  check(await p.locator('[aria-label="Restore your previous game"]').count() === 0, 'the prompt is not shown again once restored');
  check(!errors.length, 'no page errors ' + errors.join('; '));
  await br.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
