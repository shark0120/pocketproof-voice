# PocketProof

Two people report losing a blue backpack at Harbor Hall. Which bag can the desk release without telling either caller what the other bag contains?

PocketProof is an inbound Twilio Voice AI Agent for English and Taiwan Mandarin. After a keypad language choice, ConversationRelay sends speech events to the app over WebSocket and speaks the app's replies. A caller supplies the item family, color, outside detail and private identifying detail. Only a unique verified match releases a fictional pickup reference and counter directions. The desk can read back the public clues the caller actually supplied, accept a correction or ask once for a clearer description of private proof.

## Try the source

Use Node 22 or newer with npm. From the repository root:

```sh
npm ci
npm test
npm run replay
npm run demo
```

Open http://127.0.0.1:3040/ and choose **Read back my description**, then **Replay call**. The caller checks what the desk heard in English, switches to Mandarin, and corrects the outside feature. The private question stays open. Inspect the transcript, language history and verification progress. The public studio replays text events over a real loopback WebSocket. All inventory and caller details are fictional. The studio uses no telephone minutes.

| Phone exercise | Expected outcome |
| --- | --- |
| Press 1. “I lost a navy backpack.” “It has a fox patch.” “I left a paper crane in the pocket.” | After the private answer, hear 4–8–2–6 and directions to the counter. |
| Press 2. 「我遺失了深藍色的背包。」「有葉子布章。」「裡面有條紋緞帶。」 | After the private answer, hear 7–3–1–5 and Mandarin directions. |
| Use the leaf bag, but describe a photo of a ribbon and then an unrelated object. | One neutral opportunity to rephrase, then directions to the information desk. No reference. |

## Run the inbound phone service

Set `PUBLIC_BASE_URL` to the canonical public HTTPS origin (no path or final slash). Store the owning Twilio account's `TWILIO_AUTH_TOKEN` in your host's secrets. Set `HOST=0.0.0.0` and the host's assigned `PORT`; run `npm start`. Alternatively build the provided Dockerfile and expose its internal port 8080 through a TLS reverse proxy that supports WebSocket upgrades. Production mode serves the voice endpoints and health check.

In the Twilio Console enable ConversationRelay under **Communications → Voice → Settings → Privacy & Security** after the account owner reviews the AI/ML addendum. Use an eligible account with a voice-capable number. Set its **A call comes in** handler to **Webhook**, method **HTTP POST**, targeting the public origin plus `/voice`. If assigning a TwiML App, configure the same Voice Request URL in that app and assign it to the number. The keypad menu submits to `/voice/language`. Twilio requests `/voice/end` when the relay session is over. The resulting TwiML connects to `wss://<your-host>/relay`. Preserve signatures on the three POST routes and the upgrade. STT uses Deepgram Nova-2-General (en-US/zh-TW); TTS uses Google (en-US/cmn-TW). Check provider availability and voice quality with a real phone. [Twilio onboarding](https://www.twilio.com/docs/voice/conversationrelay/onboarding) · [ConversationRelay TwiML](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay)

With OpenSSL on PATH, run `node scripts/check-deployment.js --local` for a signed, certificate-validated TLS rehearsal using synthetic callers. On a machine holding the authorized production environment, run `node scripts/check-deployment.js --deployed` to exercise the same checks against that deployment. Both commands simulate webhook and WSS messages. A live judge number and end-to-end telephone acceptance are pending as of this source release.

## Understanding free speech with Claude

The desk's own parser runs first. When it finds nothing in an answer about the item, its color or its outside, the server can ask Claude to label that sentence. Set `POCKETPROOF_CLAUDE=1` and provide credentials: `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`. `POCKETPROOF_MODEL` overrides the default `claude-opus-5-6`. The step is off by default.

- Claude returns only labels from a fixed public list. It never receives the catalog, a pickup reference or the private question, and it cannot release an item.
- Answers to the private question are checked locally and are not sent to Claude. A caller who volunteers a private detail inside an earlier sentence that the parser cannot read would be sending it.
- A new caller sentence cancels the request. A timeout, refusal or invalid reply leads to the ordinary clarifying question.

Tests use a stand-in for the API. Accuracy and delay with the live model on a phone call have not been measured.

## Call behavior

- Partial transcripts are enabled, so an interrupted question is not repeated while the caller is still talking.
- About eight seconds of silence brings one prompt. A second silence ends the call at the information desk. A released reference is never read again without being asked.
- “Goodbye” or 「再見」 ends the call. “Can I speak to a person?” or 「我想找客服」 gives desk directions at any point.
- Three failed private answers lock private checks for the rest of the call. Starting over does not reset the count.

Speech passes through Twilio and its transcription and voice providers. The application itself does not log transcripts.

## Implementation and licenses

The bilingual TF-IDF classifier trains at startup on synthetic descriptions and suggests only an item family. An optional pinned multilingual MiniLM encoder also runs locally on CPU. The dialogue engine makes the disclosure decision. A partial transcript, silence, or a language change cannot verify private evidence. See the model setup and its Apache-2.0 upstream attribution. [Optional encoder](semantic/README.md)

The application, bundled synthetic examples and documentation use the root MIT license. npm resolves Twilio's SDK and ws from the lockfile under their respective licenses. No third-party model weights, recordings, venue records or telephone accounts are distributed here. The interrupted-turn design independently implements behavior studied in the [Twilio MIT sample](https://github.com/twilio-samples/conversationrelay-elevenlabs-openai/tree/dde3b85cc9d3e4044fde0d59b46935bb76596669) and [LiveKit Apache-2.0 source](https://github.com/livekit/agents-js/tree/317a948dc8cd08e4ddb1f3ce2d84cf127ff3a8a5). Codex assisted with implementation and testing.
