"""Pravěk (doplněk): výšková mřížka celé mapy pro hladinu vody v prohlížeči.

Terén bere ze scén čtverců (build/…/scene.json, `heights` po 5 m, stejný terén jako v dlaždicích), po KROK m ho složí do
jedné mřížky a uloží jako PNG (výška v R a G, B = 255 tam, kde je terén), který prohlížeč stáhne, až uživatel poprvé
posune posuvník. Hladiny, jejich názvy a vysvětlení jsou v assets/doplnky/pravek.json (ukázka priklady/pravek.sample.json)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

KROK = 20.0         # m, krok výškové mřížky (scény mají 5 m; jemnější mřížka by u velké mapy byla v prohlížeči pomalá)
POSUN, MER = 500.0, 20.0    # výška v PNG: (h + POSUN) * MER, tj. po 5 cm v rozsahu -500 až +2 776 m od HREF


def krok(half: float, chci: float = KROK) -> float:
    """krok mřížky blízko `chci`, kterým jde strana čtverce (2·half) beze zbytku, ať čtverce sedí v mřížce bez posunu"""
    return 2 * half / max(1, round(2 * half / chci))


def mrizka(sceny: list, half: float, krok: float = KROK):
    """[(střed x, střed y, scéna)] -> (pole výšek nad HREF, NaN mimo mapu), x levého a y horního okraje.
    Scéna má `n` × `n` výšek po `step` m od severozápadního rohu čtverce (-half, +half)."""
    import numpy as np
    k = int(round(krok / sceny[0][2]['step']))
    if abs(k * sceny[0][2]['step'] - krok) > 1e-6 or abs(2 * half / krok - round(2 * half / krok)) > 1e-6:
        raise ValueError(f'krok {krok} m musí být násobkem kroku scény a dělit stranu čtverce {2 * half} m')
    na = int(round(2 * half / krok))                    # políček mřížky na čtverec; sousední čtverce sdílejí krajní řadu
    xs = [cx for cx, _, _ in sceny]; ys = [cy for _, cy, _ in sceny]
    x0, y1 = min(xs) - half, max(ys) + half
    w = int(round((max(xs) - min(xs)) / krok)) + na + 1; h = int(round((max(ys) - min(ys)) / krok)) + na + 1
    out = np.full((h, w), np.nan)
    for cx, cy, s in sceny:
        n = s['n']
        a = np.asarray(s['heights'], dtype=float).reshape(n, n)[::k, ::k]
        c0 = int(round((cx - half - x0) / krok)); r0 = int(round((y1 - (cy + half)) / krok))
        out[r0:r0 + a.shape[0], c0:c0 + a.shape[1]] = a
    return out, x0, y1


def png(vysky) -> bytes:
    """výšky (NaN = bez terénu) -> PNG RGB: R, G = (h + POSUN) * MER, B = 255 s terénem"""
    import io
    import numpy as np
    from PIL import Image
    ok = np.isfinite(vysky)
    v = np.clip(np.round((np.where(ok, vysky, 0) + POSUN) * MER), 0, 65535).astype(np.uint32)
    rgb = np.stack([v >> 8, v & 255, np.where(ok, 255, 0)], -1).astype(np.uint8)
    b = io.BytesIO(); Image.fromarray(rgb, 'RGB').save(b, 'PNG', optimize=True)
    return b.getvalue()


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f = ctx['data_file']
    if not f.is_file():
        return False
    raw = json.loads(f.read_text(encoding='utf-8'))
    if raw.get('enabled', True) is False or not raw.get('hladiny'):
        return False
    import geo
    sceny = []
    for c in geo.CHUNKS:
        p = Path(geo.chunk_dir(c), 'scene.json')
        if p.is_file():
            s = json.loads(p.read_text(encoding='utf-8'))
            sceny.append((*geo.chunk_center(c), {k: s[k] for k in ('n', 'step', 'heights')}))
    if not sceny:
        return False
    hladiny = []
    for h in raw['hladiny']:
        if not isinstance(h, dict) or not isinstance(h.get('vyska'), (int, float)):
            print('pravek: hladina bez číselné "vyska" vynechána:', h)
            continue
        zv = h.get('zvirata', [])
        hladiny.append({'vyska': float(h['vyska']), 'nazev': str(h.get('nazev', '')), 'doba': str(h.get('doba', '')),
                        'text': str(h.get('text', '')), 'zvirata': [zv] if isinstance(zv, str) else [str(z) for z in zv]})
    if not hladiny:
        return False
    hladiny.sort(key=lambda h: h['vyska'])
    vysky, x0, y1 = mrizka(sceny, geo.HALF, krok(geo.HALF))
    data = png(vysky)
    jm = f'teren_{hashlib.md5(data).hexdigest()[:8]}.png'
    cil = Path(ctx['site_dir'], 'doplnky', ctx['plugin_id'])
    cil.mkdir(parents=True, exist_ok=True)
    for stary in cil.glob('teren_*.png'):
        if stary.name != jm:
            stary.unlink()
    (cil / jm).write_bytes(data)
    import numpy as np
    dno = float(np.nanmin(vysky)) + geo.HREF
    return {'teren': f'doplnky/{ctx["plugin_id"]}/{jm}', 'x0': x0, 'y1': y1, 'krok': krok(geo.HALF), 'w': int(vysky.shape[1]),
            'h': int(vysky.shape[0]), 'posun': POSUN, 'mer': MER, 'href': geo.HREF, 'dno': round(dno, 1),
            'max': float(raw.get('max', hladiny[-1]['vyska'] + 60)), 'hladiny': hladiny, 'popis': str(raw.get('popis', '')),
            'nessie': str(raw.get('nessie', 'Nessie'))}
