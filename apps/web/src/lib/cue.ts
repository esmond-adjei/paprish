const NOTES = { start: [660, 880], stop: [880, 660] } as const;
const LENGTH = 0.07;
const VOLUME = 0.08;

let context: AudioContext | null = null;

/** Two soft notes, rising when the microphone turns on and falling when it turns off. */
export function playCue(kind: keyof typeof NOTES) {
  if (typeof AudioContext === "undefined") return;
  context ??= new AudioContext();
  const at = context.currentTime;
  NOTES[kind].forEach((frequency, i) => {
    if (!context) return;
    const from = at + i * LENGTH;
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0, from);
    gain.gain.linearRampToValueAtTime(VOLUME, from + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, from + LENGTH);
    tone.connect(gain).connect(context.destination);
    tone.start(from);
    tone.stop(from + LENGTH);
  });
}
