import butterchurnModule from 'butterchurn';
import { milkdropPresets } from 'hivemind:milkdrop-presets';

const butterchurn = butterchurnModule.default ?? butterchurnModule;
const PRESET_INTERVAL = 22;
const PRESET_BLEND = 2.7;
const AUDIO_UNAVAILABLE = 'Audio capture unavailable in sandbox — using Groove Synth';
const TAU = 2 * Math.PI;

function createGroove(audioCtx, analyser) {
  const beat = 60 / 112;
  const sampleRate = 24000;
  const buffer = audioCtx.createBuffer(2, Math.round(16 * beat * sampleRate), sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const bassline = [49, 49, 58.27, 43.65, 49, 65.41, 58.27, 43.65];
  const chords = [[196, 233.08, 293.66], [196, 261.63, 311.13], [174.61, 233.08, 349.23], [174.61, 220, 293.66]];
  let previousNoise = 0;
  let smoothNoise = 0;
  for (let sample = 0; sample < left.length; sample++) {
    const time = sample / sampleRate;
    const beatNumber = Math.floor(time / beat);
    const beatTime = time % beat;
    const stepTime = time % (beat / 2);
    const kick = 0.66 * Math.sin(TAU * (44 * beatTime + 1.8 * (1 - Math.exp(-beatTime * 36)))) * Math.exp(-beatTime * 17);
    const bassHz = bassline[Math.floor(time * 2 / beat) % bassline.length];
    const bassPhase = TAU * bassHz * stepTime;
    const bass = (Math.sin(bassPhase) + 0.27 * Math.sin(2 * bassPhase)) * 0.29
      * Math.min(1, stepTime * 120) * Math.exp(-stepTime * 13);

    const noise = Math.random() * 2 - 1;
    smoothNoise += (noise - smoothNoise) * 0.32;
    const hat = (noise - previousNoise) * 0.13 * Math.exp(-stepTime * (beatTime < beat / 2 ? 85 : 48));
    previousNoise = noise;
    const snare = beatNumber % 2 ? (smoothNoise * 0.46 + 0.15 * Math.sin(TAU * 185 * beatTime)) * Math.exp(-beatTime * 24) : 0;

    const chordTime = time % (4 * beat);
    const [root, third, fifth] = chords[Math.floor(time / (4 * beat))];
    const chordGain = Math.min(1, chordTime * 7, (4 * beat - chordTime) * 7);
    const sweep = 0.9 * Math.sin(TAU * 0.39 * time);
    const pad = (Math.sin(TAU * root * time) + 0.72 * Math.sin(TAU * third * time + sweep)
      + 0.45 * Math.sin(TAU * fifth * time - sweep)) * chordGain * (0.046 + 0.025 * Math.sin(TAU * 0.68 * time));
    const lead = Math.sin(TAU * fifth * 4 * stepTime + 1.4 * Math.sin(TAU * fifth * stepTime)) * 0.13
      * Math.min(1, stepTime * 170) * Math.exp(-stepTime * 16);
    const center = kick + bass + snare + pad;
    left[sample] = Math.tanh(center + 0.8 * lead + hat);
    right[sample] = Math.tanh(center + lead + 0.7 * hat);
  }

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const brightness = audioCtx.createBiquadFilter();
  brightness.type = 'highshelf';
  brightness.frequency.value = 850;
  const stereo = audioCtx.createStereoPanner();
  const gain = audioCtx.createGain();
  source.connect(brightness).connect(stereo).connect(gain).connect(analyser);
  source.start();

  return {
    point({ x, y, influence }) {
      const now = audioCtx.currentTime;
      stereo.pan.setTargetAtTime((x - 0.5) * influence, now, 0.09);
      brightness.gain.setTargetAtTime((y - 0.5) * 18 * influence, now, 0.09);
    },
    stop() {
      source.stop();
      source.disconnect();
      brightness.disconnect();
      stereo.disconnect();
      gain.disconnect();
    },
    gain: gain.gain,
  };
}

export function createScrimMilkdrop(canvas, { width, height, pixelRatio }, onStateChange) {
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false,
  });
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!gl) return null;
  const releaseGL = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (!AudioContext) { releaseGL(); return null; }
  let audioCtx;
  let visualizer;
  let analyser;
  let groove;
  let presetIndex = 0;
  let remaining = PRESET_INTERVAL;
  let auto = true;
  let liveSource;
  let liveStream;
  let pending = false;
  let closed = false;
  let status = '';
  let size = { width, height, pixelRatio };

  function sizeCanvas(w, h, ratio) {
    canvas.width = Math.max(1, Math.floor(w * ratio));
    canvas.height = Math.max(1, Math.floor(h * ratio));
  }

  function loadPreset(index, blend) {
    const { preset } = milkdropPresets[index];
    // Butterchurn normalizes per-shape and per-wave values in place.
    visualizer.loadPreset({
      ...preset,
      shapes: preset.shapes.map((shape) => ({ ...shape })),
      waves: preset.waves.map((wave) => ({ ...wave })),
    }, blend);
    presetIndex = index;
    remaining = PRESET_INTERVAL;
  }

  function stopLiveAudio() {
    liveSource?.disconnect();
    liveSource = undefined;
    liveStream?.getTracks().forEach((track) => track.stop());
    liveStream = undefined;
    if (groove) groove.gain.value = 1;
  }

  function destroy() {
    if (closed) return;
    closed = true;
    stopLiveAudio();
    groove?.stop();
    analyser?.disconnect();
    if (audioCtx && audioCtx.state !== 'closed') void audioCtx.close().catch(() => {});
    releaseGL();
  }

  function resume() {
    if (audioCtx.state !== 'closed') void audioCtx.resume().catch(() => {});
  }

  try {
    audioCtx = new AudioContext();
    // Initialization runs in the mode button's user gesture to unlock WebAudio.
    resume();
    sizeCanvas(width, height, pixelRatio);
    visualizer = butterchurn.createVisualizer(audioCtx, canvas, { width, height, pixelRatio, meshWidth: 48, meshHeight: 36 });
    analyser = audioCtx.createAnalyser();
    visualizer.connectAudio(analyser);
    groove = createGroove(audioCtx, analyser);
    loadPreset(0, 0);
  } catch {
    destroy();
    return null;
  }

  function stepPreset(direction) {
    loadPreset((presetIndex + direction + milkdropPresets.length) % milkdropPresets.length, PRESET_BLEND);
    onStateChange();
  }

  async function toggleAudio() {
    if (closed || pending) return;
    resume();
    status = '';
    if (liveStream) {
      stopLiveAudio();
      onStateChange();
      return;
    }

    pending = true;
    onStateChange();
    let stream;
    try {
      const policy = document.permissionsPolicy ?? document.featurePolicy;
      if (policy?.allowsFeature('microphone') === false) {
        status = AUDIO_UNAVAILABLE;
        return;
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (closed) return;
      liveSource = audioCtx.createMediaStreamSource(stream);
      liveSource.connect(analyser);
      liveStream = stream;
      groove.gain.value = 0;
      for (const track of stream.getAudioTracks()) {
        track.addEventListener('ended', () => {
          if (closed || liveStream !== stream) return;
          stopLiveAudio();
          status = 'Audio capture ended — using Groove Synth';
          onStateChange();
        }, { once: true });
      }
    } catch {
      status = AUDIO_UNAVAILABLE;
    } finally {
      if (stream && stream !== liveStream) stream.getTracks().forEach((track) => track.stop());
      pending = false;
      if (!closed) onStateChange();
    }
  }

  return {
    draw(w, h, ratio, elapsed, pointer) {
      if (w !== size.width || h !== size.height || ratio !== size.pixelRatio) {
        sizeCanvas(w, h, ratio);
        visualizer.setRendererSize(w, h, { pixelRatio: ratio });
        size = { width: w, height: h, pixelRatio: ratio };
      }
      if (auto && (remaining -= elapsed) <= 0) stepPreset(1);
      if (!liveStream && audioCtx.state === 'running') groove.point(pointer);
      visualizer.render({ elapsedTime: Math.min(0.1, elapsed) });
    },
    stepPreset,
    toggleAudio,
    toggleAuto() {
      auto = !auto;
      remaining = PRESET_INTERVAL;
      onStateChange();
    },
    state: () => ({
      name: milkdropPresets[presetIndex].name,
      index: presetIndex,
      count: milkdropPresets.length,
      auto,
      live: Boolean(liveStream),
      pending,
      status,
      audioState: audioCtx.state,
    }),
    pause() {
      if (audioCtx.state === 'running') void audioCtx.suspend().catch(() => {});
    },
    resume,
    destroy,
  };
}
