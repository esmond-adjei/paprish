"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { OnTop } from "@/components/OnTop";
import { Kbd } from "@/components/ui/Kbd";
import { searchNodes } from "@/features/map/search";
import { useMap, useMapStore } from "@/features/map/store";
import { type GraphIndex, TYPE_LABEL } from "@/lib/graph";
import { plainMath } from "@/lib/math";
import { nodeColour } from "./colour";

/** Ctrl or Cmd K: find any topic by its words, its summary or its source quote, and fly to it. */
export function SearchPalette({ index }: { index: GraphIndex }) {
  const map = useMapStore();
  const open = useMap((s) => s.panel === "search");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const hits = searchNodes(index, query, 12);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  const close = () => map.getState().setPanel(null);
  const choose = (id: string) => {
    close();
    map.getState().select(id, { fly: true });
  };

  return (
    <OnTop>
      <div className="fixed inset-0 z-50 flex justify-center bg-ink/10 pt-[12vh]">
        <button
          type="button"
          aria-label="Close search"
          className="absolute inset-0 cursor-default"
          onClick={close}
          tabIndex={-1}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search the map"
          data-presence="open"
          className="relative h-fit w-[min(640px,92vw)] rounded-lg border border-line-strong bg-surface shadow-overlay"
          data-testid="search"
        >
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="size-5 shrink-0 text-icon" strokeWidth={1.75} />
            <input
              ref={input}
              role="combobox"
              aria-expanded={hits.length > 0}
              aria-controls={hits.length > 0 ? "search-results" : undefined}
              aria-activedescendant={hits[active] ? `hit-${hits[active].id}` : undefined}
              aria-autocomplete="list"
              className="h-14 flex-1 bg-transparent text-title text-ink outline-none placeholder:text-muted"
              placeholder="Search topics, summaries and quotes"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, hits.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter" && hits[active]) {
                  e.preventDefault();
                  choose(hits[active].id);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  close();
                }
              }}
            />
            <Kbd>Esc</Kbd>
          </div>
          {query.trim() && hits.length === 0 && (
            <p role="status" className="px-4 py-3 text-ui text-muted">
              Nothing on this map matches.
            </p>
          )}
          {hits.length > 0 && (
            <div
              ref={list}
              id="search-results"
              role="listbox"
              aria-label="Results"
              className="max-h-[50vh] overflow-y-auto py-1"
            >
              {hits.map((h, i) => {
                const n = index.byId.get(h.id);
                if (!n) return null;
                return (
                  // Focus stays in the input; the active option is announced through aria-activedescendant.
                  <div
                    key={h.id}
                    id={`hit-${h.id}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={i === active}
                    className={`flex cursor-pointer gap-3 px-4 py-2.5 ${i === active ? "bg-hover" : ""}`}
                    onMouseMove={(e) => {
                      // Scrolling by keys slides rows under a still pointer, which must not choose one.
                      if (e.movementX || e.movementY) setActive(i);
                    }}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      choose(h.id);
                    }}
                  >
                    <span
                      className="mt-1.5 size-2.5 shrink-0 rounded-full"
                      style={{ background: nodeColour(index, h.id) }}
                    />
                    <span className="min-w-0">
                      <span className="block fade-end text-reading text-ink">
                        {plainMath(n.label)}
                      </span>
                      <span className="block fade-end text-caption text-muted">
                        {TYPE_LABEL[n.type]}
                        {h.field !== "label" && (
                          <>
                            {" "}
                            · {h.field === "quote" ? "in the source: " : ""}
                            {h.snippet}
                          </>
                        )}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </OnTop>
  );
}
