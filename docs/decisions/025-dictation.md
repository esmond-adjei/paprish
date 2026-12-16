# 025: Dictating questions

Date: 13 December 2026. Status: built; where the model runs changed in [037](037-voice-in-the-app.md).

Esmond asked to be able to speak questions in the chat.

- **Speech to text is a separate, shared service**: the whisper-live project, one Docker container on port 8100 that other apps use too. Paprish does not start it, so two apps never fight over the port. It uses about 1.2 GB of memory while up, and one CPU core while someone speaks. Audio stays on this machine.
- **The browser talks to it directly**, at `NEXT_PUBLIC_SPEECH_URL` (default `http://localhost:8100`). The API has no part in it.
- **The client is vendored** as `apps/web/vendor/whisper-live-client-*.tgz`, because it is not on npm. To update it, run `make client` in whisper-live, replace the file and `pnpm add` it.
- **One button in `Composer`** covers asking about a paper and asking the library.
- **Spoken words go into the question box, never straight to the model**, so a misheard term can be corrected before sending. Typing or sending ends the dictation.
- **Without the service the button is absent** and everything else works.
- **Two soft notes mark the microphone turning on and off**, rising and falling, made in the browser with Web Audio so there is no sound file. The microphone's echo cancellation keeps them out of the transcript.
- English only for now. Start whisper-live with `PARAKEET_MODEL=v3` for 25 European languages.
