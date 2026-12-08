# Reporte del producto · AgroPacha

- **Integrantes** · Braulio Valdivia, Yago Gonzales y Boris Solano
- **Producto** · AgroPacha, pronóstico regional para agricultura, montaña, turismo y gestión municipal en la Cordillera Blanca y su entorno en Áncash. Ejecución local con el servidor Python de la aplicación. Instrucciones en el [README](README.md).
- **Video pitch** · [Ver el video en Google Drive](https://drive.google.com/file/d/16YOYqtsbsQLvn8tb_gF2KzcF5fl9Fas_/view?usp=sharing)

---

## 1. ¿Qué modelo o arquitectura usaron?

**¿Qué modelo usamos y qué datos recibe?** **E50 Final** combina E39 y E42 al 50/50. Ambas ramas comparten los modelos base de E36 y E37. E39 usa las predicciones originales de E36 y su refinador. E42 incorpora un especialista de humedad y temperatura que considera la sombra del terreno y usa su propio refinador. La entrada incluye nueve horas de GFS alrededor de la hora objetivo, medias de 24, 72 y 168 horas, la anomalía respecto a la media de 72 horas y variables derivadas de la elevación. El ensamble transforma la grilla GFS de 17 × 13 en campos de humedad relativa, temperatura y viento sobre la grilla WRF de 70 × 35.

**¿Cómo entrenamos y validamos?** Las redes usan pérdidas basadas en el RMSE normalizado por variable. Según la familia, añaden términos para la rapidez del viento, el punto de rocío o los límites físicos de humedad. Validamos por fechas en cuatro bloques de diez días que empiezan el 15 de marzo, abril, mayo y junio de 2024. Para ajustar los modelos de cada bloque usamos campos WRF de fechas anteriores. En la corrida final se usan las 2 935 horas oficiales.

| Dato | Resultado |
|---|---|
| Arquitectura | **E36** combina ResUNet, CNN dilatadas multiescala, U-Net con atención, CNN temporales, un operador neuronal de Fourier (FNO), redes para humedad y temperatura y para viento, corrección estadística MOS y árboles LightGBM. **E37** incluye esas familias y añade U-Net con bloques ConvNeXt. **E39 y E42** comparten esas predicciones base y aplican refinadores propios. E42 añade el especialista de sombra. |
| Parámetros / tamaño de los pesos | La versión compartida configura **23 redes en E36 y 37 en E37**, más el especialista de sombra y dos refinadores. El paquete final de inferencia ocupa **401,23 MB** e incluye las redes, árboles, refinadores y estadísticas. |
| Score en el leaderboard público | **0.51150** para el envío **Starter-Notebook - E50 Final**, cuyos pesos usa la web. |
| Score en la validación local | En las predicciones históricas fuera de muestra de la mezcla reconstruida por bloque, el skill frente a climatología fue **0.3551 en mayo** (79 horas evaluadas) y **0.3906 en junio** (72 horas evaluadas). |
| Tiempo de inferencia para 24 horas y hardware | **25 s** en una **NVIDIA GeForce RTX 4080 Laptop GPU**. Una ejecución en frío de la función de inferencia produjo 24 mapas horarios a partir del GFS en caché con 168 horas previas. La medición incluye la carga del paquete y excluye la descarga, el arranque de Python y el renderizado. El entrenamiento se ejecutó con dos T4 en Kaggle. |

## 2. ¿Para quién es y qué problema le resuelve?

**¿Quién lo usa y qué le cuesta decidir hoy?** AgroPacha está dirigido a agricultores, cooperativas, andinistas, visitantes y equipos municipales de la Cordillera Blanca y su entorno en Áncash. El Callejón de Huaylas es el valle del río Santa entre la Cordillera Blanca y la Negra y representa uno de los entornos de uso agrícola. La aplicación ofrece pronóstico regional en las celdas cubiertas por la grilla del reto. [Sistema de Información Ambiental Regional de Áncash](https://siar.minam.gob.pe/ancash/mapas/?nid=293710)

**¿Qué cambia en la decisión con AgroPacha?** Cada usuario consulta las mismas predicciones horarias de acuerdo con su actividad.

| Usuario | Decisión que apoya AgroPacha |
|---|---|
| Agricultores y cooperativas | Elegir qué parcela vigilar primero y en qué franja ante una helada. La web muestra la mínima, el inicio y fin del episodio y su duración según el umbral elegido. |
| Andinistas y guías | Comparar dos horas de salida para una ruta y ver qué temperatura y viento se esperan al pasar por cada punto. Pueden escoger un recorrido del atlas o importar un GPX. |
| Visitantes y operadores turísticos | Elegir entre franjas diurnas de dos, tres o cuatro horas para visitar un atractivo, como la laguna Parón o la laguna 69. El planificador ordena las opciones por menor viento máximo y, en caso de empate, mayor temperatura mínima. |
| Municipalidades | Priorizar los distritos que requieren seguimiento. La vista territorial muestra, entre las celdas cubiertas con datos, el mayor porcentaje bajo 0 °C, la hora del pico y la mínima del periodo. El resultado se puede descargar en CSV. |

## 3. ¿Cuál es la propuesta de valor del producto?

**¿Qué gana el usuario?** AgroPacha convierte un pronóstico regional de **3 km** en decisiones por hora y lugar para una parcela, un sendero, un atractivo o un distrito. En agricultura, **Mi Parcela** compara papa, trigo, maíz y quinua Pasankalla según el porcentaje de lecturas dentro del rango térmico de cada cultivo durante hasta **72 horas** de pronóstico.

## 4. ¿Por qué el producto es diferente a algo usual?

**¿Qué lo distingue de una app de clima?** AgroPacha toma un pronóstico de unos **27 km** y lo lleva a **3 km** incorporando el relieve de la Cordillera Blanca. La vista de la parcela reúne selección por mapa o coordenadas, fondo satelital o de relieve y consulta de temperatura, humedad, viento y elevación en el punto elegido.

**¿Por qué le serviría al usuario volver a usarlo?** La web conserva sus parcelas, el cultivo y el umbral en el navegador. Un guía puede volver a comparar salidas para su recorrido y un municipio puede exportar un reporte con el periodo, la cobertura y el modelo que generó el pronóstico. El planificador reúne tarjetas diarias, tablas por hora y una rosa de vientos.

## 5. ¿Cómo usa el producto la salida de su modelo?

**¿Cómo llega el pronóstico desde GFS hasta cada vista?** El flujo final usa GFS de Open-Meteo con caché, prepara las ventanas temporales y el relieve como en el notebook y carga los pesos de la submission elegida. Cada grilla horaria devuelve humedad, temperatura y viento U y V. La web usa la serie por celda para detectar frío en parcelas, toma muestras a lo largo de rutas según la hora de paso, compara franjas para visitas y agrupa las celdas por distrito. El atlas permite consultar el relieve y explorar el viento. La web carga los pesos publicados de E50 Final y calcula la mezcla al 50/50 de E39 y E42. Comparte con el ejemplo de heladas una caché de seis horas para GFS y reutiliza las predicciones del ensamble.

**¿Qué herramientas complementan el pronóstico?** PachaIA explica el pronóstico seleccionado mediante un chat de texto en español y quechua de Áncash–Huailas. Análisis compara GFS interpolado, el ensamble de E50 Final reconstruido fuera de muestra y WRF en los cortes históricos de mayo y junio de 2024, con filtros de zona y elevación. Cooperativa presenta un balance histórico de heladas con descarga de la base que usa el informe de Power BI.

## 6. Limitaciones y próximos pasos

**¿Dónde puede ser menos confiable?** Una celda de 3 km puede abarcar terrenos con distinta altitud y exposición y suavizar extremos de temperatura o viento en una quebrada o un paso de montaña. La cobertura se limita a las celdas del dominio regional y la actualización depende de GFS. El comparador de cultivos mide afinidad térmica durante el periodo disponible. Evaluar la aptitud de una parcela para sembrar también requiere información de suelo, agua, campaña y manejo.

**¿Qué falta y qué haríamos con más tiempo?** Una prueba de regresión sobre el test oficial permitiría cuantificar la diferencia numérica entre el CSV guardado de Kaggle y las predicciones de la aplicación en otro hardware. Con más tiempo, contrastaríamos las alertas con sensores de parcelas para medir aciertos y falsas alarmas por elevación, hora y cultivo. Esos resultados ayudarían a comunicar la incertidumbre y ajustar los umbrales de vigilancia.
