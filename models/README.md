# Pesos del modelo de Kaggle

Esta carpeta está reservada para los pesos de la versión que genera la predicción final del equipo. El formato y el nombre del archivo los define quien entrena el modelo.

1. Exportar los pesos sin el estado del optimizador. Conservar los parámetros de normalización y el orden de canales que necesita la inferencia.
2. Guardar los pesos aquí. Si exceden 100 MB, enlazar la descarga pública en este archivo y en el README principal, e indicar el nombre y la ubicación local esperados.
3. Incluir en `train/submission_notebook.ipynb` el entrenamiento que reproduce el CSV enviado a Kaggle, con los mismos pesos, semillas, rutas relativas y salidas guardadas.
4. Verificar una misma entrada con el notebook y con el producto. Las predicciones deben coincidir al usar el mismo preprocesamiento y las mismas unidades.

**Estado** · Pendiente de entrega por el responsable del modelo.
