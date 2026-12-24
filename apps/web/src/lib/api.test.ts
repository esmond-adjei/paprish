import { afterEach, expect, it, vi } from "vitest";
import { ApiError, api, explain, explainRetrying } from "./api";

afterEach(() => vi.unstubAllGlobals());

it("a list asked for after a change does not join a request sent before it", async () => {
  const waiting: ((body: string) => void)[] = [];
  vi.stubGlobal("fetch", (_: string, init: RequestInit) =>
    init.method
      ? Promise.resolve(new Response(null, { status: 204 }))
      : new Promise((resolve) => {
          waiting.push((body) => resolve(new Response(body)));
        }),
  );
  const before = api.papers();
  expect(api.papers()).toBe(before);
  await api.remove("p1");
  const after = api.papers();
  waiting[1]?.("[]");
  expect(await after).toEqual([]);
  waiting[0]?.('[{"id":"p1"}]');
  await before;
  const again = api.papers();
  waiting[2]?.("[]");
  expect(await again).toBe(await after);
});

it("says it is trying again only where it is", () => {
  const away = new ApiError(0, "Can't reach Paprish on your computer.");
  expect(explain(away)).toBe("Can't reach Paprish on your computer.");
  expect(explainRetrying(away)).toBe("Can't reach Paprish on your computer. Trying again.");
  expect(explainRetrying(new ApiError(422, "No."))).toBe("No.");
});
