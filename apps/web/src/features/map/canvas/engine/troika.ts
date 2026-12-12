import type { Mesh } from "three";
import * as troika from "troika-three-text";

// troika ships types for Text only, and types it loosely; this is the surface we use.
export interface TroikaText extends Mesh {
  text: string;
  font: string;
  fontSize: number;
  maxWidth: number;
  lineHeight: number | string;
  letterSpacing: number;
  color: string | number;
  fillOpacity: number;
  anchorX: number | string;
  anchorY: number | string;
  textAlign: string;
  overflowWrap: string;
  whiteSpace: string;
  clipRect: [number, number, number, number] | null;
  sync(cb?: () => void): void;
  dispose(): void;
}

export interface TroikaBatch extends TroikaText {
  addText(t: TroikaText): void;
  removeText(t: TroikaText): void;
}

const lib = troika as unknown as {
  Text: new () => TroikaText;
  BatchedText: new () => TroikaBatch;
};

export const createText = () => new lib.Text();
export const createBatch = () => new lib.BatchedText();
