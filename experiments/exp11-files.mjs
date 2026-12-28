/**
 * Experiment 11: do simple bots with files fit into Cloudflare's free plan, which allows 10 ms of computing per message?
 *
 * It tries three jobs with real code from exp11/: pictures to PDF, a link to a QR code, merging PDF files, and, to compare,
 * our shared code alone with a bot that does almost nothing. Each job gets small test programs of its own. The file to work on is
 * already inside the program, so that the measuring doesn't depend on our internet connection. The program reads it as it would
 * read a file from Telegram, and packs its answer the way a file is sent to Telegram.
 *
 * A program can't measure its own computing time: Cloudflare stops its clock while it computes. But Cloudflare reports the
 * time of every request to whoever listens ("tail"), so this script listens.
 * https://developers.cloudflare.com/api/workers/tail/methods/start/
 *
 * Six jobs run at the same time, each in programs of its own, so they can't disturb each other. All of them take about two
 * minutes, and one or a few about a minute.
 * No real bot, person or token of a bot is involved. Everything is deleted at the end.
 *
 * Usage: node experiments/exp11-files.mjs [parts of job names]      for example: QR merge
 */

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { readShared } from '../command/files.mjs';
import { ACCESS_TABLE } from '../shared/access/d1-store.js';
import { KV_TABLE } from '../shared/adapter/kv.js';
import { UPDATES_TABLE } from '../shared/adapter/once.js';
import { join } from './exp11/png.js';
import { cloudflare } from './lib/cloudflare.mjs';
import { hide, say } from './lib/tokens.mjs';
import { RUNTIME_DATE, sleep, workers } from './lib/workers.mjs';

const PROGRAMS = 3; // so many fresh programs for each job. The first run in a fresh program is the slowest
const TIMES = 5; // how often the job runs in each of them
const MB = 1024 * 1024;
const CALLER = { 'User-Agent': 'otb-experiment/1.0' }; // Cloudflare refuses some programs that don't say who they are
const cf = cloudflare();
const account = await cf.accountId();
const w = workers(cf, account);

// --- Things to work on -------------------------------------------------------------------------------------------------

/** A JPEG file of a given size. Only its beginning is real, because our code never looks at the rest. */
function jpeg(size) {
  const begin = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0001108' + '0bd0' + '0fc0' + '03012200021101031101', 'hex');
  return Buffer.concat([begin, randomBytes(size - begin.length - 2), Buffer.from('ffd9', 'hex')]);
}

/** A PNG picture with soft colours and some noise, as large as a screenshot of a phone. `alpha` adds see-through parts. */
function png(width, height, alpha) {
  const step = alpha ? 4 : 3;
  const rows = Buffer.alloc(height * (width * step + 1));
  for (let y = 0, at = 0; y < height; y += 1) {
    rows[at] = y ? 2 : 0; at += 1; // "2": every row holds the difference to the row above, as most programs do it
    for (let x = 0; x < width * step; x += 1, at += 1) rows[at] = y ? (x * y) % 97 === 0 : (x >> 4) & 255;
  }
  // The checksums stay empty: neither our code nor Cloudflare's looks at them.
  const chunk = (name, content) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(content.length);
    return Buffer.concat([length, Buffer.from(name), content, Buffer.alloc(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4);
  head[8] = 8; head[9] = alpha ? 6 : 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** A PDF file with so many pages, each with a text of `kb` kB. */
function pdf(pages, kb) {
  const objects = ['<</Type /Catalog /Pages 2 0 R>>', '', '<</Type /Font /Subtype /Type1 /BaseFont /Helvetica>>'];
  const kids = [];
  for (let i = 0; i < pages; i += 1) {
    objects.push(`<</Length ${kb * 1024}>>\nstream\n${'x'.repeat(kb * 1024)}\nendstream`);
    objects.push(`<</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources <</Font <</F 3 0 R>>>> /Contents ${objects.length} 0 R>>`);
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<</Type /Pages /Count ${pages} /Kids [${kids.join(' ')}]>>`;
  let file = '%PDF-1.4\n';
  const begins = objects.map((object, i) => { const at = file.length; file += `${i + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const at = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${begins.map((one) => `${String(one).padStart(10, '0')} 00000 n \n`).join('')}`
    + `trailer\n<</Size ${objects.length + 1} /Root 1 0 R>>\nstartxref\n${at}\n%%EOF\n`;
  return Buffer.from(file, 'latin1');
}

/** Several files in one request: the length of each in 4 bytes, then the file. */
const pack = (...files) => join(files.flatMap((file) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(file.length);
  return [length, file];
}));

// --- The jobs ------------------------------------------------------------------------------------------------------------

const PDF = 'import { picturesToPdf } from \'./pictures.js\'; const work = picturesToPdf;';
const QR = 'import { qrCode } from \'./qr.js\'; import { qrPng } from \'./png.js\'; const work = ([link]) => qrPng(qrCode(new TextDecoder().decode(link)));';
const MERGE = 'import { mergePdfs } from \'./merge.js\'; const work = mergePdfs;';
const NOTHING = 'const work = ([file]) => file;';
const link = (length) => Buffer.from('https://example.com/'.padEnd(length, 'abc123/'));

/** Every job: what it does, the code, and what it works on. */
const JOBS = {
  'pass on a file, 300 kB': [NOTHING, () => pack(jpeg(0.3 * MB))],
  'photo to PDF, 300 kB': [PDF, () => pack(jpeg(0.3 * MB))],
  'ten photos to PDF, 300 kB each': [PDF, () => pack(...Array.from({ length: 10 }, () => jpeg(0.3 * MB)))],
  'JPEG file to PDF, 5 MB': [PDF, () => pack(jpeg(5 * MB))],
  'JPEG file to PDF, 20 MB': [PDF, () => pack(jpeg(20 * MB))],
  'PNG to PDF, phone screenshot': [PDF, () => pack(png(1170, 2532, false))],
  'PNG with see-through parts to PDF, phone screenshot': [PDF, () => pack(png(1170, 2532, true))],
  'PNG with see-through parts to PDF, 500 x 500': [PDF, () => pack(png(500, 500, true))],
  'link to QR code, 40 letters': [QR, () => pack(link(40))],
  'link to QR code, 300 letters': [QR, () => pack(link(300))],
  'link to QR code, 1000 letters': [QR, () => pack(link(1000))],
  'merge PDF files, 2 x 10 pages': [MERGE, () => pack(pdf(10, 20), pdf(10, 20))],
  'merge PDF files, 2 x 200 pages': [MERGE, () => pack(pdf(200, 20), pdf(200, 20))],
};

const exp11 = Object.fromEntries(['qr.js', 'png.js', 'pictures.js', 'merge.js'].map((name) => [name, readFileSync(new URL(`exp11/${name}`, import.meta.url), 'utf8')]));

/** The test program around a job. It answers with the size of its result, so that nothing travels back. */
const startOf = (code) => `import file from './file.bin';
${code}
export default { async fetch(request) {
  if (request.method !== 'POST') return new Response('ready');
  const bytes = new Uint8Array(await new Response(file).arrayBuffer());
  const files = [];
  for (let at = 0; at < bytes.length;) {
    const length = new DataView(bytes.buffer, at).getUint32(0);
    files.push(bytes.subarray(at + 4, at += 4 + length));
  }
  const result = await work(files);
  // Pack it as a form, the way files are sent to Telegram.
  const form = new FormData();
  form.append('chat_id', '1');
  form.append('document', new Blob([result]), 'result');
  const sent = await new Response(form).arrayBuffer();
  return new Response(String(sent.byteLength));
} };`;

// --- Measuring -------------------------------------------------------------------------------------------------------------

/** Upload a test program. Its file travels as plain bytes, which our usual function for uploading doesn't know. */
const upload = (name, modules, file) => cf.call('POST', `/accounts/${account}/workers/workers/${name}/versions?deploy=true`, {
  main_module: 'start.js',
  compatibility_date: RUNTIME_DATE,
  modules: [
    ...Object.entries(modules).map(([module, text]) => ({ name: module, content_type: 'application/javascript+module', content_base64: Buffer.from(text).toString('base64') })),
    { name: 'file.bin', content_type: 'application/octet-stream', content_base64: Buffer.from(file).toString('base64') },
  ],
});

/** Open the connection for the reports. Gives up after ten seconds. */
const connect = (url) => new Promise((done, failed) => {
  // "trace-v1" is the name of the language that both sides speak on this connection.
  const socket = new WebSocket(url, { protocols: 'trace-v1', headers: CALLER });
  socket.binaryType = 'arraybuffer';
  const timer = setTimeout(() => failed(new Error('Cloudflare doesn\'t let us listen')), 10_000);
  socket.addEventListener('open', () => { clearTimeout(timer); done(socket); });
  socket.addEventListener('error', () => { clearTimeout(timer); failed(new Error('Cloudflare doesn\'t let us listen')); });
});

/** Listen to a program. Returns the list to which Cloudflare's reports are added, and a way to stop. */
async function listen(name) {
  const tail = await cf.call('POST', `/accounts/${account}/workers/scripts/${name}/tails`);
  hide(tail.url, 'address of the reports');
  const socket = await connect(tail.url).catch(() => connect(tail.url)); // one more try
  const reports = [];
  socket.addEventListener('message', ({ data }) => {
    const report = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data));
    if (report.event?.request?.method === 'POST') reports.push({ cpu: report.cpuTime, outcome: report.outcome });
  });
  return { reports, stop: () => socket.close() };
}

/** Wait until a new address has given ten good answers in a row. Asking gently is enough here: a bad answer isn't measured. */
async function waitUntilReady(url, expected) {
  for (let good = 0, asked = 0; good < 10; asked += 1) {
    if (asked > 150) throw new Error('A test program didn\'t wake up');
    const answer = await fetch(url, { headers: CALLER }).then((response) => response.text()).catch(() => '');
    good = answer === expected ? good + 1 : 0;
    await sleep(400);
  }
}

/** Let a program work several times, and wait for the reports. */
async function measure(name, url, options = () => ({})) {
  const { reports, stop } = await listen(name);
  await sleep(2000); // reports of the first seconds can get lost
  const answers = [];
  for (let i = 0; i < TIMES; i += 1) {
    const { headers, body } = options(i);
    // If the connection breaks, that is an answer too. It must not end the whole experiment.
    answers.push(await fetch(url, { method: 'POST', headers: { ...CALLER, ...headers }, body })
      .then(async (response) => (response.ok ? 'ok' : `${response.status} ${(await response.text()).replace(/<[^>]*>|\s+/g, ' ').trim().slice(0, 80)}`))
      .catch((error) => `no answer: ${error.cause?.code ?? error.message}`));
    await sleep(500);
  }
  for (let i = 0; i < 15 && reports.length < TIMES; i += 1) await sleep(1000);
  stop();
  return { reports, answers };
}

/** One line for the table. `runs` holds what `measure` returned for each program. */
function line(what, runs) {
  const reports = runs.flatMap((run) => run.reports);
  const answers = runs.flatMap((run) => run.answers);
  // The first report belongs to the first run only if none is missing.
  const firsts = runs.filter((run) => run.reports.length === TIMES).map((run) => run.reports[0].cpu);
  const later = runs.flatMap((run) => (run.reports.length === TIMES ? run.reports.slice(1) : [])).map(({ cpu }) => cpu).sort((a, b) => a - b);
  const outcomes = [...new Set([...reports.map(({ outcome }) => outcome), ...answers])].filter((one) => one !== 'ok');
  say(`${what.padEnd(52)} first runs ${firsts.join(', ').padEnd(13)} ms   later: middle ${later[later.length >> 1]}, most ${later.at(-1)} ms   `
    + `good answers ${answers.filter((one) => one === 'ok').length} of ${answers.length}, reports ${reports.length}   ${outcomes.join(' | ')}`);
}

/** Do something with several fresh programs at the same time, and delete each one afterwards, whatever happens. */
async function inPrograms(name, work) {
  const tried = await Promise.allSettled(Array.from({ length: PROGRAMS }, async (_, i) => {
    const one = `${name}-${i + 1}`;
    try {
      return await work(one, (await w.ensureProgram(one)).subdomain.url);
    } finally {
      await w.removeProgram(one);
    }
  }));
  for (const { reason } of tried) if (reason) say(`FAILED in ${name}: ${reason.message}`);
  return tried.filter(({ value }) => value).map(({ value }) => value);
}

/** Try one job. */
async function tryJob([what, [code, make]], number) {
  const file = make();
  const runs = await inPrograms(`otb-exp11-${number}`, async (name, url) => {
    await upload(name, { 'start.js': startOf(code), ...exp11 }, file);
    await waitUntilReady(url, 'ready');
    return measure(name, url);
  });
  line(what, runs);
}

/** Our shared code alone: who is writing, was this message here before, one number in the storage, one call to Telegram. */
async function trySharedCode() {
  const databaseName = 'otb-exp11-shared';
  try {
    const database = await w.ensureDatabase(databaseName);
    await w.sql(database.uuid, `${ACCESS_TABLE}${KV_TABLE}${UPDATES_TABLE} UPDATE otb_access SET owner_id = 1 WHERE id = 1;`);
    const runs = await inPrograms('otb-exp11-shared', async (name, url) => {
      await w.uploadVersion(name, 'start.js', {
        ...readShared().modules,
        'start.js': `import { createStart } from './otb/adapter/start.js';
          import { api, kv } from './otb/adapter/sdk.js';
          export default createStart({ message: async () => { await kv.incr('n'); await api.getMe().catch(() => {}); } }, 'exp11');`,
      }, [
        { type: 'd1', name: 'DB', id: database.uuid },
        { type: 'secret_text', name: 'BOT_TOKEN', text: '1:invented' },
        { type: 'secret_text', name: 'WEBHOOK_SECRET', text: 'invented' },
      ]);
      await waitUntilReady(url, 'OpenTgBots: exp11');
      const from = Number(name.at(-1)) * 1000; // every message needs its own number, because the programs share a database
      return measure(name, url, (i) => ({
        headers: { 'X-Telegram-Bot-Api-Secret-Token': 'invented' },
        body: JSON.stringify({ update_id: from + i, message: { text: 'x', from: { id: 1 }, chat: { id: 1, type: 'private' } } }),
      }));
    });
    line('shared code alone', runs);
  } finally {
    await w.removeDatabase(databaseName);
  }
}

const wanted = process.argv.length > 2 ? process.argv.slice(2) : [''];
const isWanted = (what) => wanted.some((part) => what.includes(part));
const attempts = Object.entries(JOBS).map((job, i) => ({ what: job[0], start: () => tryJob(job, i + 1) }));
attempts.push({ what: 'shared code alone', start: trySharedCode });
const queue = attempts.filter(({ what }) => isWanted(what));
/** Take the next job as soon as one is ready. With all jobs at once, connections broke and reports got lost. */
async function worker() {
  for (let next = queue.shift(); next; next = queue.shift()) await next.start().catch((error) => say('FAILED:', error.message));
}
await Promise.all(Array.from({ length: 6 }, worker));
const left = await w.listOurs();
say('\nLeft of this experiment:', [...left.programs, ...left.databases].filter((name) => name.startsWith('otb-exp11')));
