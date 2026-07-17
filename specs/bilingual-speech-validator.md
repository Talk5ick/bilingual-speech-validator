# Bilingual Speech Validator Specification

Build a localhost-only Next.js and TypeScript application that generates a 200-word script in ten alternating blocks: 20 English words followed by 20 Modern Standard Arabic words, repeated five times.

## Live transcription

- Capture one mono microphone stream as 16 kHz `linear16` PCM.
- Fan identical audio frames into two concurrent Deepgram Nova-3 streams configured for `en-US` and `ar`.
- Prefer short-lived browser tokens issued from a server-only `DEEPGRAM_API_KEY`; never expose the long-lived key. If the supplied key cannot grant tokens, a localhost-only server proxy may safely own both Deepgram connections.
- Use interim results for temporary feedback and final results for committed scoring. Configure punctuation, smart formatting, and 300 ms endpointing.
- Both streams must be ready before audio begins. Failure of either stream ends the paired session.

## Script following and scores

- Normalize English case and punctuation. Normalize Arabic diacritics, tatweel, alef variants, and alef maqsura while retaining meaningful letter distinctions.
- Align candidates against the previous three and next forty reference words. Permit short repeats, corrections, and skips without moving the cursor backward.
- Select the winning decoder using 60% script alignment, 25% Deepgram confidence, and 15% alphabet purity. Near ties prefer the expected script language.
- Highlight pending, interim, matched, omitted, substituted, and current words.
- Report script accuracy, completion, Deepgram model confidence, error counts, and per-language accuracy. Do not describe confidence as an accent or pronunciation score.

## Interface and privacy

- Use an editorial language-laboratory design with accessible mixed RTL/LTR content, responsive layout, visible focus, non-color status labels, and reduced-motion support.
- Show both decoder transcripts, connection state, confidence, script match, selected signal, elapsed time, and progress.
- Keep audio, transcripts, and results in memory only. Do not add accounts, a database, audio recording, or session history.

## Acceptance

- Validate exact script construction, normalization, alignment, arbitration, score calculation, token handling, byte-identical fan-out, connection cleanup, and failure handling with automated tests.
- Pass TypeScript, ESLint, production build, dependency audit, desktop/mobile browser inspection, and a real two-stream Deepgram connection smoke test.
