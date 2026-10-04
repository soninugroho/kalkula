// Tiny WebAudio cues — no audio assets needed. Optional per child.
let ctx: AudioContext | null = null;

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.06) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, ctx.currentTime + start);
  g.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start);
  o.stop(ctx.currentTime + start + dur + 0.02);
}

export function playCue(kind: 'correct' | 'wrong' | 'combo' | 'finish') {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (kind === 'correct') {
      tone(660, 0, 0.12);
      tone(990, 0.06, 0.14);
    } else if (kind === 'wrong') {
      tone(220, 0, 0.18, 'triangle', 0.05);
    } else if (kind === 'combo') {
      tone(784, 0, 0.1);
      tone(1046, 0.07, 0.1);
      tone(1318, 0.14, 0.16);
    } else {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.09, 0.2));
    }
  } catch {
    // Audio unavailable — silently ignore.
  }
}
