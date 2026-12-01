// Doplněk „Pravěk“, zvířata ve vodě: pixelové postavičky, které plavou jen tam, kde je pod hladinou dost hloubky, vynořují se
// a potápějí a schovají se za ostrovem (paprsek k pozorovateli nad terénem). Ilustrační: druhy a počty nejsou rekonstrukce.
// window.PravekZvirata(api, vyska(x, y) -> m nad HREF | NaN, rozsah {x0, y1, krok, w, h}) -> { nastav(hladina nad HREF, druhy), kresli(ctx, view) }
(() => {
  // sprity hledí doprava, spodní řada je čára hladiny; znaky = barvy palety
  const PAL = {
    D: '#5d7f97', d: '#1f2f3d', L: '#d6e3ea', W: '#f4fbff', w: '#cfe6f2', K: '#1a2430', S: '#c9d4dc', s: '#8e9ca6',
    G: '#4f7a3f', g: '#365a2c', Y: '#e0d27a', B: '#7d6a5a', b: '#5c4d41', R: '#e8f6fb',
  };
  const SP = {
    delfin: [
      '.....dd.......',
      '...ddDDDD.....',
      '.ddDDDDDDDDK..',
      'dd.LLLLLLDDDDD',
      'RRRRRRRRRRRRRR'],
    delfin_skok: [
      '....dd........',
      '..dDDDDDD.....',
      '.dDDDDDDDDK...',
      'dd..LLLLDDDDD.',
      'd.........DD..',
      '..............',
      '..R.......R...'],
    velryba: [
      '.........dDDDDD.......',
      '....dDDDDDDDDDDDDDK...',
      '.dDDDDDDDDDDDDDDDDDDD.',
      'RRRRRRRRRRRRRRRRRRRRRR'],
    velryba_fuk: [
      '............w.w.w.....',
      '.............wWw......',
      '..............W.......',
      '..............W.......',
      '.........dDDDDD.......',
      '....dDDDDDDDDDDDDDK...',
      '.dDDDDDDDDDDDDDDDDDDD.',
      'RRRRRRRRRRRRRRRRRRRRRR'],
    velryba_ocas: [
      'd.......d',
      'dd.....dd',
      '.dDDDDDd.',
      '...dDd...',
      '....D....',
      'RRRRRRRRR'],
    zralok: [
      '....d..',
      '...dD..',
      '..dDD..',
      '.dDDD..',
      'dDDDDd.',
      'RRRRRRR'],
    ryba: [
      '.S....',
      'SSSSK.',
      'sSSSSS',
      '.s....',
      '......',
      'R....R'],
    plesiosaurus: [
      '.gGG............',
      'gGGGK...........',
      '..gG............',
      '..gG............',
      '...gG...........',
      '....gG..........',
      '.....gGGGGGG....',
      '...gGGGGGGGGGG..',
      'RRRRRRRRRRRRRRRR'],
    nessie: [
      '..gGG...................',
      '.gGGGK..................',
      '...gG...................',
      '...gG...................',
      '....gG.......gGG.....g..',
      '.....gG.....gGGGG...gGg.',
      '......gGG..gGGGGGG.gGGGg',
      'RRRRRRRRRRRRRRRRRRRRRRRR'],
  };
  const obr = {};                                             // sprite -> [doprava, doleva] plátna
  for (const [k, rows] of Object.entries(SP)) {
    obr[k] = [false, true].map((flip) => {
      const c = document.createElement('canvas'), w = rows[0].length, h = rows.length;
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      rows.forEach((r, y) => [...r].forEach((ch, x) => {
        if (ch === '.') return;
        g.globalAlpha = ch === 'R' ? 0.55 : 1; g.fillStyle = PAL[ch]; g.fillRect(flip ? w - 1 - x : x, y, 1, 1);
      }));
      return c;
    });
  }
  // druh: délka m (měřítko spritu), rychlost m/s, nejmenší hloubka, hustota na km² vhodné vody, velikost skupiny, cyklus [nahoře s, dole s]
  const DRUHY = {
    delfin: { delka: 2.5, v: 5, hloubka: 6, hustota: 0.8, skupina: [3, 6], cyklus: [1.1, 1.6], skok: 1 },
    velryba: { delka: 9, v: 1.6, hloubka: 15, hustota: 0.25, skupina: [1, 2], cyklus: [9, 22] },
    zralok: { delka: 1.2, v: 3, hloubka: 8, hustota: 0.15, skupina: [1, 1], cyklus: [14, 6] },   // jen hřbetní ploutev nad hladinou
    ryba: { delka: 0.9, v: 0, hloubka: 1.5, hustota: 6, skupina: [1, 1], cyklus: [0.7, 9], skok: 1 },
    plesiosaurus: { delka: 7, v: 2.2, hloubka: 10, hustota: 0.2, skupina: [1, 1], cyklus: [14, 12] },
    nessie: { delka: 12, v: 0.8, hloubka: 25, hustota: 0, skupina: [1, 1], cyklus: [30, 90] },
  };

  const ZVETSENI = 2.5;
  window.PravekZvirata = (api, vyska, R) => {
    const cam = api.getCam(), X = cam.X, Y = cam.Y;
    const Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
    let L = null, zvirata = [];
    let seed = 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const hloubka = (x, y) => L - vyska(x, y);
    // zakryto ostrovem: paprsek od bodu na hladině k pozorovateli (směr Z ve světě) vede pod terénem
    const zakryto = (x, y) => {
      const nx = Z[0], ny = -Z[2], nh = Z[1], k = Math.hypot(nx, ny);
      for (let t = 15; t < 900; t += 15) {
        const h = vyska(x + nx / k * t, y + ny / k * t);
        if (!Number.isFinite(h)) return false;
        if (h > L + nh / k * t) return true;
      }
      return false;
    };

    function nastav(hladina, druhy) {
      L = hladina; zvirata = []; seed = 4242 + Math.round(hladina);
      if (!druhy.length) return;
      // vhodná voda po políčkách mřížky (každé 2.), náhodně vybraná místa podle hustoty
      const krok = R.krok * 2, plocha = krok * krok / 1e6;
      const mista = [];
      for (let r = 0; r < R.h; r += 2) for (let c = 0; c < R.w; c += 2) {
        const x = R.x0 + c * R.krok, y = R.y1 - r * R.krok, d = hloubka(x, y);
        if (Number.isFinite(d) && d > 1) mista.push([x, y, d]);
      }
      for (const druh of druhy) {
        const S = DRUHY[druh]; if (!S) continue;
        const vhodna = mista.filter((m) => m[2] >= S.hloubka);
        if (!vhodna.length) continue;
        let n = druh === 'nessie' ? 1 : Math.round(vhodna.length * plocha * S.hustota);
        n = Math.min(n, druh === 'ryba' ? 1500 : 150);
        for (let i = 0; i < n; i++) {
          const m = druh === 'nessie' ? vhodna.reduce((a, b) => (Math.hypot(b[0], b[1]) < Math.hypot(a[0], a[1]) ? b : a)) : vhodna[Math.floor(rnd() * vhodna.length)];
          const g = S.skupina[0] + Math.floor(rnd() * (S.skupina[1] - S.skupina[0] + 1)), smer = rnd() * Math.PI * 2, faze = rnd() * 100;
          for (let j = 0; j < g; j++) zvirata.push({ druh, S, x: m[0] + (rnd() - 0.5) * 30, y: m[1] + (rnd() - 0.5) * 30, smer, faze: faze + j * 0.35, zak: false, tz: -1 });
        }
      }
    }

    function kresli(ctx, view) {
      if (L === null || !zvirata.length) return;
      const { sx, ox, oy, cw, ch, dt, now } = view, t = now / 1000, ds = Math.min(0.1, (dt || 16) / 1000);
      ctx.save(); ctx.imageSmoothingEnabled = false; ctx.globalAlpha = 1 - 0.5 * (view.night || 0);
      for (const a of zvirata) {
        const S = a.S;
        if (S.v) {                                            // plavání: když vpředu chybí hloubka (nebo mapa), otočí se
          const nx = a.x + Math.cos(a.smer) * S.v * ds, ny = a.y + Math.sin(a.smer) * S.v * ds;
          if (!(hloubka(nx + Math.cos(a.smer) * 20, ny + Math.sin(a.smer) * 20) >= S.hloubka * 0.6)) a.smer += Math.PI * (0.6 + Math.random() * 0.8);
          else { a.x = nx; a.y = ny; a.smer += (Math.random() - 0.5) * 0.02; }
        }
        const per = S.cyklus[0] + S.cyklus[1], f = (t + a.faze * per) % per;
        if (f > S.cyklus[0]) continue;                        // pod vodou
        const q = api.toImg(a.x, a.y, L), X0 = ox + q[0] * sx, Y0 = oy + q[1] * sx;
        if (X0 < -80 || Y0 < -80 || X0 > cw + 80 || Y0 > ch + 80) continue;
        if (sx < 0.12 && a.druh === 'ryba') continue;          // ryby jen zblízka
        if (t - a.tz > 1) { a.zak = zakryto(a.x, a.y); a.tz = t + Math.random() * 0.5; }   // rozložené v čase, ne všechna v jednom snímku
        if (a.zak) continue;
        let k = 'velryba';
        if (a.druh === 'delfin') k = f / S.cyklus[0] > 0.25 && f / S.cyklus[0] < 0.75 ? 'delfin_skok' : 'delfin';
        else if (a.druh === 'velryba') k = f < 2.2 ? 'velryba_fuk' : f > S.cyklus[0] - 1.6 ? 'velryba_ocas' : 'velryba';
        else k = a.druh;
        const im = obr[k][Math.cos(a.smer) - Math.sin(a.smer) < 0 ? 1 : 0];   // na obrazovce doleva = ve světě k západu a severu
        // pixel spritu: zvíře 2,5× větší než skutečně (jako auta a lidé v mapě, jinak by zanikla), nejméně 2 px (zdálky 1 px)
        const p = Math.max(sx < 0.05 ? 1 : 2, Math.round(ZVETSENI * S.delka / 0.2 / SP[a.druh === 'velryba' ? 'velryba' : a.druh === 'delfin' ? 'delfin' : a.druh][0].length * sx));
        let vy = 0;
        if (S.skok) vy = -Math.sin(Math.PI * f / S.cyklus[0]) * (a.druh === 'ryba' ? 3 : 2) * p;
        ctx.drawImage(im, Math.round(X0 - im.width * p / 2), Math.round(Y0 - im.height * p + p + vy), im.width * p, im.height * p);
      }
      ctx.restore();
    }
    return { nastav, kresli };
  };
})();
