// Run with the local server up (ADMIN_PASSWORD=localtest123 node tools/dev-web.js) and Playwright available:
//   node tools/e2e/sakura.cjs <previous-build-index.html>
// Sakura Coin (SAKU): lists in a new career game, arrives in an existing career save after an update, trades, survives a
// reload, and never appears in a ranked week (the server replays those, so their market must not change).
const { chromium } = require('playwright'); const fs = require('fs'); const B = process.env.BASE || 'http://localhost:8787';
const prev = process.argv[2]; if (!prev) { console.log('usage: node tools/e2e/sakura.cjs <previous-build-index.html>'); process.exit(2); }
const post = async (path, body, h = {}) => (await fetch(B + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.84.' + Math.floor(Math.random() * 250) + '.6', ...h }, body: JSON.stringify(body) })).json();
let fails = 0; const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
const day = n => window.__mm.run(6 * n);
(async () => {
  const br = await chromium.launch();

  // 1. a new career game
  { const ctx = await br.newContext({ viewport: { width: 1400, height: 900 } }); await ctx.addInitScript(() => localStorage.setItem('mm.guide.seen', '1'));
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.goto(B); await p.waitForTimeout(1500); await p.evaluate(() => document.querySelector('[data-act="start"]')?.click()); await p.waitForTimeout(300);
    await p.evaluate(day, 1); await p.waitForTimeout(300);
    const c = await p.evaluate(() => { const S = window.__mm.G.S, x = S.companies.SAKU; return x && { name: x.name, sector: x.sector, status: x.status, price: x.price, news: S.news.some(n => /Sakura Coin \(SAKU\) lists/.test(n.head)), inOrder: S.order.filter(t => t === 'SAKU').length }; });
    check(c && c.status === 'active' && c.name === 'Sakura Coin' && c.sector === 'Crypto', `new career game: Sakura Coin is listed (${JSON.stringify(c)})`);
    check(c?.news, 'its listing is in the news');
    check(c?.inOrder === 1, 'it appears once in the market list');
    const tr = await p.evaluate(() => { const M = window.__mm, b = M.act('buy', 'SAKU', 5000); return { ok: b.ok, err: b.error, shares: M.G.S.player.holdings.SAKU?.shares }; });
    check(tr.ok && tr.shares === 5000, `it can be bought (${tr.err || '5000 shares'})`);
    await p.evaluate(day, 3); await p.waitForTimeout(300);
    const px = await p.evaluate(() => window.__mm.G.S.companies.SAKU.price);
    check(px > 0 && Number.isFinite(px), `its price moves with the market ($${px})`);
    await p.evaluate(() => window.__mm.save()); await p.reload(); await p.waitForTimeout(2000);
    const after = await p.evaluate(() => ({ shares: window.__mm.G.S.player.holdings.SAKU?.shares, status: window.__mm.G.S.companies.SAKU?.status, n: window.__mm.G.S.order.filter(t => t === 'SAKU').length }));
    check(after.shares === 5000 && after.status === 'active' && after.n === 1, `survives a reload (${JSON.stringify(after)})`);
    await p.evaluate(day, 2); await p.waitForTimeout(200);
    check(await p.evaluate(() => window.__mm.G.S.order.filter(t => t === 'SAKU').length) === 1, 'is never listed twice');
    const s = await p.evaluate(() => window.__mm.act('sell', 'SAKU', 5000));
    check(s.ok, 'can be sold');
    await p.evaluate(() => { location.hash = '#co-SAKU'; }); await p.waitForTimeout(800);
    await p.screenshot({ path: process.env.SHOT || '/tmp/sakura.png', clip: { x: 0, y: 0, width: 1400, height: 520 } });
    check(!errors.length, 'no page errors ' + errors.join('; '));
    await ctx.close(); }

  // 2. an existing career save made before the update
  { const ctx = await br.newContext(); await ctx.addInitScript(() => localStorage.setItem('mm.guide.seen', '1'));
    let useOld = true; await ctx.route(B + '/', r => useOld ? r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(prev, 'utf8') }) : r.continue());
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.goto(B + '/'); await p.waitForTimeout(1500); await p.evaluate(() => document.querySelector('[data-act="start"]')?.click()); await p.waitForTimeout(300);
    const before = await p.evaluate(async () => { const M = window.__mm; M.act('buy', Object.keys(M.G.S.companies)[0], 77); M.run(30); await new Promise(r => setTimeout(r, 300)); M.save(); return { cash: M.G.S.player.cash, saku: !!M.G.S.companies.SAKU }; });
    check(!before.saku, 'the old build has no Sakura Coin');
    useOld = false; await p.reload(); await p.waitForTimeout(2500);
    const kept = await p.evaluate(() => window.__mm.G.S.player.cash);
    check(kept === before.cash, 'after the update the player keeps their money');
    await p.evaluate(day, 1); await p.waitForTimeout(300);
    check(await p.evaluate(() => window.__mm.G.S.companies.SAKU?.status) === 'active', 'and Sakura Coin lists in their existing game the next day');
    check(!errors.length, 'no page errors ' + errors.join('; '));
    await ctx.close(); }

  // 3. a ranked week never has it
  { const r = await post('/api/game?op=register', { nickname: 'sk' + Math.floor(Math.random() * 1e6), pin: '1234' });
    const ctx = await br.newContext();
    await ctx.addInitScript(([t, n]) => { localStorage.setItem('mm.token', t); localStorage.setItem('mm.nick', n); localStorage.setItem('mm.guide.seen', '1'); }, [r.token, r.nickname]);
    const p = await ctx.newPage(); await p.goto(B); await p.waitForTimeout(1500);
    await p.evaluate(() => document.querySelector('[data-act="start"]')?.click()); await p.waitForTimeout(300);
    await p.evaluate(() => window.__mm.startDuel()); await p.waitForTimeout(1000);
    const res = await p.evaluate(async () => { const M = window.__mm, S = () => M.G.S; M.act('buy', Object.values(S().companies).find(c => c.status === 'active').ticker, 10);
      while (!S().mode.done) { M.run(6); await new Promise(r => setTimeout(r, 40)); if (S().companies.SAKU) return { saku: true }; } return { saku: false }; });
    await p.waitForTimeout(3000);
    const sub = await p.evaluate(() => window.__mm.G.S.mode.sub);
    check(!res.saku, 'a ranked week never lists Sakura Coin');
    check(sub?.ok === true, 'and the server still verifies ranked runs ' + (sub?.ok ? '' : JSON.stringify(sub)));
    await ctx.close(); }

  await br.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
