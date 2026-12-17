// Beat clock. The Web Audio clock is the single source of truth for rhythm; a short timer only
// schedules beats slightly ahead of time ("tale of two clocks"), so the beat never drifts.

export class BeatClock {
  /** onSchedule(index, audioTime, perfTime) is called ~120 ms before each beat sounds. */
  constructor(ctx, bpm, onSchedule) {
    this.ctx = ctx; this.bpm = bpm; this.onSchedule = onSchedule;
    this.index = 0; this.next = 0; this.timer = null;
  }
  get interval() { return 60 / this.bpm; }          // seconds per beat
  get intervalMs() { return 60000 / this.bpm; }
  /** Convert an audio-clock time to the performance.now() timeline, including speaker latency. */
  toPerf(audioTime) {
    const latency = (this.ctx.outputLatency || this.ctx.baseLatency || 0) * 1000;
    return performance.now() + (audioTime - this.ctx.currentTime) * 1000 + latency;
  }
  start() {
    this.stop();
    this.index = 0;
    this.next = this.ctx.currentTime + 0.25;
    const tick = () => {
      while (this.next < this.ctx.currentTime + 0.12) {
        this.onSchedule(this.index, this.next, this.toPerf(this.next));
        this.next += this.interval;
        this.index++;
      }
    };
    this.timer = setInterval(tick, 25);
    tick();
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
