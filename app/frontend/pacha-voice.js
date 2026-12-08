import { createWeatherConversation, prompts, quechuaSpeech } from './voice-weather.js';

const byId = id => document.getElementById(id);
const rate = 16_000;
const limitSeconds = 15;

async function makeWav(chunks, context) {
  const source = await context.decodeAudioData(await new Blob(chunks).arrayBuffer());
  const size = Math.min(rate * limitSeconds, Math.ceil(rate * source.duration));
  const conversion = new OfflineAudioContext(1, size, rate);
  const input = conversion.createBufferSource();
  input.buffer = source;
  input.connect(conversion.destination);
  input.start();
  const audio = (await conversion.startRendering()).getChannelData(0);
  const wav = new DataView(new ArrayBuffer(44 + 2 * size));
  const tag = (offset, value) => [...value].forEach((c, i) => wav.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, 'RIFF'); wav.setUint32(4, size * 2 + 36, true); tag(8, 'WAVE');
  tag(12, 'fmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true); wav.setUint32(24, rate, true); wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
  tag(36, 'data'); wav.setUint32(40, size * 2, true);
  audio.forEach((value, i) => wav.setInt16(44 + 2 * i, 32767 * Math.max(-1, Math.min(1, value)), true));
  return wav.buffer;
}

async function voiceRequest(action, language, contentType, body, signal) {
  const response = await fetch(`/api/voice/${action}?lang=${language}`, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body,
    signal: AbortSignal.any([signal, AbortSignal.timeout(150_000)]),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new Error(details.error || 'El servidor local no pudo atender la consulta de voz.');
  }
  return response;
}

export function initPachaVoice(getWeather) {
  const answerWeather = createWeatherConversation();
  const selector = byId('voice-language');
  const dictate = byId('dictate');
  const replay = byId('speak');
  const feedback = byId('voice-feedback');
  const input = byId('voice-input');
  const orb = byId('voice-orb');
  const autoSpeak = byId('voice-auto');
  let context, recognition, recording, activeRequest, speaking, last, status, statusRequest;
  let nativeDraft = '';
  let generation = 0;
  const setFeedback = value => { feedback.textContent = value; };
  const activate = () => { orb.dataset.active = ''; };
  const deactivate = () => { delete orb.dataset.active; };

  function unlockAudio() {
    if (!window.AudioContext) return;
    context ??= new AudioContext();
    if (context.state !== 'running') context.resume().catch(() => {});
  }

  async function checkStatus() {
    if (status?.qu?.dictation && status.qu?.speech && status.es?.speech) return status;
    statusRequest ??= fetch('/api/voice/status', { signal: AbortSignal.timeout(5000) })
      .then(response => response.ok ? response.json() : null)
      .catch(() => null)
      .then(value => { status = value; return status; })
      .finally(() => { statusRequest = null; });
    return statusRequest;
  }

  function stopAudio() {
    if (speaking) {
      speaking.onended = null;
      speaking.stop();
      speaking = null;
    }
    window.speechSynthesis?.cancel();
    deactivate();
  }

  function resetVoice() {
    generation++;
    if (recording) {
      recording.stream.getTracks().forEach(track => track.stop());
      recording = null;
    }
    if (recognition) {
      recognition.session.abort();
      recognition = null;
    }
    activeRequest?.abort();
    stopAudio();
    setMic(false);
  }

  function setMic(listening) {
    dictate.textContent = listening ? 'Terminar y enviar' : 'Dictar pregunta';
    dictate.setAttribute('aria-pressed', String(listening));
  }

  function speakInBrowser(text) {
    const engine = window.speechSynthesis;
    if (!engine) return false;
    const message = new SpeechSynthesisUtterance(text);
    message.lang = 'es-PE';
    const voices = engine.getVoices();
    message.voice = voices.find(voice => voice.lang === 'es-PE') || voices.find(voice => voice.lang.startsWith('es')) || null;
    message.onstart = () => { activate(); setFeedback('Reproduciendo respuesta…'); };
    message.onend = () => { deactivate(); setFeedback(''); };
    message.onerror = event => {
      if (event.error === 'interrupted' || event.error === 'canceled') return;
      deactivate(); setFeedback('No se pudo reproducir la voz. Puedes leer la respuesta.');
    };
    engine.speak(message);
    return true;
  }

  async function speak(reply, requestId) {
    const request = new AbortController();
    activeRequest = request;
    const text = reply.language === 'qu' ? quechuaSpeech(reply.text) : reply.text;
    setFeedback('Preparando la respuesta de voz…');
    try {
      if (!(await checkStatus())?.[reply.language]?.speech || !context) {
        throw new Error('La voz local todavía no está disponible.');
      }
      if (requestId !== generation) return;
      // The local speech service accepts 500 characters per request, including spoken numbers.
      const chunks = [];
      for (const word of text.split(/\s+/)) {
        const tail = chunks.length - 1;
        if (tail < 0 || chunks[tail].length + word.length + 1 > 490) chunks.push(word);
        else chunks[tail] += ' ' + word;
      }
      for (const chunk of chunks) {
        const response = await voiceRequest('speak', reply.language, 'application/json', JSON.stringify({ text: chunk }), request.signal);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        if (requestId !== generation) return;
        if (context.state !== 'running') {
          setFeedback('Pulsa Escuchar respuesta para reproducir el audio.');
          return;
        }
        speaking = context.createBufferSource();
        speaking.buffer = buffer;
        speaking.connect(context.destination);
        activate();
        setFeedback('Reproduciendo respuesta…');
        await new Promise(resolve => {
          const done = () => { request.signal.removeEventListener('abort', done); resolve(); };
          request.signal.addEventListener('abort', done, { once: true });
          speaking.onended = done;
          speaking.start();
        });
        if (requestId !== generation) return;
        speaking = null;
      }
      deactivate();
      setFeedback('');
    } catch {
      if (requestId !== generation) return;
      if (reply.language === 'es' && speakInBrowser(reply.text)) return;
      setFeedback('No se pudo reproducir la voz. La respuesta escrita está disponible.');
    }
  }

  function submitQuestion(text, language = selector.value) {
    const question = text.trim().slice(0, 200);
    if (!question) return;
    resetVoice();
    const weather = getWeather();
    last = { language, text: answerWeather(question, language, weather) };
    const turn = document.createElement('article');
    turn.className = 'chat-turn';
    const request = document.createElement('p');
    request.className = 'chat-question';
    request.textContent = question;
    const provenance = document.createElement('small');
    provenance.textContent = (language === 'qu' ? 'Quechua · Áncash-Huailas' : 'Pacha Voice') +
      (weather.state.forecast?.source === 'demo' ? ' · Datos simulados' : '');
    const response = document.createElement('p');
    response.className = 'chat-response';
    response.lang = language === 'qu' ? 'qwh' : 'es-PE';
    response.textContent = last.text;
    turn.append(request, provenance, response);
    const log = byId('voice-answer');
    log.append(turn);
    log.scrollTop = log.scrollHeight;
    input.value = '';
    nativeDraft = '';
    replay.disabled = false;
    if (autoSpeak.checked) speak(last, generation);
    else setFeedback('');
  }

  function startNativeSpanish(requestId) {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) throw new Error('El dictado en español no está disponible en este navegador. Puedes escribir la pregunta.');
    const session = new Recognition();
    const dictation = { session, send: false };
    const prefix = input.value === nativeDraft ? nativeDraft : '';
    let captured = '';
    let failed = false;
    recognition = dictation;
    session.lang = 'es-PE';
    session.continuous = true;
    session.interimResults = true;
    session.onstart = () => {
      if (requestId !== generation) return;
      setMic(true); activate();
      setFeedback('Escuchando… Pulsa Terminar y enviar cuando acabes.');
    };
    session.onresult = event => {
      if (requestId !== generation) return;
      captured = Array.from(event.results, result => result[0].transcript.trim()).filter(Boolean).join(' ');
      input.value = [prefix, captured].filter(Boolean).join(' ').slice(0, 200);
    };
    session.onerror = () => {
      if (requestId !== generation) return;
      failed = true;
      setFeedback('El navegador interrumpió el dictado. Puedes continuar o editar la pregunta.');
    };
    session.onend = () => {
      if (requestId !== generation) return;
      recognition = null;
      setMic(false); deactivate();
      nativeDraft = captured ? input.value.trim() : prefix;
      if (dictation.send && nativeDraft && !failed) submitQuestion(nativeDraft, 'es');
      else if (nativeDraft && !failed) setFeedback('Pulsa Dictar pregunta para continuar o revisa el texto y envíalo.');
      else if (!failed) setFeedback('No se distinguió la pregunta. Puedes volver a dictarla.');
    };
    session.start();
  }

  async function startRecording(requestId, language) {
    if (!(await checkStatus())?.[language]?.dictation) {
      if (requestId !== generation) return;
      if (language === 'es') { startNativeSpanish(requestId); return; }
      throw new Error('El reconocimiento local de quechua aún no está disponible. Puedes escribir la pregunta.');
    }
    if (requestId !== generation) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !context || !window.OfflineAudioContext) {
      throw new Error('Este navegador no puede grabar audio aquí. Puedes escribir la pregunta.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
    if (requestId !== generation) { stream.getTracks().forEach(track => track.stop()); return; }
    try {
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recording = { stream, recorder };
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      const timer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, limitSeconds * 1000);
      recorder.onerror = () => {
        clearTimeout(timer);
        stream.getTracks().forEach(track => track.stop());
        if (requestId !== generation) return;
        recording = null;
        setMic(false); deactivate();
        setFeedback('No se pudo grabar. Inténtalo de nuevo.');
      };
      recorder.onstop = async () => {
        clearTimeout(timer);
        stream.getTracks().forEach(track => track.stop());
        if (requestId !== generation) return;
        recording = null;
        setMic(false);
        setFeedback('Transcribiendo tu pregunta…');
        try {
          const wav = await makeWav(chunks, context);
          if (requestId !== generation) return;
          const request = new AbortController();
          activeRequest = request;
          const response = await voiceRequest('transcribe', language, 'audio/wav', wav, request.signal);
          const result = await response.json();
          if (requestId !== generation) return;
          if (result.text) submitQuestion(result.text, language);
          else { deactivate(); setFeedback('No se pudo distinguir la pregunta. Intenta hablar más cerca del micrófono.'); }
        } catch (error) {
          if (requestId !== generation) return;
          deactivate();
          setFeedback(error.name === 'TimeoutError' ? 'El reconocimiento tardó demasiado. Intenta otra vez.' : 'No se pudo transcribir esa grabación. Puedes intentarlo otra vez o escribir la pregunta.');
        }
      };
      recorder.start();
      setMic(true); activate(); setFeedback('Escuchando… Pulsa Terminar y enviar cuando acabes.');
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      throw error;
    }
  }

  function renderPrompts() {
    const useQuechua = selector.value === 'qu';
    input.placeholder = useQuechua ? 'Kaychaw tapukuy…' : 'Escribe tu pregunta…';
    byId('voice-prompts').replaceChildren(...prompts.map(([es, qu]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = useQuechua ? qu : es;
      button.lang = useQuechua ? 'qwh' : 'es-PE';
      if (useQuechua) button.title = es;
      button.addEventListener('click', () => { unlockAudio(); submitQuestion(button.textContent); });
      return button;
    }));
  }

  selector.addEventListener('change', () => {
    resetVoice();
    nativeDraft = '';
    setFeedback('');
    renderPrompts();
  });
  byId('voice-form').addEventListener('submit', event => {
    event.preventDefault();
    unlockAudio();
    submitQuestion(input.value);
  });
  dictate.addEventListener('click', async () => {
    if (recording?.recorder.state === 'recording') { recording.recorder.stop(); return; }
    if (recognition) {
      if (!recognition.send) {
        recognition.send = true;
        recognition.session.stop();
      }
      return;
    }
    resetVoice();
    unlockAudio();
    setFeedback('Preparando el micrófono…');
    const requestId = generation;
    try { await startRecording(requestId, selector.value); }
    catch (error) {
      if (requestId !== generation) return;
      resetVoice();
      setFeedback(error.name === 'NotAllowedError' ? 'Permite el acceso al micrófono o escribe la pregunta.' : error.message);
    }
  });
  replay.addEventListener('click', () => {
    if (!last) return;
    resetVoice();
    unlockAudio();
    speak(last, generation);
  });
  window.addEventListener('hashchange', () => {
    if (location.hash === '#voz') checkStatus();
    else { resetVoice(); setFeedback(''); }
  });
  if (location.hash === '#voz') checkStatus();
  renderPrompts();
}
