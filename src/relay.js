import { Call, isGoodbye, isRepeatRequest } from './dialogue.js';
import { classify } from './model.js';
import { isTranscriptNoise, TurnTiming } from './turn-timing.js';
import { speechSettings } from './voice.js';
import { deskRequest } from './readback.js';

// Each socket owns exactly one call. One complete interruptible text token per
// response leaves no speech queue to flush. Cancel unfinished model inference on new input.
const heardText = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
// The relay does not report when playback stops, so allow for the time the words take.
function speakingTime(text) {
  const han = (text.match(/\p{Script=Han}/gu) ?? []).length;
  return han * 220 + (text.length - han) * 65;
}
export function attachRelay(socket, inferKind, studio = false, { inferClues, idleMs = 8000, spokenMs = speakingTime } = {}) {
  let call;
  let idle;
  let quiet = 0;
  let pending;
  let waitingForFinal;
  let playback;
  const timing = new TurnTiming();
  let ignored = 0;
  function finishPartial() {
    waitingForFinal?.resolve();
    waitingForFinal = undefined;
  }
  function cancelInference() {
    pending?.abort();
    pending = undefined;
    finishPartial();
  }
  function recoveryDelay() {
    return timing.delay(playback?.noise ?? 0, playback?.firstGreeting);
  }
  function publish(event) {
    if (!studio) return;
    const locked = (call.closed && !call.reference) || call.repair === 'correction' ? [] : Object.keys(call.facts);
    const publicClues = Object.fromEntries(['kind','color','outside'].filter(key=>locked.includes(key)).map(key=>[key,call.facts[key]]));
    socket.send(JSON.stringify({type:'studioState', event, locale:call.zh?'zh-TW':'en-US',
      stage:call.reference?'verified':call.closed?'referral':call.question(),
      locked, publicClues,
      protected:Boolean(call.reference), awaitingModel:Boolean(pending), ignored, threshold:recoveryDelay()}));
  }
  function finish() {
    if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'end', handoffData: 'finished' }));
  }
  // Two unanswered prompts end the call at the desk instead of holding a silent line open.
  function watchSilence(token) {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (socket.readyState !== 1 || !call) return;
      if (pending || playback?.interim) return watchSilence('');
      if (++quiet > 1 || call.ended) return leave(call.farewell(true));
      cancelRecovery();
      publish('silence');
      // Never read a released reference aloud again without being asked.
      sendText(call.stillThere());
    }, spokenMs(token) + idleMs);
  }
  function leave(token) {
    clearTimeout(idle);
    cancelRecovery();
    call.ended = true;
    publish('ending');
    socket.send(JSON.stringify({ type: 'text', token, last: true, interruptible: true }));
    idle = setTimeout(finish, spokenMs(token) + Math.min(1000, idleMs));
  }
  function sendText(token) {
    watchSilence(token);
    socket.send(JSON.stringify({ type: 'text', token, last: true, interruptible: true }));
  }
  function cancelRecovery() {
    clearTimeout(playback?.timer);
    playback = undefined;
  }
  function speak(token, event='reply') {
    cancelRecovery();
    playback = { text: token, firstGreeting:event==='connected', interrupted: false, interim: false, timer: undefined, noise:0 };
    publish(event);
    sendText(token);
  }
  function recoverAfterSilence() {
    if (!playback?.interrupted || playback.interim || playback.timer) return;
    const due = playback.quietSince + recoveryDelay();
    playback.timer = setTimeout(() => {
      const question = playback.text;
      if (socket.readyState !== 1) return;
      publish('recovery');
      cancelRecovery();
      // Never automatically replay a released reference on silence.
      sendText(call.closed ? (call.zh ? '需要重聽，請按零。' : 'Press zero to hear that again.') : question);
    }, Math.max(0,due-performance.now()));
  }
  socket.on('error', () => socket.terminate());
  socket.on('close', () => { clearTimeout(idle); cancelRecovery(); cancelInference(); });
  socket.on('message', async (buffer, binary) => {
    if (binary) return socket.close(1003, 'JSON text required');
    let message;
    try { message = JSON.parse(buffer.toString()); } catch { return socket.close(1007, 'Invalid JSON'); }
    if (!message || typeof message.type !== 'string') return socket.close(1008, 'Invalid event');
    if (message.type === 'setup' && !call) {
      call = new Call(message.customParameters?.locale);
      speak(call.lastReply,'connected');
      return;
    }
    if (!call || message.type === 'setup') return socket.close(1008, 'Unexpected event order');
    // Many relay errors leave the session running. Twilio closes the socket when one does not.
    if (message.type === 'error') return publish('relay-error');
    if (['prompt','dtmf'].includes(message.type) && (message.type === 'dtmf' || message.voicePrompt?.trim())) quiet = 0;
    if (message.type === 'interrupt') {
      const heard = message.utteranceUntilInterrupt;
      // A nonempty prefix belongs to audio already sent. It cannot describe an
      // in-flight inference that has emitted no audio for its finalized prompt.
      // An interrupt without a new caller transcript cannot supersede a pending search.
      if (typeof heard === 'string' && playback && heardText(playback.text) !== heardText(heard) && heardText(playback.text).startsWith(heardText(heard))) {
        if (!playback.interrupted) {
          playback.interrupted = true;
          playback.cutAt = playback.quietSince = performance.now();
          publish('interrupted');
        }
        recoverAfterSilence();
      }
      return;
    }
    if (message.type === 'dtmf' && message.digit === '0') {
      return speak(call.reference?call.say(call.pickup()):call.lastReply,'repeat');
    }
    if (message.type === 'dtmf' && ['1','2'].includes(message.digit)) {
      const zh = message.digit === '2';
      const changed = call.zh !== zh;
      if (changed) socket.send(JSON.stringify({type:'language', ...speechSettings(zh)}));
      const question = call.switchLanguage(zh);
      // The original final is still the caller's answer. Let it choose the next
      // question in the newly selected language when inference completes.
      if (pending) return publish(changed ? 'language' : 'model');
      return speak(question, changed ? 'language' : 'reply');
    }
    if (message.type === 'prompt' && typeof message.voicePrompt === 'string') {
      const noise = isTranscriptNoise(message.voicePrompt);
      if (!message.voicePrompt.trim() || noise) {
        if (message.last === true) finishPartial();
        if (noise) {
          ignored++;
          if (playback) {
            const previous = recoveryDelay();
            playback.noise++;
            if (recoveryDelay() !== previous) {
              clearTimeout(playback.timer);
              playback.timer = undefined;
            }
          }
          publish('filtered');
        }
        if (message.last === true && playback?.interim) {
          playback.interim = false;
          playback.quietSince = performance.now();
        }
        recoverAfterSilence();
        return;
      }
      if (message.last !== true) {
        // A partial cannot tell us whether the caller is replacing a claim or
        // asking to hear it. Hold any result until the final disambiguates it.
        if (pending) waitingForFinal ??= Promise.withResolvers();
        watchSilence('');
        if (playback) {
          playback.interim = true;
          playback.partialAt ??= performance.now();
          clearTimeout(playback.timer);
          playback.timer = undefined;
          publish('partial');
        }
        return;
      }
      const started = playback?.cutAt ?? playback?.partialAt;
      timing.observeFinal(started === undefined ? undefined : performance.now()-started);
      cancelRecovery();
      const text = message.voicePrompt;
      if (isGoodbye(text)) {
        cancelInference();
        return leave(call.farewell());
      }
      call.ended = false;
      const intent = deskRequest(text);
      if (intent || isRepeatRequest(text)) {
        const reply = intent ? call.respondToRequest(intent,Boolean(pending)) : call.lastReply;
        speak(reply,intent==='description'?'readback':'repeat');
        finishPartial();
        return;
      }
      cancelInference();
      let suggestedKind = null;
      const infer = inferClues && call.wantsClues(text) ? inferClues
        : inferKind && !call.closed && !call.facts.kind && !classify(text) ? inferKind : null;
      if (infer) {
        const turn = new AbortController();
        pending = turn;
        publish('model');
        suggestedKind = await infer(text, turn.signal);
        while (!turn.signal.aborted && waitingForFinal) await waitingForFinal.promise;
        if (turn.signal.aborted || socket.readyState !== 1) return;
        pending = null;
      }
      speak(call.hear(text, suggestedKind), isRepeatRequest(text)?'repeat':'reply');
    }
    // Partial transcripts, interrupt notifications and telemetry are not new turns.
  });
}
