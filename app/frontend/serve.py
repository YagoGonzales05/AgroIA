"""Serve the local Pacha AI web prototype and its public forecast endpoint setting."""

import argparse
import json
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit


STATIC_ROOT = Path(__file__).resolve().parent
PUBLIC_SUFFIXES = {'.html', '.css', '.js', '.webp', '.png'}
sys.path.insert(0, str(STATIC_ROOT.parents[1]))


class FrontendHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC_ROOT, **kwargs)

    def send_head(self):
        path = Path(self.translate_path(self.path)).resolve()
        public_report = path == STATIC_ROOT / 'assets' / 'cooperativa.csv'
        if path != STATIC_ROOT and not public_report and (not path.is_relative_to(STATIC_ROOT) or path.suffix not in PUBLIC_SUFFIXES):
            self.send_error(404)
            return None
        return super().send_head()

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == '/api/voice/status':
            from app.frontend.voice_api import speech_status

            self.send_voice_json(speech_status())
            return
        if url.path.startswith('/api/'):
            return self.serve_json(url)
        if urlsplit(self.path).path != '/forecast-config.js':
            super().do_GET()
            return
        live = os.getenv('PACHA_ENABLE_LIVE', '1') == '1'
        default = '/api/forecast/latest' if live else ''
        endpoint = json.dumps(os.getenv('PACHA_FORECAST_API', default).strip())
        body = f'export const forecastEndpoint = {endpoint};\n'.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # The browser can cancel a request when a filter changes.

    def do_POST(self):
        url = urlsplit(self.path)
        if url.path not in ('/api/voice/transcribe', '/api/voice/speak'):
            self.send_voice_json({'error': 'Ruta no encontrada.'}, 404)
            return
        from app.frontend.voice_api import (
            LANGUAGES, MAX_AUDIO_BYTES, MAX_TEXT_BYTES, SpeechUnavailable, synthesize, transcribe,
        )

        hosts = {f'{host}:{self.server.server_port}' for host in ('127.0.0.1', 'localhost')}
        origin = self.headers.get('Origin')
        if self.headers.get('Host') not in hosts or (origin and origin not in {f'http://{host}' for host in hosts}):
            self.send_voice_json({'error': 'Origen de la solicitud no permitido.'}, 403)
            return
        language = dict(parse_qsl(url.query)).get('lang')
        if language not in LANGUAGES:
            self.send_voice_json({'error': 'Idioma no disponible.'}, 400)
            return
        recording = url.path.endswith('/transcribe')
        mime, limit = ('audio/wav', MAX_AUDIO_BYTES) if recording else ('application/json', MAX_TEXT_BYTES)
        size = self.headers.get('Content-Length', '')
        if self.headers.get_content_type() != mime or not size.isdecimal() or len(size) > 7 or not 0 < int(size) <= limit:
            self.send_voice_json({'error': 'Formato o tamaño de audio o texto inválido.'}, 400)
            return
        try:
            self.connection.settimeout(10)
            body = self.rfile.read(int(size))
            if recording:
                self.send_voice_json({'text': transcribe(body, language)})
            else:
                self.send_voice_data(synthesize(body, language), 'audio/wav', 200)
        except SpeechUnavailable as exc:
            self.send_voice_json({'error': str(exc)}, 503)
        except (ValueError, TimeoutError) as exc:
            self.send_voice_json({'error': str(exc)}, 400)
        except Exception as exc:
            self.log_error('Motor de voz %s: %s', url.path, type(exc).__name__)
            self.send_voice_json({'error': 'El motor de voz no pudo completar la consulta.'}, 503)

    def send_voice_json(self, message, status=200):
        body = json.dumps(message, ensure_ascii=False).encode('utf-8')
        self.send_voice_data(body, 'application/json; charset=utf-8', status)

    def send_voice_data(self, body, mime, status):
        try:
            self.send_response(status)
            self.send_header('Content-Type', mime)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def serve_json(self, url):
        from app.frontend.local_api import api

        try:
            payload, status = api(url.path, dict(parse_qsl(url.query))), 200
        except KeyError:
            payload, status = {'error': 'Ruta no encontrada.'}, 404
        except ValueError:
            payload, status = {'error': 'Filtros o datos inválidos.'}, 400
        except Exception as exc:
            self.log_error('API %s: %s', url.path, exc)
            payload, status = {'error': 'Datos no disponibles en este servidor local.'}, 503
        body = json.dumps(payload, allow_nan=False, separators=(',', ':')).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store' if url.path.endswith('latest') else 'private, max-age=180')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4173)
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', args.port), FrontendHandler) as server:
        print(f'Pacha AI disponible en http://127.0.0.1:{server.server_port}/', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
