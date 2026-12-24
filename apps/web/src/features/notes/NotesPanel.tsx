"use client";

import { Selection } from "@tiptap/pm/state";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  Check,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Copy,
  Download,
  FileText,
  Mic,
  Printer,
  RotateCw,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Menu } from "@/components/Menu";
import { PanelHeader } from "@/components/PanelHeader";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Loading";
import { Stop } from "@/components/ui/Stop";
import { Waveform } from "@/components/Waveform";
import { api, explain } from "@/lib/api";
import { exportPaperNotes } from "@/lib/exportNotes";
import { withoutWebPictures } from "@/lib/pictures";
import { printNotes } from "@/lib/printNotes";
import { useAnnotationStore, useAnnotations } from "@/stores/annotations";
import { QUOTE_MIME, type QuoteAttrs, useNoteInbox } from "@/stores/noteInbox";
import type { PaperRecord } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import { noteExtensions } from "./extensions";
import { flashBlock } from "./flash";
import { QuoteContext } from "./QuoteBlock";
import { SuggestMenu } from "./suggest";
import { type Topic, TopicContext } from "./topics";
import { useNotebook } from "./useNotebook";
import { useNoteVoice } from "./useNoteVoice";

const ICON = "size-4 text-icon";
const STATE = {
  saved: { text: "Saved", icon: CloudCheck },
  saving: { text: "Saving…", icon: CloudUpload },
  failed: { text: "Not saved", icon: CloudOff },
} as const;

const quoteNode = (attrs: QuoteAttrs) => ({ type: "paperQuote", attrs });

const NO_TOPICS: Topic[] = [];

const picturesIn = (data: DataTransfer | null) =>
  [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));

/** Puts the cursor in a top-level block and flashes it, for a search result that named it. */
function showBlock(editor: Editor, index: number) {
  // After the dock has brought the panel forward, which moves focus and layout, and any reload of the content.
  requestAnimationFrame(() => {
    if (editor.isDestroyed) return;
    const { doc } = editor.state;
    if (index >= doc.childCount) return;
    let pos = 0;
    for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
    editor.view.dispatch(editor.state.tr.setSelection(Selection.near(doc.resolve(pos + 1))));
    editor.commands.focus();
    flashBlock(editor, pos);
    const dom = editor.view.nodeDOM(pos);
    if (dom instanceof HTMLElement) dom.scrollIntoView({ block: "center" });
  });
}

function SaveState({ state }: { state: keyof typeof STATE }) {
  const { text, icon: Icon } = STATE[state];
  return (
    <span
      role="status"
      title={text}
      className={`grid size-6 place-items-center ${state === "failed" ? "text-ink" : "text-muted"}`}
    >
      <Icon className="size-4" strokeWidth={1.75} aria-hidden />
      <span className="sr-only">{text}</span>
    </span>
  );
}

export function NotesPanel({
  paper,
  onOpenSource,
  topics = NO_TOPICS,
  onOpenTopic,
}: {
  paper: PaperRecord;
  onOpenSource?: (spans: SourceSpan[]) => void;
  /** The map's topics, for `@` links; empty while the paper has no map. */
  topics?: Topic[];
  onOpenTopic?: (id: string) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const { list: annotations } = useAnnotations(paper.id, setProblem);
  const highlightsIn = useAnnotationStore((s) => paper.id in s.byPaper);
  const [adding, setAdding] = useState(0);
  const book = useNotebook(paper.id);
  const editorRef = useRef<Editor | null>(null);
  const topicsRef = useRef(topics);
  topicsRef.current = topics;
  const extensions = useMemo(
    () =>
      noteExtensions(
        () => editorRef.current,
        () => topicsRef.current,
      ),
    [],
  );
  const topicLinks = useMemo(
    () => ({
      known: topics.length ? new Set(topics.map((t) => t.id)) : null,
      open: onOpenTopic ?? null,
    }),
    [topics, onOpenTopic],
  );

  const editor = useEditor({
    extensions,
    immediatelyRender: false,
    editable: false,
    editorProps: {
      attributes: {
        class: "note-editor md px-[max(1.25rem,calc(50%-23rem))] py-4 text-body",
        "aria-label": "Notes on the paper",
      },
      handlePaste: (_, event) => {
        const pictures = picturesIn(event.clipboardData);
        if (!pictures.length) return false;
        event.preventDefault();
        void putPictures(pictures, null);
        return true;
      },
      handleDrop: (view, event) => {
        const raw = event.dataTransfer?.getData(QUOTE_MIME);
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        const pictures = picturesIn(event.dataTransfer);
        if (pictures.length && at) {
          event.preventDefault();
          void putPictures(pictures, at.pos);
          return true;
        }
        if (!raw || !at) return false;
        event.preventDefault();
        editorRef.current
          ?.chain()
          .focus()
          .insertContentAt(at.pos, quoteNode(JSON.parse(raw)))
          .run();
        return true;
      },
    },
    onUpdate: ({ editor: e }) => book.change(e.getJSON(), e.getMarkdown()),
  });
  editorRef.current = editor;

  useEffect(() => {
    if (!editor || !book.loaded) return;
    // Kept out of the undo history, or undoing past it would empty the notes.
    editor
      .chain()
      .setMeta("addToHistory", false)
      .setContent(book.loaded.doc ?? "", { emitUpdate: false })
      .run();
    editor.setEditable(true, false);
  }, [editor, book.loaded]);

  /** Uploads pictures and puts them at a place in the notes, the cursor, or the end. */
  async function putPictures(pictures: Blob[], at: number | "end" | null, alt = "") {
    setAdding((n) => n + pictures.length);
    for (const picture of pictures) {
      try {
        const { src } = await api.addNotePicture(paper.id, picture);
        const e = editorRef.current;
        if (!e || e.isDestroyed) continue;
        // Without a line after it the picture stays selected, and the next key typed replaces it.
        const added = [{ type: "image", attrs: { src, alt } }, { type: "paragraph" }];
        const where = at === "end" ? e.state.doc.content.size : at;
        const chain = e.chain().focus();
        (where === null ? chain.insertContent(added) : chain.insertContentAt(where, added))
          .scrollIntoView()
          .run();
      } catch (err) {
        setProblem(`Couldn't add the picture: ${explain(err)}`);
      } finally {
        setAdding((n) => n - 1);
      }
    }
  }

  const ready = editor !== null && book.loaded !== null;
  const tick = useNoteInbox((s) => s.tick);
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is the reason to look in the inbox
  useEffect(() => {
    if (!ready || !editor) return;
    const index = useNoteInbox.getState().takeBlock(paper.id);
    if (index !== null) showBlock(editor, index);
    const items = useNoteInbox.getState().take(paper.id);
    if (!items.length) return;
    const nodes = items.flatMap((i) => {
      if ("quote" in i) return [quoteNode(i.quote)];
      if (!("markdown" in i)) return [];
      const blocks = editor.markdown?.parse(i.markdown).content ?? [];
      return i.fromModel ? withoutWebPictures(blocks) : blocks;
    });
    for (const i of items) {
      if (!("picture" in i)) continue;
      void fetch(i.picture.image)
        .then((r) => r.blob())
        .then((blob) => putPictures([blob], "end", `Cut from page ${i.picture.page}`));
    }
    if (!nodes.length) return;
    const end = editor.state.doc.content.size;
    editor
      .chain()
      .insertContentAt(end, [...nodes, { type: "paragraph" }])
      .scrollIntoView()
      .run();
    // After the dock has brought the panel forward, which moves focus itself.
    requestAnimationFrame(() => editor.commands.focus("end"));
  }, [ready, editor, tick, paper.id]);

  const open = useCallback(
    (quote: string, page: number, boxes: QuoteAttrs["boxes"]) =>
      onOpenSource?.([{ quote, page, sentence_ids: [], bboxes: boxes }]),
    [onOpenSource],
  );
  const quotes = useMemo(
    () => ({ annotations: highlightsIn ? annotations : null, open: onOpenSource ? open : null }),
    [annotations, highlightsIn, open, onOpenSource],
  );

  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    if (!editor) return;
    try {
      await navigator.clipboard.writeText(editor.getMarkdown());
      setCopied(true);
    } catch (e) {
      setProblem(explain(e));
    }
  };

  const run = (work: () => Promise<void> | void) => async () => {
    try {
      await work();
    } catch (e) {
      setProblem(explain(e));
    }
  };
  const saveMarkdown = run(() => exportPaperNotes(paper, annotations));
  const print = run(() => {
    if (editor)
      void printNotes(
        paper.title,
        `${window.location.origin}/p/${paper.id}`,
        annotations,
        editor.view.dom,
      );
  });

  const written = useEditorState({ editor, selector: (s) => s.editor?.isEmpty === false });
  const voice = useNoteVoice(editor, paper.id);
  const warning = book.problem ?? problem;
  return (
    <section aria-label="Notes" className="flex size-full flex-col bg-page">
      <PanelHeader className="gap-1 pr-1 pl-3">
        <span className="flex flex-1 items-center">
          {ready && (written || book.state !== "saved") && <SaveState state={book.state} />}
        </span>
        {book.state === "failed" && (
          <IconButton icon={RotateCw} label="Try saving again" onClick={book.retry} />
        )}
        {voice.canHear && (
          <IconButton
            icon={voice.hearing ? Stop : Mic}
            label={voice.hearing ? "Stop dictating" : "Dictate into the notes"}
            pressed={voice.hearing}
            onClick={() => void voice.dictate()}
            disabled={!ready}
          />
        )}
        {voice.canSpeak && (written || voice.reading) && (
          <IconButton
            icon={voice.reading ? Stop : Volume2}
            label={voice.reading ? "Stop reading aloud" : "Read the notes aloud"}
            pressed={voice.reading}
            onClick={voice.listen}
            disabled={!ready}
          />
        )}
        {written && (
          <IconButton
            icon={copied ? Check : Copy}
            label={copied ? "Copied" : "Copy the notes as Markdown"}
            onClick={copy}
            disabled={!ready}
          />
        )}
        {ready && (written || annotations.length > 0) && (
          <Menu label="Download the notes" icon={Download}>
            {(item) => (
              <>
                <button type="button" className={item} onClick={saveMarkdown}>
                  <FileText className={ICON} /> Notes as Markdown
                </button>
                <button type="button" className={item} onClick={print}>
                  <Printer className={ICON} /> Notes as PDF…
                </button>
              </>
            )}
          </Menu>
        )}
      </PanelHeader>
      {voice.hearing && (
        <div className="flex items-center gap-3 border-b border-line bg-surface px-4 py-1.5">
          <Waveform analyser={voice.analyser} className="h-5 w-24 shrink-0 text-accent" />
          <p aria-live="polite" className="min-w-0 flex-1 fade-end text-caption text-muted">
            Listening… <span className="text-ink">{voice.partial}</span>
          </p>
        </div>
      )}
      {warning && (
        <p
          role="alert"
          className="border-b border-line bg-surface px-4 py-2 text-caption text-danger"
        >
          {warning}
        </p>
      )}
      {adding > 0 && (
        <div className="border-b border-line bg-surface px-4 py-2">
          <Spinner label={adding === 1 ? "Adding the picture" : `Adding ${adding} pictures`} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!ready && (
          <div className="grid h-full place-items-center">
            <Spinner label="Opening the notes" />
          </div>
        )}
        <QuoteContext value={quotes}>
          <TopicContext value={topicLinks}>
            <EditorContent editor={editor} className="h-full" hidden={!ready} />
          </TopicContext>
        </QuoteContext>
      </div>
      <SuggestMenu editor={editor} />
    </section>
  );
}
