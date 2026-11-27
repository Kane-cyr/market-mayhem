// Run with the local server up (node tools/dev-web.js) and Playwright available:  node tools/e2e/reload.cjs
// A save must survive a reload exactly. Builds a rich career (fractional cash, shorts, a shark loan, toys, pending
// orders, a septillion balance), reloads, and compares the whole player state before and after. This is the test that
// would have caught the wipe where fractional cash made the loader discard saves.
const { chromium } = require('playwright'); const B = process.env.BASE || 'http://localhost:8787';
let fails = 0; const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
const KEY = 'marketmayhem.save.v1';
(async () => {
  const br = await chromium.launch();
  for (const scenario of ['everyday', 'septillion']) {
    const ctx = await br.newContext(); await ctx.addInitScript(() => localStorage.setItem('mm.guide.seen', '1'));
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message)); await p.goto(B); await p.waitForTimeout(1500);
    const c = p.locator('[data-act="start"]'); if (await c.count()) await c.first().click(); await p.waitForTimeout(300);
    const before = await p.evaluate(async scenario => {
      const M = window.__mm, S = () => M.G.S, act = M.act, sleep = ms => new Promise(r => setTimeout(r, ms));
      if (scenario === 'septillion') S().player.cash = 2.8e26;
      const tks = Object.values(S().companies).filter(c => c.status === 'active').map(c => c.ticker);
      for (const t of tks.slice(0, 6)) act('buy', t, 3 + Math.floor(Math.random() * 500));
      for (let i = 0; i < 40; i++) { M.run(6); await sleep(30); if (i === 10) { act('buy', 'WOOF', 1234); act('buy', 'MOON', 77); } }
      const owned = Object.keys(S().player.holdings); if (owned[0]) act('order', { ticker: owned[0], side: 'sell', type: 'limit', shares: 1, price: S().companies[owned[0]].price * 3 });
      act('item', 'watch'); for (let i = 0; i < 12; i++) { M.run(6); await sleep(30); }
      act('borrow', 'vinnie', 250000, []); for (let i = 0; i < 2; i++) { M.run(6); await sleep(30); }
      const sh = tks.find(t => !S().player.holdings[t]); const s = act('short', sh, 5);
      M.save(); const P = S().player;
      return { json: JSON.stringify({ cash: P.cash, holdings: P.holdings, shorts: P.shorts, orders: P.orders, loans: P.loans, owned: P.life?.owned, level: P.level, stats: P.stats, t: S().t }),
        frac: !Number.isInteger(P.cash), holdings: Object.keys(P.holdings).length, shorts: Object.keys(P.shorts || {}).length, loans: P.loans?.list?.length || 0, orders: P.orders.length, toys: P.life?.owned?.length || 0, short: s.ok ? 'ok' : s.error, t: S().t };
    }, scenario);
    console.log(`  ${scenario}: ${before.holdings} positions, ${before.shorts} shorts (${before.short}), ${before.loans} loan, ${before.orders} order, ${before.toys} toy, cash ${before.frac ? 'fractional' : 'whole'}, t=${before.t}`);
    await p.reload(); await p.waitForTimeout(1800);
    const after = await p.evaluate(() => { const M = window.__mm, P = M.G.S.player; return { json: JSON.stringify({ cash: P.cash, holdings: P.holdings, shorts: P.shorts, orders: P.orders, loans: P.loans, owned: P.life?.owned, level: P.level, stats: P.stats, t: M.G.S.t }), backup: localStorage.getItem('marketmayhem.save.v1.unreadable') ? 'yes' : 'no' }; });
    check(after.json === before.json, `${scenario}: whole player state identical after reload`);
    check(after.backup === 'no', `${scenario}: nothing was discarded to the unreadable-backup slot`);
    check(!errors.length, `${scenario}: no page errors ${errors.join('; ')}`);
    await ctx.close();
  }
  await br.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
