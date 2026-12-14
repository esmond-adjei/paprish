import { describe, expect, it } from "vitest";
import { rateOf, wavOf } from "./wav";

describe("wavOf", () => {
  it("heads joined PCM with a WAV header that knows its length and rate", async () => {
    const blob = wavOf([new Uint8Array([1, 2]), new Uint8Array([3, 4, 5, 6])], 24000);
    const bytes = new DataView(await blob.arrayBuffer());
    expect(blob.size).toBe(44 + 6);
    expect(String.fromCharCode(...new Uint8Array(bytes.buffer, 0, 4))).toBe("RIFF");
    expect(bytes.getUint32(24, true)).toBe(24000);
    expect(bytes.getUint32(40, true)).toBe(6);
    expect(new Uint8Array(bytes.buffer, 44)).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6]));
  });

  it("reads the rate from a PCM media type, with a default", () => {
    expect(rateOf("audio/L16;rate=22050;channels=1")).toBe(22050);
    expect(rateOf(null)).toBe(24000);
  });
});
