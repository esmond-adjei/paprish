# 037: Voice inside the app

Date: 16 December 2026. Status: built. Changes where speech runs in [025](025-dictation.md) and [027](027-reading-answers-aloud.md).

Dictation and reading aloud needed whisper-live, a separate service other people do not have. Now they are downloaded in **Settings > Voice** and run in the API process.

- **On each person's computer, not a server we host.** Speech stays private, works offline and costs nothing to run.
- **Three downloads, each on its own:** voices (121 MB), English dictation (662 MB) and dictation in 25 European languages (672 MB). With both dictations here, English chosen as the language uses the English one.
- **Every file is pinned** to a release or commit and checked against its SHA-256 before it gets its real name. A stopped download carries on from what arrived.
- **Models load when first used** and are let go after ten quiet minutes. Dictation and reading together took about 2 GB while loaded.
- **The same calls as whisper-live**, under `/speech`, so its browser client works unchanged and `NEXT_PUBLIC_SPEECH_URL` can still point at a whisper-live server.
- **The dictation socket checks where the page came from.** Browsers do not apply CORS to sockets.

## Licences

| What                  | Licence    |
| --------------------- | ---------- |
| Kokoro voices         | Apache 2.0 |
| NVIDIA Parakeet       | CC BY 4.0  |
| Silero voice detector | MIT        |
| phonemizer, espeak-ng | GPL 3      |

The last two turn text into sounds for Kokoro. They are installed as packages and are not part of this repository. Anything that bundles them with Paprish, such as a desktop app, has to meet the GPL's terms or replace them.
