import twilio from 'twilio';

export function speechSettings(zh) {
  return { ttsProvider:'Google', transcriptionProvider:'Deepgram',
    ttsLanguage:zh ? 'cmn-TW' : 'en-US', transcriptionLanguage:zh ? 'zh-TW' : 'en-US',
    voice:zh ? 'cmn-TW-Standard-A' : 'en-US-Standard-C', speechModel:'nova-2-general' };
}

export function menu() {
  const response = new twilio.twiml.VoiceResponse();
  const gather = response.gather({ input: 'dtmf', action: '/voice/language', method: 'POST',
    numDigits: 1, timeout: 5, actionOnEmptyResult: true });
  gather.say({ language: 'en-US' }, 'For English, press one.');
  gather.say({ language: 'cmn-TW', voice: 'Google.cmn-TW-Standard-A' }, '國語服務請按二。');
  return response.toString();
}

export function connect(origin, digits) {
  if (digits && !['1', '2'].includes(digits)) return menu();
  const zh = digits === '2';
  const response = new twilio.twiml.VoiceResponse();
  const relay = response.connect({ action: '/voice/end', method: 'POST' }).conversationRelay({
    url: origin.replace(/^https:/, 'wss:') + '/relay',
    ...speechSettings(zh),
    interruptible: 'any', reportInputDuringAgentSpeech: 'any', dtmfDetection: true,
    // Off by default. Without it a caller talking over a question looks silent.
    partialPrompts: true
  });
  relay.parameter({ name: 'locale', value: zh ? 'zh' : 'en' });
  return response.toString();
}

// Twilio requests this when the relay session is over. A finished call hangs up;
// a dropped session still tells the caller where to go.
export function afterCall(handoff) {
  const response = new twilio.twiml.VoiceResponse();
  if (handoff !== 'finished') {
    response.say({ language: 'en-US' }, 'For further help, visit the information desk by the main entrance.');
    response.say({ language: 'cmn-TW', voice: 'Google.cmn-TW-Standard-A' }, '如需協助，請到大門旁的服務台。');
  }
  response.hangup();
  return response.toString();
}
