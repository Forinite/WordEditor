/** One shared audio output. Knows where the playhead is, and can loop while the sound keeps changing. */
export interface Sound {
  audio: Float32Array;
  sampleRate: number;
}
type Listener = () => void;

class Player {
  private ctx: AudioContext | null = null;
  private node: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private offset = 0;
  private length = 0;
  private listeners = new Set<Listener>();
  /** What is playing now: "name", "syllable", "dictionary", "attempt"… */
  source: string | null = null;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSource = (): string | null => this.source;
  private emit() {
    this.listeners.forEach((l) => l());
  }

  context(): AudioContext {
    this.ctx ??= new AudioContext({ latencyHint: 'interactive' });
    return this.ctx;
  }

  /** Play from `from` to `to` seconds. `next` is asked for fresh audio at the end of each loop. */
  async play(source: string, sound: Sound, opts: { from?: number; to?: number; next?: () => { sound: Sound; from?: number; to?: number } | null } = {}): Promise<void> {
    const ctx = this.context();
    this.halt();
    this.source = source;
    this.emit();
    if (ctx.state !== 'running') await ctx.resume();
    if (this.source !== source) return;
    const total = sound.audio.length / sound.sampleRate;
    const from = Math.max(0, opts.from ?? 0);
    const to = Math.min(total, opts.to ?? total);
    const buf = ctx.createBuffer(1, Math.max(1, sound.audio.length), sound.sampleRate);
    buf.copyToChannel(sound.audio as Float32Array<ArrayBuffer>, 0);
    const node = ctx.createBufferSource();
    node.buffer = buf;
    const gain = ctx.createGain();
    node.connect(gain).connect(ctx.destination);
    // Short ramps stop clicks when only part of the name is played.
    const t = ctx.currentTime + 0.02;
    const len = Math.max(0.02, to - from);
    gain.gain.setValueAtTime(from > 0 ? 0 : 1, t);
    if (from > 0) gain.gain.linearRampToValueAtTime(1, t + 0.006);
    if (to < total) {
      gain.gain.setValueAtTime(1, t + len - 0.012);
      gain.gain.linearRampToValueAtTime(0, t + len);
    }
    node.start(t, from, len);
    this.node = node;
    this.startedAt = t;
    this.offset = from;
    this.length = len;
    node.onended = () => {
      if (this.node !== node) return;
      const again = opts.next?.();
      if (again) {
        setTimeout(() => {
          if (this.node === node) void this.play(source, again.sound, { from: again.from, to: again.to, next: opts.next });
        }, 320);
      } else this.stop();
    };
  }

  private halt() {
    if (this.node) {
      const n = this.node;
      this.node = null;
      n.onended = null;
      try {
        n.stop();
      } catch {
        /* already ended */
      }
    }
  }
  stop(): void {
    this.halt();
    this.source = null;
    this.emit();
  }
  /** Seconds into the sound, or null when nothing is audible. */
  position(): number | null {
    if (!this.node || !this.ctx) return null;
    const t = this.ctx.currentTime - (this.ctx.outputLatency || 0) - this.startedAt;
    if (t < 0) return this.offset;
    return t > this.length ? null : this.offset + t;
  }
}
export const player = new Player();
