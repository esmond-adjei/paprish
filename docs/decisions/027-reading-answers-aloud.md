# 027: Reading aloud

Date: 13 December 2026. Status: built.

Esmond asked for answers to be read aloud in a natural voice, on request, and on their own when the question was spoken.

- **The voice lives in whisper-live** (0.4.0), beside dictation: `POST /v1/audio/speech` in OpenAI's shape. Kokoro 82M, Apache 2.0, runs on the CPU through ONNX, about four times faster than it speaks on this machine. It was picked over Supertonic 3 after a listening test of both on real answers: Kokoro faster here and under a plainer licence, and Esmond found it much better by ear. The engine sits behind a small interface, so another can replace it.
- **A speaker button on each saved answer** reads it, and becomes a stop button while it plays. It is absent while the voice is not ready. Only one answer reads at a time, and reading stops when the answer leaves the screen.
- **A spoken question gets a spoken answer**, once the answer is complete, not sentence by sentence while it is written, so answers are never read halfway and then rewritten. A setting turns this off. A question counts as spoken when it was dictated into the box, until the box is emptied.
- **Dictating stops the reading**, so the voice never talks over the person or into the microphone.
- **`speakable()` prepares the text**: citation ids and markup go, links become "a link", LaTeX is read as words ("Q K transpose, over the square root of d sub k"), and paper abbreviations are said in full. Each list item and paragraph ends as a sentence, so the voice pauses there.
- **The client fetches one sentence or two at a time** and asks for the next while one plays, so the first words come in well under a second and stopping is instant.
- **The paper can be read aloud too**, from the PDF toolbar (starting with the first sentence on screen) or from a selection. It reads the paper's own sentences in order, skipping the references and acknowledgements and the paper's numbered citations, and marks the sentence being heard. The view follows the voice while the reader does; scrolling elsewhere is left alone.
- **A small player shows while something is read**, at the foot of the PDF or above the question box: a sentence back or forward, pause, speed from 0.75x to 2x (kept in this browser), and stop. A new speed starts the sentence being heard again, as the voice is made at that speed.
- **Hands-free conversation**, from a button beside the microphone: a pause of 1.5 seconds after the last words sends the question, the answer is read aloud, and the microphone opens again for the next one. Ten seconds of silence, a failed answer, or the button ends it. Only the chat that started it listens again, if several are open.
- **A spoken brief of the paper**, from the paper's top bar once it has a map: its gist, question, method, main results, claims and limits, about two minutes for a typical map. It is built by rules from the map's own topics (decision 024), with no model, so it is instant and free and says nothing the map does not; groupings and anything that failed verification are left out. Each part shows its topic on the map, and so its quote in the PDF, while it is heard.
- Later: say a paper's own acronyms and terms as its glossary does. Training our own voice only after a cost estimate.
