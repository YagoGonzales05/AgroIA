# AgroPacha · Pronóstico por parcela y ruta en la Cordillera Blanca

AgroPacha convierte el pronóstico horario del GFS en mapas regionales de **3 km** de temperatura, humedad relativa y viento. Un agricultor puede guardar parcelas y consultar horas de posible helada. Un guía puede comparar horas de salida en una ruta. Un municipio puede identificar distritos con mayor exposición al frío. Análisis permite explorar errores históricos frente a WRF por hora, zona y elevación.

**Integrantes** · Braulio Valdivia, Yago Gonzales y Boris Solano.

**Video pitch** · [Ver el video en YouTube](https://youtu.be/gi_JFI-oXbA)

**Producto** · Se ejecuta en local con el servidor Python de este repositorio.

## Ejecutar la web

1. Abre la carpeta del repositorio en VS Code. En el menú **Terminal → Nueva terminal**, ejecuta estos comandos desde la raíz del proyecto para crear el entorno con Python 3.14 e instalar las dependencias en Windows.

   ```powershell
   py -3.14 -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```

   En Linux, usa `python3.14 -m venv .venv` y `.venv/bin/python` para los comandos siguientes. PyTorch usa CUDA si está disponible y CPU en los demás equipos.

2. Descarga los pesos de **401,23 MB** y guarda el archivo como `models/modelo.pt`. El programa verifica su SHA-256 antes de cargarlo. [Descargar modelo de Google Drive](https://drive.google.com/file/d/1Oa-JgwITadUToMymCf5voXQYFVRflGz0/view?usp=sharing) · [Guía de pesos y huella digital](models/README.md).

3. Coloca los archivos oficiales en `data/`. El pronóstico necesita `static.npz`. Análisis y el historial de parcelas también leen `train.npz` para comparar con WRF. [Datos oficiales de Kaggle](https://www.kaggle.com/competitions/hackathon-ia-pucp-2026/data) · [Estructura de la carpeta](data/README.md).

4. Inicia el servidor y abre la dirección local. [Abrir AgroPacha](http://127.0.0.1:4173/).

   ```powershell
   .\.venv\Scripts\python.exe app/frontend/serve.py
   ```

   **Primera carga del pronóstico.** Mantén abierta la página y deja el servidor en ejecución mientras Atlas muestre «Cargando el pronóstico…». Cuando se necesita una actualización, AgroPacha descarga el GFS de Open-Meteo y calcula el pronóstico con E50 Final. En nuestra prueba, el cálculo completo tomó unos **2 min 40 s** en una RTX 4080 Laptop, después de la descarga. El tiempo depende del equipo y la conexión y puede ser mayor en CPU. Las consultas siguientes usan la caché y suelen cargar en segundos. Si aparece «El pronóstico no está disponible», comprueba la conexión y pulsa **Volver a intentar**.

Para generar el mapa de heladas de las próximas 24 horas con los mismos pesos y la misma caché, ejecuta el ejemplo. El mapa queda en `app/salidas/alerta_heladas.png`.

```powershell
.\.venv\Scripts\python.exe app/ejemplo_producto.py
```

La interfaz y el pronóstico funcionan sin claves de API. PachaIA explica el pronóstico en un chat de texto en español y quechua de Áncash. [Funciones y configuración del producto](app/frontend/README.md).

## Del GFS al pronóstico de AgroPacha

AgroPacha usa el ensamble **E50 Final**. El servidor obtiene de Open-Meteo la grilla GFS de 17 × 13 en UTC. Para cada hora objetivo `t` usa las **nueve posiciones** `−6, −3, −2, −1, 0, +1, +2, +3, +6` horas, con GFS(t) en la posición central. Prepara medias centradas de 24 y 72 horas, la anomalía respecto de la media de 72 horas y la media de las últimas 168 horas disponibles dentro de esa ventana de calendario. Los campos de relieve, los parámetros de normalización y los pesos del ensamble permiten generar las cuatro variables sobre 70 × 35 celdas.

Cada descarga incluye hasta 168 horas previas y solicita hasta 384 horas futuras. La caché del GFS se reutiliza durante **6 horas**. La predicción regional también se guarda en disco y se reutiliza mientras coincidan la entrada, la grilla y el modelo. Si falla una actualización, el servidor puede utilizar la última descarga que todavía cubra horas futuras.

## Reproducir el entrenamiento en Kaggle

1. Importa el notebook de **E50 Final**, con las salidas de la corrida guardadas. [Abrir `train/submission_notebook.ipynb`](train/submission_notebook.ipynb).
2. Adjunta los cuatro archivos oficiales de la competencia, selecciona **GPU T4 ×2** y ejecuta **Save & Run All**. El notebook fija las semillas, ajusta las combinaciones con bloques temporales y entrena los modelos finales con las **2 935 horas**. Los modelos comunes de E39 y E42 se entrenan una vez.
3. En **Output** encontrarás `submission.csv` con **646 800 filas** y `modelo.pt`. La ejecución guardada tomó aproximadamente **10 h 58 min**. El notebook también acepta la ruta de los archivos oficiales mediante `AGROPACHA_DATA_DIR`. Open-Meteo se usa exclusivamente en el producto.

El envío **Starter-Notebook - E50 Final** obtuvo **0.51150** en el leaderboard público de Kaggle. E50 Final combina E39 y E42 al 50/50 y generó los pesos que usa la web. [Reporte del producto](REPORTE_PRODUCTO.md).
