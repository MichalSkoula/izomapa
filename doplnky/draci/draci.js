// Doplněk „Hic sunt dracones“: v prázdnu za okrajem mapy (kde data končí) plavou pixeloví mořští hadi jako příšery
// na starých mapách v místech, kde kartografové nevěděli, co tam je. K tomu nápis ve stylu staré mapy.
// Hadi žijí ve světě (metry) za středy stran mapy, 3,5–5 km od okraje, a kreslí se jen tam, kde se nepromítnou přes mapu
// (mimo obálku obrysu mapy včetně kopců a řezu zeminou). Přepínač „Mořští hadi“ ve Vrstvách (doplněk si ho přidá sám, výchozí vypnutý).
(() => {
  const ID = 'draci';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;
  const PAL = { K: '#141414', G: '#4e8a5a', g: '#2c5537', B: '#9fd0dc', b: '#5f93a3' };
  const SP = {
    had1: [
      '..........................ggg.',
      '.....ggg.......ggg.......gGGGK',
      '....gGGGg.....gGGGg.......GG..',
      '...gG...Gg...gG...Gg......GG..',
      'b.bb.....bb.b.b.....bb.bbbbb..',
      '.B..B..B...B..B..B....B..B....'],
    had2: [
      '..........................ggg.',
      '........ggg.......ggg....gGGGK',
      '.......gGGGg.....gGGGg....GG..',
      '......gG...Gg...gG...Gg...GG..',
      '.bb.b.......bb.b.....b.bbbbb..',
      'B..B..B...B...B..B....B..B....'],
  };
  const obr = {};
  for (const [k, rows] of Object.entries(SP)) {
    obr[k] = [false, true].map((flip) => {
      const c = document.createElement('canvas'), w = rows[0].length, h = rows.length;
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      rows.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === '.') return;
        g.fillStyle = PAL[ch]; g.fillRect(flip ? w - 1 - x : x, y, 1, 1);
      }));
      return c;
    });
  }
  const layerOn = () => { const e = document.getElementById('l-draci'); return !e || e.checked; };
  let uklid = null;

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID) || {};
      const cam = api.getCam();
      if (!cam || !(cam.grounds || []).length) return;
      if (!document.getElementById('l-draci')) {             // vlastní přepínač ve Vrstvách, před „Zvýraznit budovy“
        const lab = document.createElement('label'), pred = document.getElementById('l-hover')?.closest('label');
        lab.innerHTML = '<input type="checkbox" id="l-draci"> Mořští hadi';   // výchozí vypnuto
        if (pred) pred.before(lab); else document.querySelector('.layers')?.append(lab);
      }
      // rozsah mapy (m) a výšky terénu: obálka obrysu mapy na obrazovce (rohy od dna řezu po nejvyšší kopec)
      const H = cam.half, gs = cam.grounds;
      const x0 = Math.min(...gs.map((g) => g.cx)) - H, x1 = Math.max(...gs.map((g) => g.cx)) + H;
      const y0 = Math.min(...gs.map((g) => g.cy)) - H, y1 = Math.max(...gs.map((g) => g.cy)) + H;
      let hMax = -1e9; for (const g of gs) for (const r of g.g) for (const v of r) if (v > hMax) hMax = v;
      const hMin = Math.min(0, cam.floor ?? -80) - 80;
      const rohy = []; for (const x of [x0, x1]) for (const y of [y0, y1]) for (const h of [hMin, hMax + 40]) rohy.push(api.toImg(x, y, h));
      const obal = (() => {                                   // konvexní obal rohů v pixelech obrázku mapy
        const p = rohy.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        const lo = [], hi = [];
        for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
        for (const q of p.reverse()) { while (hi.length > 1 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
        return lo.slice(0, -1).concat(hi.slice(0, -1));
      })();
      const uvnitr = (ix, iy, m) => {                         // bod obrázku mapy uvnitř obálky zvětšené o m px obrázku
        for (let i = 0; i < obal.length; i++) {
          const a = obal[i], b = obal[(i + 1) % obal.length], ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey);
          if ((ex * (iy - a[1]) - ey * (ix - a[0])) / l < -m) return false;
        }
        return true;
      };
      // hadi v pásu za okrajem, plavou pomalu a vlní se; náhoda se semínkem = všude stejně
      let seed = 777; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
      // hadi v prázdných trojúhelnících mezi rohy: za středem každé strany mapy (na obrazovce vlevo nahoře = sever,
      // vpravo nahoře = východ, vpravo dole = jih, vlevo dole = západ), 3,5–5 km od okraje, rozptýlení podél strany
      const sx2 = (x0 + x1) / 2, sy2 = (y0 + y1) / 2;
      const STRANY = [[sx2, y1, 1, 0, 0, 1], [x1, sy2, 0, 1, 1, 0], [sx2, y0, 1, 0, 0, -1], [x0, sy2, 0, 1, -1, 0]];   // bod, směr podél, směr ven
      const tvorove = [];
      for (let i = 0; i < (D.pocet ?? 12); i++) {
        const [bx, by, px, py, vx, vy] = STRANY[i % 4], d = 3500 + rnd() * 1500, b = (rnd() - 0.5) * 3000;
        const kx = bx + px * b + vx * d, ky = by + py * b + vy * d;
        tvorove.push({ x: kx, y: ky, kx, ky, smer: rnd() * Math.PI * 2, v: 5, faze: rnd() * 10 });
      }
      const venku = (x, y) => x < x0 - 250 || x > x1 + 250 || y < y0 - 250 || y > y1 + 250;
      const unsub = api.onFrame((ctx, view) => {
        if (!layerOn() || !tvorove.length) return;
        const { sx, ox, oy, cw, ch, now } = view, t = now / 1000, ds = Math.min(0.1, (view.dt || 16) / 1000);
        const p = Math.max(3, Math.min(6, Math.round(sx * 12)));   // pixel hada: zdálky 3 px, zblízka až 6 px
        ctx.save(); ctx.imageSmoothingEnabled = false; ctx.globalAlpha = 1 - 0.35 * (view.night || 0);
        for (const a of tvorove) {
          a.smer += 0.05 * ds * Math.sin(t * 0.3 + a.faze);   // had mírně mění směr
          const nx = a.x + Math.cos(a.smer) * a.v * ds, ny = a.y + Math.sin(a.smer) * a.v * ds;
          if (!venku(nx, ny) || Math.hypot(nx - a.kx, ny - a.ky) > 600) a.smer = Math.atan2(a.ky - a.y, a.kx - a.x) + (Math.random() - 0.5);   // zpět ke kotvě
          else { a.x = nx; a.y = ny; }
          const q = api.toImg(a.x, a.y, 0);
          const X0 = ox + q[0] * sx, Y0 = oy + q[1] * sx;
          if (X0 < -200 || Y0 < -200 || X0 > cw + 200 || Y0 > ch + 200) continue;
          const k = Math.floor(t * 1.5 + a.faze) % 2 ? 'had1' : 'had2';
          const im = obr[k][Math.cos(a.smer) - Math.sin(a.smer) < 0 ? 1 : 0];   // na obrazovce doleva = k západu a severu
          const w = im.width * p, h = im.height * p;
          // had musí být mimo obrys mapy (s rezervou na polovinu jeho velikosti)
          if (uvnitr(q[0], q[1], Math.max(w, h) * 0.5 / sx)) continue;
          ctx.drawImage(im, Math.round(X0 - w / 2), Math.round(Y0 - h), w, h);
        }
        // nápisy ve stylu staré mapy za rohy mapy
        // nápisy ve stylu staré mapy hned za špičkami obrysu mapy: nad severní, vpravo od východní, pod jižní, vlevo od západní
        const napisy = D.napisy || [];
        if (napisy.length) {
          const fs = Math.max(12, Math.min(30, Math.round(sx * 60)));
          ctx.font = `italic 700 ${fs}px Georgia, 'Times New Roman', serif`; ctx.fillStyle = 'rgba(232, 217, 168, .8)';
          const S = obal.map(([a, b]) => [ox + a * sx, oy + b * sx]);
          const kraj = (f) => S.reduce((m, q) => (f(q) > f(m) ? q : m));
          const mista = [[kraj((q) => -q[1]), 'center', 0, -10], [kraj((q) => q[0]), 'left', 12, fs / 3],
            [kraj((q) => q[1]), 'center', 0, fs + 8], [kraj((q) => -q[0]), 'right', -12, fs / 3]];
          mista.forEach(([[X, Y], al, dx, dy], i) => { ctx.textAlign = al; ctx.fillText(napisy[i % napisy.length], X + dx, Y + dy); });
        }
        ctx.restore();
      }, { layer: 'world' });
      uklid = () => { unsub(); document.getElementById('l-draci')?.closest('label')?.remove(); };
    },
    onDestroy() { if (uklid) uklid(); uklid = null; },
  });
})();
