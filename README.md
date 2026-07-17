# Mizān — Arabic–English Speech Validator

Mizān is a local bilingual reading laboratory. It sends the same microphone audio to two Deepgram Nova-3 speech-to-text streams—one configured for English and one for Arabic—then selects the stream that best matches a prepared 200-word script.

The app measures script adherence. It does **not** claim to measure accent or pronunciation quality.

## Run locally

Requirements: Node.js 20 or newer and a Deepgram API key.

1. Copy `.env.local.example` to `.env.local` and set `DEEPGRAM_API_KEY`.
2. Install dependencies with `npm install`.
3. Start the custom local server with `npm run dev`.
4. Open [http://127.0.0.1:3000](http://127.0.0.1:3000), select **Start reading**, and grant microphone permission.

The supplied test key is already stored in the ignored `.env.local` file in this workspace. Rotate it before sharing the project or using it outside this computer.

## Deepgram connection modes

- A Member-permission key uses Deepgram's preferred `/v1/auth/grant` flow. The browser opens both Deepgram WebSockets with the returned short-lived access token.
- If the key can transcribe but cannot grant tokens, the app automatically uses a localhost-only WebSocket proxy in `server.mjs`. The API key remains on the server and the proxy fans each PCM frame to the two Deepgram connections.

Both modes use `nova-3`, 16 kHz mono `linear16`, interim results, smart formatting, punctuation, and 300 ms endpointing.

## How matching works

- English and Arabic text are normalized independently, including safe Arabic alef/diacritic normalization.
- Each transcript is aligned against a moving window of the prepared script.
- Final hypotheses are held for up to 900 ms so overlapping English and Arabic results can be compared; an overlapping peer result settles after a short 90 ms buffer.
- Decoder selection weights reference alignment at 60%, Deepgram confidence at 25%, and alphabet purity at 15%.
- Final results calculate script accuracy from substitutions, omissions, and extra words. Completion and Deepgram model confidence remain separate metrics.
- Audio, transcripts, and results stay in memory and are not saved.

## Verification

```powershell
npm test
npm run test:e2e
npm run typecheck
npm run lint
npm run build
npm audit --omit=dev
```

The unit suite covers exact speech construction, normalization, buffered decoder arbitration, score calculation, token handling, dual-stream PCM fan-out, proxy fallback, established-stream failure, and microphone cleanup. Playwright verifies the deterministic English-to-Arabic flow, keyboard focus, reduced motion, mixed RTL/LTR markup, and responsive widths from 375 to 1440 pixels.
