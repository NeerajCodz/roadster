import type { GameStatus } from './simulation';

export type MenuPanel = 'drive' | 'garage';
export type AppMode = 'menu' | 'playing';
export type BodyState = 'title' | 'playing' | 'paused' | 'gameover';

export interface PanelVisibility {
  showDriveHero: boolean;
  showGaragePaint: boolean;
  showCarSelector: boolean;
  showCarSpecs: boolean;
  showLandingHint: boolean;
}

/**
 * Keeps the landing screen minimal and focused on starting a run, while grouping
 * vehicle selection, specs, and paint customization inside the Garage.
 */
export function panelVisibility(mode: AppMode, panel: MenuPanel): PanelVisibility {
  const inMenu = mode === 'menu';
  const onLanding = inMenu && panel === 'drive';
  const inGarage = inMenu && panel === 'garage';
  return {
    showDriveHero: onLanding,
    showGaragePaint: inGarage,
    showCarSelector: inGarage,
    showCarSpecs: inGarage,
    showLandingHint: onLanding,
  };
}

export type GarageDrawer = 'none' | 'paint' | 'rims';

export function toggleGarageDrawer(
  current: GarageDrawer,
  target: 'paint' | 'rims',
): GarageDrawer {
  return current === target ? 'none' : target;
}

export function garageFocusForDrawer(drawer: GarageDrawer): 'car' | 'wheels' {
  return drawer === 'rims' ? 'wheels' : 'car';
}

export function bodyStateFor(status: GameStatus): BodyState {
  switch (status) {
    case 'playing':
      return 'playing';
    case 'paused':
      return 'paused';
    case 'crashed':
      return 'gameover';
    default:
      return 'title';
  }
}
