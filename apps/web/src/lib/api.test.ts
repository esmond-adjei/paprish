import { expect, it } from "vitest";
import { ApiError, explain, explainRetrying } from "./api";

it("says it is trying again only where it is", () => {
  const away = new ApiError(0, "Can't reach Paprish on your computer.");
  expect(explain(away)).toBe("Can't reach Paprish on your computer.");
  expect(explainRetrying(away)).toBe("Can't reach Paprish on your computer. Trying again.");
  expect(explainRetrying(new ApiError(422, "No."))).toBe("No.");
});
