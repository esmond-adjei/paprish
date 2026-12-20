import { beforeEach, describe, expect, it, vi } from "vitest";

const said: string[] = [];
vi.mock("whisper-live-client", async (actual) => ({
  ...(await actual<typeof import("whisper-live-client")>()),
  Speech: class {
    options = {};
    subscribe() {}
    getState() {
      return { status: "idle", piece: -1 };
    }
    stop() {}
    begin() {}
    close() {}
    add(pieces: string[]) {
      said.push(...pieces);
    }
  },
}));

const { useVoice } = await import("@/stores/voice");

describe("reading a streamed answer", () => {
  beforeEach(() => {
    said.length = 0;
  });

  it("says a line in place of a code block or table split across chunks", () => {
    const answer =
      "The fix is short.\n```python\nx = 1. y = 2.\n```\nThen compare.\n| Model | Score |\n| --- | --- |\n| A. | 1. |\nThat is all.";
    const v = useVoice.getState();
    v.begin("a1");
    for (let i = 0; i < answer.length; i += 3) v.write(answer.slice(i, i + 3));
    v.close();
    expect(said.join(" ")).toBe(
      "The fix is short. See the Python code. Then compare. See the table of Model and Score. That is all.",
    );
  });
});
