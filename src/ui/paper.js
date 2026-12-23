/* Бланк документа: вигляд, підпис, печатка, розбивка на аркуші A4. Спільний для перегляду, PNG і PDF */
(() => {
  const App = (window.Paper = {});
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  App.esc = esc;
  const F = (o) => new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', ...o });
  const fDT = F({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  App.dt = (t) => (t ? fDT.format(new Date(t)).replace(',', '') : '—');

  // Апостроф — типографський («зв’язку»)
  const typo = (s) => String(s ?? '').replace(/(\p{L})'(?=\p{L})/gu, '$1’');
  // «ШТАТУ NG» на бланку — нерозривно (лише у виводі: результат typo() порівнюють із «ШТАТУ NG» для печатки й шапки суду)
  const nbNG = (html) => html.replace(/(^|[^\p{L}])(штат[уіа]?|ШТАТ[УІА]?) NG(?![\p{L}\d])/gu, '$1$2&nbsp;NG');
  App.typo = typo;
  // Печатка: два кола, угорі — орган, унизу — «ШТАТУ NG», у центрі — орел із затвердженого зразка
  let sealN = 0;
  App.seal = (cls = 'seal', seal = {}) => {
    const top = typo(seal.top ?? 'ДЕРЖАВНА ВИКОНАВЧА ВЛАДА');
    const bottom = typo(seal.bottom ?? 'ШТАТУ NG');
    if (top === 'ПРЕМ’ЄР-МІНІСТР' && bottom === 'ШТАТУ NG') return `<img class="${cls}" src="img/seal-pm.png" alt="Печатка Прем’єр-міністра штату NG">`;
    sealN += 1;
    const ink = /^#[0-9a-f]{3,8}$/i.test(seal.ink ?? '') ? seal.ink : '#102c4a';
    const size = top.length > 22 ? 10.4 : top.length > 18 ? 11.6 : 13;
    return `<span class="${cls} sealc" style="--seal:${ink}" aria-hidden="true"><svg viewBox="0 0 200 200"><defs>
        <path id="st${sealN}" d="M22,100 A78,78 0 0,1 178,100"/><path id="sb${sealN}" d="M12.8,100 A87.2,87.2 0 0,0 187.2,100"/></defs>
      <g fill="none" stroke="${ink}"><circle cx="100" cy="100" r="98.6" stroke-width="1.5"/><circle cx="100" cy="100" r="95.9" stroke-width=".8" opacity=".6"/><circle cx="100" cy="100" r="68.9" stroke-width="1.3"/></g>
      <g fill="${ink}" font-family="Arial, 'Liberation Sans', 'IBM Plex Sans', sans-serif" font-weight="700" text-anchor="middle">
        <text font-size="${size}" letter-spacing=".4"><textPath href="#st${sealN}" startOffset="50%">${esc(top)}</textPath></text>
        <text font-size="13" letter-spacing=".6"><textPath href="#sb${sealN}" startOffset="50%">${esc(bottom)}</textPath></text>
        <circle cx="11.7" cy="100" r="2"/><circle cx="188.3" cy="100" r="2"/></g></svg><i></i></span>`;
  };

  // Фото чи скан підпису → PNG із прозорим тлом, обрізаний по краях, не більший за 600×200.
  // Рівень паперу визначається за найсвітлішими пікселями, тож підходить і не зовсім біле фото.
  App.sigProcess = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k0 = Math.min(1, 1400 / img.width, 1400 / img.height);
      const w = Math.max(1, Math.round(img.width * k0));
      const h = Math.max(1, Math.round(img.height * k0));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h);
      const p = d.data;
      const lum = (i) => 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      const hist = new Array(256).fill(0);
      let opaque = 0;
      let clear = 0;
      for (let i = 0; i < p.length; i += 4) {
        if (p[i + 3] > 200) { hist[Math.round(lum(i))] += 1; opaque += 1; } else if (p[i + 3] < 50) clear += 1;
      }
      // Фото чи скан (непрозоре тло) — світлий папір стає прозорим; PNG, уже намальований на прозорому тлі, лишається як є
      const keyed = clear < w * h * 0.2;
      let paper = 255;
      for (let v = 255, seen = 0; v >= 0; v -= 1) { seen += hist[v]; if (seen >= opaque * 0.4) { paper = v; break; } }
      let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let i = 0; i < p.length; i += 4) {
        const a = keyed ? p[i + 3] * Math.max(0, Math.min(1, (paper - 28 - lum(i)) / 70)) : p[i + 3];
        p[i + 3] = a;
        if (a > 40) {
          const n = i / 4; const px = n % w; const py = (n - px) / w;
          if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
        }
      }
      if (maxX < 0) { reject(new Error('На зображенні не видно підпису: потрібні темні лінії на світлому тлі.')); return; }
      x.putImageData(d, 0, 0);
      const pad = 6;
      minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad); maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
      const cw = maxX - minX + 1;
      const ch = maxY - minY + 1;
      const k = Math.min(1, 600 / cw, 200 / ch);
      const o = document.createElement('canvas');
      o.width = Math.max(1, Math.round(cw * k)); o.height = Math.max(1, Math.round(ch * k));
      o.getContext('2d').drawImage(c, minX, minY, cw, ch, 0, 0, o.width, o.height);
      resolve(o.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Не вдалося відкрити зображення. Підходять PNG, JPG або WEBP.'));
    img.src = src;
  });

  const DIRECTIVE = /^[A-ZА-ЯІЇЄҐ’'\s,.-]{4,}:$/;
  const fLongDate = F({ day: 'numeric', month: 'long', year: 'numeric' });
  App.dlong = (t) => fLongDate.format(new Date(t)).replace(/\s*р\.?$/, ' року');
  // Довге «слово» без пробілів (наприклад, 60 літер підряд): місця переносу кожні 12 знаків, щоб рядок
  // не виходив за аркуш і решту рядка не розтягувало вирівнювання по ширині. Теги й мнемоніки (&amp;) не ріжемо
  const wbr = (html) => html.replace(/(<[^>]*>)|[^\s<]{25,}/g, (m, tag) => {
    if (tag) return tag;
    const units = m.match(/&[#\w]+;|./gsu) ?? [];
    const out = [];
    for (let i = 0; i < units.length; i += 12) out.push(units.slice(i, i + 12).join(''));
    return out.join('<wbr>');
  });
  App.wbr = wbr;
  // **жирний** — як на їхніх бланках (ім’я посадовця, «наказую:»)
  const rich = (s) => wbr(nbNG(esc(typo(s))).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'));
  const t = (s) => wbr(nbNG(esc(typo(s))));
  // Абзац із дуже довгим словом (від 18 знаків) — без вирівнювання по ширині, щоб не було «дір» між словами
  const ragged = (s) => (/[^\s]{18,}/u.test(String(s ?? '').replace(/\*\*/g, '')) ? ' ragged' : '');
  // Рукописне ім’я замість підпису — в один рядок над лінією. Довге ім’я — як розписуються: ініціал і прізвище
  // («О. Костянтинопольський»), і дрібнішим шрифтом, щоб не виходило за лінію
  const handText = (name) => {
    const s = String(name ?? '').trim();
    const parts = s.split(/\s+/);
    return Array.from(s).length > 22 && parts.length > 1 ? `${Array.from(parts[0])[0]}. ${parts[parts.length - 1]}` : s;
  };
  const handSize = (text) => { const n = Array.from(text).length; return n > 12 ? Math.max(13, Math.round((34 * 12) / n)) : 34; };
  // ───────── бланк Генеральної прокуратури: щит, вид акта, «дата | м. Los-Santos | №», пункти через «-», підпис і печатка ОГП
  // Рядок назви на бланку не повторює вид документа з шапки: «ВИРОК» + «Вирок у справі щодо X» → «У справі щодо X»,
  // «АКТ ПРОКУРОРСЬКОЇ ПЕРЕВІРКИ» + «Акт перевірки: НПУ» → «НПУ». У реєстрі актів назва лишається повною
  const shownTitle = (title, heading) => {
    const words = new Set((heading ?? []).join(' ').toLowerCase().replace(/[’']/g, '').split(/[^\p{L}]+/u).filter(Boolean));
    let s = String(title ?? '').trim();
    for (let i = 0; i < 3; i += 1) {
      const m = s.match(/^([\p{L}’'-]+)[\s:—–-]*/u);
      if (!m) break;
      const parts = m[1].toLowerCase().replace(/[’']/g, '').split('-').filter(Boolean);
      if (!parts.length || !parts.every((p) => words.has(p))) break;
      s = s.slice(m[0].length);
    }
    s = s.replace(/^[\s:—–-]+/, '');
    return s ? s[0].toUpperCase() + s.slice(1) : '';
  };
  App.shownTitle = shownTitle;
  // Акти прокурора з вільним текстом (зразки ОГП) — без рядка назви, як на зразках
  const OGP_FREE = ['post', 'obv', 'prp', 'zap'];
  const OGP_CITY = 'м. Los-Santos';
  const isOgp = (doc) => doc.type !== 'kf' && (doc.seal?.top === 'ГЕНЕРАЛЬНА ПРОКУРАТУРА') || (doc.group === 'prosecution' && !doc.seal);
  // «Генеральний прокурор штату NG» → «Генеральний прокурор м. Los-Santos», як на зразку
  const ogpTitle = (s) => {
    const v = typo(s).trim();
    if (!v || v.includes('Los-Santos')) return v;
    const m = v.replace(/\s+штату NG\b/, '').match(/^(.*?)(\s*\([^)]*\))?$/);
    return `${m[1]} ${OGP_CITY}${m[2] ?? ''}`;
  };
  const ogpPaper = (doc) => {
    const wm = doc.status === 'annulled' ? '<div class="wm">АНУЛЬОВАНО</div>' : ['draft', 'pending', 'preview', 'rejected'].includes(doc.status) ? '<div class="wm draft">ПРОЄКТ</div>' : '';
    const signed = ['published', 'annulled'].includes(doc.status);
    // Попередній перегляд у формі: підпис і печатка — блідо, щоб було видно, як виглядатиме бланк; у проєктах і чернетках їх немає
    const shown = signed || doc.status === 'preview';
    const name = typo(doc.signerName ?? '').trim();
    // Ім’я підписанта в тексті — жирним
    const bold = (html) => (name ? html.split(esc(name)).join(`<b>${esc(name)}</b>`) : html);
    const out = [];
    // Рядок про набрання чинності з тексту не дублюється — внизу завжди жирний рядок бланка, як на зразку.
    // Якщо в тексті інша умова (дата тощо) — жирним унизу йде саме вона, щоб не підмінити зміст
    let force = 'Даний документ набирає чинності з моменту його публікації.';
    for (const p of doc.body ?? []) {
      const s = typo(p).trim();
      if (s.length < 200 && /набирає\s+чинності/i.test(s)) {
        if (!/з\s+моменту/i.test(s)) force = s.replace(/^\d+\.\s+/, '').replace(/\*\*/g, '').trim();
        continue;
      }
      if (DIRECTIVE.test(s)) {
        // «ПОСТАНОВИВ:» після вступу, що закінчується комою, — у кінець вступу: «…, постановив:»
        const last = out[out.length - 1];
        const word = esc(s.slice(0, -1).trim().toLowerCase());
        if (last?.kind === 'p' && /,\s*$/.test(last.raw)) last.html += ` <b>${word}</b>:`;
        else out.push({ kind: 'dir', html: `<b>${esc(s.slice(0, -1).trim())}</b>:` });
        continue;
      }
      const m = s.match(/^(\d+)\.\s+([\s\S]*)$/);
      if (m) out.push({ kind: 'item', html: bold(rich(m[2])) });
      else out.push({ kind: 'p', raw: s, html: bold(rich(s)) });
    }
    const body = out.map((x) => (x.kind === 'item' ? `<p class="dash"><span>-</span><span class="${ragged(x.html.replace(/<[^>]*>/g, '')).trim()}">${x.html}</span></p>` : x.kind === 'dir' ? `<p class="odir">${x.html}</p>` : `<p class="${ragged(x.raw).trim()}">${x.html}</p>`)).join('');
    const h = (doc.heading ?? []).map(typo);
    const reg = doc.regNo ? (String(doc.regNo).startsWith('№') ? doc.regNo : `№ ${doc.regNo}`) : '№ ___';
    const date = doc.publishedAt || doc.date || Date.now();
    const hand = handText(doc.signerName);
    return `<article class="sheet ogp">${wm}<div class="sbody"><div class="txt">
      <img class="oarms" src="img/ogp-arms.png" alt="Герб Генеральної прокуратури">
      <div class="oorg">ГЕНЕРАЛЬНА ПРОКУРАТУРА</div>
      <div class="okind">${esc(h[0] ?? 'ПОСТАНОВА')}</div>
      <div class="ometa"><span>${esc(App.dlong(date))}</span><span>${OGP_CITY}</span><span>${esc(reg)}</span></div>
      ${doc.title && !OGP_FREE.includes(doc.type) && shownTitle(doc.title, h) ? `<div class="ottl">${t(shownTitle(doc.title, h))}</div>` : ''}
      ${body}
      <div class="oforce">${esc(force)}</div></div>
      <div class="gap"></div>
      <div class="osign">
        <div class="who"><b>${t(ogpTitle(doc.signerTitle))}</b><div>${t(doc.signerName)}</div></div>
        <div class="mark${!signed && shown ? ' ghost' : ''}">
          ${!shown ? '' : doc.signatureImage ? `<img class="ohand img" src="${esc(doc.signatureImage)}" alt="Підпис">` : `<span class="ohand"${handSize(hand) !== 34 ? ` style="font-size:${handSize(hand)}px"` : ''}>${esc(hand)}</span>`}
          ${shown ? `<img class="oseal${doc.sealImage ? ' own' : ''}" src="${esc(doc.sealImage || 'img/ogp-seal.png')}" alt="Печатка">` : ''}
        </div>
      </div></div>
      <div class="foot"><span>${signed ? `Підписано${doc.phrase ? ` ${t(doc.phrase)}` : ''} · ${esc(App.dt(doc.publishedAt))}${doc.approval?.approverName && !doc.approval.signOnApprove ? ` · затверджено: ${t(doc.approval.approverName)}` : ''}` : 'Проєкт документа — не підписано'}</span><span>${doc.verify ? `Код перевірки: <b class="mono">${esc(doc.verify)}</b>` : ''}</span></div>
    </article>`;
  };
  // Зображення кейс-файлу: кожне на своєму аркуші, з номером матеріалу й підписом
  const photoSheets = (doc) => doc.photos.map((p) => `<article class="sheet kfphoto"><div class="sbody"><div class="txt"><div class="kfhead"><b>Матеріал ${esc(p.n)}</b><span>Кейс-файл № ${esc(doc.regNo)}</span></div><div class="kfcap">${t(p.name)}</div><div class="kfpic"><img src="${esc(p.image)}" alt=""></div></div></div></article>`).join('');
  App.paper = (doc) => {
    if (doc.type === 'kfphoto') return photoSheets(doc);
    if (isOgp(doc)) return ogpPaper(doc);
    const wm = doc.status === 'annulled' ? '<div class="wm">АНУЛЬОВАНО</div>' : ['draft', 'pending', 'preview', 'rejected'].includes(doc.status) ? '<div class="wm draft">ПРОЄКТ</div>' : '';
    const body = (doc.body ?? []).map((p) => {
      const s = typo(p);
      // «П О С Т А Н О В Л Я Ю:» — розрядка між літерами, двокрапка впритул
      if (DIRECTIVE.test(s)) { const w = Array.from(s.slice(0, -1).trim()); return `<p class="dir"><span>${esc(w.slice(0, -1).join(''))}</span>${esc(w.at(-1) ?? '')}:</p>`; }
      const m = s.match(/^(\d+)\.\s+([\s\S]*)$/);
      if (m) return `<p class="item${ragged(m[2])}">${m[1]}.&nbsp;${rich(m[2])}</p>`;
      const b = s.match(/^([•◦])\s+([\s\S]*)$/);
      if (b) return `<p class="item bul${b[1] === '◦' ? ' bul2' : ''}${ragged(b[2])}">${b[1] === '•' ? '•&nbsp;' : ''}${rich(b[2])}</p>`;
      return `<p class="${ragged(s).trim()}">${rich(s)}</p>`;
    }).join('');
    const signed = ['published', 'annulled'].includes(doc.status);
    const shown = signed || doc.status === 'preview';
    const h = (doc.heading ?? []).map(typo);
    const court = h[1] === 'ІМЕНЕМ ШТАТУ NG';
    const kind = court ? h[0] : h.join(' ');
    const reg = doc.regNo ? (String(doc.regNo).startsWith('№') ? doc.regNo : `№ ${doc.regNo}`) : '№ ___';
    const independent = /ПРОКУРОР|СУД/.test(doc.organ ?? '');
    const date = doc.publishedAt || doc.date || Date.now();
    return `<article class="sheet${doc.formal ? ' formal' : ''}">${wm}<div class="sbody"><div class="txt">
      <img class="arms" src="img/arms.png" alt="Герб штату NG">
      <div class="org1">ШТАТ NG</div>
      ${independent ? '' : '<div class="org2">ДЕРЖАВНА ВИКОНАВЧА ВЛАДА ШТАТУ&nbsp;NG</div>'}
      <div class="org3">${t(doc.organ)}</div>
      <hr class="rule2">
      <div class="meta"><b>${esc(h[0] ?? '')} ${esc(reg)}</b><span>${esc(App.dlong(date))}</span></div>
      <div class="meta m2"><span class="cls">КЛАСИФІКАЦІЯ: ${esc(doc.classification ?? 'ОФІЦІЙНИЙ')}</span><span>м. Лос-Сантос, Капітолій</span></div>
      <div class="kind">${esc(kind)}</div>${court ? `<div class="kind2">${esc(h[1])}</div>` : ''}
      ${shownTitle(doc.title, h) ? `<div class="ttl">${t(shownTitle(doc.title, h))}</div>` : ''}
      ${body}</div>
      <div class="gap"></div>
      <div class="sign${!signed && shown ? ' ghost' : ''}">
        <div class="pos">${t(doc.signerTitle)}</div>
        <div class="who2"><div class="nm">${t(doc.signerName)}</div>
          <div class="hand${shown && doc.signatureImage ? ' img' : ''}"${shown && !doc.signatureImage && handSize(handText(doc.signerName)) !== 34 ? ` style="font-size:${handSize(handText(doc.signerName))}px"` : ''}>${!shown ? '' : doc.signatureImage ? `<img src="${esc(doc.signatureImage)}" alt="Підпис">` : esc(handText(doc.signerName))}</div><div class="line"></div><div class="cap">особистий підпис</div></div>
        ${!shown ? '' : doc.sealImage ? `<img class="seal own" src="${esc(doc.sealImage)}" alt="Печатка">` : App.seal('seal', doc.seal)}
      </div></div>
      <div class="foot"><span>${signed ? `Підписано${doc.phrase ? ` ${t(doc.phrase)}` : ''} · ${esc(App.dt(doc.publishedAt))}${doc.approval?.approverName && !doc.approval.signOnApprove ? ` · затверджено: ${t(doc.approval.approverName)}` : ''}` : 'Проєкт документа — не підписано'}</span><span>${doc.verify ? `Код перевірки: <b class="mono">${esc(doc.verify)}</b>` : ''}</span></div>
    </article>`;
  };

  // ───────── Аркуші A4 ─────────
  // Довгий документ не тягнеться одним «рулоном»: текст переходить на наступний аркуш A4 (210×297),
  // унизу кожного — «Сторінка N з M». Шапка — лише на першому аркуші, підпис і печатка — на останньому,
  // заголовки розділів («УХВАЛИВ:») не лишаються самі внизу аркуша.
  const isHead = (el) => el.matches('p.dir, p.odir, .kind, .kind2, .ttl, .ottl, .okind, .meta, .ometa, .rule2, .org1, .org2, .org3, .oorg, .arms, .oarms');
  function splitP(p, fits, min = 3) {
    // Абзац, що не вміщується: ділимо за словами — скільки влізе на цей аркуш, решта переходить далі
    const words = [];
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const m of n.data.matchAll(/\S{1,60}/g)) words.push([n, m.index + m[0].length]);
    if (words.length < 2) return null;
    const make = (k) => {
      const r = document.createRange();
      r.setStart(p, 0); r.setEnd(words[k - 1][0], words[k - 1][1]);
      const a = p.cloneNode(false); a.append(r.cloneContents()); a.classList.add('cut');
      const r2 = document.createRange();
      r2.setStart(words[k - 1][0], words[k - 1][1]); r2.setEnd(p, p.childNodes.length);
      const b = p.cloneNode(false); b.append(r2.cloneContents()); b.classList.add('cont');
      return [a, b];
    };
    let lo = 1; let hi = words.length - 1; let best = 0;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (fits(make(mid)[0])) { best = mid; lo = mid + 1; } else hi = mid - 1; }
    return best >= min && words.length - best >= min ? make(best) : null;
  }
  // exact — і одноаркушевий документ верстається на 794 px та лише зменшується: перегляд = готовий бланк
  App.paginate = (root, { exact = false } = {}) => {
    if (!root) return;
    for (const box of root.querySelectorAll('.pages[data-src]')) box.outerHTML = box.dataset.src;
    for (const sheet of [...root.querySelectorAll('article.sheet')]) {
      const shown = sheet.getBoundingClientRect().width;
      if (!shown) continue;
      const src = sheet.outerHTML;
      // Аркуші завжди верстаються на справжній ширині A4 (794 px), тож перегляд, PNG і PDF однакові; у вужчій колонці аркуші лише зменшуються
      const W = 794;
      const H = W * 297 / 210;
      Object.assign(sheet.style, { width: `${W}px`, maxWidth: 'none' });
      const fitsAt = () => sheet.getBoundingClientRect().height <= H + 1;
      const restore = () => Object.assign(sheet.style, { width: '', maxWidth: '' });
      const single = () => {
        const box = document.createElement('div');
        box.className = 'pages';
        box.dataset.src = src;
        sheet.replaceWith(box);
        box.append(sheet);
        if (shown < W - 1) box.style.zoom = String(Math.round((shown / W) * 1000) / 1000);
      };
      if (fitsAt()) { if (exact) single(); else restore(); continue; }
      // Ледь не вміщується (до ~12 % аркуша) — спершу щільніші відступи, щоб не було аркуша з одним рядком і підписом
      if (sheet.getBoundingClientRect().height <= H * 1.12) {
        sheet.classList.add('tight');
        if (fitsAt()) { if (exact) single(); else restore(); continue; }
        sheet.classList.remove('tight');
      }
      const txt = sheet.querySelector('.sbody > .txt');
      if (!txt) continue;
      const flow = [...txt.children];
      const tail = [...sheet.querySelector('.sbody').children].filter((x) => x !== txt);
      const box = document.createElement('div');
      box.className = 'pages';
      box.dataset.src = src;
      sheet.replaceWith(box);
      const blank = sheet.cloneNode(true);
      blank.querySelector('.sbody').replaceChildren(Object.assign(document.createElement('div'), { className: 'txt' }));
      const pages = [];
      const page = () => { const p = blank.cloneNode(true); p.classList.add('page'); box.append(p); pages.push(p); return p; };
      const over = (p) => p.getBoundingClientRect().height > H + 0.5;
      let cur = page();
      let t = cur.querySelector('.txt');
      const queue = [...flow];
      // Запобіжник: розбивка ніколи не зависає — у найгіршому разі решта тексту лишається на останньому аркуші
      let guard = 0;
      while (queue.length) {
        if (++guard > 4 * flow.length + 200) { t.append(...queue); queue.length = 0; break; }
        const el = queue.shift();
        t.append(el);
        if (!over(cur)) continue;
        el.remove();
        if (el.tagName === 'P' && !isHead(el)) {
          const parts = splitP(el, (a) => { t.append(a); const ok = !over(cur); a.remove(); return ok; }, t.children.length ? 3 : 1);
          if (parts) { t.append(parts[0]); queue.unshift(parts[1]); }
          else queue.unshift(el);
        } else queue.unshift(el);
        // Заголовок розділу не лишається останнім рядком аркуша
        // (знімаємо з аркуша — інакше умова циклу не змінюється і вкладка зависає)
        // Шапка, якій забракло аркуша (збільшений заголовок), не розсипається по рядку на сторінку
        const text = [...t.children].some((x) => !isHead(x));
        while (text && t.children.length > 1 && isHead(t.lastElementChild)) { const h = t.lastElementChild; h.remove(); queue.unshift(h); }
        if (!t.children.length) { t.append(queue.shift()); }
        cur = page();
        t = cur.querySelector('.txt');
      }
      // Підпис і печатка — на останньому аркуші; не вміщуються — переносимо разом з останнім абзацом
      const sb = cur.querySelector('.sbody');
      sb.append(...tail);
      if (over(cur)) {
        const prev = t;
        const keep = t.children.length > 1 ? t.lastElementChild : null;
        const tall = keep?.getBoundingClientRect().height;
        cur = page();
        t = cur.querySelector('.txt');
        if (keep) t.append(keep);
        cur.querySelector('.sbody').append(...tail);
        // Останній абзац завеликий, щоб стати поруч із підписом, — переходить лише його друга половина
        if (keep?.tagName === 'P' && over(cur)) {
          keep.remove();
          const parts = splitP(keep, (a) => { prev.append(a); const ok = a.getBoundingClientRect().height <= tall / 2; a.remove(); return ok; }, 1);
          if (parts) { prev.append(parts[0]); t.append(parts[1]); } else t.append(keep);
        }
      }
      pages.forEach((p, i) => {
        const f = p.querySelector('.foot');
        if (!f) return;
        const n = document.createElement('span');
        n.className = 'pno';
        n.textContent = `Сторінка ${i + 1} з ${pages.length}`;
        f.insertBefore(n, f.lastElementChild);
      });
      if (shown < W - 1) box.style.zoom = String(Math.round((shown / W) * 1000) / 1000);
    }
  };

  /** Аркуш ніколи не довший за A4: що не поділилося (величезний заголовок чи напис), зменшується до розміру аркуша. */
  App.clampA4 = (root) => {
    const H = 794 * 297 / 210;
    for (const sheet of root.querySelectorAll('article.sheet')) {
      const zoom = sheet.parentElement.currentCSSZoom || 1;
      const body = sheet.querySelector('.sbody');
      for (let z = 0.97; sheet.getBoundingClientRect().height / zoom > H + 1.5 && z > 0.1; z *= 0.97) body.style.zoom = String(z);
      sheet.classList.add('a4');
    }
  };

  // ───────── додаткові штампи ─────────
  // Положення — у відсотках аркуша, тож воно однакове в перегляді, PNG і PDF
  App.stamps = (root, doc) => {
    const pages = [...root.querySelectorAll('article.sheet')];
    root.querySelectorAll('.xstamp').forEach((x) => x.remove());
    (doc.stamps ?? []).forEach((s, i) => {
      const page = pages[Math.min(s.page, pages.length - 1)];
      if (!page || !s.image) return;
      const img = Object.assign(document.createElement('img'), { className: 'xstamp', src: s.image, alt: 'Штамп', draggable: false });
      img.dataset.b = `s${i}`;
      Object.assign(img.style, { left: `${s.x}%`, top: `${s.y}%`, width: `${s.w}%` });
      page.append(img);
    });
  };

  App.rich = rich;

  /** Текст документа без оформлення — для повідомлення в Discord. */
  App.plain = (doc) => [
    `**${(doc.heading ?? []).join(' ')} № ${doc.regNo}**`, ...(doc.title ? [`**${typo(doc.title)}**`] : []), '', ...(doc.body ?? []).map(typo), '',
    `${typo(doc.signerTitle)} ${doc.signerName}`, App.dlong(doc.publishedAt || doc.date || Date.now()),
  ].join('\n');
})();
