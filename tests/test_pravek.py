"""Doplněk pravek: build hook (doplnky/pravek/overlay_hook.py) a ukázková konfigurace priklady/pravek.sample.json."""
import importlib.util
import io
import json
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('pravek_hook', ROOT / 'doplnky/pravek/overlay_hook.py')
hook = importlib.util.module_from_spec(spec); spec.loader.exec_module(hook)


def scena(f, half=100.0, step=5.0):
    """scéna čtverce se středem (0, 0) a výškami f(x, y) v místních m, řádky od severu jako v prep.py"""
    n = int(2 * half / step) + 1
    xs = np.linspace(-half, half, n); ys = np.linspace(half, -half, n)
    return {'n': n, 'step': step, 'heights': [round(float(f(x, y)), 1) for y in ys for x in xs]}


class MrizkaTest(unittest.TestCase):
    def test_dva_ctverce_vedle_sebe_navazuji(self):
        f = lambda x, y: 0.1 * x + 0.05 * y
        s0 = scena(lambda x, y: f(x, y)); s1 = scena(lambda x, y: f(x + 200, y))
        v, x0, y1 = hook.mrizka([(0.0, 0.0, s0), (200.0, 0.0, s1)], 100.0, krok=20.0)
        self.assertEqual((x0, y1), (-100.0, 100.0))
        self.assertEqual(v.shape, (11, 21))                   # 200 m / 20 m + 1 na výšku, 400 m / 20 m + 1 na šířku
        self.assertFalse(np.isnan(v).any())
        for r, c in [(0, 0), (5, 10), (10, 20), (3, 17)]:     # výška odpovídá poloze i ve druhém čtverci
            self.assertAlmostEqual(v[r, c], f(x0 + c * 20, y1 - r * 20), delta=0.06)

    def test_chybejici_ctverec_je_nan(self):
        s = scena(lambda x, y: 10.0)
        v, _, _ = hook.mrizka([(0.0, 0.0, s), (200.0, 200.0, s)], 100.0, krok=20.0)
        self.assertEqual(v.shape, (21, 21))
        self.assertTrue(np.isnan(v[5, 5]) and np.isnan(v[15, 15]))   # vlevo nahoře a vpravo dole čtverec není
        self.assertEqual((v[15, 5], v[5, 15]), (10.0, 10.0))  # (0, 0) vlevo dole, (200, 200) vpravo nahoře


class KrokTest(unittest.TestCase):
    def test_krok_deli_stranu_ctverce(self):
        self.assertEqual(hook.krok(1150.0), 20.0)
        k = hook.krok(1155.0)                                 # vlastní velikost čtverce: krok se upraví, ať čtverce sedí
        self.assertAlmostEqual(2 * 1155.0 / k, round(2 * 1155.0 / k))

    def test_spatny_krok_odmitne(self):
        with self.assertRaises(ValueError):
            hook.mrizka([(0.0, 0.0, scena(lambda x, y: 0.0))], 100.0, krok=12.0)


class PngTest(unittest.TestCase):
    def test_vyska_se_vrati_po_5_cm_a_nan_ma_modrou_nula(self):
        v = np.array([[-12.34, 0.0, 251.27], [np.nan, 1.0, -499.0]])
        a = np.asarray(Image.open(io.BytesIO(hook.png(v))).convert('RGB')).astype(int)
        h = (a[..., 0] * 256 + a[..., 1]) / hook.MER - hook.POSUN
        ok = a[..., 2] == 255
        self.assertEqual(ok.tolist(), [[True, True, True], [False, True, True]])
        np.testing.assert_allclose(h[ok], v[np.isfinite(v)], atol=0.026)


class UkazkaTest(unittest.TestCase):
    def test_ukazka_ma_hladiny_a_popis(self):
        d = json.loads((ROOT / 'priklady/pravek.sample.json').read_text(encoding='utf-8'))
        self.assertTrue(d['hladiny'] and all('vyska' in h and h.get('nazev') for h in d['hladiny']))
        self.assertTrue(d.get('popis'))
        for h in d['hladiny']:
            self.assertTrue(set(h.get('zvirata', [])) <= {'ryba', 'delfin', 'velryba', 'zralok'})


if __name__ == '__main__':
    unittest.main()
