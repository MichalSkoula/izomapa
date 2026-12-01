"""Hic sunt dracones (doplněk): předá prohlížeči nápisy (nejvýš 4, postupně u rohů mapy) a počet tvorů z assets/doplnky/draci.json (ukázka priklady/draci.sample.json).
Mořské hady a jejich pohyb počítá prohlížeč (draci.js) z rozsahu mapy, hook nepotřebuje data čtverců."""
from __future__ import annotations

import json
from typing import Any


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f = ctx['data_file']
    raw = json.loads(f.read_text(encoding='utf-8')) if f.is_file() else {}
    if raw.get('enabled', True) is False:
        return False
    try:
        pocet = max(0, min(40, int(raw.get('pocet', 12))))
    except (TypeError, ValueError):
        pocet = 12
    napisy = raw.get('napisy', ['HIC SVNT DRACONES'])
    napisy = [napisy] if isinstance(napisy, str) else [str(n) for n in napisy][:4]
    return {'napisy': napisy, 'pocet': pocet}
