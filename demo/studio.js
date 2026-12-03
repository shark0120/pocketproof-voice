const el = id => document.getElementById(id);
const selector = el('case');
let calls, socket, index, waiting, timer, auto, generation = 0;
let locale = 'en-US';
const stages = {kind:'Identify the item',color:'Confirm the color',outside:'Check the outside detail',
  inside:'Check the inside pocket',base:'Check the base marking',correction:'Clarify the corrected detail',verified:'Verified for pickup',referral:'Referred to the desk'};
function renderState(s) {
  const locked = new Set(s?.locked);
  for (const clue of el('clues').children) {
    clue.dataset.label ??= clue.textContent;
    const yes = locked.has(clue.dataset.slot);
    const value = s?.publicClues[clue.dataset.slot];
    clue.textContent = clue.dataset.label + (value ? ' · ' + ({pack:'backpack',flask:'bottle'}[value] ?? value) : '');
    clue.classList.toggle('locked',yes);
    clue.setAttribute('aria-label',clue.textContent + (yes?' locked':' pending'));
  }
  el('progress').textContent = locked.size + ' / 4';
  el('stage').textContent = s ? stages[s.stage] : 'Waiting for a call';
  el('threshold').textContent = s ? (s.threshold/1000).toFixed(2) + ' s · ' + s.ignored + (s.ignored===1?' noise event ignored':' noise events ignored') : '—';
  const events = {repeat:'Explicit repeat',recovery:'Silence recovery',interrupted:'Interrupted',filtered:'Noise filtered',
    partial:'Waiting for final transcript',model:'Classifying item'};
  el('guard').textContent = s ? [s.protected?'Reference repeats on request only':'Reference withheld',
    s.awaitingModel?'Classifying item':events[s.event]].filter(Boolean).join(' · ') : 'Waiting for a call';
  if (!s) { el('languages').textContent='—'; return; }
  if (!s.protected && el('code').textContent !== '— — — —') {
    el('code').textContent = '— — — —';
    el('outcome').textContent = 'Awaiting verification';
  }
  locale=s.locale;
  const language=locale==='zh-TW'?'台灣華語':'English';
  if (s.event==='connected') el('languages').textContent=language;
  if (s.event==='language') el('languages').textContent+=' → '+language;
}

function row(who, words, notice = false) {
  el('empty').hidden = true;
  const li = document.createElement('li');
  if (notice) li.className = 'notice';
  const label = document.createElement('span'), text = document.createElement('p');
  label.textContent = who;
  text.textContent = words;
  li.append(label, text);
  const turns=el('turns');
  const atBottom=turns.scrollHeight-turns.scrollTop-turns.clientHeight < 12;
  turns.append(li);
  if (atBottom) turns.scrollTop=turns.scrollHeight;
}
function reset() {
  generation++;
  clearTimeout(timer);
  if (socket) socket.close();
  socket = null;
  index = 0; waiting = false; auto = false;
  renderState();
  el('turns').replaceChildren();
  el('empty').hidden = false;
  el('code').textContent = '— — — —';
  el('outcome').textContent = 'Awaiting verification';
  el('detail').textContent = current().detail;
  const clip = current().repairClip;
  const player = el('repair-player');
  player.pause();
  const readback=current().readbackClip;
  el('repair-clip').hidden = !clip && !readback;
  el('repair-clip').querySelector('label').textContent = readback ? 'Readback excerpt · locally synthesized voices' : 'Final caller answer · local synthetic audio';
  if (clip) player.src = '/private-repair.wav#t='+clip.join(',');
  else if (readback) player.src = '/readback.wav';
  el('status').textContent = 'Ready';
  el('step').disabled = el('play').disabled = false;
}
function current() { return calls[selector.selectedIndex]; }
function advance() {
  const scenario = current();
  if (index >= scenario.steps.length) {
    el('status').textContent = 'Complete';
    auto = false; el('step').disabled = true; el('play').disabled = false;
    socket.close(); return;
  }
  el('step').disabled = auto || waiting;
  if (auto && !waiting) timer = setTimeout(send, 430);
}
function send() {
  const {send: msg, contains} = current().steps[index++];
  el('status').textContent = `Event ${index} / ${current().steps.length}`;
  waiting = contains !== null;
  el('step').disabled = true;
  if (msg.type === 'prompt') row(msg.last ? 'Caller' : 'Partial', msg.voicePrompt, !msg.last);
  if (msg.type === 'interrupt') row('Interrupt', 'Caller cut in after “' + msg.utteranceUntilInterrupt + '”.', true);
  if (msg.type === 'dtmf') row('Keypad', {0:'Repeat the last reply.',1:'Switch to English.',2:'切換至台灣華語。'}[msg.digit], true);
  socket.send(JSON.stringify(msg));
  if (!waiting) advance();
}
function begin(all) {
  if (all) reset();
  auto = all;
  el('play').disabled = true; el('step').disabled = true;
  if (socket?.readyState === WebSocket.OPEN) { send(); return; }
  const run = generation;
  socket = new WebSocket('ws://' + location.host + '/studio/relay');
  socket.onopen = () => { if (run === generation) send(); };
  socket.onmessage = event => {
    if (run !== generation) return;
    const frame = JSON.parse(event.data);
    if (frame.type === 'studioState') { renderState(frame); return; }
    if (frame.type !== 'text') return;
    const { token } = frame;
    row('Desk', token);
    const match = token.match(/(?:Pickup reference: |取件編號，)([0-9,、 ]+)/);
    if (match) {
      el('code').textContent = match[1].replace(/\D/g, '');
      el('outcome').textContent = locale === 'zh-TW' ? '東門旁的二號櫃檯' : 'Desk two · East entrance';
    } else if (/couldn’t verify|無法核對/.test(token)) {
      el('outcome').textContent = current().locale === 'zh' ? '請到大門服務台登記' : 'Refer to the information desk';
    }
    if (waiting) { waiting = false; advance(); }
  };
  socket.onclose = () => {
    if (run !== generation || el('status').textContent === 'Complete') return;
    clearTimeout(timer); el('status').textContent = 'Disconnected';
    el('play').disabled = false; el('step').disabled = true;
  };
}
try {
  calls = await (await fetch('/calls.json')).json();
  for (const c of calls) selector.add(new Option(c.name, c.id));
  if (calls.some(c => c.id === location.hash.slice(1))) selector.value = location.hash.slice(1);
  selector.onchange = () => {
    history.replaceState(null,'','#'+selector.value);
    reset();
  };
  window.addEventListener('hashchange', () => {
    if (calls.some(c => c.id === location.hash.slice(1))) {
      selector.value = location.hash.slice(1);
      reset();
    }
  });
  el('play').onclick = () => begin(true);
  el('step').onclick = () => begin(false);
  reset();
} catch { el('status').textContent = 'Could not load call events'; }
