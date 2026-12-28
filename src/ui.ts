import { KEY_FORM } from './key.js';
import { READ_ONLY_PAGE } from './read-only-page.js';

/** The page at /. Its script avoids backquotes, so nothing in it needs escaping here. */
export const UI_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Local Speech Service</title>
<link rel="icon" href="data:,">
<style>
:root {
  color-scheme: light dark;
  --bg: light-dark(#f8f9fb, #0f172a);
  --surface: light-dark(#ffffff, #1e293b);
  --field: light-dark(#ffffff, #0f172a);
  --border: light-dark(#cbd5e1, #475569);
  --text: light-dark(#1a202c, #f1f5f9);
  --muted: light-dark(#5a6577, #a3b1c6);
  --link: light-dark(#4338ca, #a5b4fc);
  --danger: light-dark(#b91c1c, #fca5a5);
  --success: #10b981;
  --primary: #4f46e5;
  --primary-dark: #4338ca;
}
* { box-sizing: border-box; margin: 0; }
[hidden] { display: none !important; }
#storedVoices { margin: 10px 0; }
#recordRow { margin: 12px 0; }
body {
  font: 15px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: var(--bg); color: var(--text); padding: 28px 16px;
}
main, header { max-width: 660px; margin: 0 auto; }
header { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
h1 { font-size: 19px; }
h2 { font-size: 15px; margin-bottom: 12px; }
.muted, label { color: var(--muted); font-size: 13px; }
#status::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 7px; background: var(--border); }
#status.ok::before { background: var(--success); }
#status.err::before { background: var(--danger); }
section { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 18px; margin-bottom: 14px; }
.model { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.model + .model { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border); }
a { color: var(--link); }
textarea, select, input[type=text] {
  width: 100%; font: inherit; color: var(--text); background: var(--field);
  border: 1px solid var(--border); border-radius: 7px; padding: 9px 10px;
}
textarea { min-height: 130px; resize: vertical; display: block; margin-top: 4px; }
select, input[type=text] { margin-top: 4px; }
#models { max-height: 420px; overflow-y: auto; }
fieldset { border: 0; padding: 0; margin: 12px 0; }
legend, #addVoice label { color: var(--muted); font-size: 13px; }
fieldset label { display: block; margin-top: 4px; color: var(--text) !important; }
:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.row { display: flex; gap: 12px; margin-top: 12px; }
.row label { flex: 1; min-width: 0; }
.between { display: flex; justify-content: space-between; }
#description { margin: 8px 0 14px; min-height: 3em; }
button, .button {
  font: inherit; font-weight: 600; border-radius: 7px; padding: 8px 16px; cursor: pointer; white-space: nowrap;
  border: 1px solid var(--border); background: transparent; color: inherit; text-decoration: none; display: inline-block;
}
button.primary { background: var(--primary); border-color: var(--primary); color: #fff; }
button.primary:hover:not(:disabled) { background: var(--primary-dark); }
button:disabled { opacity: .5; cursor: not-allowed; }
.actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.error { color: var(--danger); font-size: 14px; }
#error { margin-top: 12px; }
#result { margin-top: 14px; }
audio { width: 100%; display: block; margin-bottom: 10px; }
</style>
</head>
<body>${KEY_FORM}${READ_ONLY_PAGE}
<header>
  <h1>Local Speech Service</h1>
  <span id="status" class="muted" role="status">Connecting…</span>
</header>
<main>
  <section>
    <h2>Models</h2>
    <div id="models" class="muted">Loading…</div>
  </section>
  <section>
    <h2>Speak</h2>
    <label for="text" class="between"><span>Text</span><span id="count"></span></label>
    <textarea id="text">Hello! This is a voice running entirely on your own machine.</textarea>
    <div class="row">
      <label>Model <select id="model"></select></label>
      <label id="languageField">Language <select id="language"></select></label>
    </div>
    <div class="row">
      <label>Voice <select id="voice"></select></label>
      <label>Format
        <select id="format"><option value="mp3">MP3</option><option value="opus">Opus</option><option value="wav">WAV</option></select>
      </label>
    </div>
    <p id="description" class="muted"></p>
    <div class="actions">
      <button id="speak" class="primary" disabled>Speak</button>
      <button id="stop" hidden>Stop</button>
      <span id="progress" class="muted" role="status"></span>
    </div>
    <p id="error" class="error" role="alert" hidden></p>
    <div id="result" hidden>
      <audio id="player" controls></audio>
      <a id="save" class="button" hidden>Save</a>
    </div>
  </section>
  <section class="write">
    <h2>Your voices</h2>
    <p id="cloningOff" class="muted" hidden>The pocket-tts and zonos3-mini models can speak in a voice copied from a recording. That is turned off. To turn it on, set <code>SPEAK_CLONING=true</code> and restart the service.</p>
    <p id="cloningOn" class="muted" hidden>Copy a voice from a recording, then choose a pocket-tts model or zonos3-mini above to speak with it. The recording stays on the computer running this service.</p>
    <p id="stillStored" class="muted" hidden>These voices can't be used while it is off, but their recordings are still stored. You can delete them here.</p>
    <div id="storedVoices"></div>
    <form id="addVoice" hidden>
      <div class="row">
        <label>Name <input type="text" id="voiceName" maxlength="60" required></label>
        <label>Recording, 10 to 15 seconds of clear speech<br><input type="file" id="recording" accept="audio/*,video/mp4,video/webm" required></label>
      </div>
      <div class="actions" id="recordRow"><button type="button" id="record">Record now</button><span id="recordProgress" class="muted">Or use your microphone.</span></div>
      <audio id="recordingPlayer" controls hidden></audio>
      <fieldset id="consent"><legend>Whose voice is it? Only copy a voice with its owner's consent.</legend></fieldset>
      <div class="actions"><button id="add" class="primary">Add voice</button><span id="voiceProgress" class="muted" role="status"></span></div>
    </form>
    <p id="voiceError" class="error" role="alert" hidden></p>
  </section>
</main>
<script>
const $ = id => document.getElementById(id);
const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
const TYPES = { mp3: 'audio/mpeg', opus: 'audio/ogg', wav: 'audio/wav' };
let models = [];
let voices = [];
let stored = []; // the added voices, which can be deleted even when they can't be used
let maxChars = Infinity;
const RECORD_SECONDS = 15; // the service ignores the rest
let job = null; // the request being spoken
let playerUrl = '';
let recorder = null; // while the microphone is on
let recordingUrl = '';
let saveUrl = '';

function element(tag, properties, children) {
  const el = Object.assign(document.createElement(tag), properties);
  el.append(...(children || []));
  return el;
}

async function api(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Could not reach the service. Is it still running?');
  }
  if (!response.ok) {
    const answer = await response.json().catch(() => ({}));
    throw new Error(answer.error || 'The service answered ' + response.status);
  }
  return response;
}

function showError(message, id = 'error') {
  $(id).textContent = message;
  $(id).hidden = !message;
}

// ── Models ──────────────────────────────────────────────────────────────────

function currentModel() {
  return models.find(m => m.name === $('model').value);
}

function showModels() {
  $('models').className = '';
  $('models').replaceChildren(...models.map(m => {
    const state = !m.available ? 'Not available for this kind of computer' : m.downloading ? 'Downloading…' : m.downloaded ? 'Downloaded' : 'Not downloaded';
    const details = element('div', { className: 'muted' }, [
      m.size_mb + ' MB · ' + [m.voices ? m.voices + ' voices' : '', m.clones ? 'copies voices' : ''].filter(Boolean).join(', ') + ' · ' + (m.languages.length > 1 ? m.languages.length + ' languages' : languageNames.of(m.languages[0])) + ' · ',
      element('a', { href: m.licence_url, target: '_blank', rel: 'noopener', textContent: m.licence + ' licence' }), ' · by ' + m.credit + ' · ',
      element('a', { href: m.source, target: '_blank', rel: 'noopener', textContent: 'source' }), ' · ' + state,
    ]);
    const info = element('div', {}, [element('strong', { textContent: m.name }), details]);
    info.append(element('div', { className: 'muted', textContent: m.needs }));
    if (m.restrictions) info.append(element('div', { className: 'muted' }, [
      m.restrictions + ' ', element('a', { href: m.terms_url, target: '_blank', rel: 'noopener', textContent: 'Full terms' }),
    ]));
    if (m.download_error) info.append(element('div', { className: 'error', textContent: 'Download failed: ' + m.download_error }));
    const canDownload = m.available && !m.downloading && (!m.downloaded || m.download_error);
    return element('div', { className: 'model' }, canDownload || m.downloading
      ? [info, element('button', { className: 'write', textContent: m.download_error ? 'Try again' : 'Download', disabled: m.downloading, onclick: () => pull(m.name) })]
      : [info]);
  }));
}

async function pull(name) {
  showError('');
  try {
    await api('/models/' + encodeURIComponent(name) + '/pull', { method: 'POST' });
  } catch (err) {
    showError(err.message);
  }
  await refresh();
}

let shownModels = '';
async function refresh() {
  try {
    const answer = await (await api('/models')).json();
    // Models that copy voices are no use while that is turned off.
    models = answer.models.filter(m => answer.cloning || m.voices || m.name === answer.default);
    maxChars = answer.max_chars;
    showCloning(answer);
    // Redrawing only on a change keeps keyboard focus where it is.
    if (JSON.stringify(models) !== shownModels) showModels();
    shownModels = JSON.stringify(models);
    if (!voices.length) await loadChoices(answer.default);
    $('status').className = 'muted ok';
    $('status').textContent = 'Running';
  } catch {
    $('status').className = 'muted err';
    $('status').textContent = $('keyForm').hidden ? 'Not reachable' : 'Locked';
  }
  updateControls();
}

async function keepRefreshing() {
  await refresh();
  setTimeout(keepRefreshing, models.some(m => m.downloading) ? 1000 : 5000);
}

// ── Choices ─────────────────────────────────────────────────────────────────

async function loadChoices(defaultModel) {
  ({ voices, stored } = await (await api('/voices')).json());
  $('model').replaceChildren(...models.map(m => element('option', { value: m.name, textContent: m.name + (m.name === defaultModel ? ' – default' : '') })));
  $('model').value = defaultModel;
  showChoices();
  showStoredVoices();
}

/** Offers the chosen model's languages and voices. */
function showChoices() {
  const model = currentModel();
  const languages = model.languages.map(code => element('option', { value: code, textContent: languageNames.of(code) }));
  $('language').replaceChildren(...languages.sort((a, b) => a.textContent.localeCompare(b.textContent)));
  $('language').value = model.languages[0];
  $('languageField').hidden = languages.length < 2;

  const own = voices.filter(v => v.model === model.name);
  const groups = new Map();
  for (const v of own) {
    const accent = { 'en-US': 'American', 'en-GB': 'British', 'en-IE': 'Irish' }[v.locale] || (v.locale ? languageNames.of(v.locale) : v.added ? 'Your voices' : v.gender ? 'Any accent' : 'Characters');
    if (!groups.has(accent)) groups.set(accent, element('optgroup', { label: accent }));
    const label = v.name + (v.gender ? ' (' + v.gender + ')' : '') + (v.default_for.length === model.languages.length ? ' – default' : '');
    groups.get(accent).append(element('option', { value: v.id, textContent: label }));
  }
  $('voice').replaceChildren(...groups.values());
  $('voice').value = (own.find(v => v.default) || own[0] || { id: '' }).id;
  describeVoice();
  updateControls();
}

/** Some voices suit only some languages, so a new language brings its own default. */
function suggestVoice() {
  const better = voices.find(v => v.model === $('model').value && v.default_for.includes($('language').value));
  if (better) $('voice').value = better.id;
  describeVoice();
}

function describeVoice() {
  const voice = voices.find(v => v.model === $('model').value && v.id === $('voice').value);
  $('description').textContent = voice ? voice.description : 'This model has no voices of its own. Add one under Your voices.';
}

// ── Your voices ─────────────────────────────────────────────────────────────

function showCloning({ cloning, consent }) {
  $('cloningOff').hidden = cloning;
  $('cloningOn').hidden = $('addVoice').hidden = !cloning;
  if (!cloning || $('consent').children.length > 1) return;
  $('consent').append(...Object.entries(consent).map(([value, meaning]) =>
    element('label', {}, [element('input', { type: 'radio', name: 'consent', value, required: true }), ' ' + meaning])));
}

function showStoredVoices() {
  $('stillStored').hidden = $('cloningOff').hidden || !stored.length;
  $('storedVoices').replaceChildren(...stored.map(v => element('div', { className: 'model' }, [
    element('div', {}, [element('strong', { textContent: v.name }), element('div', { className: 'muted', textContent: 'Added on ' + v.added_at.slice(0, 10) + '.' })]),
    element('button', { textContent: 'Delete', onclick: () => removeVoice(v) }),
  ])));
}

async function reloadVoices(select) {
  ({ voices, stored } = await (await api('/voices')).json());
  showStoredVoices();
  const [language, voice] = [$('language').value, select || $('voice').value];
  showChoices();
  $('language').value = language;
  if (voices.some(v => v.model === $('model').value && v.id === voice)) $('voice').value = voice;
  describeVoice();
  updateControls();
}

async function removeVoice(voice) {
  if (!confirm('Delete the voice ' + voice.name + ' and its recording? This cannot be undone.')) return;
  showError('', 'voiceError');
  try {
    await api('/voices/' + encodeURIComponent(voice.id), { method: 'DELETE' });
    await reloadVoices();
  } catch (err) {
    showError(err.message, 'voiceError');
  }
}

/** Lets people hear the recording they made or chose, before they add it. */
function showRecording() {
  if (recordingUrl) URL.revokeObjectURL(recordingUrl);
  const file = $('recording').files[0];
  recordingUrl = file ? URL.createObjectURL(file) : '';
  $('recordingPlayer').hidden = !file;
  if (file) $('recordingPlayer').src = recordingUrl;
  else $('recordingPlayer').removeAttribute('src');
  $('recordProgress').textContent = file ? 'Listen to it below, then add the voice, or record again.' : 'Or use your microphone.';
}

async function openMicrophone() {
  // Browsers leave this out of pages on other computers, unless they use HTTPS.
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    throw new Error('This browser only allows recording at http://localhost or over HTTPS. Record with another app, then choose the file.');
  }
  try {
    // Echo cancelling is made for calls, and changes how a voice sounds.
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false } });
  } catch (err) {
    if (err.name === 'NotAllowedError') throw new Error('The microphone is blocked. Allow it for this page in your browser, then try again.');
    if (err.name === 'NotFoundError') throw new Error('No microphone was found.');
    throw new Error('The microphone could not be used: ' + err.message);
  }
}

/** Starts recording, or stops if it already is. Nothing is sent until the voice is added. */
async function record() {
  if (recorder) return recorder.stop();
  showError('', 'voiceError');
  $('voiceProgress').textContent = '';
  $('recordingPlayer').pause();
  $('record').disabled = $('add').disabled = $('recording').disabled = true;
  let microphone;
  let timer;
  try {
    microphone = await openMicrophone();
    recorder = new MediaRecorder(microphone);
    const pieces = [];
    recorder.ondataavailable = event => pieces.push(event.data);
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start();
    const started = Date.now();
    const seconds = () => (Date.now() - started) / 1000;
    const showTime = () => {
      $('recordProgress').textContent = 'Recording: ' + Math.floor(seconds()) + ' of ' + RECORD_SECONDS + ' seconds. Read something aloud in your normal voice.';
      if (seconds() >= RECORD_SECONDS && recorder.state === 'recording') recorder.stop();
    };
    showTime();
    timer = setInterval(showTime, 200);
    $('record').textContent = 'Stop';
    $('record').disabled = false;
    await stopped;
    if (seconds() < 5) throw new Error('That was too short. Record at least 5 seconds. 10 to 15 works well.');
    // Handed to the file field, so that it is sent just like a chosen file.
    const type = recorder.mimeType;
    const made = new DataTransfer();
    made.items.add(new File(pieces, 'My recording.' + (type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'), { type }));
    $('recording').files = made.files;
  } catch (err) {
    showError(err.message, 'voiceError');
  } finally {
    clearInterval(timer);
    if (microphone) microphone.getTracks().forEach(track => track.stop());
    recorder = null;
    $('record').textContent = 'Record now';
    $('record').disabled = $('add').disabled = $('recording').disabled = false;
    showRecording();
  }
}

async function addVoice(event) {
  event.preventDefault();
  const form = new FormData();
  form.append('name', $('voiceName').value);
  form.append('consent', document.querySelector('[name=consent]:checked').value);
  form.append('recording', $('recording').files[0]);
  showError('', 'voiceError');
  $('add').disabled = $('record').disabled = true;
  $('voiceProgress').textContent = 'Adding…';
  try {
    const added = await (await api('/voices', { method: 'POST', body: form })).json();
    $('addVoice').reset();
    showRecording();
    await reloadVoices(added.id);
    $('voiceProgress').textContent = added.name + ' is ready.';
  } catch (err) {
    $('voiceProgress').textContent = '';
    showError(err.message, 'voiceError');
  }
  $('add').disabled = $('record').disabled = false;
}

// ── Speaking ────────────────────────────────────────────────────────────────

function updateControls() {
  const length = $('text').value.length;
  const model = currentModel();
  $('count').textContent = length.toLocaleString() + (maxChars < Infinity ? ' / ' + maxChars.toLocaleString() : '') + ' characters';
  $('count').className = length > maxChars ? 'error' : '';
  $('speak').disabled = Boolean(job) || !model || !$('voice').value || !model.downloaded || !$('text').value.trim() || length > maxChars;
  $('stop').hidden = !job;
  if (!job) $('progress').textContent = model && !model.downloaded ? 'Download the model first.' : '';
}

function play(url) {
  const old = playerUrl;
  playerUrl = url;
  $('player').src = url;
  if (old) URL.revokeObjectURL(old);
  // Browsers may refuse to start sound by themselves. The play button still works.
  $('player').play().catch(() => {});
}

/** Plays MP3 pieces as they arrive. Returns null in a browser that can't. */
function livePlayer() {
  if (!window.MediaSource || !MediaSource.isTypeSupported(TYPES.mp3)) return null;
  const source = new MediaSource();
  const opened = new Promise(resolve => source.addEventListener('sourceopen', () => resolve(source.addSourceBuffer(TYPES.mp3)), { once: true }));
  play(URL.createObjectURL(source));
  return {
    async add(piece) {
      const target = await opened;
      const added = new Promise((resolve, reject) => {
        target.addEventListener('updateend', resolve, { once: true });
        target.addEventListener('error', () => reject(new Error('The browser could not play this audio')), { once: true });
      });
      target.appendBuffer(piece);
      await added;
    },
    async finish() {
      await opened;
      if (source.readyState === 'open') source.endOfStream();
    },
  };
}

async function speak() {
  const format = $('format').value;
  const voice = $('voice').value;
  const thisJob = job = new AbortController();
  showError('');
  $('player').pause();
  $('save').hidden = true;
  $('progress').textContent = 'Preparing…';
  updateControls();
  // Set up during the click, which is when browsers allow sound to start.
  const live = format === 'mp3' ? livePlayer() : null;
  $('result').hidden = !live;
  let playable = Boolean(live);
  const pieces = [];
  try {
    const response = await api('/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: $('text').value, model: $('model').value, language: $('language').value, voice, format, stream: Boolean(live) }),
      signal: thisJob.signal,
    });
    const reader = response.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      pieces.push(part.value);
      $('progress').textContent = 'Speaking…';
      // If the live player gives up, the whole clip still plays at the end.
      if (playable) await live.add(part.value).catch(() => { playable = false; });
    }
    if (playable) await live.finish();
    const blob = new Blob(pieces, { type: TYPES[format] });
    if (!playable) play(URL.createObjectURL(blob));
    if (saveUrl) URL.revokeObjectURL(saveUrl);
    saveUrl = URL.createObjectURL(blob);
    Object.assign($('save'), { href: saveUrl, download: voice + '.' + format, textContent: 'Save ' + format.toUpperCase(), hidden: false });
    $('result').hidden = false;
  } catch (err) {
    $('player').pause();
    $('result').hidden = true;
    if (err.name !== 'AbortError') showError(pieces.length ? 'The speech broke off before the end. Try again.' : err.message);
  } finally {
    job = null;
    updateControls();
  }
}

$('text').addEventListener('input', updateControls);
$('model').addEventListener('change', showChoices);
$('addVoice').addEventListener('submit', addVoice);
$('record').addEventListener('click', record);
$('recording').addEventListener('change', showRecording);
$('language').addEventListener('change', suggestVoice);
$('voice').addEventListener('change', describeVoice);
$('speak').addEventListener('click', speak);
$('stop').addEventListener('click', () => job && job.abort());
keepRefreshing();
</script>
</body>
</html>`;
