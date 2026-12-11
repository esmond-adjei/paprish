import type { GraphIndex } from "@/lib/graph";
import { layoutMind, mindChildren, mindPivot } from "@/views/mind/layout";
import { measureMind } from "@/views/mind/style";

export const sizesFor = (index: GraphIndex) =>
  measureMind(index, mindPivot(index), (id) => mindChildren(index, id, { hideFailed: false }));

export const mind = (index: GraphIndex, collapsed: ReadonlySet<string>, hideFailed = true) =>
  layoutMind(index, { collapsed, hideFailed, sizes: sizesFor(index) });
