// Run with the local server up (ADMIN_PASSWORD=localtest123 node tools/dev-web.js) and Playwright available:
//   node tools/e2e/hype.cjs
// A ranked week in the real browser game that hypes a stock (after buying toys to reach the follower minimum) must be
// verified by the server with exactly the game's net worth: the browser and server hype must match.
const { chromium } = require('playwright'); const B = process.env.BASE || 'http://localhost:8787';
const post = async (path, body, h = {}) => (await fetch(B + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.82.' + Math.floor(Math.random() * 250) + '.7', ...h }, body: JSON.stringify(body) })).json();
let fails = 0; const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
(async () => {
  const r = await post('/api/game?op=register', { nickname: 'hy' + (Date.now() % 100000), pin: '1234' });
  const pid = ((await post('/api/admin?op=overview', {}, { 'x-admin-key': 'localtest123' })).players || []).find(p => p.nickname === r.nickname)?.id;
  const br = await chromium.launch(); const ctx = await br.newContext();
  await ctx.addInitScript(([t, n]) => { localStorage.setItem('mm.token', t); localStorage.setItem('mm.nick', n); localStorage.setItem('mm.guide.seen', '1'); }, [r.token, r.nickname]);
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(B); await p.waitForTimeout(1200);
  const c = p.locator('[data-act="start"]'); if (await c.count()) await c.first().click(); await p.waitForTimeout(200);
  await p.evaluate(() => window.__mm.startDuel()); await p.waitForTimeout(1000);
  await post('/api/admin?op=cash', { playerId: pid, amount: 1e6, note: 'hype test bankroll' }, { 'x-admin-key': 'localtest123' }); // arrives mid-run through sync
  await p.evaluate(async () => { for (let i = 0; i < 3; i++) { window.__mm.run(6); await new Promise(r => setTimeout(r, 900)); } });
  const h = await p.evaluate(async () => {
    const M = window.__mm, S = () => M.G.S, sleep = ms => new Promise(r => setTimeout(r, ms));
    for (const id of ['car', 'suits', 'watch']) { if ((S().player.life?.followers || 0) >= 1000) break; M.act('item', id); }
    const tk = Object.values(S().companies).find(x => x.status === 'active').ticker; M.act('buy', tk, 200);
    const res = M.act('hype', tk);
    while (!S().mode.done) { M.run(6); await sleep(40); }
    return { followers: S().player.life?.followers, hype: res?.ok ? +(res.eff * 100).toFixed(2) + '% push' : res?.error };
  });
  await p.waitForTimeout(3000);
  const out = await p.evaluate(() => ({ sub: window.__mm.G.S.mode.sub, nw: window.__mm.nw().total }));
  check(/push/.test(String(h.hype)), `the browser game hyped a stock (${h.followers} followers, ${h.hype})`);
  check(out.sub?.ok === true && out.sub.nw === out.nw, `the server verified the run with the same net worth (${out.nw})` + (out.sub?.ok ? '' : ' -> ' + JSON.stringify(out.sub)));
  check(!errors.length, 'no page errors ' + errors.join('; '));
  await br.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
