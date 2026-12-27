# Titanium Gloves — MR Boxing Trainer

[![Deploy to GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-Ready-c8a45d?style=flat-square&logo=github)](./.github/workflows/deploy.yml)
[![WebXR](https://img.shields.io/badge/WebXR-HoloLens%202-1f6fe0?style=flat-square)](https://immersiveweb.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](./tsconfig.json)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL2-090b0e?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-a61919?style=flat-square)](./LICENSE)

**Titanium Gloves** is a browser-based Mixed Reality focus mitt boxing trainer built with React, TypeScript, Vite, Tailwind CSS, and Three.js. It is engineered for **Microsoft HoloLens 2** via WebXR (optical see-through `immersive-ar` and `immersive-vr`), featuring real-time **articulated hand tracking**, **spatial mapping occlusion & wall clamping**, **procedural stereo Web Audio impacts**, and a full **Desktop Preview Arena** so anyone can try and test drills without a headset.

> **100% client-side static web app.** No backend server, no API keys, and no external audio/model assets required. All preferences, calibration fits, and personal bests are saved locally in `localStorage`.

---

## Features

- **HoloLens 2 WebXR Hand Tracking**
  - Supports `immersive-ar` (optical see-through) and `immersive-vr` sessions requesting `hand-tracking`, `local-floor`, `bounded-floor`, `unbounded`, `mesh-detection`, `plane-detection`, `hit-test`, and `anchors`.
  - Three selectable hand-to-glove alignment modes: **Native**, **Wrist**, and **Palm** (computed live from wrist, proximal middle, index, and pinky metacarpal joints).
  - Live in-headset **Glove Fit** 3D calibration menu for yaw, pitch, roll, depth, height, and scale — persisted automatically in `localStorage`.
  - Optional joint skeleton dot & bone-line overlay during calibration.
  - Frame-rate-independent exponential smoothing and optical jump outlier rejection (`> 12 m/s` spike clamping) for clean punch velocity tracking.

- **Spatial Mapping & Room Safety**
  - Incremental HoloLens 2 room mesh (`detectedMeshes`) and plane (`detectedPlanes`) synchronization using `lastChangedTime`.
  - Four display modes: **Occ + Grid**, **Wireframe**, **Occlusion**, and **Off** — switchable from the setup dock, 3D XR Lobby/Pause menus, or Preview Arena HUD.
  - Optional **Clamp Targets to Room Walls** raycast protection so incoming focus mitts and dodge bars never spawn behind detected walls.
  - Semantic floor detection with stance guide ring.

- **Authentic Boxing Gameplay**
  - **Orthodox (L Lead)** and **Southpaw (R Lead)** stances with dynamic drill mirroring.
  - **Endless Progression** (`L1` through Champion) or **2 Min** / **3 Min Pro** timed rounds with 10-second clapper, triple-ring finish bell, and live pace slider (`0.65x`–`1.75x`).
  - Curated boxing drills featuring jabs, crosses, hooks, uppercuts, body shots, **gold-trimmed crossover targets**, single/double/triple **dodge lines** (slips & rolls), and bullseye center grading.
  - Zero-allocation pooled unit dodge-bar geometries and capped spark particles for smooth headset frame rates.

- **Sculpted 3D Gloves & Focus Mitts**
  - Smooth, glossy royal blue (Left) and crimson (Right) boxing gloves with subtle satin sheen, knuckle padding, breathable palm mesh, double-row cuff stitching, steel D-ring buckle, and woven `TITANIUM PRO LEATHER · 14 OZ` wrist label.
  - Ergonomic concave charcoal pear focus mitts with solid vivid blue/red target dots, inner stitched welt ring, gold/white sweet-spot rim cues, ribbed rear finger hood, and wrist loop.

- **Procedural Stereo Audio Engine**
  - Zero external MP3/WAV dependencies — everything synthesized in real time via Web Audio API.
  - Routed through a master `DynamicsCompressorNode` limiter and directional **`StereoPannerNode`** panning based on lateral mitt/line position relative to the player's head.
  - Layered impact synthesis: sub-bass thump, shot-specific leather dome slap, high-frequency snap crack, and warm pink-noise foam tail.
  - Stereo-sweeping whip dodges, triple/single ring bells, 10-second wood clapper, countdown dial ticks, streak cues, level-up chimes, and miss whiffs.

- **Desktop Interactive Preview Arena**
  - Test drills, pacing, spatial wireframe previews, and stereo audio directly in any desktop browser.
  - Includes live **Score**, **Streak**, **Accuracy %**, **Dodges**, **Clock / Level**, a **Pause modal (`P` / `Esc`)**, and a post-round **Session Summary** with personal best tracking.

---

## Controls & Keyboard Shortcuts

| Action | Desktop Preview Arena | HoloLens 2 WebXR |
| :--- | :--- | :--- |
| **Left Punch** | `A` · `←` · `J` (or click left side of canvas) | Left hand punch |
| **Right Punch** | `D` · `→` · `L` (or click right side of canvas) | Right hand punch |
| **Duck / Roll** | Hold `S` · `↓` · `Space` | Physically duck head |
| **Slip Left / Right** | Hold `Q` / `E` | Physically slip head |
| **Pause / Resume** | `P` or `Esc` | Strike `PAUSE` 3D panel |
| **Toggle Setup Dock** | `H` (on landing view) | Strike 3D Lobby panels |

---

## Quick Start (Local Development)

Requires **Node.js 20+** (Node 22 recommended).

```bash
# 1. Clone the repository
git clone https://github.com/<your-username>/<your-repo>.git
cd <your-repo>

# 2. Install dependencies
npm install

# 3. Start the local dev server (http://localhost:3000)
npm run dev
```

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Vite dev server on port `3000` (`--host=0.0.0.0`) |
| `npm run lint` | Runs strict TypeScript type-checking (`tsc --noEmit`) |
| `npm run build` | Builds static production bundle into `dist/` (relative base `./`) |
| `npm run preview` | Serves the production build locally for verification |

---

## Hosting on GitHub Pages (Seamless Setup)

This repository is pre-configured for **zero-friction GitHub Pages hosting**:
- `vite.config.ts` uses `base: './'`, so every asset, stylesheet, and `./favicon.svg` works identically on both project sites (`https://<user>.github.io/<repo>/`) and custom/root domains (`https://<user>.github.io/`).
- `public/.nojekyll` disables Jekyll processing.
- `public/404.html` safely redirects unknown routes back to `./`.
- `.github/workflows/deploy.yml` automatically type-checks, builds, and deploys `./dist` on every push to `main`.

### Enable GitHub Pages in 3 Steps

1. Push this repository to GitHub with your default branch set to `main`.
2. Open your repository on GitHub → **Settings** → **Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.

GitHub will run the **Deploy to GitHub Pages** workflow automatically and publish your live HTTPS URL (required by browsers for WebXR on HoloLens 2!):
```text
https://<your-username>.github.io/<your-repo>/
```

---

## Using on Microsoft HoloLens 2

1. Open **Microsoft Edge** on your HoloLens 2.
2. Navigate to your **HTTPS** GitHub Pages URL (WebXR requires a secure context).
3. Select your **Stance**, **Round Mode**, **Training Pace**, and **Spatial Mapping Display** from the setup dock (optional — you can also change them inside XR).
4. Tap **Start AR** for optical see-through mixed reality (recommended) or **Start VR (See-Through)** as fallback.
5. Grant hand-tracking and spatial mapping permissions if prompted.
6. Punch the floating **START ROUND** panel — or open **GLOVE FIT** to tune alignment and save it to your headset's browser storage.

---

## Project Architecture

```text
.
├── .github/
│   └── workflows/
│       ├── ci.yml               # PR verification (TypeScript + Vite build)
│       └── deploy.yml           # Automated GitHub Pages deployment
├── public/
│   ├── .nojekyll                # Disables Jekyll on GitHub Pages
│   ├── 404.html                 # SPA fallback redirect
│   ├── favicon.svg              # Vector app icon
│   └── assets/                  # Archived reference media
├── src/
│   ├── game/
│   │   ├── audio.ts             # Procedural Web Audio + compressor + stereo panning
│   │   ├── config.ts            # Drills, round modes, calibration, localStorage helpers
│   │   ├── engine.ts            # Three.js / WebXR loop, hand tracking, combat physics
│   │   ├── geometry.ts          # Sculpted gloves, concave mitts, unit dodge bars, disposal
│   │   ├── materials.ts         # Procedural env map, satin leather materials, cuff label
│   │   ├── spatialMapping.ts    # HoloLens 2 mesh/plane sync, occlusion & wall clamping
│   │   └── types.ts             # Shared TypeScript interfaces
│   ├── App.tsx                  # Setup dock, Preview Arena HUD, Pause & Round Summary
│   ├── index.css                # Tailwind CSS v4 styles & typography
│   └── main.tsx                 # React entry point
├── index.html                   # SEO, OpenGraph, Twitter Card, JSON-LD metadata
├── vite.config.ts               # Relative base './' for GitHub Pages + Vite plugins
├── tsconfig.json                # TypeScript compiler config
├── package.json                 # Dependencies & scripts
├── CONTRIBUTING.md              # Contribution guidelines
└── LICENSE                      # MIT License
```

---

## Browser & Device Compatibility

| Platform | Desktop Preview Arena | WebXR Hand Tracking | Spatial Mapping |
| :--- | :---: | :---: | :---: |
| **HoloLens 2 (Edge)** | Yes | Yes | Yes |
| **Desktop Chrome / Edge / Firefox / Safari** | Yes (WebGL2) | Headset / Emulator | Emulator |
| **Meta Quest Browser** | Yes | Yes (`immersive-ar`/`vr`) | Depends on browser support |

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request. All PRs are automatically verified by GitHub Actions (`.github/workflows/ci.yml`).

## License

Released under the [MIT License](./LICENSE).
