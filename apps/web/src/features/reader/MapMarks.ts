import { createLucideIcon } from "lucide-react";

const BAND = { width: "9", height: "5", rx: "1.5", fill: "currentColor", fillOpacity: ".3" };

/** A map's topic reaching the passages it highlights. */
export const MapMarks = createLucideIcon("map-marks", [
  ["circle", { cx: "5", cy: "12", r: "2.5", key: "topic" }],
  ["path", { d: "M7.5 12c3 0 1.5-5.5 5-5.5", key: "up" }],
  ["path", { d: "M7.5 12c3 0 1.5 5.5 5 5.5", key: "down" }],
  ["rect", { x: "12.5", y: "4", ...BAND, key: "first" }],
  ["rect", { x: "12.5", y: "15", ...BAND, key: "second" }],
]);
