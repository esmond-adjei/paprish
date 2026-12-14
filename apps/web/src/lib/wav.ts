/** Joins 16-bit mono PCM chunks into one WAV file. */
export function wavOf(chunks: Uint8Array[], rate: number): Blob {
  const size = chunks.reduce((n, c) => n + c.byteLength, 0);
  const head = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) head.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  head.setUint32(4, 36 + size, true);
  text(8, "WAVE");
  text(12, "fmt ");
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  text(36, "data");
  head.setUint32(40, size, true);
  return new Blob([head.buffer, ...chunks.map((c) => c.slice().buffer)], { type: "audio/wav" });
}

/** The sample rate from a raw PCM media type such as "audio/L16;rate=24000;channels=1". */
export const rateOf = (type: string | null) => Number(/rate=(\d+)/.exec(type ?? "")?.[1]) || 24000;
