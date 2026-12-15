/** Saves a blob through the browser's own download. */
export function download(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** A file name without the characters Windows, macOS or Obsidian refuse, cut at a word. */
export function safeName(s: string, max = 120) {
  const clean = s
    .replace(/\s*:\s*/g, " - ")
    .replace(/[\\/*?"<>|#^[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return clean || "Untitled";
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;-]+$/, "") || "Untitled";
}
