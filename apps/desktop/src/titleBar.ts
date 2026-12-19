import type { BrowserWindowConstructorOptions } from "electron";

/** Height of the web app's top bar, which stands in for the OS title bar. */
export const BAR = 40;

export function frame(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === "darwin")
    return {
      titleBarStyle: "hiddenInset",
      titleBarOverlay: true,
      trafficLightPosition: { x: 14, y: 14 },
    };
  return {
    titleBarStyle: "hidden",
    titleBarOverlay: { height: BAR, color: "#f4f4f5", symbolColor: "#52525b" },
    autoHideMenuBar: true,
  };
}

const HEX = /^#[0-9a-f]{6}$/i;

/** The bar colours the page sent, if they are plain hex colours. */
export function barColors(given: unknown): { color: string; symbolColor: string } | undefined {
  if (typeof given !== "object" || given === null) return undefined;
  const { color, symbolColor } = given as Record<string, unknown>;
  return typeof color === "string" &&
    HEX.test(color) &&
    typeof symbolColor === "string" &&
    HEX.test(symbolColor)
    ? { color, symbolColor }
    : undefined;
}
