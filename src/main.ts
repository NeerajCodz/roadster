import '@fontsource-variable/manrope';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';
import { Simulation, EMPTY_CONTROLS, type Controls } from './game/simulation';
import { GameRenderer } from './game/renderer';
import { GameAudio } from './game/audio';
import { CrashAssetPreloader, type CrashPreloadSnapshot } from './game/crash-preload';
import { CONTROL_CODES, keyAction } from './game/keyboard';
import { GestureInput } from './game/gestures';
import {
  DEFAULT_RUN_OPTIONS,
  DIFFICULTIES,
  ROAD_MODES,
  LANE_COUNTS,
  difficultyFor,
  directionForLane,
  roadFor,
  runLabel,
  sanitizeRunOptions,
  type RunOptions,
} from './game/run-settings';
import { recordRun, runRecordFor, sanitizeRunRecords, type RunRecords } from './game/run-records';
import {
  bodyStateFor,
  garageFocusForDrawer,
  panelVisibility,
  toggleGarageDrawer,
  type GarageDrawer,
  type MenuPanel,
} from './game/menu-layout';
import {
  BODY_COLORS,
  CARS,
  FACTORY,
  FINISHES,
  RIM_COLORS,
  RIM_DESIGNS,
  STAT_ROWS,
  adjacentCar,
  carById,
  colorName,
  isDefaultLook,
  litSegments,
  lookSummary,
  rimDesignLabel,
  sanitizeLook,
  shownBody,
  statFraction,
  type CarId,
  type CarLook,
  type CarSpec,
  type PaintFinish,
  type RimDesign,
} from './game/cars';

const icons: Record<string, string> = {
  arrow: '<path d="M5 19 19 5M5 5h14v14"/>',
  sound: '<path d="m11 5-6 4H2v6h3l6 4zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute: '<path d="m11 5-6 4H2v6h3l6 4zM16 9l6 6m0-6-6 6"/>',
  full: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  settings: '<path d="M4 7h16M4 17h16M8 4v6m8 4v6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
  left: '<path d="m14 5-7 7 7 7"/>',
  right: '<path d="m10 5 7 7-7 7"/>',
  up: '<path d="m5 14 7-7 7 7"/>',
  roll: '<path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5"/>',
  shield: '<path d="m12 3 8 3v6c0 4-8 9-8 9s-8-5-8-9V6z"/>',
  roller: '<path d="M4 4h13v5H4zM17 6.5h3v5.5h-9v2.5M10 14.5h2V21h-2z"/>',
  wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"/>',
  spin: '<path d="M8 16.4C4.9 15.7 3 14 3 12c0-2.5 4-4.5 9-4.5s9 2 9 4.5c0 2.2-3.2 4-7.5 4.4M11 14l3 2.5-3 2.5"/>',
};
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? icons.arrow}</svg>`;
const brand = `<span class="brand-symbol"><i></i><i></i></span><span class="brand-word">ROASTER<span>SIM</span></span>`;

/* Garage building blocks (class badges, stars, cards, swatches and stat bars). */
const SEGMENTS = 12;
const BODY_SWATCHES = [{ name: 'Factory', hex: FACTORY }, ...BODY_COLORS];
const tierBadge = (tier: string) =>
  `<span class="tier-badge" data-tier="${tier}" aria-hidden="true"><b>${tier}</b></span>`;
const stars = (count: number) =>
  `<span class="stars" aria-hidden="true">${Array.from({ length: 5 }, (_, i) => `<i${i < count ? ' class="on"' : ''}></i>`).join('')}</span>`;
/** Longer names drop a size so they hold one line on cards and in the info panel. */
const longName = (car: CarSpec) => (car.name.length > 9 ? ' data-long' : '');
const carCard = (car: CarSpec, index: number) =>
  `<button class="car-card" role="radio" aria-checked="false" tabindex="-1" data-car="${car.id}" style="--i:${index}" aria-label="${car.name} ${car.trim}, class ${car.tier}, ${car.stars} of 5 stars, rank ${car.rating}">
    <span class="card-top">${tierBadge(car.tier)}${stars(car.stars)}</span>
    <strong class="card-name"${longName(car)}><span>${car.name}</span></strong>
    <span class="card-meta"><span>${car.trim}</span><b><small>RANK</small>${car.rating}</b></span>
    <span class="card-index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
    <span class="card-load" aria-hidden="true"></span>
  </button>`;
const rimDesignSvg: Record<RimDesign, string> = {
  stock:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M4.2 7.5l5.2 3M14.6 13.5l5.2 3M19.8 7.5l-5.2 3M9.4 13.5l-5.2 3"/>',
  mesh: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M12 9.4V6.6M12 6.6 9.2 3.5M12 6.6l2.8-3.1M14.5 11.2l2.6-.9M17.1 10.3l3.6-1.9M17.1 10.3l3.1 3.3M13.5 14.1l1.7 2.3M15.2 16.4l3.5 2M15.2 16.4l-1.5 4M10.5 14.1l-1.7 2.3M8.8 16.4l1.5 4M8.8 16.4l-3.5 2M9.5 11.2l-2.6-.9M6.9 10.3l-3.1 3.3M6.9 10.3 3.3 8.4"/>',
  turbine:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.4"/><path d="M12 9.6C13.5 7 15.5 5 18 4.6M14.2 10.8C17 10.5 19.5 11.5 20.8 13.8M14 13.4C15.5 16 15.2 18.5 13.4 20.6M11.6 14.4C9.5 16.5 7 17.6 4.6 17M9.7 12.6C7 12.8 4.6 11.4 3.4 9M10.4 10C9.4 7.4 10 4.8 12.2 3.2"/>',
  'five-star':
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3v6.5M20.5 9.2l-6.2 2M17.3 19.3l-3.8-5.3M6.7 19.3l3.8-5.3M3.5 9.2l6.2 2"/>',
  aerodisc:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="6.2"/><polygon points="12,9.2 14.4,10.6 14.4,13.4 12,14.8 9.6,13.4 9.6,10.6"/><path d="M12 3v2.8M12 18.2V21M3 12h2.8M18.2 12H21M5.6 5.6l2 2M16.4 16.4l2 2M18.4 5.6l-2 2M7.6 16.4l-2 2"/>',
};
const rimDesignCard = ({ id, label, subtitle }: (typeof RIM_DESIGNS)[number]) =>
  `<button class="rim-design-card" role="radio" aria-checked="false" tabindex="-1" data-rim-design="${id}">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${rimDesignSvg[id]}</svg>
    <span class="rim-design-copy"><b>${label}</b><small>${subtitle}</small></span>
  </button>`;
const swatch = (kind: 'body' | 'rim', { name, hex }: { name: string; hex: string }) =>
  `<button class="swatch${hex === FACTORY ? ' swatch-factory' : ''}" role="radio" aria-checked="false" tabindex="-1" data-${kind}="${hex}"${hex === FACTORY ? '' : ` style="--paint:${hex}"`} aria-label="${hex === FACTORY ? (kind === 'rim' ? 'Factory rims' : 'Factory colour') : name}" title="${name}"></button>`;
const statRow = ({ key, label, unit }: (typeof STAT_ROWS)[number]) =>
  `<div class="stat-row" data-stat="${key}"><dt>${label}</dt><dd><span class="stat-value"><b>0</b>${unit ? ` <small>${unit}</small>` : ''}</span><span class="seg-bar" aria-hidden="true">${Array.from({ length: SEGMENTS }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</span></dd></div>`;
type Preferences = {
  sound: boolean;
  quality: 'high' | 'performance';
  car: CarId;
  /** Paint shop choices, remembered per car. */
  looks: Record<CarId, CarLook>;
  bestScore: number;
  bestDistance: number;
  bolts: number;
  runs: number;
  runOptions: RunOptions;
  runRecords: RunRecords;
};
const defaultLooks = () =>
  Object.fromEntries(CARS.map((car) => [car.id, { ...car.look }])) as Record<CarId, CarLook>;
const defaults: Preferences = {
  sound: true,
  quality: 'high',
  car: 'roadster',
  looks: defaultLooks(),
  bestScore: 0,
  bestDistance: 0,
  bolts: 0,
  runs: 0,
  runOptions: { ...DEFAULT_RUN_OPTIONS },
  runRecords: sanitizeRunRecords(undefined),
};
let prefs: Preferences = { ...defaults };
try {
  const saved = JSON.parse(localStorage.getItem('roadster-rush-v1') ?? '{}');
  prefs = {
    ...defaults,
    sound: typeof saved.sound === 'boolean' ? saved.sound : true,
    quality: saved.quality === 'performance' ? 'performance' : 'high',
    car: carById(saved.car).id,
    looks: Object.fromEntries(
      CARS.map((car) => [car.id, sanitizeLook(saved.looks?.[car.id], car)]),
    ) as Record<CarId, CarLook>,
    runOptions: sanitizeRunOptions(saved.runOptions),
    runRecords: sanitizeRunRecords(saved.runRecords, saved),
  };
  for (const key of ['bestScore', 'bestDistance', 'bolts', 'runs'] as const)
    if (Number.isFinite(saved[key]) && saved[key] >= 0) prefs[key] = saved[key];
} catch {
  /* Private browsing and corrupt saves use defaults. */
}
const save = () => {
  try {
    localStorage.setItem('roadster-rush-v1', JSON.stringify(prefs));
  } catch {
    /* Play remains available without storage. */
  }
};

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <canvas id="scene" aria-label="3D Roaster Sim game" tabindex="-1"></canvas>
  <div class="film-grain" aria-hidden="true"></div>
  <div class="menu-shade" aria-hidden="true"></div>
  <header class="site-header">
    <button class="brand" id="brand" aria-label="Roaster Sim home">${brand}</button>
    <nav class="main-nav" aria-label="Main navigation">
      <button class="nav-link active" data-panel="drive">THE DRIVE</button>
      <button class="nav-link" data-panel="garage">GARAGE</button>
      <button class="nav-link" data-open="help">HOW TO PLAY</button>
    </nav>
    <div class="header-actions">
      <button class="icon-button" id="sound" aria-label="Mute sound" title="Sound (M)">${icon('sound')}</button>
      <button class="icon-button fullscreen" id="fullscreen" aria-label="Toggle fullscreen" title="Fullscreen">${icon('full')}</button>
      <button class="icon-button" id="settings" aria-label="Settings" title="Settings">${icon('settings')}</button>
      <button class="icon-button pause-button" id="pause" aria-label="Pause game" title="Pause (Esc)">${icon('pause')}</button>
    </div>
  </header>

  <main class="menu-content" id="menu-content">
    <section class="hero" id="drive-panel" aria-labelledby="hero-title">
      <h1 id="hero-title">THE ROAD<br>IS <em>OPTIONAL.</em></h1>
      <p class="hero-copy">Find your gap. Hit the thrusters. Own the sky.</p>
      <div class="hero-actions">
        <button class="primary-button start-button" id="start" data-start="true"><span>LET’S DRIVE</span>${icon('arrow')}</button>
        <button class="hero-garage-button" id="open-garage" type="button"><span>GARAGE</span>${icon('roller')}</button>
      </div>
      <button class="selected-run" id="run-profile" aria-label="Change road mode and difficulty"><span>ROAD</span><b id="menu-run-label"></b>${icon('settings')}</button>
      <div class="record-strip" aria-label="Personal best">
        <span class="record-item"><span class="micro-label-inline">BEST</span><strong id="menu-best">000000</strong><span class="stat-unit">PTS</span></span>
        <span class="record-sep" aria-hidden="true">·</span>
        <span class="record-item"><strong id="menu-distance">0.00</strong><span class="stat-unit">KM</span></span>
      </div>
    </section>

    <section class="garage-panel paint-shop" id="garage-panel" hidden aria-label="Garage customization">
      <div class="garage-toolbar" role="toolbar" aria-label="Customize vehicle">
        <button class="garage-toggle" id="toggle-paint" type="button" data-drawer-toggle="paint" aria-expanded="false" aria-controls="shop-drawer">
          ${icon('roller')}
          <span class="toggle-copy"><b id="toggle-paint-label">PAINT</b><small id="toggle-paint-sub">FACTORY</small></span>
          <i class="toggle-chip toggle-chip-body" aria-hidden="true"></i>
        </button>
        <button class="garage-toggle" id="toggle-rims" type="button" data-drawer-toggle="rims" aria-expanded="false" aria-controls="shop-drawer">
          ${icon('wheel')}
          <span class="toggle-copy"><b>RIMS</b><small id="toggle-rim-sub">FACTORY</small></span>
          <i class="toggle-chip toggle-chip-rim" aria-hidden="true"></i>
        </button>
        <button class="primary-button garage-drive-btn" id="garage-start" type="button"><span>DRIVE</span>${icon('arrow')}</button>
      </div>
      <div class="shop-drawer" id="shop-drawer" hidden>
        <div class="shop-drawer-head">
          <div class="shop-drawer-meta">
            <span class="eyebrow">GARAGE <span class="eyebrow-car" id="shop-car">/ ROADSTER</span></span>
            <span class="micro-label" id="shop-spec-label">CURRENT SPEC</span>
            <strong id="shop-summary">FACTORY SPEC</strong>
            <span class="shop-rim" id="shop-rim">RIMS · FACTORY</span>
          </div>
          <button class="icon-button shop-close" id="shop-close" type="button" aria-label="Close customization">${icon('close')}</button>
        </div>
        <div class="shop-panes">
          <div class="shop-pane" id="pane-body" hidden>
            <div class="shop-field">
              <label class="micro-label" id="finish-label" for="finish-select">PAINT FINISH <b id="finish-name">FACTORY</b></label>
              <div class="finish-dropdown-wrap">
                <i class="finish-preview finish-dropdown-preview" id="finish-preview-dot" aria-hidden="true"></i>
                <select class="finish-select" id="finish-select" aria-labelledby="finish-label">
                  ${FINISHES.map(({ id, label }) => `<option value="${id}">${label}</option>`).join('')}
                </select>
                <span class="finish-select-chevron" aria-hidden="true">${icon('down')}</span>
              </div>
            </div>
            <div class="shop-field"><span class="micro-label" id="body-label"><span id="body-kind">COLOUR</span> <b id="body-name">FACTORY</b></span>
              <div class="swatches swatch-grid" role="radiogroup" aria-labelledby="body-label">${BODY_SWATCHES.map((item) => swatch('body', item)).join('')}</div>
              <p class="shop-note" id="tint-note" hidden>RUSH ORIGINAL WEARS A BAKED LIVERY. COLOURS TINT IT RATHER THAN REPAINT IT.</p>
            </div>
          </div>
          <div class="shop-pane" id="pane-rims" hidden>
            <div class="shop-field"><span class="micro-label" id="rim-design-label">RIM DESIGN <b id="rim-design-name">FACTORY</b></span>
              <div class="rim-design-grid" id="rim-designs" role="radiogroup" aria-labelledby="rim-design-label">${RIM_DESIGNS.map(rimDesignCard).join('')}</div>
            </div>
            <div class="shop-field"><span class="micro-label" id="rim-label">RIM COLOUR <b id="rim-name">FACTORY</b></span>
              <div class="swatches swatch-grid" id="rim-swatches" role="radiogroup" aria-labelledby="rim-label" aria-describedby="rim-note">${RIM_COLORS.map((item) => swatch('rim', item)).join('')}</div>
              <p class="shop-note" id="rim-note" hidden></p>
            </div>
          </div>
        </div>
        <div class="shop-actions">
          <button class="ghost-button" id="paint-reset" type="button" title="Back to the showroom spec">${icon('reset')}<span>RESET PAINT</span></button>
        </div>
      </div>
    </section>
  </main>

  <div class="stage-loader" aria-hidden="true"><span>LOADING <b id="stage-loader-name">ROADSTER</b></span><i></i></div>
  <aside class="car-info" id="car-info" hidden aria-labelledby="ci-name">
    <div class="ci-head"><span id="ci-tier">${tierBadge('S')}</span><span class="ci-class" id="ci-class">CLASS S</span><span id="ci-stars">${stars(5)}</span><span class="sr-only" id="ci-stars-text"></span></div>
    <h2 class="car-name" id="ci-name"><span>ROADSTER</span></h2>
    <p class="ci-trim"><b id="ci-trim">2026 · THRUST</b><span id="ci-tagline"></span></p>
    <div class="ci-rank"><span class="micro-label"><span class="ci-rank-pre">PERFORMANCE </span>RANK</span><strong id="ci-rank">0000</strong><button class="ci-toggle" id="ci-toggle" aria-expanded="false" aria-controls="ci-stats"><span>SPECS</span>${icon('down')}</button></div>
    <div class="ci-stats" id="ci-stats">
      <dl class="stat-list">${STAT_ROWS.map(statRow).join('')}</dl>
      <p class="ci-note">SHOWROOM FIGURES · EVERY CAR RUNS THE SAME ROAD</p>
    </div>
  </aside>

  <section class="showroom-dock" id="showroom-dock" hidden aria-label="Car selection">
    <div class="dock-garage">
      <div class="dock-label"><span class="micro-label" id="garage-label">VEHICLES <span>/ ${String(CARS.length).padStart(2, '0')} MACHINES</span></span><span class="dock-status" id="dock-status" aria-hidden="true"></span><span class="spin-hint">${icon('spin')}<span>DRAG TO SPIN</span></span></div>
      <div class="carousel">
        <button class="carousel-arrow" id="car-prev" aria-label="Previous car">${icon('left')}</button>
        <div class="carousel-track" id="car-track" role="radiogroup" aria-labelledby="garage-label">${CARS.map(carCard).join('')}</div>
        <button class="carousel-arrow" id="car-next" aria-label="Next car">${icon('right')}</button>
      </div>
    </div>
    <p class="sr-only" id="car-live" role="status" aria-live="polite"></p>
  </section>
  <div class="landing-hint" id="landing-hint" aria-label="Controls">
    <span><kbd>A</kbd><kbd>D</kbd> STEER</span>
    <span class="hint-sep" aria-hidden="true">·</span>
    <span><kbd>S</kbd> BRAKE / DIVE</span>
    <span class="hint-sep" aria-hidden="true">·</span>
    <span><kbd>SPACE</kbd> FLY</span>
    <span class="hint-sep" aria-hidden="true">·</span>
    <span><kbd>SHIFT</kbd> BOOST</span>
  </div>

  <section class="game-hud" id="hud" hidden aria-label="Game status">
    <div class="hud-score"><span class="micro-label">SCORE</span><strong id="score">000000</strong><div><span id="distance">0.00 KM</span><span class="hud-bolts">${icon('bolt')}<b id="bolts">0</b></span></div></div>
    <div class="route-tag"><span class="status-dot"></span><span>PACIFIC COAST</span><b id="hud-run-label"></b></div>
    <div class="combo-display" id="combo-display"><span class="micro-label">MULTIPLIER</span><strong id="combo">×1</strong><div class="combo-track"><i id="combo-fill"></i></div></div>
    <div class="roll-status"><span class="micro-label">AIR BARREL ROLL</span><strong id="roll-ready">TAKE OFF</strong><div class="combo-track"><i id="roll-fill"></i></div></div>
    <div class="event-toast" id="event-toast" role="status"></div>
    <div class="pickup-effects" id="pickup-effects"></div>
    <div class="bottom-hud"><div class="speed-display"><strong id="speed">158</strong><div><span>KM/H</span><b id="drive-mode">ELECTRIC DRIVE</b></div><div class="speed-bars">${'<i></i>'.repeat(16)}</div></div><div class="air-display"><div><span>${icon('up')} THRUSTER ENERGY</span><strong id="air-number">100<span>%</span></strong></div><div class="air-track"><i id="air-fill"></i></div><p><kbd>SPACE</kbd> HOLD TO FLY <span id="altitude">GROUND LEVEL</span></p></div></div>
    <div class="game-key-hint"><kbd>W</kbd> BOOST <span>/</span> <kbd>S</kbd> BRAKE · DIVE <span>/</span> <kbd>Q</kbd> <kbd>E</kbd> AIR ROLL</div>
  </section>

  <div class="touch-controls" id="touch-controls" hidden>
    <div class="touch-steering"><button data-control="left" aria-label="Steer left">${icon('left')}</button><button data-control="right" aria-label="Steer right">${icon('right')}</button></div>
    <div class="touch-actions"><button data-control="rollLeft" aria-label="Roll left">${icon('roll')}<span>ROLL L</span></button><button data-control="dive" aria-label="Brake or dive">${icon('down')}<span>BRAKE</span></button><button data-control="rollRight" aria-label="Roll right">${icon('roll')}<span>ROLL R</span></button><button class="touch-fly" data-control="fly" aria-label="Hold to fly">${icon('up')}<span>FLY</span></button><button data-control="accelerate" aria-label="Boost">${icon('bolt')}<span>BOOST</span></button></div>
  </div>
  <div class="impact-flash" id="impact-flash" aria-hidden="true"></div>
  <div class="crash-loader" id="crash-loader" role="status" aria-live="polite" aria-hidden="true">
    <div class="crash-loader-head">
      <span class="crash-spinner" aria-hidden="true"></span>
      <div class="crash-loader-copy">
        <span class="crash-loader-title">IMPACT SEQUENCE</span>
        <b id="crash-loader-stage">PREPARING ASSETS</b>
      </div>
      <strong class="crash-loader-pct" id="crash-loader-pct">0%</strong>
    </div>
    <div class="crash-loader-track"><i id="crash-loader-fill"></i></div>
  </div>

  <dialog id="help-dialog" class="panel-dialog help-dialog">
    <button class="dialog-close icon-button" aria-label="Close how to play">${icon('close')}</button>
    <div class="eyebrow">DRIVER’S MANUAL / 01</div><h2>NO TRAFFIC.<br><em>JUST POSSIBILITIES.</em></h2><p class="dialog-intro">Go further. Get closer. Take the scenic route above it all.</p>
    <div class="manual-grid"><div><span>01</span><h3>FIND YOUR LINE</h3><p>Use <kbd>A</kbd> <kbd>D</kbd> or arrow keys to steer across lanes. Hold <kbd>W</kbd> or <kbd>SHIFT</kbd> to boost, and hold <kbd>S</kbd> or <kbd>↓</kbd> to brake on the road.</p></div><div><span>02</span><h3>LEAVE THE ROAD</h3><p>Tap <kbd>SPACE</kbd> to hop. Hold it to fly. Release to descend, or hold <kbd>S</kbd> to air-brake and dive. Energy refills on the ground.</p></div><div><span>03</span><h3>MAKE IT A CLOSE CALL</h3><p><kbd>Q</kbd> <kbd>E</kbd> barrel roll through danger while airborne. Chain near misses and collect bolts to build your score.</p></div><div><span>04</span><h3>GO THE EXTRA MILE</h3><p>Collect air, shields, magnets, double points and rockets. Choose Normal, Two-way or Opposite roads and Easy, Medium or Hard in run setup. Watch for flying barricades and their downward boosters.</p></div></div>
    <p class="gesture-help">ON TOUCH: swipe to steer, hold the scene to fly, swipe down to dive, and double-tap in the air to barrel roll. The on-screen buttons work together, too.</p>
    <div class="manual-note"><span>${icon('shield')} AIR ROLL = BRIEF COLLISION PROTECTION</span><span><kbd>ESC</kbd> PAUSE &nbsp; <kbd>M</kbd> SOUND</span></div>
    <button class="primary-button dialog-close"><span>GOT IT. LET’S GO.</span>${icon('arrow')}</button>
  </dialog>

  <dialog id="settings-dialog" class="panel-dialog settings-dialog"><button class="dialog-close icon-button" aria-label="Close settings">${icon('close')}</button><div class="eyebrow">TUNE YOUR EXPERIENCE</div><h2>THE DETAILS<br><em>MATTER.</em></h2><div class="setting-row"><div><h3>SOUND</h3><p>Engine, soundtrack and the wind.</p></div><button class="toggle-button" id="sound-setting" role="switch" aria-checked="true">ON <i></i></button></div><div class="setting-row"><div><h3>GRAPHICS</h3><p>Find your balance of detail and speed.</p></div><select id="quality" aria-label="Graphics quality"><option value="high">HIGH QUALITY</option><option value="performance">PERFORMANCE</option></select></div><div class="settings-note">Your road, difficulty, records, car and paint choices are saved on this device.<br>Three machines: the Roadster (2026), an original procedural build, plus the Rush Original and the Aero GT concept.</div><button class="text-button" data-open="credits">VIEW ASSET CREDITS ${icon('arrow')}</button></dialog>

  <dialog id="credits-dialog" class="panel-dialog credits-dialog"><button class="dialog-close icon-button" aria-label="Close credits">${icon('close')}</button><div class="eyebrow">UNDER THE HOOD</div><h2>GOOD COMPANY.</h2><p>The Roadster (2026) is an original procedural model built for Roaster Sim in tools/roadster. It uses no third-party assets, so no outside license applies.</p><p>Inspired by Roadster Rush. The Rush Original car, traffic, billboards, soundtrack, voices and Inter font were copied from the public reference at your request.</p><a href="https://roadster-rush.ai.studio/" target="_blank" rel="noopener noreferrer">Roadster Rush reference ${icon('arrow')}</a><p>Aero GT uses CarConcept by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, licensed CC BY 4.0. Paint and license plate materials modified.</p><a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" target="_blank" rel="noopener noreferrer">CarConcept / Khronos ${icon('arrow')}</a><p>Venice Sunset HDR by Greg Zaal / Poly Haven, CC0. Manrope and Space Grotesk fonts under SIL OFL. Built with Three.js.</p><a href="https://polyhaven.com/a/venice_sunset" target="_blank" rel="noopener noreferrer">Poly Haven ${icon('arrow')}</a></dialog>

  <dialog id="run-setup-dialog" class="panel-dialog run-setup-dialog" aria-labelledby="run-setup-title" aria-describedby="run-setup-note">
    <button class="icon-button setup-close" id="setup-close" aria-label="Close run setup">${icon('close')}</button>
    <div class="eyebrow"><span class="status-dot"></span> BEFORE THE THRUSTERS</div>
    <h2 id="run-setup-title">CHOOSE YOUR <em>ROAD.</em></h2>
    <p id="run-setup-note">Find your rhythm, or test your limits. Every road and difficulty keeps its own records.</p>
    <form id="run-setup-form">
      <fieldset class="setup-field"><legend><span>01</span> ROAD MODE</legend><div class="road-choices">
        ${ROAD_MODES.map((mode) => `<label class="road-choice"><input type="radio" name="road-mode" value="${mode.id}"><span class="road-preview" data-preview="${mode.id}" aria-hidden="true"></span><span class="choice-title">${mode.label}<b data-lane-label="${mode.id}"></b></span><span class="choice-description" data-mode-description="${mode.id}"></span><span class="choice-check" aria-hidden="true">✓</span></label>`).join('')}
      </div></fieldset>
      <fieldset class="setup-field lane-field"><legend><span>02</span> TOTAL LANES</legend><div class="lane-choices">${LANE_COUNTS.map((count) => `<label class="lane-choice"><input type="radio" name="lane-count" value="${count}"><span>${count}</span></label>`).join('')}</div><p class="lane-explanation" id="lane-explanation">Total lanes across the entire road.</p></fieldset>
      <fieldset class="setup-field"><legend><span>03</span> DIFFICULTY</legend><div class="difficulty-choices">
        ${DIFFICULTIES.map((difficulty) => `<label class="difficulty-choice"><input type="radio" name="difficulty" value="${difficulty.id}"><span class="choice-title">${difficulty.label}<b>×${difficulty.scoreMultiplier} SCORE</b></span><span class="difficulty-stats">${Math.round(difficulty.cruiseSpeed * 3.6)} KM/H CRUISE · ${difficulty.flightDrain}% AIR/S</span><span class="choice-description">${difficulty.description}</span><span class="choice-check" aria-hidden="true">✓</span></label>`).join('')}
      </div></fieldset>
      <div class="setup-summary" aria-live="polite"><div><span class="micro-label" id="setup-record-label"></span><strong id="setup-best"></strong></div><div><span class="micro-label">FURTHEST RUN</span><strong id="setup-distance"></strong></div><p id="setup-run-count"></p></div>
      <div class="setup-actions"><button class="text-button" type="button" id="setup-cancel">BACK TO SHOWROOM</button><button class="primary-button" type="submit"><span>START RUN</span>${icon('arrow')}</button></div>
    </form>
  </dialog>

  <dialog id="pause-dialog" class="panel-dialog run-dialog"><div class="eyebrow"><span class="status-dot"></span> TAKE A BREATHER</div><h2>THE ROAD<br><em>CAN WAIT.</em></h2><p>Your run is right where you left it.</p><p class="run-profile-label" id="pause-run-label"></p><button class="primary-button" id="resume"><span>BACK TO THE DRIVE</span>${icon('arrow')}</button><button class="secondary-button" id="restart">START A FRESH RUN</button><button class="text-button" id="pause-home">BACK TO SHOWROOM</button></dialog>

  <dialog id="results-dialog" class="panel-dialog run-dialog results-dialog"><div class="eyebrow" id="result-eyebrow">ONE FOR THE BOOKS</div><h2>WHAT<br><em>A RIDE.</em></h2><p class="run-profile-label" id="result-run-label"></p><span class="micro-label">FINAL SCORE</span><strong class="result-score" id="result-score">000000</strong><div class="result-stats"><div><span>DISTANCE</span><strong id="result-distance">0.00 <small>KM</small></strong></div><div><span>BOLTS</span><strong id="result-bolts">0</strong></div><div><span>NEAR MISSES</span><strong id="result-near">0</strong></div></div><p class="result-best" id="result-best"></p><button class="primary-button" id="retry"><span>ONE MORE RUN</span>${icon('arrow')}</button><button class="text-button" id="result-home">BACK TO SHOWROOM</button></dialog>
  <div class="fatal-error" id="fatal-error" hidden><div class="eyebrow">A QUICK PIT STOP</div><h2>3D COULDN’T START.</h2><p>Your browser couldn’t create a WebGL context. Enable hardware acceleration or try a WebGL-capable browser.</p><button class="primary-button" onclick="location.reload()">TRY AGAIN</button></div>
`;

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const sim = new Simulation(undefined, prefs.runOptions);
const audio = new GameAudio();
let scene: GameRenderer;
try {
  scene = new GameRenderer($('#scene'));
} catch (error) {
  $('#fatal-error').hidden = false;
  console.error('WebGL initialization failed', error);
  throw error;
}
scene.setQuality(prefs.quality);
/** The car whose model is on screen, the one being fetched, and one that just failed to load. */
let shownCar: CarId | null = null;
let loadingCar: CarId | null = prefs.car;
let failedCar: CarId | null = null;
let announceCar = false;
let statusTimeout: ReturnType<typeof setTimeout> | undefined;
scene.onModelLoaded = (path) => carLoaded(path);
scene.onModelError = (path) => carFailed(path);
scene.setLook(prefs.looks[prefs.car]);
void scene.loadCar(carById(prefs.car).model);

const assetPath = (path: string) => `${import.meta.env.BASE_URL}assets/reference/audio/${path}`;
const music = new Audio(assetPath('music/run.mp3'));
music.loop = true;
music.volume = 0.19;
music.preload = 'none';
const voice = new Audio();
voice.volume = 0.42;
voice.preload = 'none';
let lastVoice = 0,
  lowAirAnnounced = false;
let audioStarted = false;
let currentTrack: 'title' | 'run' | 'rocket' = 'run';
let peakCombo = 1;
const voiceUses = new Map<string, number>();
function unlockAudio() {
  audioStarted = true;
  void audio.unlock();
}
function track(name: typeof currentTrack, reset = false) {
  if (currentTrack !== name) {
    currentTrack = name;
    music.src = assetPath(`music/${name}.mp3`);
  }
  if (reset) music.currentTime = 0;
  if (prefs.sound && audioStarted) void music.play().catch(() => {});
}
const crashVoiceCache = new Map<string, string>();
const speak = (name: string, force = false) => {
  if (!prefs.sound || (!force && performance.now() - lastVoice < 5500)) return;
  lastVoice = performance.now();
  const count = ['start', 'closeCall', 'combo', 'roll', 'crash'].includes(name) ? 2 : 1;
  const use = voiceUses.get(name) ?? 0;
  voiceUses.set(name, use + 1);
  const clipKey = `voice/${name}_${use % count}.mp3`;
  voice.src = crashVoiceCache.get(clipKey) ?? assetPath(clipKey);
  void voice.play().catch(() => {});
};

const preloadCrashVoiceClips = async () => {
  await Promise.all(
    ['voice/crash_0.mp3', 'voice/crash_1.mp3'].map(async (clipKey) => {
      if (crashVoiceCache.has(clipKey)) return;
      const response = await fetch(assetPath(clipKey));
      if (!response.ok) return;
      const blob = await response.blob();
      crashVoiceCache.set(clipKey, URL.createObjectURL(blob));
    }),
  );
};

const nextAnimationFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });

const crashPreloader = new CrashAssetPreloader(
  [
    {
      id: 'textures',
      label: 'UPLOADING CRASH TEXTURES',
      weight: 25,
      run: () => scene.preloadCrashTextures(),
    },
    {
      id: 'audio',
      label: 'BUFFERING IMPACT AUDIO',
      weight: 20,
      run: preloadCrashVoiceClips,
    },
    {
      id: 'shaders',
      label: 'COMPILING CRASH SHADERS',
      weight: 35,
      run: () => scene.preloadCrashShaders(),
    },
    {
      id: 'gpu-pass',
      label: 'WARMING SPRITES & DEBRIS',
      weight: 20,
      run: () => scene.preloadCrashGpuPass(),
    },
  ],
  {
    backgroundYield: () =>
      new Promise<void>((resolve) => {
        setTimeout(() => requestAnimationFrame(() => resolve()), 40);
      }),
    priorityYield: nextAnimationFrame,
  },
);

let crashLoaderHideTimer: ReturnType<typeof setTimeout> | undefined;
function syncCrashLoader(snap: CrashPreloadSnapshot) {
  const pct = Math.round(snap.progress * 100);
  const loader = $('#crash-loader');
  $('#crash-loader-stage').textContent = snap.ready ? 'IMPACT READY' : snap.stageLabel;
  $('#crash-loader-pct').textContent = `${pct}%`;
  $('#crash-loader-fill').style.transform = `scaleX(${Math.max(0.06, snap.progress)})`;
  loader.classList.toggle('ready', snap.ready);
  document.body.dataset.crashPreload = snap.status;
  document.body.dataset.crashPreloadPct = String(pct);
}
function hideCrashLoader() {
  if (crashLoaderHideTimer) {
    clearTimeout(crashLoaderHideTimer);
    crashLoaderHideTimer = undefined;
  }
  const loader = $('#crash-loader');
  loader.classList.remove('active');
  loader.setAttribute('aria-hidden', 'true');
}
function showCrashLoader() {
  if (crashLoaderHideTimer) {
    clearTimeout(crashLoaderHideTimer);
    crashLoaderHideTimer = undefined;
  }
  const loader = $('#crash-loader');
  syncCrashLoader(crashPreloader.snapshot());
  loader.classList.add('active');
  loader.setAttribute('aria-hidden', 'false');
}
crashPreloader.subscribe(syncCrashLoader);

const keys = new Set<string>();
const pointers = new Map<number, keyof Controls>();
const gestures = new GestureInput();
let panel: MenuPanel = 'drive';
let garageDrawer: GarageDrawer = 'none';
/** The menu panel a run was launched from, restored when the driver heads back. */
let runPanel: MenuPanel = 'drive';
let lastStatus = sim.state.status;
let toastUntil = 0;
let resultsShown = false;
let showroomDrag: { id: number; x: number; time: number } | null = null;
function endShowroomDrag() {
  if (!showroomDrag) return;
  // Holding still before letting go should not fling the car.
  if (performance.now() - showroomDrag.time > 90) scene.dragMenuYaw(0);
  showroomDrag = null;
  scene.releaseMenuYaw();
  document.body.classList.remove('spinning');
}
const clearInput = () => {
  endShowroomDrag();
  keys.clear();
  pointers.clear();
  gestures.reset();
  document.querySelectorAll('.pressed').forEach((el) => el.classList.remove('pressed'));
};
const anyDialog = () => document.querySelector('dialog[open]') !== null;
const closeDialogs = () =>
  document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((dialog) => dialog.close());
const number = (value: number) => Math.floor(value).toString().padStart(6, '0');
function refreshRecords() {
  const record = runRecordFor(prefs.runRecords, prefs.runOptions);
  $('#menu-best').textContent = number(record.bestScore);
  $('#menu-distance').textContent = (record.bestDistance / 1000).toFixed(2);
  $('#menu-run-label').textContent = runLabel(prefs.runOptions).toUpperCase();
}

let setupReturnFocus: HTMLElement | null = null;
function refreshRunSetup() {
  const options = sanitizeRunOptions(prefs.runOptions);
  for (const input of document.querySelectorAll<HTMLInputElement>(
    '#run-setup-form input[name="road-mode"]',
  ))
    input.checked = input.value === prefs.runOptions.mode;
  for (const input of document.querySelectorAll<HTMLInputElement>(
    '#run-setup-form input[name="difficulty"]',
  ))
    input.checked = input.value === prefs.runOptions.difficulty;
  for (const input of document.querySelectorAll<HTMLInputElement>(
    '#run-setup-form input[name="lane-count"]',
  )) {
    input.disabled = options.mode === 'two-way' && input.value === '1';
    input.checked = Number(input.value) === options.laneCount;
  }
  for (const mode of ROAD_MODES) {
    const road = roadFor(mode.id, options.laneCount);
    $(`[data-preview="${mode.id}"]`).innerHTML = road.lanes
      .map((lane) => {
        const oncoming = directionForLane(mode.id, lane) === -1;
        return `<i${oncoming ? ' class="oncoming"' : ''}>${oncoming ? '↓' : '↑'}</i>`;
      })
      .join('');
    $(`[data-lane-label="${mode.id}"]`).textContent =
      `${road.lanes.length} LANE${road.lanes.length === 1 ? '' : 'S'}`;
    $(`[data-mode-description="${mode.id}"]`).textContent = road.description;
  }
  const road = roadFor(options.mode, options.laneCount);
  const oncoming = road.lanes.filter((lane) => directionForLane(options.mode, lane) === -1).length;
  $('#lane-explanation').textContent =
    options.mode === 'two-way'
      ? `${options.laneCount} total lanes: ${oncoming} oncoming on the left + ${options.laneCount - oncoming} travelling with you. Two-way needs at least two lanes.`
      : `${options.laneCount} total lane${options.laneCount === 1 ? '' : 's'}, ${options.mode === 'opposite' ? 'all oncoming' : 'all travelling with you'}.`;
  if (options.laneCount === 2)
    $('#lane-explanation').textContent +=
      ' Two narrow lanes — flight may be needed when traffic meets.';
  else if (options.laneCount === 1)
    $('#lane-explanation').textContent += ' Use flight to clear traffic.';
  const record = runRecordFor(prefs.runRecords, prefs.runOptions);
  $('#setup-record-label').textContent = `${runLabel(prefs.runOptions).toUpperCase()} / BEST`;
  $('#setup-best').textContent = `${number(record.bestScore)} PTS`;
  $('#setup-distance').textContent = `${(record.bestDistance / 1000).toFixed(2)} KM`;
  $('#setup-run-count').textContent = record.runs
    ? `${record.runs} COMPLETED RUN${record.runs === 1 ? '' : 'S'} ON THIS SETUP`
    : 'A NEW ROAD. YOUR FIRST RECORD IS WAITING.';
}
function openRunSetup() {
  if (sim.state.status !== 'menu') return;
  setupReturnFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : $('#start');
  refreshRunSetup();
  showDialog('run-setup');
  $<HTMLInputElement>('#run-setup-form input[name="road-mode"]:checked').focus();
}
function closeRunSetup() {
  $<HTMLDialogElement>('#run-setup-dialog').close();
  setupReturnFocus?.focus({ preventScroll: true });
}
/** Marks the matching radios checked and gives the group one tab stop (roving tabindex). */
function syncRadios(group: ParentNode, checked: (el: HTMLButtonElement) => boolean) {
  const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  let stop = radios.find((el) => !el.disabled && checked(el));
  stop ??= radios.find((el) => !el.disabled);
  for (const el of radios) {
    el.setAttribute('aria-checked', String(checked(el)));
    el.tabIndex = el === stop ? 0 : -1;
  }
}
/** Arrow keys, Home and End move through a radio group (or tab list) and select as they go. */
function arrowKeys(group: HTMLElement, role: 'radio' | 'tab') {
  const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  group.addEventListener('keydown', (event) => {
    if (!(event.key in steps) && event.key !== 'Home' && event.key !== 'End') return;
    const items = [...group.querySelectorAll<HTMLButtonElement>(`[role="${role}"]:not(:disabled)`)];
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (Math.max(current, 0) + steps[event.key] + items.length) % items.length;
    items[next].focus();
    items[next].click();
  });
}
const sameColor = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();
function setDockStatus(kind: '' | 'loading' | 'error', text = '') {
  const status = $('#dock-status');
  status.dataset.kind = kind;
  status.textContent = text;
  document.body.classList.toggle('car-loading', kind === 'loading');
}
function announce(message: string) {
  // Clear first so repeating the same message is still read out.
  $('#car-live').textContent = '';
  requestAnimationFrame(() => ($('#car-live').textContent = message));
}
let infoCar: CarId | null = null;
function refreshShowroom() {
  const car = carById(prefs.car);
  const look = prefs.looks[car.id];
  const track = $('#car-track');
  syncRadios(track, (el) => el.dataset.car === car.id);
  track.querySelectorAll<HTMLElement>('[data-car]').forEach((el) => {
    el.classList.toggle('loading', el.dataset.car === loadingCar);
    el.classList.toggle('failed', el.dataset.car === failedCar);
  });
  // Car info panel: class badge, name, rank and segmented stat bars.
  if (infoCar !== car.id) {
    $('#ci-tier').innerHTML = tierBadge(car.tier);
    $('#ci-class').textContent = `CLASS ${car.tier}`;
    $('#ci-stars').innerHTML = stars(car.stars);
    $('#ci-stars-text').textContent = `${car.stars} of 5 stars`;
    $('#ci-name').innerHTML = `<span>${car.name}</span>`;
    $('#ci-name').toggleAttribute('data-long', longName(car) !== '');
    $('#ci-trim').textContent = car.trim;
    $('#ci-tagline').textContent = car.tagline;
    $('#ci-rank').textContent = String(car.rating);
    for (const { key, decimals } of STAT_ROWS) {
      const row = $(`.stat-row[data-stat="${key}"]`);
      row.querySelector('b')!.textContent = car.stats[key].toFixed(decimals);
      const lit = litSegments(statFraction(key, car.stats[key]), SEGMENTS);
      row.querySelectorAll('.seg-bar i').forEach((el, i) => el.classList.toggle('on', i < lit));
    }
    $('#car-info').dataset.tier = car.tier;
    // Restart the entry animation for the newly selected car.
    $('#car-info').classList.remove('swap');
    void $('#car-info').offsetWidth;
    $('#car-info').classList.add('swap');
    infoCar = car.id;
  }
  // Paint: body swatches, finish dropdown, rim designs and rim colours.
  document
    .querySelectorAll<HTMLElement>('.swatches[role="radiogroup"]:not(#rim-swatches)')
    .forEach((group) => syncRadios(group, (el) => sameColor(el.dataset.body, look.body)));
  const finishSelect = $<HTMLSelectElement>('#finish-select');
  if (finishSelect.value !== look.finish) finishSelect.value = look.finish;
  $('#finish-preview-dot').dataset.finish = look.finish;
  const activeRimDesign = look.rimDesign ?? 'stock';
  syncRadios($('#rim-designs'), (el) => el.dataset.rimDesign === activeRimDesign);
  syncRadios($('#rim-swatches'), (el) => sameColor(el.dataset.rim, look.rim));
  const bodyName = colorName(look.body).toUpperCase();
  const finish = FINISHES.find(({ id }) => id === look.finish)!;
  const rimStyleName = rimDesignLabel(activeRimDesign);
  // Paint picked while the next car is still on its way lands with it, so say so.
  const pending = loadingCar === car.id && shownCar !== null;
  $('#body-name').textContent = bodyName;
  $('#finish-name').textContent = finish.label;
  $('#rim-design-name').textContent = rimStyleName;
  $('#rim-name').textContent = car.rims ? colorName(look.rim, RIM_COLORS).toUpperCase() : 'N/A';
  // Swatches, finish previews and toolbar chips show the car's live body & rim finish.
  const rimColorLabel = car.rims ? colorName(look.rim, RIM_COLORS).toUpperCase() : 'BAKED';
  const rimSummary =
    activeRimDesign === 'stock' ? rimColorLabel : `${rimStyleName} · ${rimColorLabel}`;
  document.body.style.setProperty('--factory', car.factoryHex);
  const paintShop = $('.paint-shop');
  paintShop.style.setProperty('--paint', shownBody(look, car));
  paintShop.style.setProperty('--rim-paint', look.rim === FACTORY ? '#b8bec8' : look.rim);
  $('#toggle-paint-label').textContent = car.tintOnly ? 'TINT' : 'PAINT';
  $('#toggle-paint-sub').textContent = `${bodyName} · ${finish.label}`;
  $('#toggle-rim-sub').textContent = rimSummary;
  $('#shop-car').textContent = `/ ${car.name} ${car.trim}`;
  $('#shop-summary').textContent = lookSummary(look);
  $('#shop-spec-label').textContent = pending
    ? `APPLIES WHEN ${car.name} ARRIVES`
    : car.tintOnly
      ? 'CURRENT TINT'
      : 'CURRENT SPEC';
  $('#shop-rim').textContent = car.rims ? `RIMS · ${rimSummary}` : 'RIMS · BAKED IN';
  $('#body-kind').textContent = car.tintOnly ? 'TINT' : 'COLOUR';
  $('#tint-note').hidden = !car.tintOnly;
  const rimGroup = $('#rim-swatches');
  rimGroup.setAttribute('aria-disabled', String(!car.rims));
  rimGroup.querySelectorAll<HTMLButtonElement>('button').forEach((el) => (el.disabled = !car.rims));
  syncRadios(rimGroup, (el) => sameColor(el.dataset.rim, look.rim));
  $('#rim-note').hidden = car.rims;
  $('#rim-note').textContent = car.rims
    ? ''
    : `THE ${car.name}'S WHEELS ARE PART OF ITS BAKED BODY, SO THERE IS NO SEPARATE RIM TO PAINT.`;
  // aria-disabled rather than disabled, so keyboard focus stays on the button after a reset.
  $('#paint-reset').setAttribute('aria-disabled', String(isDefaultLook(look, car)));
}
function setGarageDrawer(next: GarageDrawer) {
  garageDrawer = next;
  const open = next !== 'none';
  document.body.dataset.drawer = next;
  $('#shop-drawer').hidden = !open;
  $('#pane-body').hidden = next !== 'paint';
  $('#pane-rims').hidden = next !== 'rims';
  $('#toggle-paint').setAttribute('aria-expanded', String(next === 'paint'));
  $('#toggle-rims').setAttribute('aria-expanded', String(next === 'rims'));
  scene.setShowroomFocus(
    panel === 'garage' ? garageFocusForDrawer(next) : 'car',
    panel === 'garage' && open,
  );
}
/** Paint changes apply live and are remembered per car. */
function updateLook(change: Partial<CarLook>) {
  const car = carById(prefs.car);
  prefs.looks[car.id] = sanitizeLook({ ...prefs.looks[car.id], ...change }, car);
  // While another model is still loading, the outgoing car keeps its own paint.
  if (!loadingCar) scene.setLook(prefs.looks[car.id]);
  save();
  refreshShowroom();
  audio.play('click');
}
function selectCar(id: CarId) {
  const car = carById(id);
  if (car.id === prefs.car && (loadingCar === car.id || shownCar === car.id)) return;
  prefs.car = car.id;
  save();
  loadingCar = car.id;
  failedCar = null;
  announceCar = true;
  if (statusTimeout) clearTimeout(statusTimeout);
  setDockStatus('loading', `LOADING ${car.name}`);
  $('#stage-loader-name').textContent = car.name;
  audio.play('click');
  refreshShowroom();
  scrollCardIntoView(car.id);
  void scene.loadCar(car.model);
}
function carLoaded(path: string) {
  const car = carById(prefs.car);
  if (path !== car.model) return;
  // Paint the new model as it lands, so the outgoing car never wears the incoming look.
  scene.setLook(prefs.looks[car.id]);
  shownCar = car.id;
  loadingCar = null;
  if ($('#dock-status').dataset.kind === 'loading') setDockStatus('');
  document.body.classList.remove('car-loading');
  if (announceCar)
    announce(`${car.name} ${car.trim} ready. Class ${car.tier}, rank ${car.rating}.`);
  announceCar = false;
  refreshShowroom();
}
function carFailed(path: string) {
  const failed = carById(prefs.car);
  if (path !== failed.model) return;
  loadingCar = null;
  failedCar = failed.id;
  announceCar = false;
  // Back to the car on screen; on a failed first load, to the default car (already cached).
  const fallbackId =
    shownCar && shownCar !== failed.id ? shownCar : failed.id !== CARS[0].id ? CARS[0].id : null;
  const fallback = fallbackId ? carById(fallbackId) : null;
  const message = fallback
    ? `${failed.name} UNAVAILABLE · BACK IN ${fallback.name}`
    : `${failed.name} UNAVAILABLE`;
  setDockStatus('error', message);
  announce(
    `${failed.name} ${failed.trim} could not be loaded.${fallback ? ` ${shownCar ? 'Staying in' : 'Switching to'} ${fallback.name} ${fallback.trim}.` : ''}`,
  );
  if (fallback) {
    prefs.car = fallback.id;
    save();
    scene.setLook(prefs.looks[fallback.id]);
    if (!shownCar) {
      // Nothing is on screen yet, so the fallback is still a load to wait for.
      loadingCar = fallback.id;
      $('#stage-loader-name').textContent = fallback.name;
      document.body.classList.add('car-loading');
    }
    void scene.loadCar(fallback.model);
  }
  refreshShowroom();
  if (statusTimeout) clearTimeout(statusTimeout);
  statusTimeout = setTimeout(() => {
    failedCar = null;
    if ($('#dock-status').dataset.kind === 'error') setDockStatus('');
    refreshShowroom();
  }, 4500);
}
function scrollCardIntoView(id: CarId) {
  const track = $('#car-track');
  const card = track.querySelector<HTMLElement>(`[data-car="${id}"]`);
  if (!card || track.scrollWidth <= track.clientWidth) return;
  // The track is positioned, so offsetLeft is the card's place within its scrolling content.
  const left = card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2;
  track.scrollTo({
    left,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
}
function syncVisibility() {
  const mode = sim.state.status === 'menu' ? 'menu' : 'playing';
  const vis = panelVisibility(mode, panel);
  $('#drive-panel').hidden = !vis.showDriveHero;
  $('#garage-panel').hidden = !vis.showGaragePaint;
  $('#showroom-dock').hidden = !vis.showCarSelector;
  $('#car-info').hidden = !vis.showCarSpecs;
  $('#landing-hint').hidden = !vis.showLandingHint;
  document.body.dataset.mode = mode;
  document.body.dataset.panel = panel;
  document.body.dataset.state = bodyStateFor(sim.state.status);
}
function setPanel(next: MenuPanel) {
  panel = next;
  syncVisibility();
  document
    .querySelectorAll<HTMLElement>('[data-panel]')
    .forEach((el) => el.classList.toggle('active', el.dataset.panel === next));
  // Always enter the Garage with the full unobstructed 3D showroom view first.
  setGarageDrawer('none');
  if (next === 'garage') requestAnimationFrame(() => scrollCardIntoView(prefs.car));
}
function setSound(enabled: boolean) {
  prefs.sound = enabled;
  audio.setEnabled(enabled);
  save();
  $('#sound').innerHTML = icon(enabled ? 'sound' : 'mute');
  $('#sound').setAttribute('aria-label', enabled ? 'Mute sound' : 'Enable sound');
  $('#sound-setting').setAttribute('aria-checked', String(enabled));
  $('#sound-setting').innerHTML = `${enabled ? 'ON' : 'OFF'} <i></i>`;
  if (!enabled) {
    music.pause();
    voice.pause();
  } else if (sim.state.status === 'playing') {
    unlockAudio();
    track(sim.state.rocket > 0 ? 'rocket' : 'run');
  } else if (sim.state.status === 'menu' && audioStarted) {
    track('title');
  }
}
function startRun() {
  if (sim.state.status === 'menu') runPanel = panel;
  resultsShown = false;
  hideCrashLoader();
  closeDialogs();
  clearInput();
  sim.start(sim.state.status === 'menu' ? prefs.runOptions : sim.state.options);
  $('#hud-run-label').textContent = runLabel(sim.state.options).toUpperCase();
  $('#pause-run-label').textContent = runLabel(sim.state.options).toUpperCase();
  lastStatus = 'playing';
  lowAirAnnounced = false;
  peakCombo = 1;
  syncVisibility();
  $('#hud').hidden = false;
  $('#touch-controls').hidden = false;
  $('#scene').focus({ preventScroll: true });
  unlockAudio();
  audio.play('start');
  if (prefs.sound) {
    track('run', true);
    speak('start', true);
  }
  toast(runLabel(sim.state.options).toUpperCase(), 'PACIFIC COAST / ENDLESS RUN');
}
function pauseRun() {
  if (sim.state.status !== 'playing') return;
  sim.pause();
  clearInput();
  music.pause();
  audio.update(0, false, false);
  document.body.dataset.state = bodyStateFor(sim.state.status);
  $<HTMLDialogElement>('#pause-dialog').showModal();
}
function resumeRun() {
  closeDialogs();
  clearInput();
  sim.resume();
  document.body.dataset.state = bodyStateFor(sim.state.status);
  $('#scene').focus({ preventScroll: true });
  if (prefs.sound) void music.play().catch(() => {});
}
function goHome() {
  resultsShown = false;
  hideCrashLoader();
  closeDialogs();
  clearInput();
  sim.menu();
  lastStatus = 'menu';
  music.pause();
  voice.pause();
  if (prefs.sound && audioStarted) track('title');
  $('#hud').hidden = true;
  $('#touch-controls').hidden = true;
  setPanel(runPanel);
  refreshRecords();
  $(runPanel === 'garage' ? '#garage-start' : '#start').focus({ preventScroll: true });
}
function showDialog(name: string) {
  audio.play('click');
  if (sim.state.status === 'playing') {
    sim.pause();
    clearInput();
    music.pause();
  }
  closeDialogs();
  $<HTMLDialogElement>(`#${name}-dialog`).showModal();
}
function toast(title: string, subtitle = '') {
  $('#event-toast').innerHTML =
    `<span>${title}</span>${subtitle ? `<small>${subtitle}</small>` : ''}`;
  $('#event-toast').classList.remove('show');
  void $('#event-toast').offsetWidth;
  $('#event-toast').classList.add('show');
  toastUntil = performance.now() + 2000;
}
function crash() {
  clearInput();
  music.pause();
  document.body.dataset.state = bodyStateFor(sim.state.status);
  const alreadyReady = crashPreloader.snapshot().ready;
  showCrashLoader();
  crashPreloader.prioritize();
  void crashPreloader.preload().then(() => {
    if (sim.state.status !== 'crashed') return;
    crashLoaderHideTimer = setTimeout(() => {
      hideCrashLoader();
    }, alreadyReady ? 240 : 180);
  });
  speak('crash', true);
  audio.play('crash');
  $('#impact-flash').classList.add('active');
  setTimeout(() => $('#impact-flash').classList.remove('active'), 320);
  const s = sim.state;
  const previousRecord = runRecordFor(prefs.runRecords, s.options);
  const newBest = s.score > previousRecord.bestScore;
  prefs.runRecords = recordRun(prefs.runRecords, s.options, s);
  prefs.bestScore = Math.max(prefs.bestScore, Math.floor(s.score));
  prefs.bestDistance = Math.max(prefs.bestDistance, s.distance);
  prefs.bolts += s.bolts;
  prefs.runs++;
  save();
  $('#result-eyebrow').textContent = newBest ? 'A NEW PERSONAL BEST' : 'ONE FOR THE BOOKS';
  $('#result-score').textContent = number(s.score);
  $('#result-distance').innerHTML = `${(s.distance / 1000).toFixed(2)} <small>KM</small>`;
  $('#result-bolts').textContent = String(s.bolts);
  $('#result-near').textContent = String(s.nearMisses);
  $('#result-run-label').textContent = runLabel(s.options).toUpperCase();
  $('#result-best').textContent =
    `BEST ${number(runRecordFor(prefs.runRecords, s.options).bestScore)} PTS / PEAK CHAIN ×${peakCombo}`;
  resultsShown = false;
}

$('#start').addEventListener('click', openRunSetup);
$('#open-garage').addEventListener('click', () => {
  audio.play('click');
  setPanel('garage');
});
$('#garage-start').addEventListener('click', openRunSetup);
$('#run-profile').addEventListener('click', openRunSetup);
$('#setup-close').addEventListener('click', closeRunSetup);
$('#setup-cancel').addEventListener('click', closeRunSetup);
$('#run-setup-form').addEventListener('change', () => {
  if (sim.state.status !== 'menu') return;
  const options = sanitizeRunOptions({
    mode: $<HTMLInputElement>('#run-setup-form input[name="road-mode"]:checked').value,
    difficulty: $<HTMLInputElement>('#run-setup-form input[name="difficulty"]:checked').value,
    laneCount: Number(
      $<HTMLInputElement>('#run-setup-form input[name="lane-count"]:checked')?.value ??
        sanitizeRunOptions(prefs.runOptions).laneCount,
    ),
  });
  if (!sim.configure(options)) return;
  prefs.runOptions = options;
  save();
  refreshRecords();
  refreshRunSetup();
});
$('#run-setup-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (sim.state.status === 'menu') startRun();
});
$('#retry').addEventListener('click', startRun);
$('#restart').addEventListener('click', startRun);
$('#pause').addEventListener('click', pauseRun);
$('#resume').addEventListener('click', resumeRun);
$('#pause-home').addEventListener('click', goHome);
$('#result-home').addEventListener('click', goHome);
$('#brand').addEventListener('click', () => {
  if (sim.state.status === 'playing') pauseRun();
  else if (sim.state.status === 'menu') setPanel('drive');
});
$('#sound').addEventListener('click', () => {
  unlockAudio();
  setSound(!prefs.sound);
});
$('#sound-setting').addEventListener('click', () => {
  unlockAudio();
  setSound(!prefs.sound);
});
$('#settings').addEventListener('click', () => showDialog('settings'));
$('#fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    toast('FULLSCREEN UNAVAILABLE', 'CONTINUE IN YOUR BROWSER');
  }
});
document.querySelectorAll<HTMLElement>('[data-panel]').forEach((el) =>
  el.addEventListener('click', () => {
    audio.play('click');
    setPanel(el.dataset.panel as 'drive' | 'garage');
  }),
);
document
  .querySelectorAll<HTMLElement>('[data-open]')
  .forEach((el) => el.addEventListener('click', () => showDialog(el.dataset.open!)));
document.querySelectorAll<HTMLButtonElement>('.dialog-close').forEach((el) =>
  el.addEventListener('click', () => {
    closeDialogs();
    if (sim.state.status === 'paused') $<HTMLDialogElement>('#pause-dialog').showModal();
  }),
);
document.querySelectorAll<HTMLDialogElement>('dialog').forEach((dialog) => {
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (dialog.id === 'results-dialog') goHome();
    else if (sim.state.status === 'paused') resumeRun();
    else if (dialog.id === 'run-setup-dialog') closeRunSetup();
    else dialog.close();
  });
});
// Showroom: car carousel, quick paint and the paint shop.
$('#car-track').addEventListener('click', (event) => {
  const card = (event.target as Element).closest<HTMLElement>('[data-car]');
  if (card) selectCar(carById(card.dataset.car).id);
});
$('#car-prev').addEventListener('click', () => selectCar(adjacentCar(prefs.car, -1)));
$('#car-next').addEventListener('click', () => selectCar(adjacentCar(prefs.car, 1)));
arrowKeys($('#car-track'), 'radio');
document.querySelectorAll<HTMLElement>('[role="radiogroup"]:not(#car-track)').forEach((group) => {
  arrowKeys(group, 'radio');
  group.addEventListener('click', (event) => {
    const el = (event.target as Element).closest<HTMLButtonElement>('[role="radio"]');
    if (!el || el.disabled || el.getAttribute('aria-checked') === 'true') return;
    if (el.dataset.body) updateLook({ body: el.dataset.body });
    else if (el.dataset.rimDesign) updateLook({ rimDesign: el.dataset.rimDesign as RimDesign });
    else if (el.dataset.rim) updateLook({ rim: el.dataset.rim });
  });
});
$('#finish-select').addEventListener('change', (event) => {
  const select = event.currentTarget as HTMLSelectElement;
  updateLook({ finish: select.value as PaintFinish });
});
document
  .querySelectorAll<HTMLButtonElement>('[data-drawer-toggle]')
  .forEach((el) =>
    el.addEventListener('click', () => {
      audio.play('click');
      setGarageDrawer(
        toggleGarageDrawer(garageDrawer, el.dataset.drawerToggle as 'paint' | 'rims'),
      );
    }),
  );
$('#shop-close').addEventListener('click', () => {
  audio.play('click');
  setGarageDrawer('none');
});
$('#paint-reset').addEventListener('click', () => {
  if ($('#paint-reset').getAttribute('aria-disabled') === 'true') return;
  const car = carById(prefs.car);
  updateLook({ ...car.look });
  announce(`${car.name} paint reset to ${lookSummary(car.look).toLowerCase()}.`);
});
$('#ci-toggle').addEventListener('click', () => {
  const open = $('#ci-toggle').getAttribute('aria-expanded') !== 'true';
  $('#ci-toggle').setAttribute('aria-expanded', String(open));
  $('#car-info').dataset.open = String(open);
});
// Keep the info panel parked just above the dock on compact layouts.
new ResizeObserver(() =>
  document.documentElement.style.setProperty(
    '--dock-h',
    `${Math.ceil($('#showroom-dock').getBoundingClientRect().height)}px`,
  ),
).observe($('#showroom-dock'));
$<HTMLSelectElement>('#quality').value = prefs.quality;
$('#quality').addEventListener('change', () => {
  prefs.quality = $<HTMLSelectElement>('#quality').value as Preferences['quality'];
  scene.setQuality(prefs.quality);
  save();
});

const controlCodes: Record<string, keyof Controls> = CONTROL_CODES;
window.addEventListener('keydown', (event) => {
  const interactive =
    event.target instanceof Element && Boolean(event.target.closest('button,select,input,a'));
  const action = keyAction(event.code, sim.state.status, anyDialog(), interactive);
  if (action === 'native') return;
  event.preventDefault();
  if (event.repeat) return;
  switch (action) {
    case 'mute':
      unlockAudio();
      setSound(!prefs.sound);
      break;
    case 'start':
      if (sim.state.status === 'menu') openRunSetup();
      else startRun();
      break;
    case 'pause':
      pauseRun();
      break;
    case 'resume':
      resumeRun();
      break;
    case 'home':
      goHome();
      break;
    case 'close':
      if ($<HTMLDialogElement>('#run-setup-dialog').open) closeRunSetup();
      else if (anyDialog()) closeDialogs();
      else if (panel === 'garage' && garageDrawer !== 'none') setGarageDrawer('none');
      break;
    case 'control':
      keys.add(event.code);
      break;
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
function pauseForFocusLoss() {
  clearInput();
  music.pause();
  voice.pause();
  pauseRun();
}
window.addEventListener('blur', clearInput);
window.addEventListener('focus', () => {
  if (!document.hidden && sim.state.status === 'menu' && prefs.sound && audioStarted)
    track('title');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseForFocusLoss();
});
window.addEventListener('resize', () => {
  scene.resize();
  scrollCardIntoView(prefs.car);
});

const canvas = $<HTMLCanvasElement>('#scene');
canvas.addEventListener('pointerdown', (event) => {
  // In the showroom, dragging the scene spins the car on its turntable.
  if (sim.state.status === 'menu') {
    if (showroomDrag || anyDialog() || !event.isPrimary || event.button !== 0) return;
    if (event.pointerType === 'touch') event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    showroomDrag = { id: event.pointerId, x: event.clientX, time: performance.now() };
    document.body.classList.add('spinning');
    return;
  }
  if (event.pointerType !== 'touch' || sim.state.status !== 'playing') return;
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  gestures.begin(event.pointerId, event.clientX, event.clientY, performance.now());
});
canvas.addEventListener('pointermove', (event) => {
  if (showroomDrag?.id === event.pointerId) {
    const dx = event.clientX - showroomDrag.x;
    if (dx) scene.dragMenuYaw(dx * 0.008);
    showroomDrag.x = event.clientX;
    showroomDrag.time = performance.now();
    return;
  }
  if (event.pointerType !== 'touch') return;
  gestures.move(event.pointerId, event.clientX, event.clientY, performance.now());
});
const releaseShowroom = (event: PointerEvent) => {
  if (showroomDrag?.id !== event.pointerId) return false;
  endShowroomDrag();
  return true;
};
canvas.addEventListener('pointerup', (event) => {
  if (!releaseShowroom(event)) gestures.end(event.pointerId, performance.now());
});
canvas.addEventListener('pointercancel', (event) => {
  if (!releaseShowroom(event)) gestures.cancel(event.pointerId);
});
canvas.addEventListener('lostpointercapture', (event) => {
  if (!releaseShowroom(event)) gestures.cancel(event.pointerId);
});

document.querySelectorAll<HTMLButtonElement>('[data-control]').forEach((button) => {
  button.addEventListener('pointerdown', (event) => {
    if (sim.state.status !== 'playing') return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, button.dataset.control as keyof Controls);
    button.classList.add('pressed');
  });
  const release = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    button.classList.remove('pressed');
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener('contextmenu', (event) => event.preventDefault());
});

function controls(): Controls {
  const result = { ...EMPTY_CONTROLS };
  for (const key of keys) if (controlCodes[key]) result[controlCodes[key]] = true;
  for (const control of pointers.values()) result[control] = true;
  for (const [action, active] of Object.entries(gestures.read(performance.now()))) {
    if (active) result[action as keyof Controls] = true;
  }
  return result;
}
const hud = {
  score: $('#score'),
  distance: $('#distance'),
  bolts: $('#bolts'),
  speed: $('#speed'),
  mode: $('#drive-mode'),
  combo: $('#combo'),
  comboFill: $('#combo-fill'),
  comboDisplay: $('#combo-display'),
  air: $('#air-fill'),
  airNumber: $('#air-number'),
  altitude: $('#altitude'),
  effects: $('#pickup-effects'),
  rollReady: $('#roll-ready'),
  rollFill: $('#roll-fill'),
};
let lastFrame = performance.now(),
  lastHud = 0,
  effectsKey = '';
function frame(now: number) {
  const dt = Math.min((now - lastFrame) / 1000, 0.05);
  lastFrame = now;
  sim.update(dt, controls());
  const s = sim.state;
  if (s.status === 'playing') {
    peakCombo = Math.max(peakCombo, s.combo * (s.double > 0 ? 2 : 1));
    const desiredTrack = s.rocket > 0 ? 'rocket' : 'run';
    if (desiredTrack !== currentTrack) track(desiredTrack);
    for (const event of s.events) {
      if (event.type === 'pickup') {
        audio.play(event.label?.includes('BOLT') ? 'bolt' : 'pickup');
        if (event.label?.includes('ROCKET')) speak('rocket', true);
      }
      if (event.type === 'roll') {
        audio.play('roll');
        speak('roll');
      }
      if (event.type === 'near-miss') {
        audio.play('nearMiss');
        speak('closeCall');
      }
      if (event.type === 'shield') audio.play('pickup');
      if (event.type === 'milestone') {
        audio.play('pickup');
        speak('milestone', true);
      }
      if (event.type === 'combo') speak('combo');
      if (event.type === 'big-air') speak('sky');
      if (event.label && !event.label.includes('BOLT')) toast(event.label);
    }
    if (s.air < 18 && !lowAirAnnounced) {
      speak('airLow');
      lowAirAnnounced = true;
    }
    if (s.air > 40) lowAirAnnounced = false;
  }
  if (s.status === 'crashed' && lastStatus !== 'crashed') crash();
  lastStatus = s.status;
  scene.update(s, dt, panel === 'garage', crashPreloader.snapshot().ready);
  const crashInfo = scene.getCrashTelemetry();
  if (crashInfo.bounceEvents > 0) audio.play('scrape');
  document.body.dataset.crashPhase = crashInfo.phase;
  document.body.dataset.crashBounces = String(crashInfo.bounces);
  if (s.status === 'crashed' && !resultsShown && crashInfo.readyForResults) {
    resultsShown = true;
    $<HTMLDialogElement>('#results-dialog').showModal();
  }
  audio.update(s.status === 'playing' ? s.speed : 0, s.boosting, s.y > 1);
  if (now - lastHud > 65 && s.status !== 'menu') {
    hud.score.textContent = number(s.score);
    hud.distance.textContent = `${(s.distance / 1000).toFixed(2)} KM`;
    hud.bolts.textContent = String(s.bolts);
    hud.speed.textContent = String(Math.round(s.speed * 3.6));
    document.body.dataset.braking = s.braking ? '1' : '0';
    document.body.dataset.steer = s.steer.toFixed(2);
    hud.mode.textContent =
      s.rocket > 0
        ? 'ROCKET ASSIST'
        : s.braking
          ? s.y > 0.8
            ? 'AIR BRAKE'
            : 'BRAKING'
          : s.y > 0.8
            ? 'FLIGHT MODE'
            : s.boosting
              ? 'THRUST ENGAGED'
              : 'ELECTRIC DRIVE';
    hud.combo.textContent = `×${s.combo * (s.double > 0 ? 2 : 1)}`;
    hud.comboFill.style.transform = `scaleX(${Math.min(1, s.comboTimer / 4)})`;
    hud.comboDisplay.classList.toggle('active', s.combo > 1);
    hud.air.style.transform = `scaleX(${s.air / 100})`;
    hud.air.classList.toggle('low', s.air < 20);
    hud.airNumber.innerHTML = `${Math.ceil(s.air)}<span>%</span>`;
    const rollReadiness = sim.getRollReadiness();
    hud.rollReady.textContent =
      rollReadiness === 'grounded'
        ? 'TAKE OFF'
        : rollReadiness === 'low-air'
          ? 'LOW AIR'
          : rollReadiness === 'cooldown'
            ? `${s.rollCooldown.toFixed(1)}s`
            : 'READY';
    hud.rollFill.style.transform = `scaleX(${rollReadiness === 'grounded' || rollReadiness === 'low-air' ? 0 : 1 - Math.min(1, s.rollCooldown / 1.7)})`;
    for (const button of document.querySelectorAll<HTMLElement>(
      '[data-control="rollLeft"],[data-control="rollRight"]',
    ))
      button.classList.toggle('cooling', rollReadiness !== 'ready');
    hud.altitude.textContent = s.y > 0.5 ? `${s.y.toFixed(1)} M ALTITUDE` : 'GROUND LEVEL';
    const speedAmount = Math.floor(
      (s.speed / difficultyFor(s.options.difficulty).rocketSpeed) * 16,
    );
    document
      .querySelectorAll('.speed-bars i')
      .forEach((el, i) => el.classList.toggle('lit', i < speedAmount));
    const activeEffects = (['shield', 'magnet', 'double', 'rocket'] as const).filter(
      (key) => s[key] > 0,
    );
    const nextKey = activeEffects.map((key) => `${key}${Math.ceil(s[key])}`).join();
    if (nextKey !== effectsKey) {
      hud.effects.innerHTML = activeEffects
        .map(
          (key) =>
            `<span>${key === 'double' ? '2× POINTS' : key.toUpperCase()} <b>${Math.ceil(s[key])}s</b></span>`,
        )
        .join('');
      effectsKey = nextKey;
    }
    lastHud = now;
  }
  if (toastUntil && now > toastUntil) {
    $('#event-toast').classList.remove('show');
    toastUntil = 0;
  }
  if (scene.isSoftwareGl) scene.afterDraw(() => requestAnimationFrame(frame));
  else requestAnimationFrame(frame);
}
setPanel('drive');
refreshRecords();
setGarageDrawer('none');
refreshShowroom();
if (loadingCar) {
  setDockStatus('loading', `LOADING ${carById(loadingCar).name}`);
  $('#stage-loader-name').textContent = carById(loadingCar).name;
}
setSound(prefs.sound);
const startParams = new URLSearchParams(window.location.search);
// Preload crash textures, voice clips, shaders, and GPU sprites in the background before any impact occurs.
if (startParams.get('defercrashpreload') !== '1') {
  void crashPreloader.preload();
}
if (startParams.get('autostart') === '1') {
  startRun();
  if (startParams.get('testcrash') === '1') {
    const firstTraffic = sim.state.entities.find((e) => e.kind === 'traffic');
    if (firstTraffic) {
      firstTraffic.lane = sim.state.lane;
      firstTraffic.x = sim.state.x + 0.65;
      firstTraffic.z = -8;
      firstTraffic.speed = 10;
    }
  }
}
requestAnimationFrame(frame);

window.addEventListener('pagehide', () => {
  hideCrashLoader();
  for (const url of crashVoiceCache.values()) URL.revokeObjectURL(url);
  crashVoiceCache.clear();
  music.pause();
  voice.pause();
  audio.dispose();
  scene.dispose();
});
