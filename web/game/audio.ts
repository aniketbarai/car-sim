// All sound is synthesised with Web Audio, so there are no audio files.
export interface SoundFrame {
  rpm: number;
  throttle: number;
  speed: number; // m/s
  slide: number; // 0..1, how hard the tyres are sliding
  rough: number; // 0..1, how rough the surface is
  traffic: number; // 0..1, closeness of other cars
  coast: number; // 0..1, closeness of the sea
  volume: number; // 0..1 master level
  muted: boolean;
}

export function createSound() {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();

  const master = ctx.createGain();
  master.gain.value = 0;
  const limiter = ctx.createDynamicsCompressor();
  master.connect(limiter).connect(ctx.destination);

  const gain = (value: number, to: AudioNode = master) => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const filter = (type: BiquadFilterType, frequency: number, q: number, to: AudioNode) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    f.connect(to);
    return f;
  };

  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noiseSource = () => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    src.start();
    return src;
  };

  // Engine: a harmonic-rich tone at the crank's half speed (which gives a V8 its burble),
  // lightly distorted, with a low-pass that opens up under throttle.
  const engineGain = gain(0);
  const engineTone = filter("lowpass", 600, 0.8, engineGain);
  const shaper = ctx.createWaveShaper();
  shaper.curve = Float32Array.from({ length: 256 }, (_, i) => Math.tanh(2.2 * (i / 127.5 - 1)));
  shaper.connect(engineTone);
  const partials = [0, 0.25, 0.35, 0.3, 0.6, 0.2, 0.3, 0.15, 1, 0.1, 0.2, 0.08, 0.35, 0.05, 0.1, 0.04, 0.3];
  const wave = ctx.createPeriodicWave(new Float32Array(partials.length), Float32Array.from(partials));
  const voices = [1, 1.006].map((detune) => {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.connect(gain(0.5, shaper));
    osc.start();
    return { osc, detune };
  });
  const intake = gain(0, engineGain);
  const intakeBand = filter("bandpass", 500, 1.2, intake);
  noiseSource().connect(intakeBand);

  const layer = (type: BiquadFilterType, frequency: number, q: number) => {
    const level = gain(0);
    const band = filter(type, frequency, q, level);
    noiseSource().connect(band);
    return { level, band };
  };
  const squeal = layer("bandpass", 950, 9);
  const wind = layer("bandpass", 600, 0.5);
  const road = layer("lowpass", 220, 0.7);
  const city = layer("lowpass", 400, 0.5);
  const waves = layer("lowpass", 520, 0.7);
  const gravel = layer("bandpass", 1600, 0.9);

  const set = (p: AudioParam, v: number, time = 0.05) => p.setTargetAtTime(v, ctx.currentTime, time);

  const burst = (frequency: number, level: number, seconds: number) => {
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    g.connect(master);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.connect(filter("lowpass", frequency, 0.7, g));
    src.start(now);
    src.stop(now + seconds);
  };

  let horn: { stop: () => void } | null = null;
  let lastCrash = -1;

  // Indicator blip runs on one persistent oscillator: no per-tick allocation.
  const tickGain = gain(0);
  const tickOsc = ctx.createOscillator();
  tickOsc.type = "square";
  tickOsc.frequency.value = 1320;
  tickOsc.connect(tickGain);
  tickOsc.start();

  return {
    resume() {
      if (ctx.state === "suspended") void ctx.resume();
    },
    update(f: SoundFrame) {
      set(master.gain, f.muted ? 0 : 0.85 * f.volume, 0.05);
      const rev = Math.min(1, f.rpm / 7200);
      for (const v of voices) set(v.osc.frequency, (f.rpm / 120) * v.detune, 0.025);
      set(engineTone.frequency, 280 + 1500 * rev + 1600 * f.throttle);
      set(engineGain.gain, 0.09 + 0.13 * f.throttle + 0.05 * rev);
      set(intakeBand.frequency, 250 + 1800 * rev);
      set(intake.gain, 0.35 * f.throttle * rev);
      set(squeal.level.gain, f.speed > 3 ? 0.35 * f.slide : 0);
      set(squeal.band.frequency, 800 + 250 * f.slide + Math.random() * 60);
      set(wind.level.gain, Math.min(0.3, (f.speed / 55) ** 2 * 0.4), 0.15);
      set(wind.band.frequency, 350 + f.speed * 14);
      set(road.level.gain, Math.min(1, f.speed / 30) * (0.25 + 0.6 * f.rough), 0.1);
      set(road.band.frequency, 180 + 500 * f.rough);
      set(city.level.gain, 0.05 + 0.25 * f.traffic, 0.3);
      // Surf, louder near the shore.
      set(waves.level.gain, 0.16 * f.coast, 1.2);
      set(waves.band.frequency, 460 + 140 * Math.sin(Date.now() * 0.0004));
      // Loose surfaces under the tyres.
      const loose = Math.max(0, f.rough - 0.55);
      set(gravel.level.gain, loose * Math.min(1, f.speed / 14) * 0.5, 0.12);
      set(gravel.band.frequency, 1300 + 700 * loose);
    },
    crash(impact: number) {
      // Scraping a wall fires every frame; keep it to a handful per second.
      const now = ctx.currentTime;
      if (now - lastCrash < 0.14) return;
      lastCrash = now;
      const level = Math.min(0.9, impact * 0.07);
      burst(1800, level, 0.18);
      burst(160, level, 0.45);
    },
    shift() {
      burst(900, 0.12, 0.09);
    },
    horn(on: boolean) {
      if (!on) {
        horn?.stop();
        horn = null;
        return;
      }
      if (horn) return;
      const g = gain(0.12);
      const oscillators = [415, 523].map((hz) => {
        const osc = ctx.createOscillator();
        osc.type = "square";
        osc.frequency.value = hz;
        osc.connect(filter("lowpass", 1800, 0.7, g));
        osc.start();
        return osc;
      });
      horn = { stop: () => oscillators.forEach((o) => o.stop()) };
    },
    // UI blip for indicators and menus.
    tick(high = false) {
      const now = ctx.currentTime;
      tickOsc.frequency.setValueAtTime(high ? 1760 : 1320, now);
      tickGain.gain.cancelScheduledValues(now);
      tickGain.gain.setValueAtTime(0.05, now);
      tickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    },
    // Fades out, for pause.
    silence() {
      set(master.gain, 0, 0.03);
    },
    close() {
      void ctx.close();
    },
  };
}

export type Sound = NonNullable<ReturnType<typeof createSound>>;
