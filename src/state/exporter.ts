import { encodeWav, resample } from '../engine/wav.ts';
import type { Rendered } from '../engine/render.ts';
import { escapeHtml, formsOf } from '../forms.ts';
import type { Project } from '../model.ts';
import type { Spoken } from '../resolve.ts';
import { curveAt } from '../phon/tones.ts';

export type AudioFormat = 'mp3' | 'wav';

export async function encodeAudio(r: Rendered, format: AudioFormat, rate: number): Promise<Blob> {
  // Players often clip the first and last few milliseconds, so leave a little air.
  const pad = Math.round(r.sampleRate * 0.12);
  const padded = new Float32Array(r.audio.length + pad * 2);
  padded.set(r.audio, pad);
  const x = resample(padded, r.sampleRate, rate);
  if (format === 'wav') return new Blob([encodeWav(x, rate) as BlobPart], { type: 'audio/wav' });
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const enc = new Mp3Encoder(1, rate, rate > 32000 ? 160 : 96);
  const pcm = Int16Array.from(x, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
  const parts: BlobPart[] = [];
  for (let i = 0; i < pcm.length; i += 1152) {
    const b = enc.encodeBuffer(pcm.subarray(i, i + 1152));
    if (b.length) parts.push(new Uint8Array(b));
  }
  const tail = enc.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  return new Blob(parts, { type: 'audio/mpeg' });
}

/** Letters, digits, spaces and dashes only, so the name is safe on every system. */
export function fileStem(p: Project, spoken: Spoken[]): string {
  const f = formsOf(p, spoken);
  return f.plain.replace(/ü/g, 'v').replace(/[^\w -]/g, '') || 'name';
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}

const INK = '#1d2c55';
const RULE = '#8cc7a4';
const PAPER = '#fbfefc';

/** A picture card: characters, pinyin, pitch curve and a plain spelling. */
export async function cardPng(p: Project, spoken: Spoken[], r: Rendered): Promise<Blob> {
  const W = 1200;
  const H = 675;
  const f = formsOf(p, spoken);
  await Promise.all([
    document.fonts.load('120px "LXGW WenKai"', f.hanzi || 'a'),
    document.fonts.load('600 40px "Fira Sans"', f.pinyin),
    document.fonts.load('400 30px "Fira Sans"', f.respelling),
  ]).catch(() => undefined);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = RULE;
  g.lineWidth = 4;
  g.strokeRect(24, 24, W - 48, H - 48);
  g.lineWidth = 1.5;
  g.strokeRect(33, 33, W - 66, H - 66);
  const n = p.syllables.length;
  const box = Math.min(150, (W - 160) / n);
  const x0 = 80;
  const y0 = 76;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  p.syllables.forEach((s, i) => {
    const x = x0 + i * box;
    if (!s.hanzi) return;
    g.strokeStyle = RULE;
    g.setLineDash([]);
    g.strokeRect(x, y0, box, box);
    g.setLineDash([6, 6]);
    g.beginPath();
    g.moveTo(x + box / 2, y0);
    g.lineTo(x + box / 2, y0 + box);
    g.moveTo(x, y0 + box / 2);
    g.lineTo(x + box, y0 + box / 2);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = INK;
    g.font = `${box * 0.8}px "LXGW WenKai", "Kaiti SC", KaiTi, serif`;
    g.fillText(s.hanzi, x + box / 2, y0 + box / 2 + box * 0.02);
  });
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  const textY = f.hanzi ? y0 + box + 74 : y0 + 80;
  g.fillStyle = INK;
  g.font = '600 60px "Fira Sans", sans-serif';
  g.fillText(f.pinyin, x0, textY, W - 160);
  g.font = '400 30px "Fira Sans", sans-serif';
  g.fillStyle = '#4b5a80';
  g.fillText(`Say it like “${f.respelling}”`, x0, textY + 50, W - 160);
  const top = textY + 92;
  const bottom = H - 70;
  const X = (sec: number) => x0 + (sec / r.duration) * (W - 160);
  const Y = (v: number) => top + ((5.2 - v) / 4.4) * (bottom - top);
  g.strokeStyle = RULE;
  g.lineWidth = 1.5;
  for (let v = 1; v <= 5; v++) {
    g.beginPath();
    g.moveTo(x0, Y(v));
    g.lineTo(W - 80, Y(v));
    g.stroke();
  }
  g.strokeStyle = INK;
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const l of r.layout) {
    g.beginPath();
    for (let k = 0; k <= 30; k++) {
      const x = X(l.onsetEnd + (k / 30) * (l.end - l.onsetEnd));
      const y = Y(Math.min(5.2, Math.max(0.8, curveAt(l.heard, k / 30))));
      if (k) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  }
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('no image'))), 'image/png'));
}

/** A self-contained page with the audio inside it, to host anywhere or attach to an email. */
export async function webPage(p: Project, spoken: Spoken[], r: Rendered): Promise<Blob> {
  const f = formsOf(p, spoken);
  const mp3 = new Uint8Array(await (await encodeAudio(r, 'mp3', 24000)).arrayBuffer());
  let bin = '';
  for (let i = 0; i < mp3.length; i += 8192) bin += String.fromCharCode(...mp3.subarray(i, i + 8192));
  const X = (sec: number) => 10 + (sec / r.duration) * 580;
  const Y = (v: number) => 12 + ((5.2 - Math.min(5.2, Math.max(0.8, v))) / 4.4) * 116;
  const lines = [1, 2, 3, 4, 5].map((v) => `<path d="M10 ${Y(v).toFixed(1)}H590" stroke="${RULE}"/>`).join('');
  const curves = r.layout
    .map((l) => {
      let d = '';
      for (let k = 0; k <= 30; k++) d += `${k ? 'L' : 'M'}${X(l.onsetEnd + (k / 30) * (l.end - l.onsetEnd)).toFixed(1)} ${Y(curveAt(l.heard, k / 30)).toFixed(1)}`;
      return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join('');
  const title = escapeHtml([f.hanzi, f.pinyin].filter(Boolean).join(' '));
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>How to say ${title}</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#e4efe8;color:${INK};font:18px/1.5 system-ui,sans-serif}
main{box-sizing:border-box;width:min(640px,100% - 32px);padding:32px;background:${PAPER};border:3px double ${RULE}}
h1{margin:0;font:400 72px/1.1 "Kaiti SC",KaiTi,STKaiti,serif}
p{margin:.4em 0}.p{font-size:32px;font-weight:600}
svg{width:100%;height:auto;margin:12px 0}
button{font:600 18px system-ui,sans-serif;padding:12px 24px;border:0;border-radius:6px;background:#1c6b48;color:#fff;cursor:pointer}
button:focus-visible{outline:3px solid ${INK};outline-offset:2px}
</style>
</head>
<body>
<main>
${f.hanzi ? `<h1 lang="zh">${escapeHtml(f.hanzi)}</h1>\n` : ''}<p class="p">${escapeHtml(f.pinyin)}</p>
<p>Say it like “${escapeHtml(f.respelling)}”</p>
<svg viewBox="0 0 600 140" role="img" aria-label="Pitch curve">${lines}${curves}</svg>
<button onclick="a.currentTime=0;a.play()">Hear it</button>
<audio id="a" src="data:audio/mpeg;base64,${btoa(bin)}"></audio>
<p style="font-size:13px;opacity:.75">Voice: Audio-CMN (CC BY-SA 4.0, 2015), Chen Wang, Yue Tan, Nicolas Vion, Hugo Pierre Lopez, modified. Made with Mingyin.</p>
</main>
</body>
</html>
`;
  return new Blob([html], { type: 'text/html' });
}
