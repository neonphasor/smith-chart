// Element lookups. Evaluated once when the module loads (the script is deferred).

// ---------- DOM ----------
export const wrap        = document.getElementById('chart-wrap');
export const gridCanvas  = document.getElementById('grid-canvas');
export const hoverCanvas = document.getElementById('hover-canvas');
export const gctx = gridCanvas.getContext('2d');
export const hctx = hoverCanvas.getContext('2d');

export const chkImped  = document.getElementById('opt-impedance');
export const chkAdmit  = document.getElementById('opt-admittance');
export const resSlider = document.getElementById('opt-resolution');
export const resLabel  = document.getElementById('resolution-label');
export const z0Input   = document.getElementById('opt-z0');
export const loadRIn   = document.getElementById('load-r');
export const loadXIn   = document.getElementById('load-x');
export const loadModelSel = document.getElementById('load-model');
export const freqIn    = document.getElementById('freq');
export const freqUnit  = document.getElementById('freq-unit');
export const sparamFileIn = document.getElementById('sparam-file');
export const btnClearSparam = document.getElementById('btn-clear-sparam');
export const sparamWarning = document.getElementById('sparam-warning');
export const sparamPortField = document.getElementById('sparam-port-field');
export const sparamPortSel = document.getElementById('sparam-port');
export const circuitPortLabel = document.getElementById('circuit-port-label');
export const sparamFminIn = document.getElementById('sparam-fmin');
export const sparamFmaxIn = document.getElementById('sparam-fmax');
export const stubZcIn  = document.getElementById('stub-zc');
export const stubEeffIn= document.getElementById('stub-eeff');
export const armHint   = document.getElementById('arm-hint');
export const btnUndo   = document.getElementById('btn-undo');
export const btnReset  = document.getElementById('btn-reset');
export const tbUndo    = document.getElementById('tb-undo');
export const tbReset   = document.getElementById('tb-reset');
export const firstRunHint = document.getElementById('first-run-hint');
export const btnDismissHint = document.getElementById('btn-dismiss-hint');
export const schematic = document.getElementById('schematic');
export const zinEl     = document.getElementById('zin-summary');
export const chkQ      = document.getElementById('opt-q');
export const qValIn    = document.getElementById('opt-qval');
export const chkReadout= document.getElementById('opt-readout');
export const zcTip     = document.getElementById('zc-tip');
export const s11Canvas = document.getElementById('s11-canvas');
export const s11Panel = document.getElementById('s11-panel');
export const s11Ctx = s11Canvas ? s11Canvas.getContext('2d') : null;
export const contextMenu = document.getElementById('smith-context-menu');
export const btnCancel   = document.getElementById('btn-cancel');
export const btnMarkTarget = document.getElementById('btn-mark-target');
export const btnClearTargets = document.getElementById('btn-clear-targets');
export const cmTargetEdit = document.getElementById('cm-target-edit');
export const cmQEdit = document.getElementById('cm-q-edit');
export const cmComponents = document.getElementById('cm-components');
export const btnTargetClose = document.getElementById('btn-target-close');
export const btnQClose = document.getElementById('btn-q-close');
export const tgtGammaIn = document.getElementById('tgt-gamma');
export const tgtVswrIn  = document.getElementById('tgt-vswr');
export const tgtRlIn    = document.getElementById('tgt-rl');
export const btnDeleteTarget = document.getElementById('btn-delete-target');
export const compBtns  = Array.prototype.slice.call(document.querySelectorAll('.comp-btn[data-comp]'));

export const readout = {
  box:  document.getElementById('hover-readout'),
  z:    document.getElementById('rd-z'),
  zOhm: document.getElementById('rd-z-ohm'),
  y:    document.getElementById('rd-y'),
  yS:   document.getElementById('rd-y-siemens'),
  zRow: document.getElementById('row-z'),
  zRow2:document.getElementById('row-z-ohm'),
  yRow: document.getElementById('row-y'),
  yRow2:document.getElementById('row-y-siemens'),
  fRow: document.getElementById('row-freq'),
  freq: document.getElementById('rd-freq'),
  gamma:document.getElementById('rd-gamma'),
  vswr: document.getElementById('rd-vswr'),
  rl:   document.getElementById('rd-rl'),
};

// undo/redo, shareable link
export const btnRedo   = document.getElementById('btn-redo');
export const tbRedo    = document.getElementById('tb-redo');
export const linkNote  = document.getElementById('link-note');
export const btnCopyLink = document.getElementById('btn-copy-link');

// part editor (context menu)
export const cmPartEdit   = document.getElementById('cm-part-edit');
export const peTitle      = document.getElementById('pe-title');
export const peValueField = document.getElementById('pe-value-field');
export const peValueLabel = document.getElementById('pe-value-label');
export const peValue      = document.getElementById('pe-value');
export const peValueUnit  = document.getElementById('pe-value-unit');
export const peTlFields   = document.getElementById('pe-tl-fields');
export const peZc         = document.getElementById('pe-zc');
export const peLen        = document.getElementById('pe-len');
export const peNote       = document.getElementById('pe-note');
export const btnDeletePart = document.getElementById('btn-delete-part');
export const btnPartClose = document.getElementById('btn-part-close');

// L-network matcher
export const tbLMatch    = document.getElementById('tb-lmatch');
export const lmatchPanel = document.getElementById('lmatch-panel');

// matching optimizer
export const tbOptimize = document.getElementById('tb-optimize');
export const moPanel    = document.getElementById('mo-panel');
export const moClose    = document.getElementById('mo-close');
export const moGoal     = document.getElementById('mo-goal');
export const moRl       = document.getElementById('mo-rl');
export const moF1       = document.getElementById('mo-f1');
export const moF2       = document.getElementById('mo-f2');
export const moMax      = document.getElementById('mo-max');
export const moValues   = document.getElementById('mo-values');
export const moLumped   = document.getElementById('mo-lumped');
export const moLines    = document.getElementById('mo-lines');
export const moZcMin    = document.getElementById('mo-zcmin');
export const moZcMax    = document.getElementById('mo-zcmax');
export const moRun      = document.getElementById('mo-run');
export const moStatus   = document.getElementById('mo-status');
export const moResults  = document.getElementById('mo-results');
