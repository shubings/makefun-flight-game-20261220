// Sound, all synthesised with WebAudio: a puttering engine whose pitch
// follows the throttle, wind that rises with speed, a chime for rings and
// thuds for arrivals. Nothing is loaded; the context starts on first input.

export function createAudio() {
  let ctx = null, engine = null, engineGain = null, wind = null, windGain = null;
  let muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // Engine: two detuned saws through a lowpass, amplitude wobbled by an LFO
    // so it putters like a small piston engine rather than humming.
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 520;
    engine = [ctx.createOscillator(), ctx.createOscillator()];
    engine[0].type = 'sawtooth'; engine[1].type = 'square';
    const lfo = ctx.createOscillator(); lfo.frequency.value = 13;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.35;
    lfo.connect(lfoGain); lfoGain.connect(engineGain.gain);
    for (const osc of engine) { osc.connect(filter); osc.start(); }
    filter.connect(engineGain); engineGain.connect(ctx.destination);
    lfo.start();
    // Wind: filtered noise.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    wind = ctx.createBufferSource(); wind.buffer = buffer; wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 700;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    wind.connect(windFilter); windFilter.connect(windGain);
    windGain.connect(ctx.destination);
    wind.start();
  }

  function update(state, flying) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const rpm = flying ? 0.25 + state.throttle * 0.95 : 0;
    engine[0].frequency.setTargetAtTime(52 + rpm * 88, t, 0.08);
    engine[1].frequency.setTargetAtTime(26 + rpm * 44, t, 0.08);
    engineGain.gain.setTargetAtTime(flying ? 0.028 + state.throttle * 0.05 : 0, t, 0.1);
    windGain.gain.setTargetAtTime(
      flying ? Math.min(0.09, Math.max(0, (state.speed - 30)) * 0.0016) : 0, t, 0.15);
  }

  function tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    const t = ctx.currentTime;
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  function noiseBurst(dur, gain, freq) {
    if (!ctx || muted) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(filter); filter.connect(g); g.connect(ctx.destination);
    src.start();
  }

  function playEvent(name) {
    if (!ctx || muted) return;
    if (name === 'ring') { tone(880, 0.28); setTimeout(() => tone(1318, 0.34), 90); }
    else if (name === 'ring-centre') {
      tone(1046, 0.25); setTimeout(() => tone(1318, 0.25), 80);
      setTimeout(() => tone(1568, 0.4), 160);
    } else if (name === 'stall') { tone(620, 0.16, 'square', 0.05); }
    else if (name === 'touchdown') { noiseBurst(0.18, 0.16, 500); }
    else if (name === 'rough-landing' || name === 'gear-scrape') { noiseBurst(0.5, 0.22, 900); }
    else if (name === 'crashed') { noiseBurst(0.9, 0.34, 380); tone(90, 0.8, 'sine', 0.22, 40); }
    else if (name === 'landed') { tone(659, 0.3); setTimeout(() => tone(988, 0.5), 140); }
    else if (name === 'fuel-out') { tone(440, 0.5, 'triangle', 0.12, 220); }
    else if (name === 'takeoff') { tone(523, 0.22, 'triangle', 0.07); }
  }

  return {
    ensure, update, playEvent,
    toggleMute() {
      muted = !muted;
      if (ctx && muted) { engineGain.gain.value = 0; windGain.gain.value = 0; }
      return muted;
    },
    get muted() { return muted; },
  };
}
