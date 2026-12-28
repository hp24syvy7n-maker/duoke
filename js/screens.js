// Which screen is showing.
import { $ } from './dom.js';

const SCREENS = ['joining', 'testing', 'choosing', 'singing', 'after', 'practising', 'history', 'ranging'];

export function show(screen) {
  for (const id of SCREENS) $(id).hidden = id !== screen;
}
export const isShown = (screen) => !$(screen).hidden;
export const shown = () => SCREENS.find(isShown);
