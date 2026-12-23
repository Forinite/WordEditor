# How it works

```
text ── phon/names ──▶ Project (model.ts) ── resolve.ts ──▶ Spoken[] ── engine/render ──▶ audio + layout ──▶ UI
                          ▲                 sandhi, accent               recordings, PSOLA
                          └──────────── edits from the UI ◀───────────────────────────────────────────────┘
```

A `Project` stores only what the person chose. `null` means "automatic", so changing a tone or accent still updates everything nobody touched by hand. `resolveProject` turns it into what will be spoken, and `render` turns that into sound. Rendering a name takes a few milliseconds, so it runs again on every edit.

## Folders

| Path | Holds |
| --- | --- |
| `src/phon` | Syllable table, name reading, tones, accents, IPA, zhuyin, Wade–Giles |
| `src/engine` | Pitch tracking, synthesis, voice bank, recording alignment. No browser code, so tests run it in Node |
| `src/state` | Store with undo, playback, recording, saving, sharing, export |
| `src/ui` | React components. `Stage.tsx` is the editing sheet |
| `public/voices` | The packed recordings, one file per consonant, loaded when needed |
| `desktop` | Electron shell |
| `tools` | Voice bank builder |

## The audio engine

1. **Analysis** (`analyze.ts`). A normalized cross-correlation tracker with Viterbi smoothing finds pitch every 5 ms. A mark is placed on each glottal pulse. The consonant ends where voicing starts, or where energy above 700 Hz jumps for m, n, l and r.
2. **Voice bank** (`bank.ts`). Each syllable is trimmed, levelled, and stored as 4-bit ADPCM at 24 kHz with its marks. ADPCM is used because it is sample-accurate; MP3 decoders add delays that would misplace the marks.
3. **Choosing a recording** (`render.ts`). For each syllable the engine picks the take whose melody needs the least bending and avoids creaky ones, which are common in third tones.
4. **Synthesis** (`synth.ts`). Pitch-synchronous overlap-add (PSOLA): each glottal cycle is lifted out and laid down at new spacing. Pitch, length and voice size change independently.
5. **Joining**. A consonant from one recording can lead into the vowel of another, which allows any combination. Each tone starts from where the previous one ended and settles within about 100 ms.
6. **Breath** (`breath.ts`). Linear prediction measures the vocal tract, and noise replaces the voice source.
7. **Recordings** (`align.ts`, `compare.ts`). Dynamic time warping lines up a recording with the rendered name, which gives syllable boundaries. Pitch is then compared after fitting the speaker's range to the target's.

## Adding a speaker

Add the recordings to `tools/build-voicebank.ts` as `[syllable + tone, file]` pairs, add the speaker to `SpeakerId` in `bank.ts` and `SPEAKERS` in `render.ts`, then run `npm run voicebank`. Gaps are fine: missing syllables are joined from the speaker's others.
