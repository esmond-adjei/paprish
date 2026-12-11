"use client";

import { createContext, useContext } from "react";
import type { Tier } from "./tiers";

export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapApi {
  flyTo(id: string): void;
  fit(animate?: boolean): void;
  zoomBy(factor: number): void;
  /** Places the camera at once: centre in layout space (y down) and zoom. */
  setView(x: number, y: number, zoom: number): void;
  zoom(): number;
  tier(): Tier;
  /** Card rect in client (CSS pixel) coordinates. */
  project(id: string): ScreenRect | null;
  textCount(): number;
}

export const MapApiContext = createContext<{ current: MapApi | null }>({ current: null });
export const useMapApi = () => useContext(MapApiContext);
