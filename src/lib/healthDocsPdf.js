// Health papers of one order / one farm / the whole show merged into ONE PDF
// (Robert 2026-12-14). Order: exhibitor, then horse. Each horse starts with a label page
// (horse, exhibitor, stall, which papers came), followed by its papers. A summary page
// at the front lists who is still missing papers. Everything runs in the browser.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { supabase } from '@/lib/supabaseClient';
import { chunkList } from '@/lib/printBranding';
import { HORSE_DOC_KINDS, HORSE_DOCS_BUCKET, docStoragePath } from '@/lib/horseDocs';

const W = 612;
const H = 792;
const M = 48;

// The built-in PDF fonts only know Latin-1: map or replace anything else so text never throws.
const safe = (s) => String(s ?? '')
  .replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

const sniff = (b) => {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  return null;
};

/** How many uploaded papers these rows hold (so the button can say "nothing to download"). */
export const countHealthPapers = (rows) => rows.reduce(
  (n, r) => n + (r.horseSlots || []).reduce((m, s) => m + HORSE_DOC_KINDS.filter((k) => s[k.key]).length, 0), 0);

export async function buildHealthDocsPdf({ rows, showName, showId, secrets = {}, onProgress }) {
  const totalPapers = countHealthPapers(rows);
  if (totalPapers === 0) throw new Error('No health papers have been uploaded yet.');

  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const bold = await out.embedFont(StandardFonts.HelveticaBold);
  const grey = rgb(0.4, 0.4, 0.4);
  const red = rgb(0.72, 0.1, 0.1);

  const sorted = [...rows].sort((a, b) =>
    String(a.name).localeCompare(String(b.name)) || String(a.ref).localeCompare(String(b.ref)));
  const horses = [];
  sorted.forEach((r) => (r.horseSlots || []).forEach((s, i) => horses.push({ r, s, n: i + 1 })));

  const orderCount = new Set(horses.map((h) => h.r.booking.id)).size;
  const summary = []; // one line per horse, drawn on the front pages afterwards
  let done = 0;
  let failedCount = 0;

  const download = async (doc, r) => {
    const path = docStoragePath(doc, showId, r.booking.id, secrets[r.booking.id]);
    if (!path) throw new Error('file not found');
    const { data, error } = await supabase.storage.from(HORSE_DOCS_BUCKET).download(path);
    if (error) throw error;
    return new Uint8Array(await data.arrayBuffer());
  };

  const caption = (page, text) => page.drawText(safe(text), { x: 14, y: page.getHeight() - 13, size: 8, font, color: grey });

  const addPaper = async (bytes, caps) => {
    const type = sniff(bytes);
    if (type === 'pdf') {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => { out.addPage(p); caption(p, caps); });
      return;
    }
    if (type === 'png' || type === 'jpg') {
      const img = type === 'png' ? await out.embedPng(bytes) : await out.embedJpg(bytes);
      const page = out.addPage([W, H]);
      const maxW = W - 2 * M;
      const maxH = H - 2 * M - 10;
      const k = Math.min(maxW / img.width, maxH / img.height, 1);
      const w = img.width * k;
      const h = img.height * k;
      page.drawImage(img, { x: (W - w) / 2, y: H - M - 10 - h, width: w, height: h });
      caption(page, caps);
      return;
    }
    throw new Error('unsupported file type');
  };

  for (const { r, s, n } of horses) {
    const horseName = s.name || `Horse ${n}`;
    // Download this horse's papers first so the label page can say what could not be read.
    const status = {};
    const files = [];
    for (const k of HORSE_DOC_KINDS) {
      if (!s[k.key]) { status[k.key] = 'missing'; continue; }
      try {
        files.push({ k, bytes: await download(s[k.key], r) });
        status[k.key] = 'received';
      } catch (e) {
        status[k.key] = 'failed';
        failedCount += 1;
      }
      done += 1;
      onProgress?.(done, totalPapers);
    }

    const label = out.addPage([W, H]);
    let y = H - 150;
    label.drawText(safe(horseName), { x: M, y, size: 30, font: bold });
    y -= 34;
    label.drawText(safe(`Exhibitor: ${r.name}  #${r.ref}`), { x: M, y, size: 15, font });
    y -= 22;
    // About 10 stalls per line so a big order never runs off the page.
    const stallLines = r.stallNumbers ? chunkList(r.stallNumbers, 10) : [];
    if (!stallLines.length) {
      label.drawText('Stall(s): not assigned', { x: M, y, size: 13, font, color: grey });
      y -= 22;
    } else {
      const indent = font.widthOfTextAtSize('Stall(s): ', 13);
      stallLines.forEach((ln, i) => {
        label.drawText(safe(i === 0 ? `Stall(s): ${ln}` : ln), { x: i === 0 ? M : M + indent, y, size: 13, font, color: grey });
        y -= 18;
      });
      y -= 4;
    }
    label.drawText(safe(showName), { x: M, y, size: 11, font, color: grey });
    y -= 44;
    HORSE_DOC_KINDS.forEach((k) => {
      const st = status[k.key];
      const at = st === 'received' && s[k.key]?.uploadedAt ? new Date(s[k.key].uploadedAt).toLocaleString() : '';
      const txt = st === 'received' ? (at ? `Received  (${at})` : 'Received') : st === 'failed' ? 'Could not be read' : 'MISSING';
      label.drawText(safe(`${k.label}:`), { x: M, y, size: 14, font: bold });
      label.drawText(txt, { x: M + 190, y, size: 14, font: st === 'received' ? font : bold, color: st === 'received' ? rgb(0.05, 0.45, 0.25) : red });
      y -= 26;
    });

    for (const f of files) {
      try {
        await addPaper(f.bytes, `${horseName} - ${f.k.label} - ${r.name}`);
      } catch (e) {
        failedCount += 1;
        status[f.k.key] = 'failed';
        const p = out.addPage([W, H]);
        p.drawText(safe(`${horseName} - ${f.k.label}`), { x: M, y: H - 120, size: 16, font: bold });
        p.drawText('This file could not be added (unsupported type or damaged).', { x: M, y: H - 146, size: 12, font, color: red });
      }
    }
    summary.push({ r, horseName, status });
  }

  // Summary pages go in front.
  const front = [];
  let page = out.insertPage(0, [W, H]);
  front.push(page);
  let y = H - M;
  const lineH = 17;
  const header = () => {
    page.drawText('Health Documents', { x: M, y, size: 20, font: bold });
    y -= 20;
    page.drawText(safe(showName), { x: M, y, size: 12, font });
    y -= 16;
    page.drawText(safe(`Generated ${new Date().toLocaleString()}  -  ${horses.length} horse${horses.length === 1 ? '' : 's'}, ${orderCount} order${orderCount === 1 ? '' : 's'}`), { x: M, y, size: 9, font, color: grey });
    y -= 26;
  };
  header();
  let lastOwner = null;
  let insertAt = 1;
  const ensure = (need) => {
    if (y - need >= M) return;
    page = out.insertPage(insertAt++, [W, H]);
    y = H - M;
  };
  for (const row of summary) {
    const owner = `${row.r.name}  #${row.r.ref}`;
    if (owner !== lastOwner) {
      ensure(lineH * 2);
      y -= 6;
      page.drawText(safe(owner), { x: M, y, size: 11, font: bold });
      y -= lineH;
      lastOwner = owner;
    }
    ensure(lineH);
    page.drawText(safe(row.horseName), { x: M + 12, y, size: 10, font });
    HORSE_DOC_KINDS.forEach((k, i) => {
      const st = row.status[k.key];
      page.drawText(safe(`${k.short}: ${st === 'received' ? 'yes' : st === 'failed' ? 'unreadable' : 'MISSING'}`),
        { x: M + 190 + i * 110, y, size: 10, font: st === 'received' ? font : bold, color: st === 'received' ? rgb(0.05, 0.45, 0.25) : red });
    });
    y -= lineH;
  }

  // Brand + page numbers on every page of the merged file (Robert 2026-12-17).
  const blue = rgb(0.145, 0.388, 0.922);
  const all = out.getPages();
  all.forEach((pg, i) => {
    const w = pg.getWidth();
    const lead = 'Powered by ';
    const name = 'EquiPatterns.com';
    const total = font.widthOfTextAtSize(lead, 11) + bold.widthOfTextAtSize(name, 12);
    const x0 = (w - total) / 2;
    pg.drawText(lead, { x: x0, y: 14, size: 11, font, color: grey });
    pg.drawText(name, { x: x0 + font.widthOfTextAtSize(lead, 11), y: 14, size: 12, font: bold, color: blue });
    const num = `Page ${i + 1} of ${all.length}`;
    pg.drawText(num, { x: w - 16 - bold.widthOfTextAtSize(num, 10), y: 14, size: 10, font: bold, color: blue });
  });

  const bytes = await out.save();
  return { bytes, papers: totalPapers, failed: failedCount };
}
