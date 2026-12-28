/**
 * Puts several PDF files behind each other. Only for measuring: it understands PDF files with a plain table of objects.
 *
 * Many newer files compress that table and the objects themselves. Those would have to be unpacked first, which costs more
 * time, and Telegram Serverless documents no function for it.
 */

import { join } from './png.js';

/** Read bytes as text, one letter per byte, so that places in the text and in the file are the same. */
const latin = new TextDecoder('latin1');
/** The way back. Browsers and Cloudflare read a few bytes as other letters (from "windows-1252"), so we look them up. */
const BYTE = new Map([...latin.decode(Uint8Array.from({ length: 256 }, (_, i) => i))].map((letter, i) => [letter, i]));
const encode = (string) => Uint8Array.from(string, (letter) => BYTE.get(letter));

/** An error whose message a person can understand. */
export class PdfError extends Error {}

/** Find where every object of a file begins, and the number of its cover sheet. */
function readTable(bytes) {
  const end = latin.decode(bytes.subarray(-2048));
  let at = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(end)?.[1]);
  const places = new Map();
  let root = null;
  // A file that was changed later has several tables, the newest first. Each names the one before it.
  for (let tables = 0; Number.isInteger(at) && tables < 50; tables += 1) {
    const table = latin.decode(bytes.subarray(at)); // the tables are at the end, so this is short
    if (!table.startsWith('xref')) throw new PdfError('compressed');
    const trailer = table.indexOf('trailer');
    const numbers = table.slice(4, trailer).trim().split(/\s+/);
    for (let i = 0; i < numbers.length;) {
      const first = Number(numbers[i]);
      const count = Number(numbers[i + 1]);
      i += 2;
      for (let k = 0; k < count; k += 1, i += 3) if (numbers[i + 2] === 'n' && !places.has(first + k)) places.set(first + k, Number(numbers[i]));
    }
    const rest = table.slice(trailer, table.indexOf('startxref', trailer));
    if (/\/Encrypt\b/.test(rest)) throw new PdfError('locked');
    if (/\/XRefStm\b/.test(rest)) throw new PdfError('compressed');
    root ??= Number(/\/Root\s+(\d+)/.exec(rest)?.[1]);
    at = Number(/\/Prev\s+(\d+)/.exec(rest)?.[1]);
  }
  return { places, root };
}

/**
 * @param {Uint8Array[]} files
 * @returns {Uint8Array}
 */
export function mergePdfs(files) {
  const parts = [encode('%PDF-1.7\n%âãÏÓ\n')];
  let at = parts[0].length;
  const begins = [0, 0, 0]; // numbers 1 and 2 are the new cover sheet and the new list of pages
  const push = (part) => { parts.push(part); at += part.length; };
  const lists = [];
  let pageCount = 0;

  for (const bytes of files) {
    const { places, root } = readTable(bytes);
    // Every number in this file moves up, so that no two files use the same one.
    const shift = begins.length - 1;
    const order = [...places].sort((a, b) => a[1] - b[1]);
    const highest = Math.max(...places.keys());
    const move = (string) => string.replace(/(\d+)(\s+\d+\s+R\b)/g, (_, number, end) => `${Number(number) + shift}${end}`);
    /** The text of an object, without the data that it may carry. */
    const headOf = (i) => {
      const from = order[i][1];
      const to = order[i + 1]?.[1] ?? bytes.length;
      // Data begins after the word "stream". It is copied as it is, so we look at the text before it only.
      let string = latin.decode(bytes.subarray(from, Math.min(to, from + 4096)));
      let cut = string.search(/stream\r?\n/);
      if (cut < 0 && to > from + 4096) { string = latin.decode(bytes.subarray(from, to)); cut = string.search(/stream\r?\n/); }
      return { from, to, head: cut < 0 ? string : string.slice(0, cut) };
    };
    const byNumber = new Map(order.map(([number], i) => [number, i]));
    const cover = headOf(byNumber.get(root)).head;
    const list = Number(/\/Pages\s+(\d+)/.exec(cover)[1]);
    pageCount += Number(/\/Count\s+(\d+)/.exec(headOf(byNumber.get(list)).head)[1]);
    lists.push(list + shift);

    for (let i = 0; i < order.length; i += 1) {
      const [number] = order[i];
      const { from, to, head } = headOf(i);
      let moved = move(head).replace(/^\s*\d+(\s+\d+\s+obj)/, `${number + shift}$1`);
      // The file's own list of pages becomes a chapter of the new list.
      if (number === list) moved = moved.replace('<<', '<</Parent 2 0 R ');
      begins[number + shift] = at;
      push(encode(moved));
      // Data and "endobj". The last object ends where the table begins, which we must not copy.
      const ending = bytes.subarray(from + head.length, to);
      const last = i === order.length - 1 ? latin.decode(ending).lastIndexOf('endobj') + 6 : 0;
      if (head.length < to - from) push(i === order.length - 1 ? ending.subarray(0, last) : ending);
      push(encode('\n'));
    }
    begins.length = Math.max(begins.length, highest + shift + 1);
  }
  begins[1] = at;
  push(encode('1 0 obj\n<</Type /Catalog /Pages 2 0 R>>\nendobj\n'));
  begins[2] = at;
  push(encode(`2 0 obj\n<</Type /Pages /Count ${pageCount} /Kids [${lists.map((list) => `${list} 0 R`).join(' ')}]>>\nendobj\n`));
  let table = `xref\n0 ${begins.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < begins.length; i += 1) table += begins[i] ? `${String(begins[i]).padStart(10, '0')} 00000 n \n` : '0000000000 65535 f \n';
  push(encode(`${table}trailer\n<</Size ${begins.length} /Root 1 0 R>>\nstartxref\n${at}\n%%EOF\n`));
  return join(parts);
}
