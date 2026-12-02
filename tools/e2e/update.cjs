// Run with the local server up (ADMIN_PASSWORD=localtest123 node tools/dev-web.js) and Playwright available:
//   node tools/e2e/update.cjs <old-index.html> [<old-index.html> ...]
// What happens to a player when an update is deployed: a signed-in player builds a career on an OLD build of the game,
// the page is reloaded and the NEW build (this checkout) loads. Their whole game must come back exactly as it was:
// cash (fractional), positions, a shark loan, toys, a company they own, the game clock. Run it with each build that has
// been live, e.g. git show a56663f:public/index.html > old.html.
const { chromium } = require('playwright'); const fs = require('fs'); const B = process.env.BASE || 'http://localhost:8787';
const olds = process.argv.slice(2); if (!olds.length) { console.log('usage: node tools/e2e/update.cjs <old-index.html> ...'); process.exit(2); }
const post = async (path, body, h = {}) => (await fetch(B + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.83.' + Math.floor(Math.random() * 250) + '.5', ...h }, body: JSON.stringify(body) })).json();
let fails = 0; const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
const state = () => { const M = window.__mm, S = M.G.S, P = S.player; return JSON.stringify({ cash: P.cash, holdings: P.holdings, shorts: P.shorts || {}, orders: P.orders, loans: P.loans?.list || [], owned: P.life?.owned || [], followers: P.life?.followers, empire: (P.empire || []).map(o => ({ tk: o.tk, paid: o.paid })), level: P.level, t: S.t, seed: S.seed }); };
(async () => {
  const br = await chromium.launch();
  for (const old of olds) {
    const label = old.split('/').pop();
    const r = await post('/api/game?op=register', { nickname: 'up' + Math.floor(Math.random() * 1e6), pin: '1234' });
    const ctx = await br.newContext();
    await ctx.addInitScript(([t, n]) => { localStorage.setItem('mm.token', t); localStorage.setItem('mm.nick', n); localStorage.setItem('mm.guide.seen', '1'); }, [r.token, r.nickname]);
    let useOld = true;
    await ctx.route(B + '/', route => useOld ? route.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(old, 'utf8') }) : route.continue());
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.goto(B + '/'); await p.waitForTimeout(1500);
    await p.evaluate(() => document.querySelector('[data-act="start"]')?.click()); await p.waitForTimeout(400);
    // a rich, varied career on the old build
    const built = await p.evaluate(async () => {
      const M = window.__mm, S = () => M.G.S, sleep = ms => new Promise(r => setTimeout(r, ms));
      S().player.cash = 3e14; // $3 trillion, enough to take a company private
      const tks = Object.values(S().companies).filter(c => c.status === 'active').map(c => c.ticker);
      for (const t of tks.slice(0, 5)) M.act('buy', t, 1000 + Math.floor(Math.random() * 90000));
      M.act('buy', 'WOOF', 123457); M.act('item', 'yacht'); M.act('item', 'watch');
      for (let i = 0; i < 6; i++) { M.run(6); await sleep(40); }
      // take a company private if this build has the empire add-on (the same call its Buy screen makes)
      let empire = 'n/a';
      try { const tk = tks[8]; const fn = window.mmEmpire?.offer || window.mmEmpire?.buy; if (fn) { let r; r = fn(tk, 1.0); empire = r?.outcome || r?.error || 'none'; } } catch (e) { empire = 'error ' + e.message; }
      M.act('borrow', 'vinnie', 300000, []);
      for (let i = 0; i < 2; i++) { M.run(6); await sleep(40); }
      M.save();
      const P = S().player; return { frac: !Number.isInteger(P.cash), cash: P.cash, positions: Object.keys(P.holdings).length, loans: P.loans?.list?.length || 0, toys: P.life?.owned?.length || 0, companies: (P.empire || []).length, empire };
    });
    // let the signed-in profile upload, the reward poll and any one-off scene (the yacht party gives followers) run as
    // they do in real play, then take the snapshot the update has to preserve
    await p.waitForTimeout(2500);
    const before = await p.evaluate(() => { window.__mm.save(); return null; }) ?? await p.evaluate(state);
    // the update: the next load is the new build
    useOld = false; await p.reload(); await p.waitForTimeout(3500);
    const after = await p.evaluate(state);
    const prompt = await p.locator('[aria-label="Restore your previous game"]').count();
    if (after !== before) { const A = JSON.parse(after), Bf = JSON.parse(before); for (const k of Object.keys(Bf)) if (JSON.stringify(A[k]) !== JSON.stringify(Bf[k])) console.log(`   differs: ${k}: before ${JSON.stringify(Bf[k]).slice(0, 160)} | after ${JSON.stringify(A[k]).slice(0, 160)}`); }
    check(after === before, `${label}: game identical after updating (cash $${Math.round(built.cash / 100).toLocaleString('en-US')}${built.frac ? ', fractional' : ''}, ${built.positions} positions, ${built.loans} loan, ${built.toys} toys, ${built.companies} compan${built.companies === 1 ? "y" : "ies"}; buy: ${built.empire})`);
    check(prompt === 0, `${label}: nothing was lost, so no restore prompt`);
    // and it stays that way through more reloads and play
    await p.reload(); await p.waitForTimeout(2500);
    check(await p.evaluate(state) === before, `${label}: still identical after a second reload`);
    check(!errors.length, `${label}: no page errors ${errors.join('; ')}`);
    await ctx.close();
  }
  await br.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
