import { resample } from '../engine/wav.ts';
import { SR } from '../engine/analyze.ts';
import { player } from './player.ts';

export class RecordError extends Error {}

/** Decode any audio file the browser understands to mono at the engine's rate. */
export async function decodeAudio(data: ArrayBuffer): Promise<Float32Array> {
  let buf: AudioBuffer;
  try {
    buf = await player.context().decodeAudioData(data);
  } catch {
    throw new RecordError('This file could not be read as audio. Try a WAV, MP3 or M4A file.');
  }
  const mono = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels;
  }
  const max = Math.min(mono.length, buf.sampleRate * 12);
  return normalize(resample(mono.subarray(0, max), buf.sampleRate, SR));
}

function normalize(x: Float32Array): Float32Array {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < 0.004) throw new RecordError('The recording is silent. Check that the right microphone is selected.');
  for (let i = 0; i < x.length; i++) x[i] *= 0.7 / peak;
  return x;
}

export interface Recording {
  stop: () => Promise<Float32Array>;
  cancel: () => void;
  /** Current input level, 0–1. */
  level: () => number;
}

export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new RecordError('This browser cannot record here. Open the app over https, or import an audio file instead.');
  }
  let stream: MediaStream;
  try {
    // Browser voice processing bends pitch and gates quiet consonants, so turn it off.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    const name = (e as DOMException).name;
    throw new RecordError(
      name === 'NotFoundError'
        ? 'No microphone was found. Connect one, or import an audio file instead.'
        : 'Microphone access is blocked. Allow it in your browser’s site settings, or import an audio file instead.',
    );
  }
  const ctx = player.context();
  if (ctx.state !== 'running') await ctx.resume();
  const node = ctx.createMediaStreamSource(stream);
  const meter = ctx.createAnalyser();
  meter.fftSize = 1024;
  node.connect(meter);
  const buf = new Float32Array(meter.fftSize);
  const rec = new MediaRecorder(stream);
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.start();
  const close = () => {
    node.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  };
  return {
    stop: () =>
      new Promise((ok, fail) => {
        rec.onstop = () => {
          close();
          new Blob(parts, { type: rec.mimeType }).arrayBuffer().then(decodeAudio).then(ok, fail);
        };
        rec.stop();
      }),
    cancel: () => {
      rec.onstop = null;
      if (rec.state !== 'inactive') rec.stop();
      close();
    },
    level: () => {
      meter.getFloatTimeDomainData(buf);
      let e = 0;
      for (const v of buf) e += v * v;
      return Math.min(1, Math.sqrt(e / buf.length) * 6);
    },
  };
}
