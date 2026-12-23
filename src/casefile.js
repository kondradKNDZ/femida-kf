// Один PDF із кейс-файлу: титул з описом, далі всі матеріали по порядку, наскрізна нумерація аркушів і зміст у закладках.
const { PDFDocument, StandardFonts, rgb, PDFName, PDFNumber, PDFHexString } = require('pdf-lib');
const { UserError } = require('./engine/util');

const AT_ONCE = 3;
const PHOTOS = 8;

/** PDF людини: читається і без пароля. Повертає кількість сторінок. */
async function inspect(bytes) {
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (e) {
    throw new UserError(/encrypt/i.test(e?.message ?? '') ? 'Цей PDF захищено паролем. Збережіть його без пароля й додайте ще раз.' : 'Не вдалося прочитати PDF: файл пошкоджено.');
  }
  const pages = pdf.getPageCount();
  if (!pages) throw new UserError('У цьому PDF немає сторінок.');
  return pages;
}

/** Кілька справ одночасно, не більше n; порядок результатів — як у списку. */
async function pool(list, n, work) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (next < list.length) { const i = next; next += 1; out[i] = await work(list[i], i); }
  }));
  return out;
}

/** Закладки PDF: одним рівнем, назви — українською. */
function outline(pdf, marks) {
  const { context, catalog } = pdf;
  const root = context.nextRef();
  const refs = marks.map(() => context.nextRef());
  marks.forEach(({ title, page }, i) => {
    const d = context.obj({ Parent: root, Dest: [pdf.getPage(page).ref, PDFName.of('Fit')] });
    d.set(PDFName.of('Title'), PDFHexString.fromText(title));
    if (i) d.set(PDFName.of('Prev'), refs[i - 1]);
    if (i < refs.length - 1) d.set(PDFName.of('Next'), refs[i + 1]);
    context.assign(refs[i], d);
  });
  const o = context.obj({ Type: 'Outlines', First: refs[0], Last: refs.at(-1) });
  o.set(PDFName.of('Count'), PDFNumber.of(refs.length));
  context.assign(root, o);
  catalog.set(PDFName.of('Outlines'), root);
}

/**
 * items: [{ kind: 'doc', doc } | { kind: 'image', image, name } | { kind: 'pdf', bytes }], у кожного title;
 * toPdf(бланк) → байти; cover({ pages, total }) → бланк титулу. Повертає { bytes, pages }.
 */
async function build({ no, title, items, toPdf, cover }) {
  // Зображення — аркушами по кілька за раз: кожне окреме вікно друку коштує близько секунди
  const photos = items.map((x, i) => ({ ...x, n: i + 1 })).filter((x) => x.kind === 'image');
  const groups = Array.from({ length: Math.ceil(photos.length / PHOTOS) }, (_, i) => photos.slice(i * PHOTOS, (i + 1) * PHOTOS));
  const jobs = [
    ...items.flatMap((x, i) => (x.kind === 'doc' ? [{ put: [i], run: () => toPdf(x.doc) }] : [])),
    ...groups.map((g) => ({ put: g.map((x) => x.n - 1), photo: true, run: () => toPdf({ type: 'kfphoto', regNo: no, photos: g.map(({ n, name, image }) => ({ n, name, image })) }) })),
  ];
  const parts = new Array(items.length);
  await pool(jobs, AT_ONCE, async (j) => {
    const pdf = await PDFDocument.load(await j.run(), { updateMetadata: false });
    if (j.photo && pdf.getPageCount() !== j.put.length) throw new Error('аркуші із зображеннями не сформувалися');
    j.put.forEach((i, k) => { parts[i] = { pdf, pages: j.photo ? [k] : pdf.getPageIndices() }; });
  });
  for (const [i, x] of items.entries()) if (x.kind === 'pdf') { const pdf = await PDFDocument.load(x.bytes, { updateMetadata: false }); parts[i] = { pdf, pages: pdf.getPageIndices() }; }

  // Опис називає аркуші, а їхні номери залежать від довжини самого титулу: малюємо, доки не зійдеться
  let size = 1;
  let first;
  for (let turn = 0; turn < 4; turn += 1) {
    let at = size;
    const pages = parts.map((p) => { const from = at + 1; at += p.pages.length; return { from, to: at }; });
    first = await PDFDocument.load(await toPdf(cover({ pages, total: at })), { updateMetadata: false });
    if (first.getPageCount() === size) break;
    size = first.getPageCount();
  }

  const out = await PDFDocument.create();
  const marks = [];
  const add = async (pdf, idx, name) => {
    marks.push({ title: name, page: out.getPageCount() });
    for (const p of await out.copyPages(pdf, idx)) out.addPage(p);
  };
  await add(first, first.getPageIndices(), `Кейс-файл ${no}`);
  for (const [i, p] of parts.entries()) await add(p.pdf, p.pages, `${i + 1}. ${items[i].title}`);
  // Номер аркуша — лише цифри, тож вистачає вбудованого шрифту. Повернуті сторінки чужих PDF лишаються без нього
  const font = await out.embedFont(StandardFonts.Helvetica);
  out.getPages().forEach((p, i) => {
    if (p.getRotation().angle % 360) return;
    const { x, y, width, height } = p.getCropBox();
    const text = String(i + 1);
    p.drawText(text, { x: x + width - 16 - font.widthOfTextAtSize(text, 10), y: y + height - 20, size: 10, font, color: rgb(0.35, 0.38, 0.45) });
  });
  outline(out, marks);
  out.setTitle(`Кейс-файл ${no}${title ? `. ${title}` : ''}`, { showInWindowTitleBar: true });
  out.setProducer('Феміда NG');
  out.setCreator('Феміда NG');
  return { bytes: await out.save({ objectsPerTick: Infinity }), pages: out.getPageCount() };
}

module.exports = { build, inspect };
