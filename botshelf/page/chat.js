/**
 * Draws the example chat of a bot, in the way a chat looks in Telegram. What is in it comes from catalog.js, already in the person's language.
 * `t` translates the few words that we add here, see language.js.
 */

import { draw } from './robot.js';

/** Make an element with a text. `textContent` never treats a text as code. */
function make(tag, text, look) {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = look;
  return element;
}

/**
 * Draw a QR code from its lines, where "#" is a dark field.
 *
 * It is always black on white, also on a dark phone, and has a light border of four fields. Otherwise other phones can't read it.
 */
function qrCode(lines, t) {
  const width = lines.length + 8;
  const picture = draw('svg', { viewBox: `0 0 ${width} ${width}`, class: 'qr', role: 'img', 'aria-label': t('A QR code'), 'shape-rendering': 'crispEdges' });
  // One path for all dark fields: go to the field ("M"), then draw a square of 1 x 1 ("h1v1h-1z").
  const fields = lines.flatMap((line, y) => [...line].map((field, x) => (field === '#' ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  picture.append(draw('rect', { width, height: width, fill: '#fff' }), draw('path', { d: fields, fill: '#000' }));
  return picture;
}

/** Stand-ins for the person's own pictures: a small landscape in a different colour for each. */
function album(pictures, t) {
  const row = make('span', '', 'album');
  for (let i = 0; i < pictures; i += 1) {
    const colour = (200 + i * 75) % 360; // blue, violet, orange
    const picture = draw('svg', { viewBox: '0 0 40 40', role: 'img', 'aria-label': t('A picture') });
    picture.append(
      draw('rect', { width: 40, height: 40, fill: `hsl(${colour} 70% 82%)` }), // the sky
      draw('circle', { cx: 29, cy: 11, r: 4, fill: '#fff' }), // the sun
      draw('path', { d: 'M0 40L14 18L24 32L30 25L40 40Z', fill: `hsl(${colour} 45% 48%)` }), // the mountains
    );
    row.append(picture);
  }
  return row;
}

/** One message. Its colour and its side say who wrote it. For people who can't see that, a hidden word says it too. */
function message(step, t) {
  const mine = step.bot === undefined;
  const bubble = make('div', '', `bubble ${mine ? 'mine' : ''}`);
  bubble.append(make('span', `${mine ? t('You:') : t('The bot:')} `, 'unseen'));
  if (step.from) bubble.append(make('small', t('Forwarded from {name}', { name: step.from }), 'from'));
  if (step.pictures) bubble.append(album(step.pictures, t));
  if (step.qr) bubble.append(qrCode(step.qr, t));
  if (step.file) bubble.append(make('strong', step.file, 'file'));
  const text = step.you ?? step.bot;
  if (text) bubble.append(make('span', text, 'words'));
  // In a group, this difference matters more than anything else.
  if (step.alone) bubble.append(make('small', t('Only you see this'), 'alone'));
  return bubble;
}

/**
 * Pictures of the buttons below a message, one row after the other. As real buttons, people would press them and wonder why nothing happens.
 */
const below = ({ buttons = [], bot }) => buttons.map((row) => {
  const line = make('div', '', `row ${bot === undefined ? 'mine' : ''}`);
  line.append(...[row].flat().map((text) => make('span', text, 'below')));
  return line;
});

/**
 * Draw a whole example.
 * @param {import('./catalog.js').Step[]} steps
 * @param {(text: string, values?: object) => string} t
 * @returns {HTMLElement[]} one element after the other, from top to bottom
 */
export const exampleChat = (steps, t) => steps.flatMap((step) => {
  if (step.press) return [make('small', t('You press “{button}”', { button: step.press }), 'press')];
  const typed = step.typed ? [make('small', t('You write “{text}”, and this appears for everybody', { text: step.typed }), 'press')] : [];
  return [...typed, message(step, t), ...below(step)];
});
