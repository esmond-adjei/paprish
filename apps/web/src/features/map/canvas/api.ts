"use client";

import { createContext, useContext } from "react";
import type { Orbit } from "./orbit";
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
  /** Frames these nodes in the visible area, zooming in no further than 1:1. */
  fitIds(ids: string[], animate?: boolean): void;
  zoomBy(factor: number): void;
  /** Places the camera at once: centre in layout space (y down) and zoom. */
  setView(x: number, y: number, zoom: number): void;
  zoom(): number;
  tier(): Tier;
  /** Card rect in client (CSS pixel) coordinates. */
  project(id: string): ScreenRect | null;
  /** Centre of a node's expand or collapse badge in client coordinates, if it has one. */
  projectBadge(id: string): { x: number; y: number } | null;
  textCount(): number;
  /** The 3D camera while the map is in 3D, with how far it has risen (0 flat to 1). */
  orbit(): (Orbit & { k: number }) | null;
  /** Moves the 3D camera at once; ignored in 2D. */
  setOrbit(o: Partial<Orbit>): void;
}

export interface MapHandle {
  current: MapApi | null;
  /** Called each time the canvas draws, so what sits over the map can follow it. */
  readonly drawn: Set<() => void>;
}

export const newMapHandle = (): MapHandle => ({ current: null, drawn: new Set() });

export const MapApiContext = createContext<MapHandle>(newMapHandle());
export const useMapApi = () => useContext(MapApiContext);
