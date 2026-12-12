import { layoutMind, mindChildren, mindPivot } from "@/features/map/views/mind/layout";
import { measureMind } from "@/features/map/views/mind/style";
import type { GraphIndex } from "@/lib/graph";

export const sizesFor = (index: GraphIndex) =>
  measureMind(index, mindPivot(index), (id) => mindChildren(index, id, { hideFailed: false }));

export const mind = (index: GraphIndex, collapsed: ReadonlySet<string>, hideFailed = true) =>
  layoutMind(index, { collapsed, hideFailed, sizes: sizesFor(index) });
