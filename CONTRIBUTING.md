# Contributing to Titanium Gloves

Thank you for your interest in improving **Titanium Gloves — MR Boxing Trainer**!

## Development Workflow

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Install dependencies and run the dev server:
   ```bash
   npm install
   npm run dev
   ```
3. Make your changes and verify both strict TypeScript checks and the production bundle:
   ```bash
   npm run lint
   npm run build
   ```
4. Open a pull request against `main`. The CI workflow will automatically validate types and the Vite build.

## Guidelines

- Keep the app **100% client-side** (no required servers or secrets) so GitHub Pages hosting continues to work out of the box.
- Use relative paths (`./...`) for public static assets to preserve compatibility with GitHub Pages project subpaths.
- Reuse shared Three.js geometries and materials in combat loops (`src/game/geometry.ts`, `src/game/materials.ts`) and ensure any newly allocated GPU resources are disposed cleanly.
- Maintain `prefers-reduced-motion` support and avoid heavy `backdrop-filter` blur overlays directly on top of WebGL canvases for optimal HoloLens 2 / mobile performance.
- Test desktop interactions in **Preview Arena** (`A`/`D`, `Q`/`E`, `S`/`Space`, `P`/`Esc`).
