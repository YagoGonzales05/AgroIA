"""Lectura de las grillas oficiales y comparación bilineal con WRF."""
from pathlib import Path

import numpy as np

VARIABLES = ('RH', 'T', 'U', 'V')


def timestamps(values):
    values = np.asarray(values).astype(str)
    iso = [f'{s[:4]}-{s[4:6]}-{s[6:8]}T{s[8:]}' for s in values]
    parsed = np.array(iso, dtype='datetime64[h]')
    if parsed.size == 0 or np.any(np.diff(parsed) <= np.timedelta64(0, 'h')):
        raise ValueError('Se requieren fechas UTC ordenadas, únicas y no vacías.')
    return parsed


def load_arrays(root, filename, names):
    path = Path(root) / filename
    if not path.is_file():
        raise FileNotFoundError(f'Falta el archivo oficial {path}.')
    with np.load(path, allow_pickle=False) as archive:
        return {name: archive[name] for name in names}


def load_static(root):
    shapes = dict(dem=(70, 35), gfs_lats=(17,), gfs_lons=(13,),
                  wrf_lats=(70,), wrf_lons=(35,), vars=(4,))
    static = load_arrays(root, 'static.npz', shapes)
    for name, shape in shapes.items():
        if static[name].shape != shape:
            raise ValueError(f'{name} tiene dimensiones {static[name].shape}, se esperaban {shape}.')
        if name != 'vars' and not np.isfinite(static[name]).all():
            raise ValueError(f'{name} contiene valores no finitos.')
    if tuple(static['vars'].astype(str)) != VARIABLES:
        raise ValueError('El orden de variables difiere de RH, T, U, V.')
    for name in ('gfs_lats', 'gfs_lons', 'wrf_lats', 'wrf_lons'):
        expected_direction = -1 if name == 'gfs_lats' else 1
        if not np.all(np.diff(static[name]) * expected_direction > 0):
            raise ValueError(f'Orientación inesperada en {name}.')
    return static


def load_dynamic(root, kind):
    keys = ('X', 'Y', 'times') if kind == 'train' else ('X', 'times')
    data = load_arrays(root, f'{kind}.npz', keys)
    data['times'] = data['times'].astype(str)
    timestamps(data['times'])
    frames = len(data['times'])
    for key, shape in (('X', (17, 13, 4)), ('Y', (70, 35, 4))):
        if key in data and data[key].shape != (frames, *shape):
            raise ValueError(f'{kind}.{key} tiene dimensiones inesperadas: {data[key].shape}.')
    return data


def sample_grid(static):
    """Convert official coordinate axes to fractional GFS row and column indices."""
    indices = []
    for axis in ('lats', 'lons'):
        source = static[f'gfs_{axis}']
        target = static[f'wrf_{axis}']
        if target.min() < source.min() or target.max() > source.max():
            raise ValueError(f'La grilla WRF rebasa el dominio GFS en {axis}.')
        order = np.argsort(source)
        indices.append(np.interp(target, source[order], order))
    row, col = np.meshgrid(*indices, indexing='ij')
    return row, col


def bilinear(x, static):
    row, col = sample_grid(static)
    r0, c0 = row.astype(int), col.astype(int)
    r1 = np.minimum(r0 + 1, x.shape[-3] - 1)
    c1 = np.minimum(c0 + 1, x.shape[-2] - 1)
    dr, dc = (row - r0)[..., None].astype(x.dtype), (col - c0)[..., None].astype(x.dtype)
    top = (1 - dc) * x[..., r0, c0, :] + dc * x[..., r0, c1, :]
    bottom = (1 - dc) * x[..., r1, c0, :] + dc * x[..., r1, c1, :]
    return (1 - dr) * top + dr * bottom
