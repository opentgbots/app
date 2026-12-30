/**
 * Draws a small robot for every bot on the shelf.
 *
 * The robot is computed from a text, for example the bot's name on Cloudflare. The same text always gives the same robot,
 * so people recognise their bots, and nothing has to be stored or loaded for it. portrait.js makes a picture file of the same robot, for
 * the bot's profile in Telegram.
 */

const SVG = 'http://www.w3.org/2000/svg';

/** Make one shape, for example draw('circle', { cx: 5, cy: 5, r: 2 }). */
export function draw(shape, attributes) {
  const element = document.createElementNS(SVG, shape);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

/** Turn a text into a large whole number. Similar texts give very different numbers (the method is called FNV-1a). */
function mix(text) {
  let number = 2166136261;
  for (const character of text) number = Math.imul(number ^ character.codePointAt(0), 16777619) >>> 0;
  // Two more rounds, because texts that differ only in the last digit would still look related.
  for (const factor of [0x85ebca6b, 0xc2b2ae35]) number = Math.imul(number ^ (number >>> 15), factor) >>> 0;
  return (number ^ (number >>> 16)) >>> 0;
}

/** What differs between robots: the ears or antenna, the eyes and the mouth. Each is a list of shapes. */
const TOPS = [
  [['path', { d: 'M40 20V9' }], ['circle', { cx: 40, cy: 7, r: 4, class: 'solid' }]],
  [['path', { d: 'M27 20L22 9M53 20L58 9' }], ['circle', { cx: 22, cy: 8, r: 3, class: 'solid' }], ['circle', { cx: 58, cy: 8, r: 3, class: 'solid' }]],
  [['path', { d: 'M30 20V12H50V20' }]],
];
const EYES = [
  [['circle', { cx: 30, cy: 38, r: 5, class: 'eye' }], ['circle', { cx: 50, cy: 38, r: 5, class: 'eye' }]],
  [['rect', { x: 24, y: 32, width: 32, height: 12, rx: 6, class: 'eye' }]],
  [['rect', { x: 25, y: 33, width: 9, height: 11, rx: 2, class: 'eye' }], ['rect', { x: 46, y: 33, width: 9, height: 11, rx: 2, class: 'eye' }]],
];
const MOUTHS = [
  [['path', { d: 'M32 53Q40 59 48 53' }]],
  [['path', { d: 'M32 54H48' }]],
  [['circle', { cx: 40, cy: 54, r: 3.5 }]],
];

/**
 * Decide how a robot looks, without drawing it yet. So the page and the picture file can't show two different robots.
 *
 * @param {string} text decides how the robot looks
 * @returns {{ hue: number, body: string, line: string, shapes: [string, object][] }} `hue` is the place of its colour on the colour wheel,
 *   from 0 to 359, `body` and `line` are two shades of it, and `shapes` are drawn one after the other on a field of 80 x 80
 */
export function designOf(text) {
  const number = mix(text);
  const hue = number % 360;
  // Different digits of the number decide about different parts, so all combinations are possible.
  const pick = (choices, shift) => choices[(number >>> shift) % choices.length];
  // The commas are the older way to write a colour. Every browser understands them, also when it paints a picture.
  const body = `hsl(${hue}, 65%, 55%)`;
  return {
    hue,
    body,
    line: `hsl(${hue}, 55%, 32%)`, // the lines and the antenna are a darker shade of the same colour
    shapes: [
      ...pick(TOPS, 9),
      ['rect', { x: 14, y: 20, width: 52, height: 46, rx: 13, fill: body }],
      ['path', { d: 'M27 66V74M53 66V74' }], // two short legs, so that it stands on the shelf
      ...pick(EYES, 13),
      ...pick(MOUTHS, 17),
    ],
  };
}

/** How thick the lines of a robot are, on its field of 80 x 80. */
export const LINE_WIDTH = 3;

/**
 * @param {string} text decides how the robot looks
 * @returns {SVGElement}
 */
export function robot(text) {
  const { line, shapes } = designOf(text);
  const picture = draw('svg', { viewBox: '0 0 80 80', class: 'robot', 'aria-hidden': 'true' });
  const lines = draw('g', { stroke: line, fill: 'none', 'stroke-width': LINE_WIDTH, 'stroke-linecap': 'round' });
  lines.append(...shapes.map(([shape, attributes]) => draw(shape, attributes)));
  picture.append(lines);
  return picture;
}
