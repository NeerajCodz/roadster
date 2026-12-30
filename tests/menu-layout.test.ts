import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bodyStateFor,
  garageFocusForDrawer,
  panelVisibility,
  toggleGarageDrawer,
} from '../src/game/menu-layout.ts';

test('landing screen shows only the drive hero and control hint, hiding car selection and paint', () => {
  assert.deepEqual(panelVisibility('menu', 'drive'), {
    showDriveHero: true,
    showGaragePaint: false,
    showCarSelector: false,
    showCarSpecs: false,
    showLandingHint: true,
  });
});

test('garage panel shows car selection, specs, and paint controls while hiding the drive hero', () => {
  assert.deepEqual(panelVisibility('menu', 'garage'), {
    showDriveHero: false,
    showGaragePaint: true,
    showCarSelector: true,
    showCarSpecs: true,
    showLandingHint: false,
  });
});

test('garage paint and rim buttons toggle drawers open, swap cleanly, and close when clicked again', () => {
  assert.equal(toggleGarageDrawer('none', 'paint'), 'paint');
  assert.equal(toggleGarageDrawer('paint', 'paint'), 'none');
  assert.equal(toggleGarageDrawer('paint', 'rims'), 'rims');
  assert.equal(toggleGarageDrawer('rims', 'paint'), 'paint');
  assert.equal(toggleGarageDrawer('rims', 'rims'), 'none');
  assert.equal(garageFocusForDrawer('none'), 'car');
  assert.equal(garageFocusForDrawer('paint'), 'car');
  assert.equal(garageFocusForDrawer('rims'), 'wheels');
});

test('active gameplay hides all menu and garage panels', () => {
  for (const panel of ['drive', 'garage'] as const) {
    assert.deepEqual(panelVisibility('playing', panel), {
      showDriveHero: false,
      showGaragePaint: false,
      showCarSelector: false,
      showCarSpecs: false,
      showLandingHint: false,
    });
  }
});

test('simulation statuses map cleanly to body dataset state values', () => {
  assert.equal(bodyStateFor('menu'), 'title');
  assert.equal(bodyStateFor('playing'), 'playing');
  assert.equal(bodyStateFor('paused'), 'paused');
  assert.equal(bodyStateFor('crashed'), 'gameover');
});
