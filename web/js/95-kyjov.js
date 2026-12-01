// Kyjov: vlastní uspořádání panelu (samostatný soubor, aby nekolidoval s upstreamem; běží až po hlavním skriptu).
// Roční období, denní doba a počasí jsou ve sbalovací sekci Nastavení (výchozí rozbalená); panel smí sahat až nad minimapu.
(() => {
  const sez = document.getElementById('seasons')?.parentElement, den = document.querySelector('.panel .daynight'),
    poc = document.getElementById('weather')?.parentElement;
  if (sez && den && poc && !document.querySelector('details.nastaveni')) {
    const d = document.createElement('details'), obal = document.createElement('div');
    d.className = 'nastaveni'; d.open = true;
    d.innerHTML = '<summary>Nastavení</summary>';
    obal.className = 'nastaveni-obsah';
    sez.before(d); obal.append(sez, den, poc); d.append(obal);
  }
  // výška panelu: až 12 px nad minimapu (její výška závisí na tvaru mapy), bez minimapy (mobil) platí CSS
  const mm = document.querySelector('.minimap'), root = document.documentElement;
  const vyska = () => { if (mm && mm.offsetHeight) root.style.setProperty('--minimapa-h', `${mm.offsetHeight + 16 + 12}px`); };
  vyska();
  addEventListener('resize', vyska);
  if (mm && window.ResizeObserver) new ResizeObserver(vyska).observe(mm);
})();
