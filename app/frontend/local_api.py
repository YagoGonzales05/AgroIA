"""Local data API for the platform. Official competition arrays stay on this machine."""

import json
import os
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from threading import Lock

import numpy as np

from app.official_grid import bilinear, load_dynamic, load_static

ROOT = Path(__file__).resolve().parents[2]
DATA, RESULTS = ROOT / 'data', ROOT / 'results'
MODELS = {'agropacha': 'AgroPacha E39 + E42 (50/50)', 'gfs': 'GFS interpolado'}
CHANNELS = {'RH': 0, 'T': 1, 'U': 2, 'V': 3}
FOLDS = {'mayo', 'junio'}
FORECAST_LOCK = Lock()


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def iso(value):
    return datetime.strptime(str(value), '%Y%m%d%H').replace(tzinfo=timezone.utc).isoformat()


@lru_cache(maxsize=1)
def static():
    return load_static(DATA)


@lru_cache(maxsize=1)
def training_data():
    return load_dynamic(DATA, 'train')


VALIDATION = ROOT / "app" / "validation"


@lru_cache(maxsize=2)
def fold_data(fold):
    data = training_data()
    with np.load(VALIDATION / f"{fold}.npz", allow_pickle=False) as saved:
        idx, times = saved["idx"], saved["times"]
    if not np.array_equal(data["times"][idx], times):
        raise ValueError("Las fechas de validación no coinciden con el archivo oficial.")
    return data["X"][idx], data["Y"][idx], times, np.ones(len(idx), dtype=bool)


@lru_cache(maxsize=4)
def predictions(model, fold):
    if model == "gfs":
        return bilinear(fold_data(fold)[0], static())
    with np.load(VALIDATION / f"{fold}.npz", allow_pickle=False) as saved:
        return saved["p"]


@lru_cache(maxsize=1)
def analytics_catalog():
    return read_json(VALIDATION / "catalog.json")


def regional_mask(zone, elevation):
    dem = static()['dem']
    group = np.digitize(dem, np.percentile(dem, [33.3333, 66.6667]))
    mask = np.ones(dem.shape, dtype=bool)
    if zone == 'north':
        mask[:35] = False
    if zone == 'south':
        mask[35:] = False
    if elevation != 'all':
        mask &= group == ('low', 'middle', 'high').index(elevation)
    return mask


@lru_cache(maxsize=96)
def filtered_metrics(model, fold, variable, zone, elevation):
    _, y, _, _ = fold_data(fold)
    pred = predictions(model, fold)
    mask = regional_mask(zone, elevation)
    diff = (pred[..., CHANNELS[variable]] - y[..., CHANNELS[variable]])[:, mask]
    if not diff.size:
        return {'rmse': None, 'mae': None, 'bias': None, 'count': 0}
    return {'rmse': float(np.sqrt(np.mean(diff ** 2, dtype=np.float64))),
            'mae': float(np.mean(np.abs(diff), dtype=np.float64)),
            'bias': float(np.mean(diff, dtype=np.float64)), 'count': diff.size}


def rounded(values):
    return [round(float(value), 3) if np.isfinite(value) else None for value in np.ravel(values)]


def historical_case(query):
    model = query.get('model', 'agropacha')
    fold = query.get('fold', 'junio')
    variable = query.get('variable', 'T')
    zone = query.get('zone', 'all')
    elevation = query.get('elevation', 'all')
    if model not in MODELS or fold not in FOLDS or variable not in CHANNELS or zone not in {'all', 'north', 'south'} or elevation not in {'all', 'low', 'middle', 'high'}:
        raise ValueError('Filtros de análisis inválidos.')
    x, y, times, selected = fold_data(fold)
    pred = predictions(model, fold)
    index = int(query.get('index', '0'))
    if not 0 <= index < len(y):
        raise ValueError('Hora de validación fuera del bloque.')
    row, col = int(query.get('row', '27')), int(query.get('col', '19'))
    if not 0 <= row < 70 or not 0 <= col < 35:
        raise ValueError('Celda fuera de la cobertura histórica.')
    fields = [bilinear(x[selected][index], static()), pred[index], y[index]]
    channel = CHANNELS[variable]
    offset = 273.15 if variable == 'T' else 0
    mask = regional_mask(zone, elevation)
    fields = [field[..., channel] - offset for field in fields]
    error = fields[1] - fields[2]
    values = error[mask]
    if values.size:
        lo, hi = float(np.min(values)), float(np.max(values))
        counts, edges = np.histogram(values, bins=20, range=(lo, hi if hi > lo else lo + .01))
        step = max(1, len(values) // 280)
        scatter = list(zip(rounded(fields[2][mask][::step]), rounded(fields[1][mask][::step])))
    else:
        counts, edges, scatter = [], [], []
    return {'validAt': iso(times[selected][index]), 'maps': [rounded(np.where(mask, field, np.nan)) for field in (*fields, error)],
            'histogram': {'counts': list(map(int, counts)), 'edges': rounded(edges)}, 'scatter': scatter,
            'series': [rounded(y[:, row, col, channel] - offset), rounded(pred[:, row, col, channel] - offset)],
            'filtered': filtered_metrics(model, fold, variable, zone, elevation)}


def grid(values, prefix):
    terrain = static()
    lats, lons = terrain[f'{prefix}_lats'], terrain[f'{prefix}_lons']
    return {'rows': len(lats), 'cols': len(lons), 'north': float(max(lats)), 'south': float(min(lats)),
            'east': float(max(lons)), 'west': float(min(lons)), 'temperatureC': rounded(values[..., 1] - 273.15),
            'rhPct': rounded(np.clip(values[..., 0], 0, 100)), 'windUms': rounded(values[..., 2]), 'windVms': rounded(values[..., 3])}


def regional_forecast(terrain):
    if os.getenv('PACHA_ENABLE_LIVE', '1') != '1':
        raise FileNotFoundError('La descarga GFS experimental está desactivada.')
    from app.gfs_forecast import get_gfs_forecast

    from app.ensemble_forecast import MODEL_SHA, MODEL_VERSION, predict
    from hashlib import sha256
    from tempfile import NamedTemporaryFile

    forecast_hours = 16 * 24
    cache = RESULTS / "web_gfs_168past_384h.npz"
    output = RESULTS / "web_agropacha_pred.npz"
    RESULTS.mkdir(parents=True, exist_ok=True)
    with FORECAST_LOCK:
        try:
            x, times = get_gfs_forecast(forecast_hours=forecast_hours, past_hours=168,
                                        cache_path=cache, cache_max_age_h=6)
        except Exception:
            if not cache.is_file():
                raise
            with np.load(cache, allow_pickle=False) as old:
                x, times = old["X"], old["times"]
        now = datetime.now(timezone.utc).strftime("%Y%m%d%H")
        if not len(times) or times[-1] < now:
            raise ValueError("El GFS disponible ha vencido.")
        loaded = datetime.fromtimestamp(cache.stat().st_mtime, tz=timezone.utc)
        # El periodo publicado comienza en el ciclo de descarga, después del contexto.
        first = int(np.searchsorted(times, loaded.strftime("%Y%m%d%H")))
        if first >= len(times):
            raise ValueError("No hay horas futuras en la descarga GFS.")
        signature = sha256(MODEL_SHA.encode())
        for v in (x, times, terrain["dem"], terrain["gfs_lats"], terrain["gfs_lons"], terrain["wrf_lats"], terrain["wrf_lons"]):
            signature.update(np.ascontiguousarray(v).tobytes())
        key = signature.hexdigest() + str(first)
        y = None
        if output.is_file():
            with np.load(output, allow_pickle=False) as saved:
                if saved["key"].item() == key:
                    y = saved["regional"]
        if y is None:
            y = predict(x, times, terrain, first=first)
            with NamedTemporaryFile(dir=RESULTS, suffix=".npz", delete=False) as f:
                partial = Path(f.name)
            try:
                np.savez(partial, key=key, regional=y)
                partial.replace(output)
            finally:
                partial.unlink(missing_ok=True)
    return times[first:], x[first:], y, loaded, MODEL_VERSION


def current_forecast():
    times, x, y, loaded, version = regional_forecast(static())
    return {"source": "model", "generatedAt": loaded.isoformat(), "modelVersion": version,
            "frames": [{"validAt": iso(t), "regional": grid(y[i], "wrf"), "gfs": grid(x[i, ::-1], "gfs")}
                       for i, t in enumerate(times)]}



def api(path, query):
    if path == '/api/health':
        return {'status': 'ok', 'experimentalLive': os.getenv('PACHA_ENABLE_LIVE', '1') == '1'}
    if path == '/api/terrain':
        return {'rows': 70, 'cols': 35, 'metres': rounded(static()['dem'])}
    if path == '/api/analytics/catalog':
        return analytics_catalog()
    if path == '/api/analytics/case':
        return historical_case(query)
    if path == '/api/parcel/history':
        row, col = int(query.get('row', '-1')), int(query.get('col', '-1'))
        forecast = predictions('agropacha', 'junio')
        if not (0 <= row < forecast.shape[1] and 0 <= col < forecast.shape[2]):
            raise ValueError('Celda fuera de la cobertura histórica.')
        _, _, times, selected = fold_data('junio')
        return {'model': MODELS['agropacha'], 'period': 'Junio de 2024',
                'times': [iso(t) for t in times[selected]],
                'temperatures': rounded(forecast[:, row, col, CHANNELS['T']] - 273.15)}
    if path == '/api/forecast/latest':
        return current_forecast()
    raise KeyError(path)
