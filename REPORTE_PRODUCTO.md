# Reporte del producto · AgroIA

**Hackathon IA PUCP 2026** · Versión de trabajo para integrar el modelo y el frontend.

| Ficha | Estado |
|---|---|
| Integrantes | Pendiente de completar |
| Producto | En integración. El [README](README.md) incluye la ejecución del ejemplo oficial. |
| Video pitch | Pendiente de grabación y enlace |

## 1. ¿Qué modelo o arquitectura usaron?

El modelo final está en desarrollo. Cuando se seleccione el envío de Kaggle, el responsable del entrenamiento completará esta ficha con los datos de esa misma ejecución.

| Dato de la ejecución final | Resultado |
|---|---|
| Arquitectura, entradas y preprocesamiento | Pendiente |
| Función de pérdida y fechas del corte de validación | Pendiente |
| Número de parámetros y tamaño de los pesos | Pendiente |
| Score público de Kaggle de la versión seleccionada | Pendiente |
| Score de validación local | Pendiente |
| Tiempo de inferencia para 24 horas y hardware utilizado | Pendiente |

## 2. ¿Para quién es y qué problema le resuelve?

El usuario previsto es un agricultor de la Cordillera Blanca. Un valle y una ladera pueden quedar dentro de la misma celda del pronóstico global. Al planificar una jornada fría, el agricultor necesita saber qué temperatura se espera cerca de su terreno y durante qué horas conviene vigilar sus cultivos.

## 3. ¿Cuál es la propuesta de valor del producto?

La propuesta es llevar la temperatura, la humedad y el viento a una escala regional de 3 km y facilitar su consulta por zona y hora. La pregunta práctica es «¿cuándo se espera la temperatura más baja cerca de mi parcela?».

## 4. ¿Por qué el producto es diferente a algo usual?

La diferencia propuesta es combinar el detalle espacial del reto con una decisión agrícola concreta. Por ejemplo, consultar la mínima esperada de madrugada en la celda que contiene el terreno ayuda a decidir cuándo revisarlo. La precisión alcanzada se documentará al validar el modelo final.

## 5. ¿Cómo usa el producto la salida del modelo?

El flujo previsto comienza con el GFS actual de Open-Meteo. El producto aplicará el preprocesamiento del notebook y cargará los mismos pesos del envío final de Kaggle. La salida esperada para cada hora es una grilla de 70 × 35 celdas con humedad relativa, temperatura y dos componentes del viento. Para mostrar la temperatura en °C se restan 273,15 a la salida en kelvin. Queda pendiente conectar estas salidas a la interfaz y registrar qué consulta puede reproducir el jurado.

## 6. Limitaciones y próximos pasos

Cada valor representa una celda de unos 3 km. Dentro de ella puede haber diferencias de altitud y exposición, por lo que la temperatura estimada puede diferir de la medida en un cultivo concreto. La cobertura se limita al dominio de la competencia y la actualización depende de la disponibilidad del GFS.

El siguiente paso es probar una misma entrada con el notebook y con la aplicación, comprobar que ambos producen la misma salida y verificar la ubicación y la hora de Lima que muestra el frontend. Después se podrá documentar en qué zonas u horas se observaron los mayores errores.
