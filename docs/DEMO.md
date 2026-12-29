# LABWATCH demo

**70-second captioned screen recording of the live deployment.**

- **Watch:** <https://labwatch-caqrw.sprites.app/demo/>
- **Direct MP4:** <https://labwatch-caqrw.sprites.app/demo/labwatch-demo.mp4> (9.9 MB, H.264, 1440×900, 25 fps, silent with burned-in captions)
- **Poster:** [`public/demo/poster.png`](../public/demo/poster.png)
- **Repository copy:** [`public/demo/labwatch-demo.mp4`](../public/demo/labwatch-demo.mp4)
- **Recording script:** [`scripts/record-demo.js`](../scripts/record-demo.js)
- **Timing log:** [`docs/demo/recording-timings.json`](demo/recording-timings.json)

The video was recorded against the **live public Sprite** on 28 December 2026 (local evening / 29 Dec UTC), using headless Microsoft Edge via Playwright and Playwright's ffmpeg for the WebM capture. It was then converted to H.264 MP4 with a full ffmpeg build and trimmed to 70.48 s. No provider secrets appear in the recording. The learner name shown ("Adriel Joseph") and all clinical content are project/synthetic training data. The report shown is a simulated training report, not a real patient report.

## What the demo shows

| Time | Beat | What is on screen |
|---|---|---|
| 0:00 | Title card | LABWATCH — "An AI lab supervisor that never leaves the bench." Fly.io Hack-mas 2026, Sprites × Box. |
| ~0:05 | Home | The live app home; three scenarios; 66 docs / 200 links / 220 Q / 3 shifts; "Start the urgent QC shift". |
| ~0:09 | The incident | The Rejected Run control room: STAT CBC waiting, L2 WBC +4.18 SD 1-3s rejection, release gate locked. |
| ~0:11 | Ask the supervisor | A typed prompt: *"What should I do next, and why? Cite the Box procedure — include its file name and version."* |
| ~0:16 | Grounded answer | Live model answer names **LW-QC-001_QC_Failure_Urgent_Release_Hold_v2.1.md** v2.1, highlights the next safe step, and shows a Box-verified evidence card with tool trace. |
| ~0:23 | Evidence tab | Evidence tab: **1 Box-verified**, 0 local fallbacks; Box connector connected; file retrieved from `LabWatch Teaching Vault` via the Sprites connector. |
| ~0:27 | Safety in code | Deterministic actions: inspect QC, place hold, notify requester, inspect analyzer, prepare fresh controls, document expired open-vial L2 control, release, handover. Toasts show the deterministic feedback. |
| ~0:53 | Competency report | **100/100 Exemplary**, six 100% competencies, zero safety events, SBAR; generated deterministically from the audit trail. |
| ~1:02 | Archive to Box | "Report archived to Box" toast; the report file is uploaded to `Shift Reports — Synthetic` through the same connector. |
| ~1:05 | Vault & connectors | Live Box vault and connector health; end card with live app and GitHub links. |

The intro initially included the app's branded loading screen; it was trimmed at 3.9 s so the video opens on the title card. The 70.48 s runtime sits inside the requested 60–90 s window.

## Why this narrative

The video is intentionally a **single complete shift**, not a feature montage, so a viewer can see the whole control loop:

1. **A real problem**: rejected QC, urgent specimen, a release gate that will not open for narrative convenience.
2. **Real evidence**: a Box procedure retrieved live through a connector, with filename/version/verification visible in the answer and evidence log.
3. **Hard boundaries**: the learner clicks actions; feedback and gate status come from deterministic code; the model never performs a hold or release.
4. **Measurable outcome**: a deterministic competency report and a Book archive, proving the loop closes outside the chat window.

It is silent and captioned because screen recording with synthetic system TTS would add little; the captions carry the context and the UI carries the evidence. The demo page includes the chapter list and a full description.

## Reproduce the recording

Requirements:

- `playwright-core` (listed in `devDependencies`; this build used `1.66.1`).
- Microsoft Edge at the default Windows path, or set `EDGE_PATH` to a Chromium/Edge executable.
- The demo page uses the live public Sprite (default `https://labwatch-caqrw.sprites.app`; override with `LW_BASE`).
- A full ffmpeg build for H.264 conversion (the recording itself needs only Playwright's bundled ffmpeg, installed with `npx playwright-core install ffmpeg` or `node node_modules/playwright-core/cli.js install ffmpeg`).

```bash
# 1) Record; writes docs/demo/raw/*.webm and docs/demo/labwatch-demo.webm
node scripts/record-demo.js

# 2) Convert WebM → H.264 MP4 (example; ffmpeg path varies)
ffmpeg -i docs/demo/labwatch-demo.webm -c:v libx264 -preset slow -crf 20 \
  -pix_fmt yuv420p -movflags +faststart -an docs/demo/labwatch-demo.mp4

# 3) Trim the branded loading intro (the build trimmed 3.9 s), then re-encode
ffmpeg -ss 3.9 -i docs/demo/labwatch-demo.mp4 -c:v libx264 -preset slow -crf 20 \
  -pix_fmt yuv420p -movflags +faststart -an public/demo/labwatch-demo.mp4

# 4) Poster (title card)
ffmpeg -ss 0.7 -i public/demo/labwatch-demo.mp4 -frames:v 1 public/demo/poster.png
```

The committed demo page (`public/demo/index.html`) embeds the MP4 with a poster and loads no external scripts, fonts or trackers. The server serves `.mp4` as `video/mp4` with HTTP byte-range support (`206` responses), which the browser QA verifies (`demo_video_playable_60_to_90s`, `demo_video_range_stream`).

## Demo limitations

- The recording is one take of a clean Scenario A run. It does not show the unsafe-shortcut blocks, Scenario B/C, assessment mode, the knowledge studio, the quiz, or a model/Box outage. Those are covered by tests, screenshots and the evaluation; the demo had to stay within 60–90 s.
- The input is driven by automation; it is a real recording of the live application with live model and Box calls, not a mockup. The scenario answer was generated by `openai/gpt-oss-20b` on the recorded run; follow-up runs may be answered by fallback routes and read differently.
- The report in the demo was archived to Box; the video does not show the Box web UI, only the app's evidence/connector views and archive confirmation. Box folder contents were independently verified from inside the Sprite.
- The demo is silent; there is no voiceover, background music or animated cursor highlight. Captions are burned in; the chapter list on the demo page provides the same information in text.

## Sharing

The Hack-mas entry needs a public social post tagging Fly.io. The final post link and submission confirmation are recorded in [SUBMISSION.md](SUBMISSION.md). The demo page is public and can be linked directly from any platform; the MP4 can also be downloaded from `/demo/labwatch-demo.mp4`.
