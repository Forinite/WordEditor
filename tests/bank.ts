import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import index from '../src/engine/voice-index.json';
import { VoiceBank, type BankIndex, type SpeakerId } from '../src/engine/bank.ts';
import { prepare, render, type Rendered } from '../src/engine/render.ts';
import { resolveProject } from '../src/resolve.ts';
import type { Project } from '../src/model.ts';

export const bank = new VoiceBank(index as unknown as Record<SpeakerId, BankIndex>, async (p) => {
  const b = readFileSync(resolve(import.meta.dirname, '../public', p));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
});

export async function speak(p: Project): Promise<Rendered> {
  const spoken = resolveProject(p);
  await prepare(bank, p, spoken);
  return render(bank, new Map(), p, spoken)!;
}
