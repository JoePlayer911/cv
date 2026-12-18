/* Talk to Haru: LLM7 chat (llm.js), browser or ElevenLabs voice, Live2D lip-sync.
   No key is built into this site. A visitor's own ElevenLabs key is kept in
   sessionStorage (gone when the tab closes) unless they tick "Remember". */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const KEY_NAME = 'elevenLabsApiKey';
  const MODE_NAME = 'haruVoiceMode';
  const VOICE_ID = 'hpp4J3VqNfWAUOO0d1Us';
  const SYSTEM = 'You are Haru, a cheerful Live2D character on a personal portfolio website. ' +
    'Answer in the language the visitor writes in. Keep answers short: two or three sentences. ' +
    'Your replies are read aloud, so write numbers as words and do not use emoji, lists or markdown.';

  const audio = $('audioPlayer');
  const notice = $('notice');
  const textInput = $('textInput');
  const sendBtn = $('sendBtn');
  const micBtn = $('micBtn');
  const keyInput = $('elevenKey');
  const rememberBox = $('rememberKey');
  const hasSynth = 'speechSynthesis' in window;
  const history = [];
  let busy = false;

  function say(message, isError) {
    notice.textContent = message || '';
    notice.classList.toggle('is-error', !!isError);
  }

  /* ---------- the visitor's ElevenLabs key ---------- */
  function store(kind) {
    try { return kind === 'local' ? window.localStorage : window.sessionStorage; } catch (e) { return null; }
  }
  function readKey() {
    const s = store('session'), l = store('local');
    return (s && s.getItem(KEY_NAME)) || (l && l.getItem(KEY_NAME)) || '';
  }
  function writeKey(value, remember) {
    const s = store('session'), l = store('local');
    try {
      if (s) s.removeItem(KEY_NAME);
      if (l) l.removeItem(KEY_NAME);
      const target = remember ? l : s;
      if (value && target) target.setItem(KEY_NAME, value);
    } catch (e) { /* storage blocked: the key lives only in the input field */ }
  }
  keyInput.value = readKey();
  rememberBox.checked = !!(store('local') && store('local').getItem(KEY_NAME));
  keyInput.addEventListener('input', () => writeKey(keyInput.value.trim(), rememberBox.checked));
  rememberBox.addEventListener('change', () => writeKey(keyInput.value.trim(), rememberBox.checked));
  $('forgetKey').addEventListener('click', () => {
    keyInput.value = '';
    rememberBox.checked = false;
    writeKey('', false);
    say('The key was removed from this browser.');
  });

  /* ---------- voice mode ---------- */
  let mode;
  try { mode = localStorage.getItem(MODE_NAME); } catch (e) { mode = null; }
  if (!mode) mode = readKey() ? 'eleven' : hasSynth ? 'browser' : 'off';
  if (mode === 'browser' && !hasSynth) mode = 'off';
  const radios = document.querySelectorAll('input[name="voiceMode"]');
  function showMode() {
    radios.forEach((r) => { r.checked = r.value === mode; });
    $('keyBox').hidden = mode !== 'eleven';
  }
  radios.forEach((r) => {
    if (r.value === 'browser' && !hasSynth) r.disabled = true;
    r.addEventListener('change', () => {
      mode = r.value;
      try { localStorage.setItem(MODE_NAME, mode); } catch (e) { /* ignore */ }
      showMode();
    });
  });
  showMode();

  /* ---------- lip-sync state ---------- */
  const lip = { ctx: null, analyser: null, data: null, browserSpeaking: false };
  function setupAnalyser() {
    if (lip.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    lip.ctx = new AC();
    const src = lip.ctx.createMediaElementSource(audio);
    lip.analyser = lip.ctx.createAnalyser();
    lip.analyser.fftSize = 2048;
    lip.data = new Uint8Array(lip.analyser.frequencyBinCount);
    src.connect(lip.analyser);
    lip.analyser.connect(lip.ctx.destination);
  }

  /* ---------- speaking ---------- */
  function clean(text) {
    return text.replace(/[\p{Extended_Pictographic}]/gu, '').replace(/[*_~#`>]/g, '').trim();
  }
  function stopSpeaking() {
    if (hasSynth) speechSynthesis.cancel();
    audio.pause();
    lip.browserSpeaking = false;
  }
  async function speak(text) {
    stopSpeaking();
    const words = clean(text);
    if (!words || mode === 'off') return;
    if (mode === 'eleven') {
      const key = keyInput.value.trim() || readKey();
      if (!key) {
        say('Add your ElevenLabs key under Voice, or choose the browser voice.', true);
        return;
      }
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'Accept': 'audio/mpeg', 'Content-Type': 'application/json', 'xi-api-key': key },
        body: JSON.stringify({
          text: words,
          model_id: 'eleven_multilingual_v2',
          voice_settings: { stability: 0.5, similarity_boost: 0.5 }
        })
      });
      if (!res.ok) {
        let detail = '';
        try {
          const body = await res.json();
          detail = (body.detail && (body.detail.message || body.detail.status)) || '';
        } catch (e) { /* not JSON */ }
        throw new Error(`ElevenLabs refused the request (HTTP ${res.status})${detail ? ': ' + detail : ''}.`);
      }
      const blob = await res.blob();
      if (audio.dataset.url) URL.revokeObjectURL(audio.dataset.url);
      audio.dataset.url = URL.createObjectURL(blob);
      audio.src = audio.dataset.url;
      if (lip.ctx && lip.ctx.state === 'suspended') await lip.ctx.resume();
      await audio.play();
    } else if (hasSynth) {
      const u = new SpeechSynthesisUtterance(words);
      u.lang = /[\u3400-\u9fff]/.test(words) ? 'zh-TW' : $('speechLang').value;
      u.onstart = () => { lip.browserSpeaking = true; };
      u.onend = u.onerror = () => { lip.browserSpeaking = false; };
      speechSynthesis.speak(u);
    }
  }

  /* ---------- conversation ---------- */
  function addTurn(who, text) {
    const li = document.createElement('li');
    li.className = who === 'You' ? 'you' : 'haru';
    const name = document.createElement('span');
    name.className = 'who';
    name.textContent = who;
    const p = document.createElement('p');
    p.textContent = text;
    li.append(name, p);
    $('log').append(li);
    li.scrollIntoView({ block: 'nearest' });
    return li;
  }
  function addReplay(li, text) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn replay';
    b.textContent = 'Say it again';
    b.addEventListener('click', () => {
      setupAnalyser();
      speak(text).catch((err) => say(err.message, true));
    });
    li.append(b);
  }

  async function send(text) {
    text = text.trim();
    if (busy) return;
    if (!text) { say('Type a message first.', true); return; }
    if (typeof callLlm !== 'function') { say('The chat script (llm.js) did not load. Reload the page.', true); return; }
    busy = true;
    sendBtn.disabled = true;
    setupAnalyser(); // inside the click, so the browser allows the audio to start later
    addTurn('You', text);
    textInput.value = '';
    history.push({ role: 'user', content: text });
    while (history.length > 12) history.shift();
    say('Haru is thinking.');
    try {
      const reply = ((await callLlm([{ role: 'system', content: SYSTEM }, ...history], { temperature: 0.8 })) || '').trim()
        || 'Sorry, I have no answer to that.';
      history.push({ role: 'assistant', content: reply });
      addReplay(addTurn('Haru', reply), reply);
      say('');
      await speak(reply);
    } catch (err) {
      console.error(err);
      if (history.length && history[history.length - 1].role === 'user') history.pop();
      say(err && err.message ? err.message : 'Haru did not answer. Check your connection and send the message again.', true);
    } finally {
      busy = false;
      sendBtn.disabled = false;
      textInput.focus();
    }
  }

  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    send(textInput.value);
  });
  textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) {
      e.preventDefault();
      send(textInput.value);
    }
  });

  /* ---------- listening ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  if (!SR) {
    micBtn.disabled = true;
    micBtn.title = 'This browser cannot listen. Chrome, Edge and Safari can.';
  }
  micBtn.addEventListener('click', () => {
    if (!SR) return;
    if (recognition) { recognition.stop(); return; }
    setupAnalyser();
    recognition = new SR();
    recognition.lang = $('speechLang').value;
    recognition.interimResults = false;
    micBtn.setAttribute('aria-pressed', 'true');
    say('Listening.');
    recognition.onresult = (e) => {
      const heard = e.results[0][0].transcript;
      say('');
      send(heard);
    };
    recognition.onerror = (e) => say('Could not hear you (' + e.error + ').', true);
    recognition.onend = () => {
      recognition = null;
      micBtn.setAttribute('aria-pressed', 'false');
      if (notice.textContent === 'Listening.') say('');
    };
    recognition.start();
  });

  /* ---------- Live2D ---------- */
  function startModel() {
    const canvas = $('live2dCanvas');
    const status = $('modelStatus');
    if (!window.PIXI || !PIXI.live2d) {
      status.textContent = 'The Live2D model could not load. The chat still works.';
      return;
    }
    const app = new PIXI.Application({
      view: canvas, autoStart: true, backgroundAlpha: 0, antialias: true,
      resizeTo: canvas.parentElement, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true
    });
    PIXI.live2d.Live2DModel.from('model/haru/haru_greeter_t05.model3.json').then((model) => {
      status.hidden = true;
      app.stage.addChild(model);
      const im = model.internalModel;
      const core = im.coreModel;
      core.setParameterValueById('ParamOpacity', 1);

      function place() {
        const w = app.screen.width, h = app.screen.height;
        const s = (h * 0.95) / im.originalHeight * Number($('scaleSlider').value);
        model.scale.set(s);
        model.x = (w - im.originalWidth * s) / 2 + (w * Number($('xSlider').value)) / 100;
        model.y = h - im.originalHeight * s + (h * Number($('ySlider').value)) / 100;
        $('xValue').textContent = $('xSlider').value;
        $('yValue').textContent = $('ySlider').value;
        $('scaleValue').textContent = Number($('scaleSlider').value).toFixed(2);
      }
      place();
      app.renderer.on('resize', place);
      ['xSlider', 'ySlider', 'scaleSlider'].forEach((id) => $(id).addEventListener('input', place));
      $('mouthIntensitySlider').addEventListener('input', () => {
        $('mouthIntensityValue').textContent = Number($('mouthIntensitySlider').value).toFixed(1);
      });

      let form = 1;
      im.on('beforeModelUpdate', () => {
        const k = Number($('mouthIntensitySlider').value);
        if (lip.analyser && !audio.paused) {
          const data = lip.data;
          lip.analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const amp = sum / data.length;
          const lowEnd = Math.floor(data.length * 0.2), midEnd = Math.floor(data.length * 0.6);
          let low = 0, mid = 0;
          for (let i = 0; i < lowEnd; i++) low += data[i];
          for (let i = lowEnd; i < midEnd; i++) mid += data[i];
          low /= lowEnd; mid /= (midEnd - lowEnd);
          const raw = low > 0 ? Math.min(mid / (low + mid), 1) : 1;
          form += (raw - form) * 0.01;
          core.setParameterValueById('ParamMouthOpenY', Math.min((amp / 128) * k, 1));
          core.setParameterValueById('ParamMouthForm', Math.max(0, Math.min(form * k * 0.5, 1)));
          $('mouthFormValue').textContent = form.toFixed(3);
          $('lowFreqEnergyValue').textContent = low.toFixed(1);
          $('midHighFreqEnergyValue').textContent = mid.toFixed(1);
        } else if (lip.browserSpeaking) {
          // the browser voice gives no audio data, so the mouth follows a made-up rhythm
          const t = performance.now() / 1000;
          const open = 0.3 + 0.3 * Math.sin(t * 17) + 0.2 * Math.sin(t * 29);
          core.setParameterValueById('ParamMouthOpenY', Math.max(0, Math.min(open * k * 0.7, 1)));
        }
      });
    }).catch((err) => {
      console.error('Live2D load error', err);
      status.textContent = 'The Live2D model could not load. The chat still works.';
    });
  }
  startModel();
})();
