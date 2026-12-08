# Pesos de E50 Final

El archivo `modelo.pt` (401,23 MB) corresponde a **E50 Final**, el ensamble 50/50 de E39 y E42 con modelos base compartidos. Contiene las redes, los refinadores, los árboles, los parámetros de normalización y el código de inferencia. Los checkpoints contienen tensores del modelo. El paquete se carga con `torch.load(..., weights_only=True)`.

Guarda la descarga como `models/modelo.pt` en tu copia local. Git ignora ese archivo. [Descargar modelo.pt de Google Drive (401,23 MB)](https://drive.google.com/file/d/1Oa-JgwITadUToMymCf5voXQYFVRflGz0/view?usp=sharing)

Puedes comprobar que el archivo corresponde a la corrida documentada comparando el SHA-256.

```text
98cb5b55d29ae2c4b56860f0a00b0e951750d66d61163457d587a3f4667ca108
```

El [notebook ejecutado](../train/submission_notebook.ipynb) muestra el entrenamiento y la generación de `submission.csv` con el mismo ensamble.
