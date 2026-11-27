// Recover a saved game that an old bug threw away.
// Until the fix, reloading the page discarded any save whose cash was fractional and started a new $10,000 game. Builds
// since 2026-11-27 13:13 UTC copied the discarded save to "<save key>.unreadable" first. This offers it back.
// Nothing is replaced silently: the player chooses, and the current game is kept as "<save key>.replaced".
(() => {
  const SLOTS = [['marketmayhem.save.v1', 'career game'], ['marketmayhem.weekly.v1', 'ranked weekly run']];
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  };
  const money = cents => {
    const d = cents / 100, a = Math.abs(d), s = d < 0 ? '-' : '';
    if (!(a >= 1e6)) return s + '$' + a.toLocaleString('en-US', { maximumFractionDigits: 0 });
    const U = ['M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'], k = Math.floor(Math.log10(a) / 3) - 2;
    return k >= U.length ? s + '$' + a.toExponential(1).replace('e+', 'e') : s + '$' + (a / 10 ** ((k + 2) * 3)).toFixed(1) + U[k];
  };
  const seenKey = bk => 'mm.recover.seen.' + bk;

  // Backups worth offering: they load under the current rules and are further along, or richer, than the game in play.
  function offers() {
    const M = window.__mm, S = M?.G?.S; if (!M || !S || !M.peek) return [];
    const now = { nw: M.nw().total, t: S.t, weekly: S.mode?.kind === 'weekly' }, out = [];
    for (const [key, label] of SLOTS) for (const bk of [key + '.unreadable', key + '.unreadable.prev']) {
      const text = store.get(bk); if (!text || store.get(seenKey(bk)) === String(text.length)) continue;
      const info = M.peek(text); if (info.error) continue;
      if ((key.includes('weekly')) !== info.weekly) continue;
      if (info.weekly !== now.weekly) continue; // a ranked run is only offered while a ranked run is open, and vice versa
      if (info.t > now.t + 6 || info.nw > now.nw * 1.05) out.push({ key, bk, label, text, info, now });
    }
    return out.sort((a, b) => b.info.t - a.info.t);
  }

  function show(o) {
    const el = document.createElement('div');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Restore your previous game');
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(5,6,9,.82);backdrop-filter:blur(4px);font-family:inherit';
    const row = (k, v) => `<div style="display:flex;justify-content:space-between;gap:16px;padding:6px 0;border-bottom:1px solid #ffffff14"><span style="color:#9aa0ad">${k}</span><b style="font-variant-numeric:tabular-nums">${v}</b></div>`;
    const day = i => 'Day ' + Math.max(1, i.day + 1);
    el.innerHTML = `<div style="max-width:440px;width:100%;background:#13141a;border:1px solid #2a2c36;border-radius:16px;padding:22px 22px 18px;color:#eceef3;box-shadow:0 24px 80px #000a">
      <h2 style="margin:0 0 6px;font-size:19px">Restore your previous game?</h2>
      <p style="margin:0 0 14px;color:#9aa0ad;font-size:14px;line-height:1.45">A bug made the game throw away your saved ${o.label} when the page reloaded. It is fixed, and your old game was kept. You can bring it back.</p>
      <div style="font-size:14px;margin-bottom:6px;color:#9aa0ad">Your previous game</div>
      ${row('Net worth', money(o.info.nw))}${row('Cash', money(o.info.cash))}${row('Progress', `${day(o.info)} · ${o.info.positions} position${o.info.positions === 1 ? '' : 's'}`)}
      <div style="font-size:14px;margin:14px 0 6px;color:#9aa0ad">The game you are in now</div>
      ${row('Net worth', money(o.now.nw))}${row('Progress', 'Day ' + Math.max(1, Math.floor((o.now.t - (window.__mm.G.S.startTick ?? 0)) / 6) + 1))}
      <p style="margin:12px 0 14px;color:#9aa0ad;font-size:13px;line-height:1.45">Restoring replaces the current game, but a copy of it is kept on this device so nothing is lost.</p>
      <div style="display:flex;gap:10px;justify-content:flex-end"><button data-r="no" style="padding:10px 14px;border-radius:10px;border:1px solid #2a2c36;background:transparent;color:#eceef3;cursor:pointer">Not now</button><button data-r="yes" style="padding:10px 16px;border-radius:10px;border:0;background:#4f7cff;color:#fff;font-weight:600;cursor:pointer">Restore previous game</button></div>
      <div data-r="msg" style="margin-top:10px;font-size:13px;color:#f5a623;min-height:1em"></div></div>`;
    document.body.appendChild(el);
    const msg = el.querySelector('[data-r="msg"]');
    el.querySelector('[data-r="no"]').onclick = () => el.remove();
    el.querySelector('[data-r="yes"]').onclick = () => {
      try {
        const current = store.get(o.key); if (current) store.set(o.key + '.replaced', current); // keep what is in play, whatever happens next
        window.__mm.load(o.text);
        store.set(seenKey(o.bk), String(o.text.length));
        msg.style.color = '#34d27b'; msg.textContent = 'Restored. Welcome back.';
        setTimeout(() => el.remove(), 1400);
      } catch (e) { msg.textContent = 'Could not restore: ' + (e && e.message || e) + '. Your backup is untouched.'; }
    };
  }

  window.mmRecover = { offers, show, check: () => { const o = offers()[0]; if (o) show(o); return !!o; } };
  let tries = 0;
  const wait = setInterval(() => {
    if (++tries > 60) return clearInterval(wait);
    if (!window.__mm?.G?.S || document.querySelector('.modal,[data-modal]') && false) return;
    clearInterval(wait); setTimeout(() => window.mmRecover.check(), 1200);
  }, 250);
})();
