// Runs a real CPU model process and verifies each answer over a local WebSocket.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createServer } from '../src/server.js';
import { classify } from '../src/model.js';
import { semanticKind } from '../src/semantic.js';

const service = spawn(process.env.MODEL_PYTHON || 'python', ['semantic/server.py','--port','0'],
  { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: ['ignore','pipe','inherit'], windowsHide: true });
const ready = createInterface({input:service.stdout});
let server;
try {
  const [line] = await once(ready, 'line', {signal: AbortSignal.timeout(20000)});
  const port = Number(line.match(/127\.0\.0\.1:(\d+)/)[1]);
  server = createServer({demo: true, inferKind: (s, signal) => semanticKind(s, signal, port)});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const cases = [
    ['en','Carried on both shoulders for schoolbooks','What color','blue with a fox patch','inside pocket','paper crane','4, 8, 2, 6'],
    ['en','The container for carrying coffee.','What color','green with a rubber loop','under the base','three dots','2, 9, 5, 4'],
    ['zh','上學時用來揹課本的東西','顏色','藍色，有樹葉布章','內袋','條紋緞帶','7、3、1、5'],
    ['zh','那個出門用來裝熱咖啡的容器','顏色','綠色，有矽膠環','底部','三個點','2、9、5、4'],
    ['en','my concert ticket','information desk'],
    ['en','hello','What kind']
  ];
  for (const [locale, ...turns] of cases) {
    assert.equal(classify(turns[0]), null, 'Fixture must reach the optional encoder');
    const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/relay');
    try {
      await once(ws, 'open', {signal: AbortSignal.timeout(3000)});
      async function exchange(event) {
        const response = once(ws,'message', {signal:AbortSignal.timeout(4000)});
        ws.send(JSON.stringify(event));
        return JSON.parse((await response)[0]).token;
      }
      await exchange({type:'setup', customParameters:{locale}});
      for (let i = 0; i < turns.length; i += 2) {
        const reply = await exchange({type:'prompt', last:true, voicePrompt:turns[i]});
        assert.ok(reply.includes(turns[i+1]), `Unexpected response to "${turns[i]}": ${reply}`);
        if (i === 0) assert.doesNotMatch(reply,/\d/);
      }
      console.log('PASS', locale, turns[0]);
    } finally { ws.terminate(); }
  }
} finally {
  ready.close();
  if (server) server.close();
  service.kill();
}
