export const $ = (id) => document.getElementById(id);

/** Makes an element. Text is always set as text, never as markup: much of it comes from elsewhere. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const SHAPES = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  tick: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  play: 'M8 5.5v13l10.5-6.5z',
  halt: 'M7 7h10v10H7z',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', SHAPES[name]);
  svg.append(path);
  return svg;
}

export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/** Makes `parent` hold exactly `nodes`, leaving alone those already in place so no click or focus is lost. */
export function sync(parent, nodes) {
  nodes.forEach((n, i) => {
    if (parent.children[i] !== n) parent.insertBefore(n, parent.children[i] ?? null);
  });
  while (parent.children.length > nodes.length) parent.lastElementChild.remove();
}

/** Chooses a key: side by side if there are up to three, otherwise one step at a time. */
export function keyPicker(node, { values, at, change }) {
  node.pick = change;
  const now = JSON.stringify([values.map((v) => v.label), at]);
  if (node.shows === now) return;
  node.shows = now;
  const focused = [...node.querySelectorAll('button')].indexOf(document.activeElement);
  if (values.length <= 1) {
    node.className = 'only';
    node.replaceChildren(el('span', {}, values[0]?.label ?? ''));
  } else if (values.length <= 3) {
    node.className = 'pieces';
    node.replaceChildren(...values.map(({ label }, i) => el('button', { type: 'button', 'aria-pressed': String(i === at), onclick: () => i !== at && node.pick(i) }, label)));
  } else {
    node.className = 'steps';
    const step = (by, name, shape) => el('button', { type: 'button', class: 'round', 'aria-label': name, disabled: !values[at + by], onclick: () => node.pick(at + by) }, icon(shape));
    node.replaceChildren(step(-1, 'Lower key', 'minus'), el('span', { class: 'value', 'aria-live': 'polite' }, values[at].label), step(1, 'Higher key', 'plus'));
  }
  node.querySelectorAll('button')[focused]?.focus();
}

/** Keys for your own files: any number of semitones up to six either way. */
export const FILE_KEYS = Array.from({ length: 13 }, (_, i) => {
  const step = i - 6;
  return { step, label: step === 0 ? 'Original' : `${Math.abs(step)} ${step < 0 ? 'lower' : 'higher'}` };
});
