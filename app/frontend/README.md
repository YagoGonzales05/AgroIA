# AgroPacha

Inicio reúne la portada y la sección Modelo. El comparador de temperatura muestra el GFS nativo y la predicción de validación del ensamble AgroPacha E50 Final del 19 de junio de 2024 a las 04:00 de Lima, sobre la misma zona y escala. La navegación permite abrir por separado Pronóstico, Atlas, Heladas, Mi parcela, Análisis y Cooperativa. Cada vista tiene un enlace directo y admite Atrás y Adelante. Climate, Frost, Planner y PachaIA comparten ubicación, fecha y pronóstico. La demo calcula 16 días simulados en el navegador. El relieve de la grilla oficial y Análisis provienen de los archivos locales del proyecto.

## Ejecutar en local

Desde la raíz del proyecto, con Python 3, ejecuta:

```powershell
python app/frontend/serve.py
```

Abre `http://127.0.0.1:4173/`. Para cambiar el puerto, añade `--port 4174`. Instala las dependencias y coloca los pesos y los datos oficiales indicados en la [guía de instalación](../../README.md). La animación se reproduce una vez por pestaña y puedes saltarla con Escape. La preferencia de movimiento reducido muestra la portada de inmediato.

## Funciones verificables

- **Climate** usa el DEM para el relieve 3D y U/V para la trayectoria de partículas. En 2D se pueden seleccionar celdas y comparar GFS con la grilla regional. El globo muestra campos mundiales simulados para la hora elegida. Dentro de la cobertura de Áncash, los colores y el recuadro de detalle usan la grilla regional seleccionada. La capa de elevación es estática.
- **Frost y Planner** usan un umbral configurable y muestran los periodos de frío, mínimos, máximos y condiciones horarias. Planner añade tarjetas diarias, un gráfico horario y la rosa de los vientos. Los iconos de lluvia y nubosidad en la demo son ilustrativos. El umbral describe temperatura a 2 m y la duración se cuenta por muestras horarias consecutivas.
- **PachaIA** acompaña cada sección con una pista y abre un chat flotante de texto. El selector de la barra superior y el del chat cambian el idioma de toda la página entre español y quechua de Áncash. La preferencia se guarda en el navegador. PachaIA responde con los datos del pronóstico seleccionado.
- **Mi Parcela** guarda el punto, el cultivo, el idioma y el umbral en el almacenamiento de este navegador. El mapa permite seleccionar la celda de 3 km con el ratón o las flechas. El comparador ordena los cultivos por el porcentaje de lecturas de temperatura dentro de sus rangos de referencia. Puede usar el pronóstico del periodo o la validación histórica de junio de 2024 del ensamble de E50 Final. El detalle de cálculo incluye las referencias agronómicas.
- **Análisis** lee las validaciones reales de mayo y junio de 2024. Usa predicciones históricas fuera de muestra del ensamble de E50 Final, reconstruidas por bloque. Compara GFS interpolado, la salida guardada o reproducida del experimento, WRF y el error espacial. Los filtros de zona y elevación afectan RMSE, MAE, sesgo y los mapas. Skill y las curvas corresponden al bloque completo. Los archivos fuente de Kaggle se usan en el servidor ligado al equipo local.

## Conectar una API de pronósticos

El servidor local lee `PACHA_FORECAST_API` del entorno. El ejemplo `.env.example` indica el nombre de la variable. En PowerShell, asigna la URL antes de arrancar el servidor:

```powershell
$env:PACHA_FORECAST_API = 'http://127.0.0.1:8000/api/forecast/latest'
python app/frontend/serve.py
```

La API debe aceptar el origen del frontend mediante CORS si usa otro puerto. Para alojamiento estático se puede configurar `forecast-config.js` con la URL pública de la API. La URL es visible en el navegador.

El pronóstico local usa E50 Final, el ensamble 50/50 de E39 y E42 presentado en Kaggle. Coloca el paquete en `models/modelo.pt`, conserva `data/static.npz` y arranca el servidor con `.venv/Scripts/python app/frontend/serve.py` desde la raíz del proyecto. El servidor prepara los campos GFS con hasta 168 horas de contexto, ejecuta las dos ramas y guarda el pronóstico para reutilizarlo entre consultas. La fecha visible corresponde a la descarga del GFS. Para la demo explícita usa `PACHA_ENABLE_LIVE=0`.

Heladas, Atlas y Pronóstico consultan las mismas grillas horarias. Cooperativa usa la evaluación histórica de heladas. La clasificación municipal cubre los centros de celda de Áncash según [los límites distritales simplificados del INEI 2007](https://github.com/juaneladio/peru-geojson). El CSV incluye el periodo, la fuente y la cobertura por celdas. El recorrido GPX y las parcelas guardadas se procesan en el navegador.

### Contrato

- La respuesta JSON contiene `source: "model"`, `generatedAt`, `modelVersion` y `frames`. Usa timestamps ISO 8601 con zona explícita.
- Cada frame contiene `validAt`, `regional` y opcionalmente `gfs`. Las horas se ordenan de manera ascendente.
- Cada grilla declara `rows`, `cols`, `south`, `north`, `west`, `east` con coordenadas de centros. La grilla regional es de 70 × 35, y la GFS de 17 × 13. Ambas se serializan con la primera fila al sur y la primera columna al oeste. Al empaquetar el GFS de origen, invierte su eje de latitud.
- Los campos planos `temperatureC`, `rhPct`, `windUms` y `windVms` se indexan mediante `row * cols + col`. `temperatureC` se calcula en el backend como Kelvin menos 273.15. Las celdas sin cobertura usan `null` en los cuatro campos.
- Las grillas pueden incluir los campos opcionales `precipitationMmH` y `cloudCoverPct` para representar lluvia y nubosidad cuando el proveedor disponga de ellos.
- La interfaz deriva la velocidad y la dirección del viento de U y V. El panel de frío cuenta las horas por debajo del umbral elegido. Las fechas visibles se convierten a hora de Lima.

El servidor incluido llama a `gfs_forecast.py` y aplica el modelo de Kaggle con sus pesos y normalización. El explorador muestra el error de la conexión cuando la API configurada falla. Sin una URL configurada usa la demo marcada como datos simulados.

## Recursos visuales

- `assets/cordillera.webp` se generó con ImageGen integrado. El encargo de imagen pidió un panorama documental al amanecer del Callejón de Huaylas desde una ladera elevada, con el río Santa, parcelas agrícolas, niebla baja y nevados de la Cordillera Blanca. La composición debía ser muy ancha, con tonos verdes y ámbar apagados, cumbres iluminadas a la derecha y espacio oscuro a la izquierda para el texto de la página. La imagen debía quedar libre de texto, personas, interfaz y marcas de agua.
- `assets/relieve.webp` es un sombreado derivado del DEM oficial, con norte arriba.
- `assets/agriculture.webp` se generó con ImageGen integrado. El encargo representa a una persona de espaldas, al borde de parcelas agrícolas del Callejón de Huaylas al amanecer, con la Cordillera Blanca al fondo.
- El mapa de parcelas usa un mosaico histórico de Landsat WELD servido por NASA GIBS. El globo incluye las costas y fronteras de Natural Earth a escala 1:110 millones y una textura de elevación y batimetría de SRTM15+, derivada de la grilla de 30 minutos de arco de GMT. Los recursos se sirven localmente. [Natural Earth](https://www.naturalearthdata.com/) · [GMT Earth Relief](https://www.generic-mapping-tools.org/remote-datasets/earth-relief.html)
- La introducción dibuja en canvas la semilla luminosa, las raíces en abanico y las hojas translúcidas de la quina. La secuencia dura unos siete segundos y toma como referencia la composición y el ritmo del video original.
