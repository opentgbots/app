/**
 * Puts pictures into a PDF file, one per page, without any library.
 *
 * The trick that makes it cheap: a PDF can hold a JPEG file exactly as it is, and the compressed inside of most PNG files too.
 * So the bot never has to unpack a picture. It reads the picture's size and wraps a page around it.
 *
 * Not possible this way are PNG files with see-through parts. A PDF wants the see-through part separately, so they have to be
 * unpacked, split and packed again. `slowPng` does that, to measure what it costs.
 */

import { join } from './png.js';

const text = (string) => new TextEncoder().encode(string);
const LONG_SIDE = 842; // the long side of a page of A4, in the PDF's unit of 1/72 inch

/** An error whose message a person can understand. */
export class PictureError extends Error {}

/** Read what a PDF must know about a JPEG file: its size, its colours, and how the camera was held. */
function readJpeg(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let turn = 1;
  // A JPEG is a row of parts. Each begins with FF, a letter for its kind, and its length. We jump from one to the next.
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) break;
    const kind = bytes[at + 1];
    if (kind === 0xff) { at += 1; continue; } // filling
    const length = view.getUint16(at + 2);
    // C0 to CF describe the picture, except for three that mean something else.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      return { bits: bytes[at + 4], height: view.getUint16(at + 5), width: view.getUint16(at + 7), colours: bytes[at + 9], turn };
    }
    if (kind === 0xe1) turn = readTurn(bytes.subarray(at + 4, at + 2 + length)) ?? turn;
    at += 2 + length;
  }
  throw new PictureError('This JPEG file is damaged.');
}

/** Phones store photos as the sensor saw them, plus a note on how to turn them ("Exif orientation", 1 to 8). */
function readTurn(part) {
  if (part.length < 14 || String.fromCharCode(...part.subarray(0, 4)) !== 'Exif') return null;
  const view = new DataView(part.buffer, part.byteOffset + 6, part.byteLength - 6);
  const little = view.getUint16(0) === 0x4949; // two ways to write numbers: smallest byte first, or last
  const list = view.getUint32(4, little);
  if (list + 2 > view.byteLength) return null;
  for (let i = 0; i < view.getUint16(list, little); i += 1) {
    const entry = list + 2 + i * 12;
    if (entry + 12 > view.byteLength) return null;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
  }
  return null;
}

/** Read a PNG file's parts. */
function readPng(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const picture = { data: [] };
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at);
    const kind = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const content = bytes.subarray(at + 8, at + 8 + length);
    if (kind === 'IHDR') {
      Object.assign(picture, { width: view.getUint32(at + 8), height: view.getUint32(at + 12), bits: content[8], type: content[9], interlaced: content[12] });
    }
    if (kind === 'PLTE') picture.palette = content;
    if (kind === 'tRNS') picture.seeThrough = true;
    if (kind === 'IDAT') picture.data.push(content);
    at += length + 12;
  }
  if (!picture.width || !picture.data.length) throw new PictureError('This PNG file is damaged.');
  return picture;
}

/** Unpack or pack bytes with Cloudflare's built-in function. Telegram Serverless documents none. */
async function through(stream, parts) {
  return new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(stream)).arrayBuffer());
}

/** Split a PNG with see-through parts into its colours and its transparency, and pack both again. */
async function slowPng({ width, height, type, bits, data }) {
  if (bits !== 8) throw new PictureError('This kind of PNG is too large for me.');
  const raw = await through(new DecompressionStream('deflate'), data);
  const colours = type === 6 ? 3 : 1;
  const step = colours + 1;
  const row = width * step;
  const colour = new Uint8Array(height * width * colours);
  const alpha = new Uint8Array(height * width);
  let above = new Uint8Array(row);
  let now = new Uint8Array(row);
  for (let y = 0, at = 0, c = 0, a = 0; y < height; y += 1) {
    // Every row says how it was prepared for packing: each byte is written as the difference to its neighbours.
    const filter = raw[at];
    at += 1;
    for (let i = 0; i < row; i += 1, at += 1) {
      const left = i >= step ? now[i - step] : 0;
      const up = above[i];
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const corner = i >= step ? above[i - step] : 0;
        const p = left + up - corner;
        const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        guess = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      }
      now[i] = raw[at] + guess;
    }
    for (let x = 0; x < row; x += step) {
      for (let k = 0; k < colours; k += 1) { colour[c] = now[x + k]; c += 1; }
      alpha[a] = now[x + colours]; a += 1;
    }
    [above, now] = [now, above];
  }
  const packed = await Promise.all([colour, alpha].map((part) => through(new CompressionStream('deflate'), [part])));
  return { colour: packed[0], alpha: packed[1], colours };
}

/** Which way each of the eight turns points, as the PDF's own "Rotate". The four mirrored ones don't come from phones. */
const ROTATE = { 1: 0, 3: 180, 6: 90, 8: 270 };

/**
 * Make a PDF with one picture per page.
 * @param {Uint8Array[]} pictures JPEG or PNG files
 * @returns {Promise<Uint8Array>}
 */
export async function picturesToPdf(pictures) {
  // A PDF is a list of numbered objects, followed by a table that says at which byte each object begins.
  const objects = [null, null]; // the first two, the cover sheet and the list of pages, are written at the end
  /** Add an object and return its number. With `parts`, it carries data. */
  const add = (fields, parts) => objects.push(parts
    ? [text(`<<${fields} /Length ${parts.reduce((sum, part) => sum + part.length, 0)}>>\nstream\n`), ...parts, text('\nendstream')]
    : [text(`<<${fields}>>`)]);
  const NAMES = { 1: '/DeviceGray', 3: '/DeviceRGB', 4: '/DeviceCMYK' };
  const pages = [];

  for (const bytes of pictures) {
    let image;
    let size;
    let rotate = 0;
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      size = readJpeg(bytes);
      rotate = ROTATE[size.turn] ?? 0;
      // JPEG files with four colours, for printers, are stored upside down: 0 means full colour.
      const inverted = size.colours === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
      image = add(`/Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace ${NAMES[size.colours]} /BitsPerComponent ${size.bits} /Filter /DCTDecode${inverted}`, [bytes]);
    } else if (bytes[0] === 0x89 && bytes[1] === 0x50) {
      size = readPng(bytes);
      if (size.interlaced) throw new PictureError('This kind of PNG doesn\'t work.');
      const common = `/Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height}`;
      if (size.type === 4 || size.type === 6) {
        const { colour, alpha, colours } = await slowPng(size);
        const mask = add(`${common} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, [alpha]);
        image = add(`${common} /ColorSpace ${NAMES[colours]} /BitsPerComponent 8 /Filter /FlateDecode /SMask ${mask} 0 R`, [colour]);
      } else {
        // Predictor 15 tells the PDF reader that the rows are prepared the way PNG does it. So the data fits unchanged.
        const colours = size.type === 2 ? 3 : 1;
        const hex = size.palette && [...size.palette].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        const space = size.type === 3 ? `[/Indexed /DeviceRGB ${size.palette.length / 3 - 1} <${hex}>]` : NAMES[colours];
        image = add(`${common} /ColorSpace ${space} /BitsPerComponent ${size.bits} /Filter /FlateDecode /DecodeParms <</Predictor 15 /Colors ${colours} /BitsPerComponent ${size.bits} /Columns ${size.width}>>`, size.data);
      }
    } else {
      throw new PictureError('I only know JPEG and PNG pictures.');
    }
    // The page gets the shape of the picture, with the long side of A4.
    const scale = LONG_SIDE / Math.max(size.width, size.height);
    const [w, h] = [size.width, size.height].map((side) => (side * scale).toFixed(2));
    const drawing = add('', [text(`q ${w} 0 0 ${h} 0 0 cm /P Do Q`)]); // "draw P, this wide and this high"
    pages.push(add(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Rotate ${rotate} /Resources <</XObject <</P ${image} 0 R>>>> /Contents ${drawing} 0 R`));
  }
  objects[0] = [text('<</Type /Catalog /Pages 2 0 R>>')];
  objects[1] = [text(`<</Type /Pages /Count ${pages.length} /Kids [${pages.map((page) => `${page} 0 R`).join(' ')}]>>`)];

  // The second line has bytes above 127. They tell programs that this file isn't plain text.
  const parts = [text('%PDF-1.4\n%'), Uint8Array.of(0xe2, 0xe3, 0xcf, 0xd3, 10)];
  let at = parts[0].length + parts[1].length;
  const begins = [];
  objects.forEach((content, i) => {
    begins.push(at);
    for (const part of [text(`${i + 1} 0 obj\n`), ...content, text('\nendobj\n')]) { parts.push(part); at += part.length; }
  });
  parts.push(text(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${begins.map((place) => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}`
    + `trailer\n<</Size ${objects.length + 1} /Root 1 0 R>>\nstartxref\n${at}\n%%EOF\n`));
  return join(parts);
}
