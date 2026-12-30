/**
 * Makes a picture file of a robot, for the profile of a new bot in Telegram. It is the same robot as on the shelf, see robot.js.
 *
 * Telegram takes only JPG files there: https://core.telegram.org/bots/api#inputprofilephotostatic. The page makes the file by itself, on the
 * person's phone. A browser can paint on an invisible sheet, a "canvas", and turn what is on it into a file.
 */

import { LINE_WIDTH, designOf } from './robot.js';

/** The width and height of the picture in pixels. Telegram shows it much smaller, and larger only when somebody taps it. */
const SIZE = 640;
/**
 * How much of the robot's own measure fits into the picture. The robot is 80 wide. Telegram cuts the picture into a circle, so there must be
 * some space around the robot. Otherwise it would lose its feet.
 */
const FIELD = 108;
/** The middle of the robot, on its field of 80 x 80. It is a little above the middle of the field, because the antenna is thin. */
const MIDDLE = { x: 40, y: 40.5 };

/**
 * Describe a shape as a path: a line that goes from point to point. A canvas draws paths, but it doesn't know the shapes of an SVG picture.
 *
 * In a path, "M" goes to a point, "h" and "v" draw a line to the side and down, "a" draws a part of a circle, and "z" closes the line.
 * @param {string} shape 'path', 'circle' or 'rect'
 * @param {object} attributes as in robot.js
 */
export function pathOf(shape, attributes) {
  if (shape === 'path') return attributes.d;
  if (shape === 'circle') {
    const { cx, cy, r } = attributes;
    return `M${cx - r} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0z`; // two half circles
  }
  if (shape === 'rect') {
    const { x, y, width, height, rx: r } = attributes;
    const [across, down] = [width - 2 * r, height - 2 * r]; // the straight parts between the round corners
    return `M${x + r} ${y}h${across}a${r} ${r} 0 0 1 ${r} ${r}v${down}a${r} ${r} 0 0 1 ${-r} ${r}h${-across}`
      + `a${r} ${r} 0 0 1 ${-r} ${-r}v${-down}a${r} ${r} 0 0 1 ${r} ${-r}z`;
  }
  throw new Error(`A portrait can't show the shape "${shape}" yet.`);
}

/** The colour inside a shape, or null for a mere line. On the page, page.css gives the eyes and the antenna their colours. */
const inside = ({ class: kind, fill }, line) => fill ?? { eye: '#fff', solid: line }[kind] ?? null;

/**
 * Paint a robot.
 *
 * @param {string} text decides how the robot looks, as in robot.js
 * @returns {Promise<Blob | null>} the JPG file. Null if this browser can't make one; the bot then simply has no picture
 */
export async function portrait(text) {
  const { hue, line, shapes } = designOf(text);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const brush = canvas.getContext('2d');
  if (!brush) return null;

  // A light shade of the robot's own colour. A JPG file can't be see-through, so without this, the background would be black.
  brush.fillStyle = `hsl(${hue}, 60%, 90%)`;
  brush.fillRect(0, 0, SIZE, SIZE);

  // From here on, we count in the robot's own measure, with its middle in the middle of the picture.
  brush.scale(SIZE / FIELD, SIZE / FIELD);
  brush.translate(FIELD / 2 - MIDDLE.x, FIELD / 2 - MIDDLE.y);
  brush.strokeStyle = line;
  brush.lineWidth = LINE_WIDTH;
  brush.lineCap = 'round';
  for (const [shape, attributes] of shapes) {
    const path = new Path2D(pathOf(shape, attributes));
    const colour = inside(attributes, line);
    if (colour) {
      brush.fillStyle = colour;
      brush.fill(path);
    }
    brush.stroke(path);
  }
  // The last number is the quality. Above 0.9, nobody sees a difference any more.
  return new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.92); });
}
