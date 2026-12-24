"use client";

import { Braces, Download, FileImage, FileText, Gem, ImageDown } from "lucide-react";
import type { ReactNode } from "react";
import { Menu } from "@/components/Menu";
import { download, safeName } from "@/lib/download";
import type { GraphIndex } from "@/lib/graph";
import type { Palette } from "@/lib/palette";
import { notify } from "@/stores/notices";
import type { Scene } from "../canvas/scene";
import { pngOf, sceneSvg } from "../canvas/svg";
import { jsonOf, markdownOf, obsidianOf, zipOf } from "../exports";

const icon = "size-4 text-icon";

/** The map's text exports as menu items: an outline, the data, and an Obsidian vault. */
function ExportItems({ index, item }: { index: GraphIndex; item: string }) {
  const name = safeName(index.graph.paper.title);
  const save = (blob: Blob, file: string, what: string) => {
    download(blob, file);
    notify({ text: `${what} saved.` });
  };
  const vault = async () => {
    try {
      save(await zipOf(obsidianOf(index)), `${name} (Obsidian).zip`, "Obsidian notes");
    } catch {
      notify({ text: "Couldn't save the Obsidian notes." });
    }
  };
  return (
    <>
      <button
        type="button"
        className={item}
        onClick={() =>
          save(new Blob([markdownOf(index)], { type: "text/markdown" }), `${name}.md`, "Outline")
        }
      >
        <FileText className={icon} /> Outline (Markdown)
      </button>
      <button
        type="button"
        className={item}
        onClick={() =>
          save(new Blob([jsonOf(index)], { type: "application/json" }), `${name}.json`, "Map data")
        }
      >
        <Braces className={icon} /> Map data (JSON)
      </button>
      <button type="button" className={item} onClick={() => void vault()}>
        <Gem className={icon} /> Obsidian vault (zip)
      </button>
    </>
  );
}

/** Exports from the map window: the view as drawn, plus the text exports. */
export function ExportMenu({
  index,
  scene,
  palette,
  view,
}: {
  index: GraphIndex;
  scene: Scene | null;
  palette: Palette | null;
  view: string;
}) {
  const name = `${safeName(index.graph.paper.title, 90)} - ${view}`;
  const drawn = () => (scene && palette ? sceneSvg(scene, palette) : null);
  const picture = async () => {
    const d = drawn();
    if (!d) return;
    try {
      await document.fonts.ready;
      download(await pngOf(d.svg, d.width, d.height), `${name}.png`);
      notify({ text: "Picture saved." });
    } catch {
      notify({ text: "Couldn't make the picture." });
    }
  };
  const drawing = () => {
    const d = drawn();
    if (!d) return;
    download(new Blob([d.svg], { type: "image/svg+xml" }), `${name}.svg`);
    notify({ text: "Drawing saved." });
  };
  const heading = (text: ReactNode) => (
    <p className="px-3 pt-1.5 pb-1 text-caption text-muted">{text}</p>
  );
  return (
    <Menu label="Export the map" icon={Download}>
      {(item) => (
        <>
          {heading("This view")}
          <button
            type="button"
            className={`${item} disabled:opacity-50`}
            disabled={!scene}
            onClick={() => void picture()}
          >
            <ImageDown className={icon} /> Picture (PNG)
          </button>
          <button
            type="button"
            className={`${item} disabled:opacity-50`}
            disabled={!scene}
            onClick={drawing}
          >
            <FileImage className={icon} /> Drawing (SVG)
          </button>
          {heading("The whole map")}
          <ExportItems index={index} item={item} />
        </>
      )}
    </Menu>
  );
}
