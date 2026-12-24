"use client";

import { SEARCH_KEY, useSearchKey } from "@/lib/searchKey";
import "pdfjs-dist/web/pdf_viewer.css";
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Columns2,
  Download,
  FileDown,
  FileText,
  Headphones,
  MessageCircleQuestionMark,
  Minus,
  MoveHorizontal,
  Plus,
  Scissors,
  Search,
  SunMoon,
  Volume2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Point } from "@/components/Floating";
import { Menu } from "@/components/Menu";
import { PopupDocument } from "@/components/OnTop";
import { PanelHeader } from "@/components/PanelHeader";
import { SpeechControls } from "@/components/SpeechControls";
import { useTabActive } from "@/components/TabActions";
import { IconButton } from "@/components/ui/IconButton";
import { Delayed, Loading, Skeleton } from "@/components/ui/Loading";
import { Pane, useStoredWidth } from "@/components/ui/Pane";
import { Presence } from "@/components/ui/Presence";
import { Stop } from "@/components/ui/Stop";
import { Toolbar } from "@/components/ui/Toolbar";
import { readStored, useStored, useStoredFlag } from "@/hooks/useStored";
import { api, explain } from "@/lib/api";
import { marginAsks } from "@/lib/cards";
import { download, safeName } from "@/lib/download";
import type { GraphIndex } from "@/lib/graph";
import { ink } from "@/lib/palette";
import { localDay } from "@/lib/reading";
import { noteRead } from "@/lib/readTo";
import { useAnnotations } from "@/stores/annotations";
import { useAsk } from "@/stores/ask";
import { useCards } from "@/stores/cards";
import { quoteOf, useNoteInbox } from "@/stores/noteInbox";
import { notify, useNotices } from "@/stores/notices";
import { useReading } from "@/stores/reading";
import { useCanSpeak } from "@/stores/speech";
import { useVoice } from "@/stores/voice";
import type { BibEntry, DocModel, Sentence } from "@/types/docmodel";
import type { BBox, PaperRecord, Term } from "@/types/library";
import { CitationCard, CutMenu, NoteCard, SelectionBar, TermCard, TopicCard } from "./Cards";
import { type Box, Cutter } from "./Cutter";
import { inside, isElement } from "./geometry";
import { type Colour, groupsOf, MAIN, type Mark, mapMarks, OWN, ownMarks } from "./highlights";
import { readable, startAt } from "./listen";
import { MapMarks } from "./MapMarks";
import { type FindState, PdfView, type Selected } from "./pdfView";
import { Sidebar, TABS, type Tab } from "./Sidebar";
import { useReadingTime } from "./useReadingTime";

type Hover = { at: Point } & ({ entry: BibEntry } | { term: Term });

type PageTheme = "original" | "sepia" | "dark";
const PAGE_THEMES: PageTheme[] = ["original", "sepia", "dark"];

export interface GoTo {
  boxes: BBox[];
  tick: number;
}

// Outlives the reader, so a PDF closed and opened again is not scrolled back to the last passage shown.
const went = new WeakSet<GoTo>();

/** The paper's spoken summary, when there is a map to make it from and a voice to read it. */
export interface Brief {
  playing: boolean;
  toggle: () => void;
}

export interface ReaderProps {
  paper: PaperRecord;
  doc: DocModel | null;
  index: GraphIndex | null;
  /** Bumped by the map to bring a quote into view. */
  goTo: GoTo | null;
  /** The map is on screen beside the PDF, so a highlight can select its topic there. */
  besideMap: boolean;
  onTopic: (nodeId: string) => void;
  /** The topic selected on the map, outlined in the PDF. */
  picked: string | null;
  brief: Brief | null;
  /** Leave out map topics that failed verification. */
  hideFailed: boolean;
  onExportNotes: () => Promise<void>;
  /** Downloads the paper's PDF with the reader's highlights in it as annotations. */
  onSavePdf: () => Promise<void>;
}

const Rule = () => <span aria-hidden className="my-1 h-px w-4 bg-line-strong" />;

export function Reader({
  paper,
  doc,
  index,
  goTo,
  besideMap,
  onTopic,
  picked,
  brief,
  hideFailed,
  onExportNotes,
  onSavePdf,
}: ReaderProps) {
  const router = useRouter();
  const container = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<PdfView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState<string | null>(null);
  const [percent, setPercent] = useState(100);
  const [sidebar, toggleSidebar] = useStoredFlag("paprish.reader.sidebar", false);
  const [tab, setTab] = useState<Tab>("highlights");
  const [sideWidth, setSideWidth] = useStoredWidth("reader.side", 280);
  const [theme, setTheme] = useStored<PageTheme>("paprish.reader.theme", "original", PAGE_THEMES);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FindState>({ current: 0, total: 0, pending: false });
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [mainOnly, setMainOnly] = useStoredFlag("paprish.reader.main", false);
  const [twoPages, setTwoPages] = useStoredFlag("paprish.reader.spread", false);
  const [showMarks, setShowMarks] = useStoredFlag("paprish.reader.marks", true);
  const [quizzing, setQuizzing] = useStoredFlag("paprish.reader.questions", false);
  const cards = useCards((s) => s.decks[paper.id]?.cards);
  const [cutting, setCutting] = useState(false);
  const stopCutting = useCallback(() => setCutting(false), []);
  const [cut, setCut] = useState<{ image: string; page: number; box: Box } | null>(null);
  const closeCut = useCallback(() => setCut(null), []);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [openNote, setOpenNote] = useState<{ id: string; at: Point } | null>(null);
  const [topic, setTopic] = useState<{ id: string; at: Point } | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [terms, setTerms] = useState<Term[] | null>(null);
  // The paper's own terms come at once; the model's arrive while the map builds.
  const [termsFinal, setTermsFinal] = useState(false);
  const [findingTerms, setFindingTerms] = useState(false);
  const [underline, setUnderline] = useStoredFlag("paprish.reader.terms", true);
  const [problem, setProblem] = useState<string | null>(null);
  const { list: notes, add, edit, remove: removeNote } = useAnnotations(paper.id, setProblem);
  const hoverTimer = useRef(0);
  const findBox = useRef<HTMLInputElement>(null);
  const { id } = paper;
  const press = useRef<AbortController | null>(null);
  useEffect(() => () => press.current?.abort(), []);
  // The PDF may be popped out to a window of its own, where its menus and cards must show.
  const [home, setHome] = useState<Document | null>(null);
  const onScreen = useTabActive();
  const dropSelection = useCallback(() => {
    setSelected(null);
    const el = container.current;
    const range = el?.ownerDocument.getSelection();
    if (el?.contains(range?.anchorNode ?? null)) range?.removeAllRanges();
  }, []);
  const voice = useCanSpeak();
  const aloud = `paper:${id}`;
  const listening = useVoice((s) => s.reading === aloud);
  // The paper's brief plays its controls here too, so they sit over the PDF wherever its window is.
  const playing = useVoice((s) => s.reading === aloud || s.reading === `brief:${id}`);
  const piece = useVoice((s) => (s.reading === aloud ? s.piece : -1));
  const heard = useRef<Sentence[]>([]);
  const [deep, setDeep] = useState(false);

  // Offer a way back up once 80% of the way through the paper, and at least a screen down.
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const check = () =>
      setDeep(
        el.scrollTop > el.clientHeight &&
          el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight) >= 0.8,
      );
    el.addEventListener("scroll", check, { passive: true });
    return () => el.removeEventListener("scroll", check);
  }, []);
  const toTop = () =>
    container.current?.scrollTo({
      top: 0,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  const lastSpoken = useRef<BBox[] | null>(null);

  useEffect(() => view?.spread(twoPages), [view, twoPages]);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const stop = new AbortController();
    const placeKey = `paprish.place.${id}`;
    let opened: PdfView | null = null;
    let saving = 0;
    PdfView.open(
      api.pdfUrl(id),
      el,
      {
        onPage: setPage,
        onScale: setPercent,
        onFind: setFound,
        onAsk: (card, x, y) => useCards.getState().ask(id, [card], { x, y }),
        onMoved: (fraction) => {
          setSelected(null);
          setHover(null);
          setTopic(null);
          window.clearTimeout(saving);
          saving = window.setTimeout(() => localStorage.setItem(placeKey, String(fraction)), 300);
        },
      },
      Number(readStored(placeKey)) || 0,
      stop.signal,
    )
      .then((v) => {
        opened = v;
        if (stop.signal.aborted) v?.close();
        else setView(v);
      })
      .catch((e) => {
        if (!stop.signal.aborted) setFailure(`Couldn't open the PDF. ${explain(e)}`);
      });
    return () => {
      stop.abort();
      window.clearTimeout(saving);
      opened?.close();
      setView(null);
    };
  }, [id]);

  const closeCards = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    dropSelection();
    setOpenNote(null);
    setTopic(null);
    setHover(null);
    setCut(null);
  }, [dropSelection]);
  // These are drawn over the whole window, so hiding the paper does not hide them.
  useEffect(() => {
    if (!onScreen) closeCards();
  }, [onScreen, closeCards]);

  useEffect(() => {
    if (!selected) return;
    const win = home?.defaultView ?? window;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // One Escape closes the menu alone, not what is behind it.
      e.stopPropagation();
      dropSelection();
    };
    win.addEventListener("keydown", onKey, true);
    return () => win.removeEventListener("keydown", onKey, true);
  }, [selected, home, dropSelection]);

  useEffect(() => {
    if (terms) useVoice.getState().learn(id, terms);
  }, [terms, id]);

  useEffect(() => {
    if (!view) return;
    const of = view.doc.numPages;
    noteRead(id, page, of);
    useReading.setState((s) => ({ place: { ...s.place, [id]: { page, of } } }));
  }, [view, id, page]);
  useReadingTime(id, page, container, view !== null);

  const asked = useReading((s) => (s.to?.paperId === id ? s.to : null));
  useEffect(() => {
    if (!view || !asked) return;
    const to = useReading.getState().take(id);
    if (to) view.goToPage(to);
  }, [view, asked, id]);

  // New papers get their terms while the map builds, so each step of progress is a reason to look again.
  const step = paper.progress?.message ?? paper.status;
  // biome-ignore lint/correctness/useExhaustiveDependencies: step is the reason to ask again
  useEffect(() => {
    if (termsFinal) return;
    let alive = true;
    api
      .terms(id)
      .then((found) => {
        if (!alive || !found) return;
        setTerms(found.terms);
        setTermsFinal(found.model !== "rules");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, step, termsFinal]);

  useEffect(() => {
    const references = doc?.bibliography?.flatMap((b) => b.bboxes ?? []) ?? [];
    view?.setTerms(underline && terms ? terms : [], references);
  }, [view, terms, underline, doc]);

  const findTerms = async () => {
    setFindingTerms(true);
    setProblem(null);
    try {
      setTerms((await api.findTerms(id)).terms);
      setTermsFinal(true);
    } catch (e) {
      setProblem(explain(e));
    }
    setFindingTerms(false);
  };

  const placeOf = (t: Term) => doc?.sentences.find((s) => s.id === t.sentence_id)?.bboxes?.[0];
  const showTerm = (t: Term) => {
    const boxes = doc?.sentences.find((s) => s.id === t.sentence_id)?.bboxes;
    if (boxes?.length) view?.reveal(boxes);
  };

  const marks = useMemo(
    () => [...(index ? mapMarks(index, hideFailed) : []), ...ownMarks(notes)],
    [index, hideFailed, notes],
  );
  const groups = useMemo(
    () =>
      groupsOf(marks).map((g) =>
        g.key === OWN ? { ...g, label: "Mine", colour: ink("yellow") } : g,
      ),
    [marks],
  );
  const listed = useMemo(
    () =>
      [...marks].sort((a, b) => a.page - b.page || (a.boxes[0]?.y0 ?? 0) - (b.boxes[0]?.y0 ?? 0)),
    [marks],
  );
  const active = openNote?.id ?? topic?.id ?? picked;
  const visible = useMemo(
    () => listed.filter((m) => !hidden.has(m.group) && (!mainOnly || m.importance >= MAIN)),
    [listed, hidden, mainOnly],
  );

  useEffect(() => {
    // The toggle hides only the map's highlights; the reader's own always show, as does the one asked for.
    const shown = showMarks ? visible : visible.filter((m) => m.kind === "own");
    view?.setMarks(
      [...shown, ...marks.filter((m) => m.id === active && !shown.includes(m))],
      active,
    );
  }, [view, marks, visible, active, showMarks]);

  useEffect(() => {
    if (!view || !goTo?.boxes.length || went.has(goTo)) return;
    went.add(goTo);
    view.reveal(goTo.boxes);
  }, [view, goTo]);

  const listen = (from?: { page: number; y: number }) => {
    if (!doc || !view) return;
    const all = readable(doc);
    heard.current = all.slice(startAt(all, from ?? view.topSpot()));
    lastSpoken.current = null;
    useVoice.getState().read(
      aloud,
      heard.current.map((s) => s.text),
      id,
    );
  };

  const findSpoken = () => {
    const first = lastSpoken.current?.[0];
    if (first) view?.goTo(first.page, first.y0);
  };

  useEffect(() => {
    if (!view) return;
    const boxes = (piece >= 0 ? heard.current[piece]?.bboxes : undefined) ?? [];
    view.setSpoken(boxes);
    const first = boxes[0];
    // Follows the voice only while the reader does; scrolling away is left alone.
    const following = lastSpoken.current === null || view.shows(lastSpoken.current);
    if (first && following && !view.shows(boxes)) view.goTo(first.page, first.y0);
    lastSpoken.current = boxes.length ? boxes : lastSpoken.current;
  }, [view, piece]);

  useEffect(
    () => () => {
      const voice = useVoice.getState();
      if (voice.reading === aloud) voice.stop();
    },
    [aloud],
  );

  useEffect(() => {
    if (quizzing)
      useCards
        .getState()
        .load(id)
        .catch((e) => setProblem(explain(e)));
  }, [quizzing, id]);
  useEffect(
    () => view?.setAsks(quizzing && cards ? marginAsks(cards, localDay()) : []),
    [view, quizzing, cards],
  );

  const makeCard = (quote: string, boxes: BBox[], page: number, at: Point) =>
    useCards.getState().start({
      paperId: id,
      at,
      answer: quote,
      spans: [{ quote, page, bboxes: boxes }],
    });

  const pickTab = (key: Tab) => {
    if (sidebar && tab === key) return toggleSidebar(false);
    setTab(key);
    toggleSidebar(true);
  };

  const openFind = useCallback(() => {
    dropSelection();
    setFinding(true);
    requestAnimationFrame(() => findBox.current?.select());
  }, [dropSelection]);

  const closeFind = () => {
    view?.endFind();
    setFinding(false);
  };

  const root = useRef<HTMLElement>(null);
  useSearchKey(root, openFind, 1);

  const explainSelection = () => {
    if (!selected) return;
    const quote = selected.quote;
    dropSelection();
    useAsk
      .getState()
      .request(
        { kind: "selection", text: quote, label: quote },
        "Explain this passage in plain words.",
      );
  };

  const highlight = async (colour: Colour, note: boolean) => {
    const first = selected?.boxes[0];
    if (!selected || !first) return null;
    dropSelection();
    const made = await add({
      kind: note ? "note" : "highlight",
      page: first.page,
      bboxes: selected.boxes,
      quote: selected.quote,
      color: colour,
    });
    if (made && note) setOpenNote({ id: made.id, at: selected });
    return made;
  };

  const toNotes = async () => {
    const made = await highlight("yellow", false);
    if (made) useNoteInbox.getState().send(id, { quote: quoteOf(made) });
  };

  const remove = (ann: string) => {
    setOpenNote(null);
    return removeNote(ann);
  };

  const openMark = (m: Mark, at: Point) => {
    setOpenNote(null);
    setTopic(null);
    if (m.kind === "own") setOpenNote({ id: m.id, at });
    else if (besideMap) onTopic(m.id);
    else setTopic({ id: m.id, at });
  };

  const settle = ({ clientX: x, clientY: y, target }: PointerEvent) => {
    if (!view) return;
    // The browser settles the selection after this event.
    window.setTimeout(() => {
      const sel = view.selection();
      setSelected(sel);
      if (sel || (isElement(target) && target.closest("a"))) return;
      const spot = view.spotAt(x, y, target);
      const hits = spot ? view.marksAt(spot) : [];
      const at = hits.findIndex((m) => m.id === active);
      // Clicking again on overlapping highlights steps through them.
      const hit = hits[(at + 1) % Math.max(1, hits.length)];
      if (hit) openMark(hit, { x, y });
      else {
        setOpenNote(null);
        setTopic(null);
      }
    });
  };

  /** A press that began on the pages may end anywhere in the window, as a selection dragged past the edge does. */
  const onPointerDown = (e: ReactPointerEvent) => {
    press.current?.abort();
    if (e.button !== 0 || (isElement(e.target) && e.target.closest(".ask-layer"))) return;
    window.clearTimeout(hoverTimer.current);
    setHover(null);
    const held = new AbortController();
    press.current = held;
    const win = e.currentTarget.ownerDocument.defaultView ?? window;
    const { signal } = held;
    const { dataset } = e.currentTarget.ownerDocument.documentElement;
    dataset.selecting = "pdf";
    signal.addEventListener("abort", () => delete dataset.selecting);
    win.addEventListener("pointercancel", () => held.abort(), { signal });
    win.addEventListener(
      "pointerup",
      (up) => {
        held.abort();
        settle(up);
      },
      { signal, capture: true },
    );
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const el = container.current;
    if (!view || !el || e.buttons) return;
    const spot = view.spotAt(e.clientX, e.clientY, e.target);
    const hits = spot ? view.marksAt(spot).length : 0;
    el.classList.toggle("over-mark", hits > 0);
    const marker =
      spot &&
      doc?.citations?.find(
        (c) => c.bib_id && c.bboxes?.some((b) => inside(b, spot.page, spot.x, spot.y)),
      );
    const entry = marker && doc?.bibliography?.find((b) => b.id === marker.bib_id);
    const term = spot && !entry ? view.termAt(spot) : null;
    el.classList.toggle("over-term", term !== null);
    window.clearTimeout(hoverTimer.current);
    const at = { x: e.clientX, y: e.clientY };
    const next: Hover | null =
      selected || openNote || topic ? null : entry ? { entry, at } : term ? { term, at } : null;
    if (!next) {
      hoverTimer.current = window.setTimeout(() => setHover(null), 250);
      return;
    }
    const same =
      hover &&
      ("entry" in hover
        ? "entry" in next && hover.entry.id === next.entry.id
        : "term" in next && hover.term === next.term);
    if (!same) hoverTimer.current = window.setTimeout(() => setHover(next), 200);
  };

  const exportNotes = () => onExportNotes().catch((e) => setProblem(explain(e)));
  const savePdf = async () => {
    const making = notify({ text: "Making the PDF…", ms: 60_000 });
    try {
      await onSavePdf();
    } catch (e) {
      setProblem(explain(e));
    } finally {
      useNotices.getState().dismiss(making, true);
    }
  };
  const saveOriginal = async () => {
    try {
      const r = await fetch(api.pdfUrl(id));
      if (!r.ok) throw new Error("Couldn't read the PDF.");
      download(await r.blob(), `${safeName(paper.title, 80)}.pdf`);
    } catch (e) {
      setProblem(explain(e));
    }
  };
  const withCut = (then: (c: { image: string; page: number }) => void) => () => {
    if (!cut) return;
    setCut(null);
    then(cut);
  };

  const addCited = async (arxivId: string) => {
    try {
      const { paper: added } = await api.addArxiv(arxivId);
      router.push(`/p/${added.id}`);
    } catch (e) {
      setProblem(explain(e));
    }
  };

  const note = openNote ? notes.find((a) => a.id === openNote.id) : undefined;
  const node = topic ? index?.byId.get(topic.id) : undefined;
  const pages = view?.doc.numPages ?? paper.page_count ?? 0;
  const tools = (
    <>
      <IconButton
        tooltipSide="left"
        icon={Search}
        label="Find in the PDF"
        shortcut={SEARCH_KEY}
        pressed={finding}
        onClick={() => (finding ? closeFind() : openFind())}
      />
      <IconButton
        tooltipSide="left"
        icon={SunMoon}
        label={`Page colours: ${theme}`}
        onClick={() => {
          const next = PAGE_THEMES[(PAGE_THEMES.indexOf(theme) + 1) % PAGE_THEMES.length];
          if (!next) return;
          setTheme(next);
        }}
      />
      {(brief || (voice && doc)) && <Rule />}
      {brief && (
        <IconButton
          tooltipSide="left"
          icon={brief.playing ? Stop : Headphones}
          label={brief.playing ? "Stop the brief" : "Listen to a brief of the paper"}
          pressed={brief.playing}
          onClick={brief.toggle}
        />
      )}
      {voice && doc && (
        <IconButton
          tooltipSide="left"
          icon={listening ? Stop : Volume2}
          label={listening ? "Stop reading aloud" : "Read aloud from here"}
          pressed={listening}
          onClick={() => (listening ? useVoice.getState().stop() : listen())}
        />
      )}
      <Rule />
      <IconButton
        tooltipSide="left"
        icon={MapMarks}
        label="Show the map's highlights"
        pressed={showMarks}
        onClick={() => setShowMarks(!showMarks)}
      />
      <IconButton
        tooltipSide="left"
        icon={MessageCircleQuestionMark}
        label="Questions in the margin"
        pressed={quizzing}
        onClick={() => setQuizzing(!quizzing)}
      />
      {doc && (
        <>
          <Rule />
          <IconButton
            tooltipSide="left"
            icon={Scissors}
            label="Cut out part of a page"
            pressed={cutting}
            onClick={() => setCutting(!cutting)}
          />
        </>
      )}
    </>
  );

  return (
    <section
      ref={root}
      className="relative flex size-full flex-col bg-page"
      aria-label="PDF"
      data-testid="reader"
      onPointerEnter={(e) => {
        const now = e.currentTarget.ownerDocument;
        if (home && home !== now) closeCards();
        setHome(now);
      }}
    >
      <PanelHeader role="toolbar" aria-label="Page and zoom" className="gap-1 px-2 text-caption">
        <form
          className="flex items-center gap-1.5 px-1 text-muted"
          onSubmit={(e) => {
            e.preventDefault();
            if (Number(typed)) view?.goToPage(Number(typed));
            setTyped(null);
          }}
        >
          <input
            className="h-control-sm w-10 rounded-sm border border-edge bg-surface text-center text-ink outline-none focus:border-accent"
            aria-label="Page"
            inputMode="numeric"
            value={typed ?? page}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => setTyped(null)}
          />
          <span className="whitespace-nowrap">of {pages}</span>
        </form>
        <span className="flex-1" />
        <IconButton icon={Minus} label="Zoom out of the PDF" onClick={() => view?.zoom(-1)} />
        <button
          type="button"
          className="h-control-sm w-11 rounded-sm text-center text-muted select-none hover:bg-hover hover:text-ink"
          data-testid="pdf-zoom"
          title="Double-click for 100%"
          onDoubleClick={() => view?.actualSize()}
          onKeyDown={(e) => e.key === "Enter" && view?.actualSize()}
        >
          {percent}%
        </button>
        <IconButton icon={Plus} label="Zoom into the PDF" onClick={() => view?.zoom(1)} />
        <IconButton
          icon={MoveHorizontal}
          label="Fit the page width"
          onClick={() => view?.fit("page-width")}
        />
        <IconButton
          icon={Columns2}
          label="Two pages side by side"
          pressed={twoPages}
          disabled={pages < 2}
          onClick={() => setTwoPages(!twoPages)}
        />
        <span className="flex-1" />
        <Menu label="Download the PDF" icon={Download}>
          {(item) => (
            <>
              <button type="button" className={item} onClick={savePdf}>
                <FileDown className="size-4 text-icon" /> PDF with my highlights
              </button>
              <button type="button" className={item} onClick={saveOriginal}>
                <FileText className="size-4 text-icon" /> Original PDF
              </button>
            </>
          )}
        </Menu>
      </PanelHeader>

      {finding && (
        <search
          data-presence="open"
          className="flex h-control-lg shrink-0 items-center gap-1 border-b border-line px-3 text-caption"
        >
          <input
            ref={findBox}
            className="h-control min-w-0 flex-1 rounded-sm border border-edge bg-surface px-2.5 text-ui text-ink outline-none focus:border-accent"
            aria-label="Find in the PDF text"
            placeholder="Find in the PDF"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              view?.find(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") view?.find(query, { again: true, back: e.shiftKey });
              else if (e.key === "Escape") {
                e.stopPropagation();
                closeFind();
              }
            }}
          />
          <span
            className="min-w-20 px-2 text-right text-muted"
            aria-live="polite"
            data-testid="found"
          >
            {query && !found.pending
              ? found.total
                ? `${found.current} of ${found.total}`
                : "Not found"
              : ""}
          </span>
          <IconButton
            icon={ChevronUp}
            label="Previous match"
            shortcut="Shift Enter"
            onClick={() => view?.find(query, { again: true, back: true })}
          />
          <IconButton
            icon={ChevronDown}
            label="Next match"
            shortcut="Enter"
            onClick={() => view?.find(query, { again: true })}
          />
          <IconButton icon={X} label="Close find" shortcut="Esc" onClick={closeFind} />
        </search>
      )}

      {problem && (
        <p
          role="alert"
          className="flex items-center border-b border-line bg-surface px-4 py-1 text-caption text-ink"
        >
          <span className="flex-1">{problem}</span>
          <IconButton icon={X} label="Dismiss" onClick={() => setProblem(null)} />
        </p>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="flex w-11 shrink-0 flex-col items-center gap-2 overflow-y-auto border-r border-line py-2">
          <Toolbar label="Reader panels" orientation="vertical" className="items-center">
            {TABS.map(([key, label, icon]) => (
              <IconButton
                key={key}
                icon={icon}
                label={label}
                tooltipSide="right"
                pressed={sidebar && tab === key}
                onClick={() => pickTab(key)}
              />
            ))}
          </Toolbar>
        </div>
        <Pane
          label="reader panel"
          width={sideWidth}
          onWidth={setSideWidth}
          min={220}
          max={440}
          edge="right"
          open={sidebar}
        >
          <aside className={`thumbs-${theme} h-full min-h-0`} aria-label="Reader panel">
            <Sidebar
              tab={tab}
              pdf={view?.doc ?? null}
              doc={doc}
              page={page}
              marks={visible}
              mainOnly={mainOnly}
              onMainOnly={(on) => {
                setMainOnly(on);
              }}
              mapShown={showMarks}
              onShowMap={() => setShowMarks(true)}
              groups={groups}
              hidden={hidden}
              onToggleGroup={(key) =>
                setHidden((s) => {
                  const next = new Set(s);
                  if (!next.delete(key)) next.add(key);
                  return next;
                })
              }
              active={active}
              onMark={(m) => {
                view?.reveal(m.boxes);
                if (m.kind === "map" && besideMap) onTopic(m.id);
              }}
              onGo={(n, y) => (y === undefined ? view?.goToPage(n) : view?.goTo(n, y))}
              onExport={exportNotes}
              quoteFor={(m) => {
                const own = m.kind === "own" && notes.find((n) => n.id === m.id);
                return own ? quoteOf(own) : null;
              }}
              terms={terms}
              underline={underline}
              onUnderline={(on) => {
                setUnderline(on);
              }}
              findingTerms={findingTerms}
              onFindTerms={findTerms}
              onTerm={showTerm}
            />
          </aside>
        </Pane>
        <div className="relative min-w-0 flex-1">
          <div
            ref={container}
            className={`pdf-scroll pdf-${theme} absolute inset-0 overflow-auto`}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll area needs focus for keyboard scrolling
            tabIndex={0}
            role="document"
            aria-label={paper.title}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerLeave={() => {
              window.clearTimeout(hoverTimer.current);
              hoverTimer.current = window.setTimeout(() => setHover(null), 250);
            }}
          >
            <div className="pdfViewer" />
          </div>
          {playing && (
            <SpeechControls
              onFind={listening ? findSpoken : undefined}
              className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 shadow-overlay"
            />
          )}
          <Presence show={deep && Boolean(view)} className="absolute right-5 bottom-5 z-10">
            <button
              type="button"
              aria-label="Back to the first page"
              title="Back to the first page"
              onClick={toTop}
              className="grid size-8 place-items-center rounded-full border border-line bg-surface/80 text-icon opacity-70 shadow-[0_1px_3px_rgb(0_0_0/0.15)] backdrop-blur-sm transition-[opacity,color,transform] hover:text-ink hover:opacity-100 focus-visible:opacity-100 active:scale-95"
            >
              <ArrowUp className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
          </Presence>
          {cutting && view && (
            <Cutter
              scroller={container}
              onCancel={stopCutting}
              onCut={(image, page, box) => {
                setCutting(false);
                setCut({ image, page, box });
              }}
            />
          )}
          {!view &&
            (failure ? (
              <p className="absolute inset-0 grid place-items-center bg-page px-8 text-center text-ui text-muted">
                {failure}
              </p>
            ) : (
              <div className="absolute inset-0 flex justify-center bg-page pt-6">
                <Delayed>
                  <Loading label="Opening the PDF">
                    <Skeleton className="aspect-[8.5/11] w-[min(42rem,90%)] self-start" />
                  </Loading>
                </Delayed>
              </div>
            ))}
        </div>
        <div className="flex w-11 shrink-0 flex-col items-center overflow-y-auto border-l border-line py-2">
          <Toolbar label="PDF tools" orientation="vertical" className="items-center">
            {tools}
          </Toolbar>
        </div>
      </div>

      <PopupDocument value={home}>
        {selected && (
          <SelectionBar
            selected={selected}
            onHighlight={highlight}
            onToNotes={toNotes}
            onMakeCard={() => {
              const { quote, boxes, x, y } = selected;
              dropSelection();
              makeCard(quote, boxes, boxes[0]?.page ?? page, { x, y });
            }}
            onExplain={doc ? explainSelection : undefined}
            onListen={
              voice && doc
                ? () => {
                    const first = selected.boxes[0];
                    dropSelection();
                    listen(first && { page: first.page, y: first.y0 });
                  }
                : undefined
            }
          />
        )}
        {note && openNote && (
          <NoteCard
            key={note.id}
            note={note}
            at={openNote.at}
            onSave={(comment) => edit(note.id, { comment })}
            onColour={(color) => edit(note.id, { color })}
            onDelete={() => remove(note.id)}
            onToNotes={() => useNoteInbox.getState().send(id, { quote: quoteOf(note) })}
            onMakeCard={() => {
              setOpenNote(null);
              makeCard(note.quote ?? "", note.bboxes ?? [], note.page, openNote.at);
            }}
            onClose={() => setOpenNote(null)}
          />
        )}
        {cut && (
          <CutMenu
            box={cut.box}
            image={cut.image}
            onAsk={
              doc
                ? withCut(({ image, page }) =>
                    useAsk.getState().request({
                      kind: "picture",
                      text: `page ${page}`,
                      label: `the part of page ${page} you cut out`,
                      image,
                    }),
                  )
                : undefined
            }
            onMakeCard={withCut(({ image }) =>
              useCards.getState().start({
                paperId: id,
                at: { x: (cut.box.x0 + cut.box.x1) / 2, y: cut.box.y1 },
                image,
              }),
            )}
            onToNotes={withCut((picture) => useNoteInbox.getState().send(id, { picture }))}
            onDownload={withCut(
              ({ image, page }) =>
                void fetch(image)
                  .then((r) => r.blob())
                  .then((blob) =>
                    download(blob, `${safeName(paper.title, 60)} - page ${page}.png`),
                  ),
            )}
            onClose={closeCut}
          />
        )}
        {node && topic && index && (
          <TopicCard
            label={node.label}
            summary={node.summary}
            colour={marks.find((m) => m.id === node.id)?.colour ?? ink("other")}
            at={topic.at}
            onShow={() => {
              setTopic(null);
              onTopic(node.id);
            }}
            onClose={() => setTopic(null)}
          />
        )}
        {hover && !selected && "entry" in hover && (
          <CitationCard
            entries={[hover.entry]}
            at={hover.at}
            onEnter={() => window.clearTimeout(hoverTimer.current)}
            onLeave={() => setHover(null)}
            onAdd={addCited}
            onShow={(b) => b.bboxes?.length && view?.reveal(b.bboxes)}
          />
        )}
        {hover && !selected && "term" in hover && (
          <TermCard
            term={hover.term}
            page={placeOf(hover.term)?.page ?? null}
            at={hover.at}
            onEnter={() => window.clearTimeout(hoverTimer.current)}
            onLeave={() => setHover(null)}
            onShow={() => showTerm(hover.term)}
          />
        )}
      </PopupDocument>
    </section>
  );
}
