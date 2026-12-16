import type { Editor } from "@tiptap/react";
import { useEffect, useRef } from "react";
import { useDictation } from "whisper-live-client/react";
import { playCue } from "@/lib/cue";
import { notify } from "@/stores/notices";
import { SPEECH_URL, useCanHear, useCanSpeak } from "@/stores/speech";
import { useVoice } from "@/stores/voice";

/** Dictation into the notebook at the cursor, and reading the notes, or the selection, aloud. */
export function useNoteVoice(editor: Editor | null, paperId: string) {
  const canHear = useCanHear();
  const canSpeak = useCanSpeak();
  const language = useVoice((s) => s.language);
  const key = `notes:${paperId}`;
  const reading = useVoice((s) => s.reading === key);
  // Words already put in the notes during this recording, so stopping adds only the rest.
  const put = useRef("");
  const insert = (words: string) => {
    const text = words.trim();
    if (!text || !editor) return;
    editor.chain().focus().insertContent(`${text} `).run();
    put.current = `${put.current} ${text}`.trim();
  };
  const { status, partial, analyser, error, start, stop } = useDictation({
    url: SPEECH_URL,
    language,
    onSegment: (s) => insert(s.text),
  });
  const hearing = status === "connecting" || status === "listening";

  useEffect(() => {
    if (error) notify({ text: error.message });
  }, [error]);

  const dictate = async () => {
    if (hearing) {
      const all = (await stop()).trim();
      if (all.startsWith(put.current)) insert(all.slice(put.current.length));
      if (useVoice.getState().cues) playCue("stop");
      return;
    }
    put.current = "";
    editor?.commands.focus();
    if (useVoice.getState().cues) playCue("start");
    await start();
  };

  const listen = () => {
    if (!editor) return;
    if (reading) return useVoice.getState().stop();
    const { from, to } = editor.state.selection;
    const text =
      from === to
        ? editor.getText({ blockSeparator: "\n\n" })
        : editor.state.doc.textBetween(from, to, "\n\n");
    if (text.trim()) useVoice.getState().read(key, text, paperId);
  };

  return { canHear, canSpeak, hearing, partial, analyser, reading, dictate, listen };
}
