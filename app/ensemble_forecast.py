"""Inferencia del ensamble AgroPacha empaquetado por el notebook de Kaggle."""
from functools import lru_cache
import hashlib
import importlib
from pathlib import Path, PurePosixPath
import sys
from tempfile import TemporaryDirectory

import numpy as np
import torch

from app.ensemble_context import build_context, build_windows, weekly_gfs

MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "modelo.pt"
MODEL_SHA = "98cb5b55d29ae2c4b56860f0a00b0e951750d66d61163457d587a3f4667ca108"
MODEL_VERSION = "AgroPacha E39 + E42 (50/50)"


@lru_cache(maxsize=1)
def runtime():
    with MODEL_PATH.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != MODEL_SHA:
            raise ValueError("modelo.pt no coincide con el ensamble final de AgroPacha.")
    package = torch.load(MODEL_PATH, weights_only=True, map_location="cpu", mmap=True)
    if package["version"] != "AgroPacha-compartido-v1":
        raise ValueError("La versión del ensamble AgroPacha es incompatible.")
    temp = TemporaryDirectory(prefix="AgroPacha_inferencia_")
    root = Path(temp.name)
    for name, tensor in package["files"].items():
        rel = PurePosixPath(name)
        if rel.is_absolute() or ".." in rel.parts or "\\" in name or ":" in name:
            raise ValueError("Ruta interna inválida.")
        data = tensor.numpy()
        if hashlib.sha256(data).hexdigest() != package["sha256"][name]:
            raise ValueError(f"Componente del modelo dañado: {name}")
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        data.tofile(path)
    folders = [root, root / "e36_codigo", root / "e37_codigo"]
    sys.path[:0] = [str(d) for d in folders]
    try:
        modules = {name: importlib.import_module(name) for name in
                   ("e36_train", "e37_train", "e36_meta", "e37_meta", "e42_thermo")}
    finally:
        for folder in folders:
            sys.path.remove(str(folder))
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    torch.set_num_threads(min(6, torch.get_num_threads()))
    return temp, modules, device


def families(root, kind, trainer, bundle, geo, device):
    folder = root / "compartido" / kind / "model"
    with np.load(folder / "stats_base.npz") as z:
        base = dict(z)
    with np.load(folder / "stats_extra.npz") as z:
        extra = dict(z)
    for shard in (0, 1):
        ids = range(shard, len(trainer.ALL), 2)
        trainer.infer(folder, bundle, geo, base, extra, ids, shard == 0, device, shard)
    return trainer.combine(folder, [0, 1]), base["grid"]


def shadow_prediction(root, modules, gfs, weekly, times, hours, geo, grid, device):
    thermo = modules["e42_thermo"]
    tr = modules["e36_train"]
    x, fields = thermo.shadow_fields(gfs, weekly, times, geo,
                                    torch.as_tensor(grid, dtype=torch.float32, device=device), device)
    folder = root / "e42"
    coef = torch.load(folder / "mos_thermo.pt", map_location=device, weights_only=True)
    base = thermo.phys.apply_mos(x, torch.as_tensor(hours, device=device), coef)
    _, net = thermo.new_thermo(device)
    net.load_state_dict(torch.load(folder / "thermo_full.pt", map_location=device, weights_only=True))
    net.eval()
    with torch.autocast(device.type, dtype=torch.float16, enabled=device.type == "cuda"):
        return torch.cat([net(tr.ready(fields[i:i+32]), base[i:i+32]).float().cpu()
                          for i in range(0, len(times), 32)]).numpy()


@torch.inference_mode()
def predict(gfs, times, geo, first=0):
    """Devuelve las horas desde first; usa toda la serie GFS para calcular el contexto."""
    if not 0 <= first < len(times) or gfs.shape != (len(times), 17, 13, 4):
        raise ValueError("Horas o forma GFS incompatibles con AgroPacha.")
    windows = build_windows(gfs, times)
    history, _ = build_context(gfs, times)
    weekly = weekly_gfs(gfs, times)
    temp, mods, device = runtime()
    root = Path(temp.name)
    result = []
    for start in range(first, len(times), 64):
        end = min(start + 64, len(times))
        # Dos vecinos para las redes temporales y otros dos para el refinador.
        lo = max(0, start - 4)
        b = slice(lo, min(end + 4, len(times)))
        ts = times[b]
        hours = np.array([int(t[-2:]) for t in ts])
        links = mods["e36_meta"].neighbors(ts)
        bundle = (windows[b], hours, history[b], links, None, weekly[b], ts)
        f37, _ = families(root, "e37", mods["e37_train"], bundle, geo, device)
        weights = np.load(root / "compartido/e37/model/stack.npy")
        p37 = mods["e37_meta"].blend(f37, hours, weights)
        p37[..., 0] = np.clip(p37[..., 0], 0, 100)
        del f37
        f36, grid = families(root, "e36", mods["e36_train"], bundle, geo, device)

        def refine(branch):
            folder = root / branch
            stack = np.load(folder / f"stack_{branch}.npy")
            state = torch.load(folder / f"refiner_{branch}.pt", map_location="cpu", weights_only=True)
            return mods["e36_meta"].apply_meta(f36, ts, gfs[b], grid, geo["dem"], stack, state, device)

        e39 = 0.5 * (refine("e39").astype(np.float64) + p37)
        paired = mods["e36_train"].FAMILIES.index("paired")
        f36[..., :2, paired] = shadow_prediction(root, mods, gfs[b], weekly[b], ts, hours, geo, grid, device)
        e42 = 0.5 * (refine("e42") + p37)
        prediction = (0.5 * (e39 + e42)).astype(np.float32)
        if not np.isfinite(prediction).all():
            raise ValueError("El ensamble devolvió valores no finitos.")
        result.append(prediction[start-lo:end-lo])
    return np.concatenate(result)
