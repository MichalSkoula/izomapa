// Doplněk „Pravěk“: posuvník v panelu napustí do dnešní krajiny vodu do zvolené nadmořské výšky (hladiny pravěkého jezera
// nebo moře z assets/doplnky/pravek.json). Výšková mřížka celé mapy (PNG z overlay_hook.py) se stáhne, až uživatel poprvé
// posune posuvník. WebGL 2 kreslí terén zvednutý na max(terén, hladina) s hloubkovým testem: kopce nad hladinou vodu za sebou
// zakryjí (průhledně, takže je vidět mapa), pod hladinou je voda, v mělčině světlejší. Překresluje se jen při změně výřezu,
// hladiny nebo denní doby, jinak se do snímku vloží hotový obrázek. Budovy a stromy na souši vodu za sebou nezakrývají.
(() => {
  const ID = 'pravek';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;
  const MAX_BUNEK = 150000;                                   // nejvýš tolik políček mřížky na snímek (jinak se bere každé 2., 3. …)

  const VS = `#version 300 es
    precision highp float;
    uniform sampler2D T; uniform ivec4 R;                     // R = levý sloupec, horní řádek, políček na řádek, krok v políčkách
    uniform vec4 PX, PY, PZ; uniform vec4 G;                  // G = x0, y1, krok m, hladina nad HREF
    uniform vec2 K;                                           // posun a měřítko výšky v PNG
    out float d; out float ok; out vec2 xy;
    const ivec2 ROH[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1));
    void main() {
      int b = gl_VertexID / 6; ivec2 r = ROH[gl_VertexID % 6];
      ivec2 sz = textureSize(T, 0);
      ivec2 p = min(ivec2(R.x + (b % R.z + r.x) * R.w, R.y + (b / R.z + r.y) * R.w), sz - 1);
      vec4 t = texelFetch(T, p, 0);
      float h = (t.r * 65280.0 + t.g * 255.0) / K.y - K.x;
      ok = t.b;
      d = G.w - h;
      vec4 w = vec4(G.x + float(p.x) * G.z, G.y - float(p.y) * G.z, max(h, G.w), 1.0);
      xy = w.xy;
      gl_Position = vec4(dot(PX, w), dot(PY, w), dot(PZ, w), 1.0);
    }`;
  const FS = `#version 300 es
    precision highp float;
    in float d; in float ok; in vec2 xy; uniform float N; uniform ivec3 O; out vec4 o;
    // pixel vody = pixel mapy (zblízka) nebo jejich skupina; O = index levého horního pixelu plátna v mřížce mapy a výška plátna,
    // takže rozptyl (Bayer 4 × 4) i odlesky drží na mapě a při posunu se nehýbou
    const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
    float hash(ivec2 q) { return fract(sin(float(q.x) * 12.9898 + float(q.y) * 78.233) * 43758.5453); }
    void main() {
      if (ok < 0.999) discard;                                // kraj mapy bez terénu
      if (d <= 0.0) { o = vec4(0.0); return; }                // souš: jen zakryje vodu za sebou
      ivec2 q = ivec2(O.x + int(gl_FragCoord.x), O.y + O.z - 1 - int(gl_FragCoord.y));
      float b = (BAYER[(q.y & 3) * 4 + (q.x & 3)] + 0.5) / 16.0;
      float t = smoothstep(0.0, 45.0, d) * 5.0;               // hloubka po pásech jako barvy v pixel-art mapě, mezi nimi rozptyl
      float s = (floor(t) + (fract(t) > b ? 1.0 : 0.0)) / 5.0;
      vec3 c = mix(vec3(0.42, 0.72, 0.78), vec3(0.11, 0.33, 0.52), s);
      if (d < 1.2) c = vec3(0.86, 0.93, 0.92);                // příboj u břehu
      else if (d < 2.5 && b < 0.5) c = mix(c, vec3(0.86, 0.93, 0.92), 0.5);
      else if (d > 8.0 && hash(q) > 0.994) c = mix(c, vec3(0.9, 0.96, 1.0), 0.45);   // odlesky na vlnách
      float a = mix(0.7, 0.94, min(1.0, s * 1.8));
      c *= 1.0 - 0.6 * N;
      o = vec4(c * a, a);
    }`;

  let uklid = null;
  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID);
      if (!D || !(D.hladiny || []).length) return;
      const cam = api.getCam();
      const X = cam.X, Y = cam.Y, Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
      const dnes = Math.floor(D.dno);
      let hl = dnes, tex = null, nacita = false, last = null, V = null, zv = null, gl = null, pr = null, U = null, rect = null;

      // ---------- ovládání v panelu ----------
      const box = document.createElement('details');
      box.className = 'pravek';
      const fmt = (v) => `${Math.round(v)} m n. m.`;
      box.innerHTML = `<summary>Hladina vody</summary>
        <input type="range" class="pravek-h" aria-label="Hladina vody" min="${dnes}" max="${Math.ceil(D.max)}" step="1" value="${dnes}">
        <div class="chips4 pravek-body"></div>
        <p class="pravek-stav"></p>
        <div class="layers pravek-zvirata" hidden>
          <label><input type="checkbox" class="pz-doba" checked> Zvířata té doby</label>
          <label title="Plesiosauři nebyli dinosauři, ale mořští plazi, a vyhynuli před 66 miliony let. Tady jsou pro radost."><input type="checkbox" class="pz-dino"> Dinosauři</label>
          <label title="Výmysl. Ale kdo ví…"><input type="checkbox" class="pz-nessie"> <span></span></label>
        </div>
        <p class="pravek-popis"></p>`;
      box.querySelector('.pz-nessie + span').textContent = D.nessie || 'Nessie';
      // před Vrstvy (blok s .layers, nebo jejich sbalovací sekce), jinak před Místa a příběhy, jinak na konec panelu
      const kam = document.querySelector('details.vrstvy') || document.querySelector('.panel .layers')?.parentElement || document.getElementById('placesBox');
      if (kam) kam.before(box); else document.querySelector('.panel')?.append(box);
      const rng = box.querySelector('.pravek-h'), stav = box.querySelector('.pravek-stav'), body = box.querySelector('.pravek-body');
      const zvBox = box.querySelector('.pravek-zvirata');
      box.querySelector('.pravek-popis').textContent = D.popis || '';
      const stops = [{ vyska: dnes, nazev: 'Dnes' }, ...D.hladiny];
      for (const s of stops) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'px-btn'; b.textContent = s.nazev; b.title = s.vyska > dnes ? fmt(s.vyska) : 'bez vody';
        b.addEventListener('click', () => { rng.value = s.vyska; zmena(); });
        body.append(b);
      }
      const nejde = (proc) => {                               // bez WebGL 2 nebo s chybou shaderu: ovládání vypnout, říct proč
        rng.disabled = true; body.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        hl = dnes; stav.textContent = proc; zvBox.hidden = true;
      };
      // zvířata: druhy té doby podle nejbližší nižší hladiny z dat, k tomu podle zaškrtnutí plesiosauři a Nessie
      function zvirata() {
        zvBox.hidden = hl <= dnes || rng.disabled;
        if (!V || !window.PravekZvirata) return;
        if (!zv) zv = window.PravekZvirata(api, V, D);
        const s = D.hladiny.filter((q) => q.vyska <= hl + 0.5).pop();
        const druhy = [...(box.querySelector('.pz-doba').checked && s ? s.zvirata || [] : []),
          ...(box.querySelector('.pz-dino').checked ? ['plesiosaurus'] : []), ...(box.querySelector('.pz-nessie').checked ? ['nessie'] : [])];
        zv.nastav(hl - D.href, druhy);
      }
      zvBox.addEventListener('change', zvirata);
      function zmena() {
        if (rng.disabled) return;
        hl = +rng.value;
        const s = D.hladiny.find((q) => Math.abs(q.vyska - hl) < 0.5);
        [...body.children].forEach((b, i) => b.setAttribute('aria-pressed', String(Math.abs(stops[i].vyska - hl) < 0.5)));
        stav.textContent = hl <= dnes ? 'Dnešní krajina, bez vody.'
          : s ? `${fmt(hl)}: ${s.nazev}${s.doba ? `, ${s.doba}` : ''}. ${s.text || ''}` : `${fmt(hl)}`;
        last = null;
        if (hl > dnes && !tex && !nacita) nacti();
        zvirata();
      }
      rng.addEventListener('input', zmena);
      zmena();

      // WebGL až při prvním posunu (ne při načtení stránky u každého návštěvníka)
      function pripravGL() {
        try {
          gl = document.createElement('canvas').getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
          if (!gl) { nejde('Tenhle prohlížeč neumí WebGL 2, voda se nezobrazí.'); return false; }
          const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
          pr = gl.createProgram();
          gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
          if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
          U = Object.fromEntries(['T', 'R', 'PX', 'PY', 'PZ', 'G', 'K', 'N', 'O'].map((k) => [k, gl.getUniformLocation(pr, k)]));
          gl.bindVertexArray(gl.createVertexArray());
          const cv = gl.canvas;                               // ztráta kontextu (mobil na pozadí): po obnovení vše znovu
          cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); tex = null; nacita = false; });
          cv.addEventListener('webglcontextrestored', () => { gl = null; if (hl > dnes) nacti(); });
          return true;
        } catch (e) {
          console.warn('pravek:', e); nejde('Vodu se nepodařilo vykreslit (WebGL).'); return false;
        }
      }
      function nacti() {
        if (!gl && !pripravGL()) return;
        nacita = true;
        const im = new Image();
        im.onload = () => {
          gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im);
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
          if (!V) {                                           // výšky i pro zvířata: mřížka ve Float32Array, NaN mimo mapu
            const c = document.createElement('canvas'); c.width = D.w; c.height = D.h;
            const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
            const px = g.getImageData(0, 0, D.w, D.h).data, H = new Float32Array(D.w * D.h);
            for (let i = 0; i < H.length; i++) H[i] = px[i * 4 + 2] > 127 ? (px[i * 4] * 256 + px[i * 4 + 1]) / D.mer - D.posun : NaN;
            V = (x, y) => {                                   // výška nad HREF v bodě (bilineárně), NaN mimo mřížku
              const fx = (x - D.x0) / D.krok, fy = (D.y1 - y) / D.krok, c0 = Math.floor(fx), r0 = Math.floor(fy);
              if (c0 < 0 || r0 < 0 || c0 >= D.w - 1 || r0 >= D.h - 1) return NaN;
              const tx = fx - c0, ty = fy - r0, i = r0 * D.w + c0;
              return H[i] * (1 - tx) * (1 - ty) + H[i + 1] * tx * (1 - ty) + H[i + D.w] * (1 - tx) * ty + H[i + D.w + 1] * tx * ty;
            };
          }
          zvirata();
          last = null;
        };
        im.onerror = () => { nacita = false; stav.textContent = 'Výšky terénu se nepodařilo načíst, zkuste posuvník znovu.'; };
        im.src = D.teren;
      }

      // hloubka (vzdálenost od pozorovatele) na rozsah mapy: rohy mřížky od dna řezu po nejvyšší hladinu
      const dep = (x, y, h) => -(x * Z[0] + h * Z[1] - y * Z[2]);
      const xr = [D.x0, D.x0 + (D.w - 1) * D.krok], yr = [D.y1 - (D.h - 1) * D.krok, D.y1];
      const ds = []; for (const x of xr) for (const y of yr) for (const h of [-300, D.max - D.href + 300]) ds.push(dep(x, y, h));
      const d0 = Math.min(...ds), d1 = Math.max(...ds);
      // rezerva výřezu: voda až (max - dno) nad nejnižším terénem se promítne o tolik dál (pohled shora pod 30°)
      const pad = Math.max(600, (D.max - D.dno) * 1.8 + 100);

      const PIX = 3;                                          // pixel vody aspoň tolik px obrazovky; zblízka = pixel mapy
      const OKRAJ = 120, ZA_POHYBU = 160;                     // px přesahu plátna; ms mezi překresleními při tažení mapy
      let tK = -1e9;
      function kresli(view) {
        const { sx, ox, oy, cw, ch } = view;
        // pixel vody = k pixelů obrázku mapy, mřížka přichycená k mapě (ox, oy); plátno přesahuje obrazovku o OKRAJ px,
        // ať při posunu mezi dvěma překresleními (posunutý starý obrázek) nevznikne u kraje mezera
        const p = Math.max(1, Math.round(PIX / sx)) * sx, M = Math.ceil(OKRAJ / p) + 1;
        const bx = ((ox % p) + p) % p - M * p, by = ((oy % p) + p) % p - M * p;
        const W = Math.ceil((cw + OKRAJ - bx) / p), H = Math.ceil((ch + OKRAJ - by) / p), cv = gl.canvas;
        if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
        rect = [bx, by, W * p, H * p];
        gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        // výřez obrazovky v mřížce (+ rezerva na kopce, které se do výřezu promítnou zdálky)
        const cor = [[0, 0], [cw, 0], [0, ch], [cw, ch]].map(([a, b]) => api.imgToWorld((a - ox) / sx, (b - oy) / sx));
        const c0 = Math.max(0, Math.floor((Math.min(...cor.map((q) => q[0])) - pad - D.x0) / D.krok));
        const c1 = Math.min(D.w - 1, Math.ceil((Math.max(...cor.map((q) => q[0])) + pad - D.x0) / D.krok));
        const r0 = Math.max(0, Math.floor((D.y1 - Math.max(...cor.map((q) => q[1])) - pad) / D.krok));
        const r1 = Math.min(D.h - 1, Math.ceil((D.y1 - Math.min(...cor.map((q) => q[1])) + pad) / D.krok));
        if (c1 <= c0 || r1 <= r0) return;
        const st = Math.max(1, Math.ceil(Math.sqrt((c1 - c0) * (r1 - r0) / MAX_BUNEK)));
        const nc = Math.ceil((c1 - c0) / st), nr = Math.ceil((r1 - r0) / st);
        // svět (x, y, h nad HREF) -> ořezové souřadnice: obrázek mapy toImg (lineární), obrazovka ox + ix·sx, hloubka dep
        const m = cam.mpp, rw = W * p, rh = H * p, k = 2 * sx / rw, q = 2 * sx / rh;
        const PX = [k * X[0] / m, -k * X[2] / m, k * X[1] / m, k * (-cam.x0 / m) + 2 * (ox - bx) / rw - 1];
        const PY = [q * Y[0] / m, -q * Y[2] / m, q * Y[1] / m, -q * cam.y1 / m - 2 * (oy - by) / rh + 1];
        const s = 2 / (d1 - d0), PZ = [-Z[0] * s, Z[2] * s, -Z[1] * s, -2 * d0 / (d1 - d0) - 1];
        gl.useProgram(pr);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U.T, 0);
        gl.uniform4i(U.R, c0, r0, nc, st);
        gl.uniform4f(U.PX, PX[0], PX[1], PX[2], PX[3]); gl.uniform4f(U.PY, PY[0], PY[1], PY[2], PY[3]); gl.uniform4f(U.PZ, PZ[0], PZ[1], PZ[2], PZ[3]);
        gl.uniform4f(U.G, D.x0, D.y1, D.krok, hl - D.href);
        gl.uniform2f(U.K, D.posun, D.mer);
        gl.uniform1f(U.N, view.night || 0);
        gl.uniform3i(U.O, Math.round((bx - ox) / p), Math.round((by - oy) / p), H);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
        gl.drawArrays(gl.TRIANGLES, 0, nc * nr * 6);
      }

      const unsub = api.onFrame((ctx, view) => {
        if (hl <= dnes || !tex || !gl) return;
        const { sx, ox, oy, cw, ch, dpr, now } = view, n = Math.round((view.night || 0) * 20);
        // překreslit při změně okna, noci nebo hladiny hned, při tažení mapy nejvýš jednou za ZA_POHYBU ms, v klidu hned
        const jine = !last || last.cw !== cw || last.ch !== ch || last.dpr !== dpr || last.n !== n;
        const posun = last && (last.sx !== sx || last.ox !== ox || last.oy !== oy);
        if (jine || (posun && (!view.moving || now - tK >= ZA_POHYBU))) { kresli(view); last = { sx, ox, oy, cw, ch, dpr, n }; tK = now; }
        if (!rect) return;
        const f = sx / last.sx, r = [ox + (rect[0] - last.ox) * f, oy + (rect[1] - last.oy) * f, rect[2] * f, rect[3] * f];
        const sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(gl.canvas, ...r); ctx.imageSmoothingEnabled = sm;
        if (zv) zv.kresli(ctx, view);
      }, { layer: 'world', priority: -10 });   // po ostatních doplňcích ve světě: voda zakryje i stopy na polích a trasy
      uklid = () => { unsub(); box.remove(); gl?.getExtension('WEBGL_lose_context')?.loseContext(); gl = null; tex = null; zv = null; };
    },
    onDestroy() { if (uklid) uklid(); uklid = null; },
  });
})();
