/**
 * Plays decoded audio chunks on the Web Audio clock and tells the engine where that clock is,
 * so video frames are timed against what the listener actually hears.
 */
export class AudioPlayer {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private readonly nodes = new Set<AudioBufferSourceNode>();
  private ctxStart = 0;
  private fromSec = 0;
  private playId = -1;

  private ensure(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private latencyMs(): number {
    const c = this.ctx!;
    return ((c.outputLatency || 0) + (c.baseLatency || 0)) * 1000;
  }

  /**
   * Gets the sound output going ahead of time. A sound device can take a few hundred milliseconds
   * to start; doing that on the user's first click means the first Play is as prompt as the rest.
   * Must be called from a user action (browsers do not let pages start sound on their own).
   */
  async warm(): Promise<void> {
    const ctx = this.ensure();
    if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
    await this.running(ctx);
  }

  /** Resolves once the output clock is really advancing (or after a second, whichever is first). */
  private async running(ctx: AudioContext): Promise<void> {
    const t0 = ctx.currentTime;
    const until = performance.now() + 1000;
    while (ctx.currentTime === t0 && performance.now() < until) await new Promise((r) => setTimeout(r, 10));
  }

  /** Starts the clock. Returns the wall-clock epoch (ms) at which media time `fromSec` is heard. */
  async start(playId: number, fromSec: number): Promise<number> {
    const ctx = this.ensure();
    if (ctx.state !== 'running') await ctx.resume();
    // Anchor playback only once the device is running, or the picture would wait for it mid-play.
    await this.running(ctx);
    this.stop();
    const lead = 0.12;
    this.playId = playId;
    this.fromSec = fromSec;
    this.ctxStart = ctx.currentTime + lead;
    return performance.timeOrigin + performance.now() + lead * 1000 + this.latencyMs();
  }

  /** Recomputes the anchor from the audio clock to cancel drift against the wall clock. */
  anchor(): number {
    const ctx = this.ctx!;
    return performance.timeOrigin + performance.now() - (ctx.currentTime - this.ctxStart) * 1000 + this.latencyMs();
  }

  push(playId: number, timestamp: number, sampleRate: number, channels: Float32Array[]): void {
    const ctx = this.ctx;
    const first = channels[0];
    if (!ctx || !this.gain || playId !== this.playId || !first || first.length === 0) return;
    const buffer = ctx.createBuffer(channels.length, first.length, sampleRate);
    channels.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.gain);
    const when = this.ctxStart + (timestamp - this.fromSec);
    const now = ctx.currentTime;
    if (when >= now) node.start(when);
    else if (now - when < buffer.duration) node.start(now, now - when);
    else return;
    this.nodes.add(node);
    node.onended = () => this.nodes.delete(node);
  }

  stop(): void {
    this.playId = -1;
    for (const n of this.nodes) {
      n.onended = null;
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
      n.disconnect();
    }
    this.nodes.clear();
  }

  dispose(): void {
    this.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
