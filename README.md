# AgroIA · Pronóstico agrícola para la Cordillera Blanca

Proyecto de la Hackathon IA PUCP 2026. El objetivo es que un agricultor de Áncash pueda elegir su zona y consultar en qué horas se espera más frío. El reto consiste en llevar el pronóstico global GFS, de unos 27 km, a una grilla regional de 3 km para estimar temperatura, humedad y viento.

**Estado del producto** · El frontend y el modelo final están en desarrollo. Este repositorio contiene la estructura de integración y el ejemplo ejecutable de la organización.

| Ficha del equipo | Estado |
|---|---|
| Integrantes | Braulio Valdivia, Yago Gonzales, Boris Solano |
| Video pitch | Pendiente de grabación y enlace |
| Ejecución del producto final | Pendiente del comando de arranque del frontend y de la conexión al modelo |

## Qué va en cada carpeta

| Ruta | Contenido |
|---|---|
| `app/frontend/` | Espacio para la interfaz que está preparando el equipo. |
| `app/gfs_forecast.py` | Descarga de GFS actual desde Open-Meteo, con caché para reutilizar consultas. |
| `app/ejemplo_producto.py` | Ejemplo oficial que genera un mapa de temperatura mínima y heladas mediante interpolación y corrección por altura. |
| `models/` | Pesos del modelo que generó el envío final a Kaggle. Ver [instrucciones de los pesos](models/README.md). |
| `train/submission_notebook.ipynb` | Entrenamiento ejecutado de E39 y E42 con pesos compartidos. |
| `data/` | Archivos oficiales descargados en el equipo local. Ver [datos de Kaggle](data/README.md). |
| `REPORTE_PRODUCTO.md` | [Reporte del producto](REPORTE_PRODUCTO.md) con las seis preguntas de la plantilla. |

## Probar hoy el ejemplo de la organización

Desde la raíz del repositorio, en Windows con Python instalado, abre una terminal y ejecuta cada línea por separado.

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install numpy requests matplotlib
```

Descarga el ZIP desde la pestaña [Data de la competencia en Kaggle](https://www.kaggle.com/competitions/hackathon-ia-pucp-2026/data). Para este ejemplo basta con extraer `static.npz` y colocarlo directamente en `data/static.npz`. Con conexión a Internet, ejecuta lo siguiente.

```powershell
.\.venv\Scripts\python.exe app/ejemplo_producto.py
```

En macOS o Linux, crea el entorno con `python3 -m venv .venv` y usa `.venv/bin/python` en los otros dos comandos. El ejemplo consulta el GFS y guarda el mapa en `app/salidas/alerta_heladas.png`. Para ejecutar también el notebook inicial, instala las dependencias de la plantilla con `python -m pip install -r requirements.txt` dentro del entorno activado.

## Reproducir el entrenamiento en Kaggle

1. Importa [el notebook de entrenamiento](train/submission_notebook.ipynb) en Kaggle.
2. Adjunta los datos oficiales de **Hackathon IA PUCP 2026** y selecciona **GPU T4 ×2**.
3. Ejecuta **Save & Run All**. En **Output** aparecen `submission.csv` y `modelo.pt`. El entrenamiento usa las **2 935 horas oficiales**, semillas fijadas en el código y cuatro bloques temporales para ajustar las combinaciones. La ejecución guardada tomó aproximadamente **10 h 58 min**.

El notebook detecta la carpeta oficial en Kaggle. También admite indicar la carpeta que contiene los cuatro archivos oficiales mediante `AGROPACHA_DATA_DIR`. Consulta el formato y el destino local del modelo en [la guía de pesos](models/README.md).

Los pesos de esta corrida están disponibles para cualquier persona con el enlace. Guarda el archivo descargado como `models/modelo.pt`. [Descargar modelo.pt de Google Drive (401,23 MB)](https://drive.google.com/file/d/1Oa-JgwITadUToMymCf5voXQYFVRflGz0/view?usp=sharing)

## Integración para la entrega final

- **Producto.** Cargar desde la aplicación los mismos pesos y aplicar el preprocesamiento del notebook a los datos actuales de GFS. La descarga de Open-Meteo se usa solo en el producto. Reutilizar la caché y actualizarla cada 1 a 6 horas.
- **Instalación.** Actualizar `requirements.txt` con las versiones usadas, añadir el comando real para iniciar la aplicación y probarlo desde una copia limpia. Configurar mediante variables de entorno cualquier clave que necesite el producto.
- **Presentación.** Completar el reporte con los resultados medidos, añadir los integrantes y enlazar el pitch de hasta cinco minutos.

El entregable B es la [URL pública de AgroIA](https://github.com/YagoGonzales05/AgroIA). El cierre indicado por la organización es el martes 8 de diciembre de 2026 a las 23:59, hora de Lima. [Convocatoria de la hackathon](https://luma.com/rdg0awcq)
