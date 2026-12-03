# Optional local semantic inference

PocketProof's default bilingual TF-IDF classifier and dialogue checks run inside Node. If an opening description does not identify a family, an optional CPU service can encode it with multilingual MiniLM. This helps with descriptions such as “the container for carrying coffee” or “上學時用來揹課本的東西”. It can suggest backpack, bottle, another kind, or abstain. It cannot choose a record, invent details or issue a reference.

The service uses the quantized ONNX export of paraphrase-multilingual-MiniLM-L12-v2, revision `2c4055b12046f11709e9df2c122e59ffbdc2f900`. It mean-pools token embeddings with the attention mask, normalizes the result and compares it with synthetic bilingual example embeddings. The top similarity must reach 0.53 and beat the next family by at least 0.10. These demo thresholds have not been calibrated on real calls. The model and conversion are published under Apache-2.0. The MIT license in this project applies to the application. The fetched weights and Python environment are excluded from git. [Original model card](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2) · [Pinned ONNX export](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/tree/2c4055b12046f11709e9df2c122e59ffbdc2f900)

## Prepare and verify on Windows

From the project root, use Python 3.12 and Node 22. The initial install and weight download require internet access and no account or API key. The model and tokenizer total about 135 MB. The download checks the weight file against the pinned repository's SHA-256.

```powershell
python -m venv .venv-model
.\.venv-model\Scripts\python.exe -m pip install -r semantic/requirements.txt
.\.venv-model\Scripts\python.exe semantic/prepare.py
$env:MODEL_PYTHON = (Resolve-Path .venv-model\Scripts\python.exe).Path
node scripts/check-semantic.js
```

The last command starts the actual encoder on an ephemeral loopback port, runs six synthetic calls through the application WebSocket, and stops both services. On Linux use the environment's `bin/python` for the same commands.

## Enable for a running agent

Start the model in one terminal:

```powershell
.\.venv-model\Scripts\python.exe semantic/server.py
```

In another terminal, start the local studio or the configured live server with `POCKETPROOF_SEMANTIC=1` set. The Node service sends an unrecognized opening transcript only to `127.0.0.1:3061/classify`. Each request has a 1.2-second timeout. A new meaningful transcript, hangup or keypad repeat discards the pending result. A language key changes the requested speech settings and preserves the pending description. The next question uses the newly selected language. Noise-only prompts and interruptions without a replacement transcript leave it intact. Late telemetry naming earlier playback leaves an already submitted model turn intact. On timeout, failure or abstention the desk prompts for the missing detail. The handler does not log the transcript. Model inference, once prepared, requires no external network.

```powershell
$env:POCKETPROOF_SEMANTIC = '1'
npm run demo
```

The scripted studio cases illustrate the default flow. Use `node scripts/check-semantic.js` for paraphrases deliberately selected to exercise the optional encoder. The service accepts text only. Live speech recognition and speech synthesis still belong to Twilio ConversationRelay.

