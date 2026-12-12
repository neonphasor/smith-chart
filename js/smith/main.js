/* ============================================
   Smith chart app entry point (native ES module, no build step)
   - rf/   pure RF math: complex numbers, components, networks, Touchstone,
           formatting. No DOM access; unit-tested under Node.
   - ui/   everything that touches the page: canvas drawing, schematic,
           readouts, pointer interaction and event wiring.
   ============================================ */
import { resLabel, resSlider } from './ui/dom.js';
import { resetHistory, restoreFromUrl } from './ui/design.js';
import { bindEvents } from './ui/events.js';
import { initHint } from './ui/hint.js';
import { RES_NAMES } from './ui/grid.js';
import { refreshAll } from './ui/interaction.js';
import { syncLoad, updatePortUI } from './ui/sparams.js';
import { resize } from './ui/view.js';

bindEvents();
initHint();

// ---------- Init ----------
resLabel.textContent = RES_NAMES[parseInt(resSlider.value, 10) - 1];
updatePortUI();
syncLoad();
resize();
refreshAll();
restoreFromUrl();      // a shared link (or a reload) brings its design back
resetHistory();        // ...and that design is where undo stops
