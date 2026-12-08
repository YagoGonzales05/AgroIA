"""Genera un mapa de heladas con el ensamble de Kaggle que usa la web AgroPacha."""
import argparse
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys

import numpy as np

APP = Path(__file__).resolve().parent
RAIZ = APP.parent
sys.path.insert(0, str(RAIZ))
from app.frontend.local_api import regional_forecast
from app.gfs_forecast import get_gfs_forecast
from app.ensemble_forecast import predict

def alerta_heladas(Y, times, umbral_c=0.0):
    """Para cada píxel: ¿habrá helada en el periodo? y la hora (Lima) de la mínima."""
    T_c = Y[..., 1] - 273.15                               # (N, 70, 35)
    tmin = T_c.min(axis=0)
    hora_min = np.asarray(times)[T_c.argmin(axis=0)]
    helada = tmin < umbral_c
    return tmin, hora_min, helada


def a_hora_lima(t_utc):
    return (datetime.strptime(str(t_utc), "%Y%m%d%H") - timedelta(hours=5)).strftime("%a %d/%m %H:00")


def guardar_mapa(tmin, helada, static, titulo, ruta):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    lats, lons = static["wrf_lats"], static["wrf_lons"]
    ext = [lons.min(), lons.max(), lats.min(), lats.max()]
    fig, ax = plt.subplots(1, 2, figsize=(9, 8), constrained_layout=True)
    im = ax[0].imshow(tmin, origin="lower", extent=ext, cmap="coolwarm")   # origin=lower: fila 0 = sur
    ax[0].set_title("Temperatura mínima (°C)")
    fig.colorbar(im, ax=ax[0], shrink=0.7)
    ax[1].imshow(static["dem"], origin="lower", extent=ext, cmap="gray")
    ax[1].contourf(np.linspace(ext[0], ext[1], tmin.shape[1]), np.linspace(ext[2], ext[3], tmin.shape[0]),
                   helada.astype(float), levels=[0.5, 1.5], colors=["#4aa3ff"], alpha=0.6)
    ax[1].set_title("Zonas con helada (azul) sobre el relieve")
    for a in ax:
        a.set_xlabel("Longitud"); a.set_ylabel("Latitud")
    fig.suptitle(titulo)
    fig.savefig(ruta, dpi=130)
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser(description="Ejemplo de producto: alerta de heladas")
    ap.add_argument("--static", default=str(RAIZ / "data" / "static.npz"), help="ruta a static.npz (de Kaggle)")
    ap.add_argument("--horas", type=int, default=24, help="horas de pronóstico hacia adelante")
    ap.add_argument("--desde", help="fecha pasada YYYY-MM-DD (opcional)")
    ap.add_argument("--hasta", help="fecha pasada YYYY-MM-DD (opcional)")
    a = ap.parse_args()

    if a.horas < 1 or (a.hasta and not a.desde):
        ap.error("Indica un número positivo de horas y usa --hasta junto con --desde.")
    with np.load(a.static, allow_pickle=False) as archive:
        static = dict(archive)
    if a.desde:
        inicio = datetime.strptime(a.desde, "%Y-%m-%d")
        fin = datetime.strptime(a.hasta or a.desde, "%Y-%m-%d") + timedelta(days=1)
        if fin <= inicio:
            ap.error("--hasta debe ser igual o posterior a --desde.")
        x, ts = get_gfs_forecast(start_date=(inicio - timedelta(days=7)).date().isoformat(),
                                 end_date=(fin + timedelta(days=1)).date().isoformat())
        lo, hi = np.searchsorted(ts, [inicio.strftime("%Y%m%d%H"), fin.strftime("%Y%m%d%H")])
        if lo == hi:
            raise ValueError("El GFS no contiene horas para el intervalo solicitado.")
        times = ts[lo:hi]
        Y = predict(x, ts, static, first=int(lo))[:hi-lo]
    else:
        ts, _, values, _, _ = regional_forecast(static)
        now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        keep = (ts >= now.strftime("%Y%m%d%H")) & (ts < (now + timedelta(hours=a.horas)).strftime("%Y%m%d%H"))
        if not keep.any():
            raise ValueError("El pronóstico disponible no cubre las horas solicitadas.")
        times, Y = ts[keep], values[keep]

    tmin, hora_min, helada = alerta_heladas(Y, times)
    (APP / "salidas").mkdir(exist_ok=True)
    ruta = str(APP / "salidas" / "alerta_heladas.png")
    periodo = f"{a_hora_lima(times[0])} a {a_hora_lima(times[-1])} (hora de Lima)"
    guardar_mapa(tmin, helada, static, f"Alerta de heladas · {periodo}", ruta)

    print(f"Periodo: {periodo}")
    print(f"Temperatura mínima en el dominio: {tmin.min():.1f} °C")
    print(f"Zonas con helada: {100 * helada.mean():.0f}% del territorio")
    if helada.any():
        i, j = np.unravel_index(tmin.argmin(), tmin.shape)
        print(f"Punto más frío: lat {static['wrf_lats'][i]:.2f}, lon {static['wrf_lons'][j]:.2f}, "
              f"{static['dem'][i, j]:.0f} m, {tmin[i, j]:.1f} °C el {a_hora_lima(hora_min[i, j])}")
    print("Mapa guardado en", ruta)


if __name__ == "__main__":
    main()
