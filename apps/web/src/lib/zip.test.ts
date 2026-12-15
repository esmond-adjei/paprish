import { describe, expect, it } from "vitest";
import { crc32, zipOf } from "./zip";

describe("zipOf", () => {
  it("matches the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("lists every file in the central directory", async () => {
    const blob = zipOf([
      { name: "a.md", data: "hello" },
      { name: "folder/b é.md", data: "world" },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const v = new DataView(bytes.buffer);
    const end = bytes.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    const dir = v.getUint32(end + 16, true);
    expect(v.getUint32(dir, true)).toBe(0x02014b50);
    const nameLen = v.getUint16(dir + 28, true);
    expect(new TextDecoder().decode(bytes.slice(dir + 46, dir + 46 + nameLen))).toBe("a.md");
    expect(new TextDecoder().decode(bytes.slice(30, 34))).toBe("a.md");
  });
});
