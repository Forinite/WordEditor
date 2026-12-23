# Mingyin 名音

A pronunciation editor for Chinese names. Type a name, hear it, then reshape its tones, sounds, timing, voice and accent.

It works by reshaping recordings of real speakers. There is no server, account, API key or paid service. Everything runs on your device.

## Get it running from GitHub

1. Create an empty repository on GitHub.
2. Unzip this project and push it to the `main` branch:

   ```bash
   cd mingyin
   git init -b main
   git add .
   git commit -m "Add Mingyin"
   git remote add origin https://github.com/YOUR-NAME/YOUR-REPO.git
   git push -u origin main
   ```

   Use Git rather than dragging files into the browser. The upload page takes 100 files at a time and can skip the hidden `.github` folder, which holds the workflows.
3. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**. If "Publish website" already failed before you did this, open it under **Actions** and run it again.
4. Your app is at `https://YOUR-NAME.github.io/YOUR-REPO/`.

GitHub Actions and Pages are free for public repositories. Private repositories get a monthly allowance of Actions minutes, and Pages on a private repository needs a paid plan.

### What each workflow does

| Workflow | Runs when | Result |
| --- | --- | --- |
| Check and build | Every push and pull request | Lint, unit tests, browser tests, and a `mingyin-web` download on the run page |
| Publish website | Every push to `main` | The live website |
| Build apps and release | You push a tag such as `v1.0.0`, or run it by hand | A web zip and installers for Windows, macOS and Linux |

To publish a release:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The installers are not signed, because signing certificates cost money. Windows shows a SmartScreen notice (choose **More info > Run anyway**). On macOS, open the app once, then allow it under **System Settings > Privacy & Security**.

## Run it on your computer

You need Node.js 22.12 or newer.

```bash
npm ci
npm run dev
```

For the desktop app: `npm run build`, then `cd desktop && npm ci && npm start`.

On a phone, open the website and choose **Add to Home Screen**. It then works like an installed app, offline too.

## What you can change

- **Name**: characters (simplified or traditional) or pinyin with tone marks, digits or none. Surname readings are chosen automatically, such as 单 Shàn, 曾 Zēng and 任 Rén, and every other reading is one click away.
- **Pitch**: drag points or draw freehand on the five-level tone scale, raise, lower, steepen, flatten, or copy the melody of the recording.
- **Sounds**: swap any consonant or vowel, including combinations Mandarin does not have, slide between zh and z, and add an -r ending.
- **Timing and stress**: length of the syllable and its consonant, pauses, overlaps, loudness as a level or a curve.
- **Voice**: two speakers, pitch, tone range, voice size, breath, speed, and how far tones glide into each other.
- **Accent**: Standard, Taiwan, Southern, Chengdu, Xi'an, Jinan, Tianjin and English-speaker models, or your own mix of rules.
- **Practice**: record yourself, see your pitch over the target, and get a note on each syllable.
- **Your own voice**: use a recording as the source, split into syllables for you, and edit it with the same tools.
- **Export**: MP3, WAV, picture card, a web page with the audio inside, a link that carries every edit, a project file, and SSML for Azure, Google Cloud and Amazon Polly.

## Known limits

- The accents are simplified models, not recordings of speakers from those places.
- Both built-in speakers are women. The Deep and Mid settings change pitch and voice size, which approximates a man's voice.
- Syllables that Mandarin does not have are joined from two recordings and can sound less smooth.
- Very long stretches (about three times the natural length) start to sound artificial.
- Names saved in the browser stay in that browser. Use **Names > Back up all names** to move them.

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Start with live reload |
| `npm run build` | Type-check and build to `dist` |
| `npm test` | Unit tests, including pitch accuracy of the audio |
| `npx playwright install chromium && npm run test:e2e` | Browser tests (build first) |
| `npm run lint` | Lint |
| `npm run voicebank -- ./audio-cmn` | Rebuild the voice files from the source recordings (needs ffmpeg) |

[How it works](docs/how-it-works.md) explains the code and the audio engine.

## Licences

The code is MIT (see [LICENSE](LICENSE)). **The voice recordings are CC BY-SA 4.0**: if you publish audio made with this app, credit the source and share that audio under the same licence. The credit line and all third-party licences are in [THIRD-PARTY.md](THIRD-PARTY.md).
"# WordEditor" 
