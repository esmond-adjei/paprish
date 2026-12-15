import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { type Editor, Extension } from "@tiptap/react";

const key = new PluginKey<DecorationSet>("flash");
const LASTS = 1700;

/** Lets a block be flashed; a class set on the DOM directly would be undone by ProseMirror's redraw. */
export const BlockFlash = Extension.create({
  name: "blockFlash",
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, set) => {
          const at = tr.getMeta(key) as number | null | undefined;
          if (at === null) return DecorationSet.empty;
          if (at === undefined) return set.map(tr.mapping, tr.doc);
          const node = tr.doc.nodeAt(at);
          return node
            ? DecorationSet.create(tr.doc, [
                Decoration.node(at, at + node.nodeSize, { class: "cite-focus" }),
              ])
            : DecorationSet.empty;
        },
      },
      props: { decorations: (state) => key.getState(state) },
    }),
  ],
});

/** Flashes the block that starts at this position. */
export function flashBlock(editor: Editor, at: number) {
  editor.view.dispatch(editor.state.tr.setMeta(key, at));
  setTimeout(() => {
    if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(key, null));
  }, LASTS);
}
