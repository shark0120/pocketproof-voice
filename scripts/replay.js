import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer } from '../src/server.js';

export const scenarios = JSON.parse(await readFile(new URL('../demo/calls.json', import.meta.url)));
export async function replay(url, scenario, headers, log = () => {}, ca) {
  const ws = new WebSocket(url, { headers, ca, handshakeTimeout: 5000 });
  const messages = [];
  ws.on('message', raw => messages.push(JSON.parse(raw)));
  try {
    await once(ws, 'open', { signal: AbortSignal.timeout(6500) });
    for (const {send, contains, observeMs, language} of scenario.steps) {
      const before = messages.length;
      const pong = once(ws, 'pong', { signal: AbortSignal.timeout(3000) });
      ws.send(JSON.stringify(send));
      if (observeMs) await wait(observeMs);
      ws.ping(); // Ordered frame barrier after any scripted silence.
      await pong;
      log(send.type + (send.last === false ? ' (partial)' : ''), send.voicePrompt || send.utteranceUntilInterrupt || send.digit || '');
      const replies = messages.slice(before);
      if (language) {
        const change = replies.shift();
        assert.equal(change?.type,'language');
        assert.equal(change.transcriptionLanguage,language);
      }
      assert.equal(replies.length, contains === null ? 0 : 1, scenario.id + ': ' + send.type);
      if (contains !== null) {
        const [answer] = replies;
        assert.equal(answer.type, 'text');
        assert.equal(answer.last, true);
        assert.equal(answer.interruptible, true);
        assert.ok(answer.token.includes(contains), `${scenario.id}: expected "${contains}", received "${answer.token}"`);
        log('agent', answer.token);
      }
    }
    return messages.filter(message => message.type === 'text');
  } finally { ws.terminate(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const id = process.argv[2];
  const selected = id ? scenarios.filter(s => s.id === id) : scenarios;
  if (!selected.length) throw new Error('Unknown scenario. Choose ' + scenarios.map(s => s.id).join(', '));
  const server = createServer({ demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    for (const scenario of selected) {
      console.log('\n' + scenario.name);
      await replay('ws://127.0.0.1:' + server.address().port + '/relay', scenario, {},
        (speaker, line) => console.log('  ' + speaker + '  ' + line));
    }
    console.log(`\n${selected.length} synthetic WebSocket replay(s) passed.`);
  } finally { server.close(); }
}
