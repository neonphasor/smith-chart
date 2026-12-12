# Smith Chart

Interactive Smith chart for RF/microwave work. Toggle impedance and admittance
grids, adjust the grid resolution, and hover anywhere to read the normalized
impedance/admittance, reflection coefficient, and VSWR at that point.

## Features

- Standalone full-window layout: command bar, part palette and display settings
  on the left, the chart in the middle, design properties, Circuit and |S11| on the
  right. Light and dark themes (toggle in the command bar; follows the OS until set).
- White chart background in both themes.
- Toggle the impedance (r, x) and admittance (g, b) grids independently.
- Adjustable grid resolution (Coarse → Dense).
- Live hover readout with crosshair, Γ vector, and constant-VSWR circle.
- Configurable reference impedance Z₀ for denormalized Ω / mS values.

## Running Locally

The app is plain HTML/CSS/JS with no build step, but it uses native ES modules,
which browsers won't load from `file://`. Serve the folder over HTTP instead:

```bash
npm run serve          # zero-dependency server on http://localhost:8080
# or: npx serve   /   python3 -m http.server
```

## Project Layout

```
index.html              page markup
js/smith/main.js        entry point (loaded as <script type="module">)
js/smith/rf/            pure RF math, no DOM: unit-tested under Node
  complex.js            complex numbers, Γ ↔ z, |Γ| / VSWR / return loss
  components.js         L/C/R, lines and stubs: definitions, frequency scaling,
                        constraint circles, pointer → value solving
  network.js            ABCD chain, ABCD → S, frequency sweeps
  touchstone.js         .sNp parsing, interpolation, S1P/S2P writers
  format.js             number and component-value formatting
js/smith/ui/            everything that touches the page
  state.js              shared mutable state (S) and chart geometry (V)
  dom.js                element lookups
  params.js             reads Z0 / frequency / stub inputs, binds them to rf/
  view.js, grid.js      chart geometry, zoom/pan, grid drawing
  chain.js              the matching chain: nodes, paths, hit-testing
  overlay.js            traces, previews, target circles, inspect cursor
  s11plot.js            S11 (dB) vs frequency plot
  schematic.js          SVG schematic and Zin summary
  readout.js            hover readout, tooltips, hint bar
  interaction.js        arming/placing parts, dwell-to-grab circles
  sparams.js            Touchstone load and port selection
  events.js             all event listeners
css/app.css             all page styles (layout, desktop / phone breakpoints)
js/theme.js             light/dark theme, applied before first paint
```

## Tests

```bash
npm ci                         # dev tooling only; the app has no dependencies
npm run lint                   # ESLint
npm test                       # unit tests (node:test), includes exact S1P/S2P fixtures
npx playwright install chromium
npm run test:e2e               # browser smoke test of a full scripted session
node test/e2e/compare.js <dirA> <dirB>   # diff two copies of the app, pixels included
```

`compare.js` is the refactor safety net: it drives both copies through the same
scripted session (every part type, drags, target circles, zoom, Touchstone
imports, exports) and reports any difference in readouts, exported files or
canvas pixels. CI runs it on every pull request against the PR's base commit
and posts the result in the job summary. If you change the export math on
purpose, regenerate the fixtures with `UPDATE_FIXTURES=1 npm test` and review
the diff.
