"""Local speech models for Pacha Voice (MMS, CC BY-NC 4.0)."""

import io
import json
import os
import wave
from functools import lru_cache
from importlib.util import find_spec
from pathlib import Path
from threading import Lock


SPANISH, QUECHUA = "es", "qu"
LANGUAGES = {SPANISH: "spa", QUECHUA: "qwh"}
RATE = 16_000
MAX_SECONDS = 15
MAX_AUDIO_BYTES = MAX_SECONDS * RATE * 2 + 44
MAX_TEXT_BYTES = 4096
MODEL_DIR = Path(os.environ.get("LOCALAPPDATA", Path.home() / ".cache")) / "PachaAI" / "voice"
TOKENIZER_FILES = ("config.json", "model.safetensors", "special_tokens_map.json", "tokenizer_config.json", "vocab.json")
MODELS = {
    "asr": (
        "facebook/mms-1b-all", "3d33597edbdaaba14a8e858e2c8caa76e3cec0cd",
        TOKENIZER_FILES + ("preprocessor_config.json", "adapter.qwh.safetensors", "adapter.spa.safetensors"),
    ),
    "qwh": ("facebook/mms-tts-qwh", "2aff15e6adf022287a45025139ecc045b1c678f6", TOKENIZER_FILES),
    "spa": ("facebook/mms-tts-spa", "833b96c0278c85cf09776d565ba8f1cb2819f7ec", TOKENIZER_FILES),
}
MODEL_LOCK = Lock()


class SpeechUnavailable(Exception):
    """The optional local voice runtime is missing."""


def available_model(key):
    return all((MODEL_DIR / key / name).is_file() for name in MODELS[key][2])


def speech_status():
    installed = all(find_spec(name) for name in ("torch", "transformers", "numpy"))
    return {
        language: {"dictation": installed and available_model("asr"),
                   "speech": installed and available_model(code)}
        for language, code in LANGUAGES.items()
    }


def prepare_models():
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    from huggingface_hub import hf_hub_download

    for key, (repo, revision, filenames) in MODELS.items():
        for name in filenames:
            target = MODEL_DIR / key / name
            if not target.is_file():
                print(f"Descargando {repo}/{name}", flush=True)
                hf_hub_download(repo, name, revision=revision, local_dir=target.parent, token=False)
    print("Modelos de Pacha Voice disponibles.", flush=True)


@lru_cache(maxsize=1)
def recognition_model():
    import torch
    from transformers import AutoProcessor, Wav2Vec2ForCTC

    folder = MODEL_DIR / "asr"
    torch.set_num_threads(min(6, os.cpu_count() or 1))
    device = "cuda" if torch.cuda.is_available() else "cpu"
    processor = AutoProcessor.from_pretrained(folder, local_files_only=True, target_lang="qwh")
    model = Wav2Vec2ForCTC.from_pretrained(folder, local_files_only=True, use_safetensors=True).to(device).eval()
    model.load_adapter("qwh", local_files_only=True, use_safetensors=True)
    return processor, model, device


@lru_cache(maxsize=2)
def speech_model(code):
    import torch
    from transformers import AutoTokenizer, VitsModel

    torch.set_num_threads(min(6, os.cpu_count() or 1))
    folder = MODEL_DIR / code
    return (
        AutoTokenizer.from_pretrained(folder, local_files_only=True),
        VitsModel.from_pretrained(folder, local_files_only=True, use_safetensors=True).eval(),
    )


def decode_recording(body):
    import numpy as np

    try:
        with wave.open(io.BytesIO(body), "rb") as recording:
            frames = recording.getnframes()
            if (recording.getnchannels(), recording.getsampwidth(), recording.getframerate()) != (1, 2, RATE):
                raise ValueError("El audio debe ser mono PCM de 16 kHz.")
            if not RATE // 5 <= frames <= MAX_SECONDS * RATE:
                raise ValueError("Graba una pregunta de hasta 15 segundos.")
            pcm = recording.readframes(frames)
            if len(pcm) != frames * 2:
                raise ValueError("La grabación llegó incompleta.")
    except (wave.Error, EOFError, OSError) as exc:
        raise ValueError("El audio no es una grabación WAV válida.") from exc
    return np.frombuffer(pcm, dtype="<i2").astype("float32") / 32768


def transcribe(body, language):
    if not speech_status()[language]["dictation"]:
        raise SpeechUnavailable("El reconocimiento local de voz todavía no está disponible.")
    import numpy as np
    import torch

    samples = decode_recording(body)
    if np.sqrt(np.mean(samples ** 2)) < .0015:
        return ""
    code = LANGUAGES[language]
    with MODEL_LOCK, torch.inference_mode():
        processor, model, device = recognition_model()
        if processor.tokenizer.target_lang != code:
            model.load_adapter(code, local_files_only=True, use_safetensors=True)
            processor.tokenizer.set_target_lang(code)
        inputs = processor(samples, sampling_rate=RATE, return_tensors="pt").to(device)
        ids = model(**inputs).logits.argmax(dim=-1)[0]
        return processor.decode(ids).strip()[:200]


def synthesize(body, language):
    try:
        text = json.loads(body)["text"]
    except (ValueError, KeyError, TypeError) as exc:
        raise ValueError("Envía un texto para leer.") from exc
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 500:
        raise ValueError("Envía un texto de 1 a 500 caracteres.")
    if not speech_status()[language]["speech"]:
        raise SpeechUnavailable("La voz local para este idioma todavía no está disponible.")
    import torch

    with MODEL_LOCK, torch.inference_mode():
        tokenizer, model = speech_model(LANGUAGES[language])
        tokens = tokenizer(text.strip(), return_tensors="pt")
        signal = model(**tokens).waveform.squeeze().clamp(-1, 1).numpy()
        rate = model.config.sampling_rate
    result = io.BytesIO()
    with wave.open(result, "wb") as output:
        output.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        output.writeframes((signal * 32767).astype("<i2").tobytes())
    return result.getvalue()


if __name__ == "__main__":
    prepare_models()
