"""Preparación horaria GFS del notebook final de AgroPacha."""
from datetime import datetime, timedelta

import numpy as np

OFFSETS = (-6, -3, -2, -1, 0, 1, 2, 3, 6)

TARGET_SLOT = OFFSETS.index(0)

def timestamp_hours(times):
    epoch = datetime(2020, 1, 1)
    return np.array([
        (datetime.strptime(str(t), "%Y%m%d%H") - epoch) // timedelta(hours=1)
        for t in times
    ], dtype=np.int64)

def build_windows(X, times, offsets=OFFSETS):
    stamps = timestamp_hours(times)
    order = np.argsort(stamps)
    sorted_t = stamps[order]
    pos = {int(t): i for i, t in enumerate(stamps)}
    if len(pos) != len(stamps):
        raise ValueError("Hay horarios GFS duplicados.")

    windows = np.empty((len(X), len(offsets)) + X.shape[1:], dtype=np.float32)
    for i, t0 in enumerate(stamps):
        for j, offset in enumerate(offsets):
            target = int(t0 + offset)
            idx = pos.get(target)
            if idx is None:
                k = int(np.searchsorted(sorted_t, target))
                if k == 0:
                    idx = order[0]
                elif k == len(sorted_t):
                    idx = order[-1]
                else:
                    lo, hi = sorted_t[k - 1:k + 1]
                    if hi - lo <= 6:
                        w = (target - lo) / float(hi - lo)
                        windows[i, j] = (1 - w) * X[order[k - 1]] + w * X[order[k]]
                        continue
                    idx = order[k - 1] if target - lo <= hi - target else order[k]
            windows[i, j] = X[idx]
    return windows

def build_context(X, times):
    stamps = timestamp_hours(times)
    order = np.argsort(stamps)
    sorted_t = stamps[order]
    sums = np.empty((len(X) + 1,) + X.shape[1:], dtype=np.float64)
    sums[0] = 0
    np.cumsum(X[order], axis=0, dtype=np.float64, out=sums[1:])
    means = []
    for span in (24, 72):
        # Ventana centrada: [-12,+11] o [-36,+35] horas.
        start = np.searchsorted(sorted_t, stamps - span // 2, side="left")
        end = np.searchsorted(sorted_t, stamps + span // 2 - 1, side="right")
        counts = (end - start).reshape(-1, 1, 1, 1)
        means.append(((sums[end] - sums[start]) / counts).astype(np.float32))
    history = np.concatenate([means[0], means[1], X - means[1]], axis=-1)

    pos = {int(t): i for i, t in enumerate(stamps)}
    links = np.array([
        [pos.get(int(t) + offset, i) for offset in (-2, -1, 0, 1, 2)]
        for i, t in enumerate(stamps)
    ], dtype=np.int64)
    return history, links

def weekly_gfs(x, times):
    stamps = timestamp_hours(times)
    if np.any(np.diff(stamps) <= 0):
        raise ValueError("Las horas GFS deben estar ordenadas y ser únicas.")
    left = np.searchsorted(stamps, stamps - 167)
    sums = np.empty((len(x) + 1,) + x.shape[1:], dtype=np.float64)
    sums[0] = 0
    np.cumsum(x, axis=0, dtype=np.float64, out=sums[1:])
    count = (np.arange(len(x)) + 1 - left).reshape(-1, 1, 1, 1)
    return ((sums[1:] - sums[left]) / count).astype(np.float32)
