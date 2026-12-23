/* Форма документа з опису полів (src/engine/fields.js) і вікна «людина», «справа» */
(() => {
  const { esc, $, $$ } = UI;

  const shown = (f, v) => {
    if (!f.showIf) return true;
    const cur = v[f.showIf.k];
    const want = [].concat(f.showIf.v);
    return Array.isArray(cur) ? cur.some((x) => want.includes(x)) : want.includes(cur);
  };

  // ───────── списки для вибору ─────────
  function peopleFor(f) {
    const s = UI.state.settings;
    const me = s.profiles[s.side];
    const all = [...UI.state.people, ...(me.name ? [{ id: `me:${s.side}`, ...me, me: true }] : [])];
    return all.filter((p) => !f.positions || f.positions.includes(p.position)).sort((a, b) => a.name.localeCompare(b.name, 'uk'));
  }
  const personOpts = (f, v) => UI.opts(peopleFor(f).map((p) => [p.id, `${p.name} — ${p.me ? 'ви' : UI.posTitle(p)}`]), v, '— оберіть —');
  const caseName = (c) => `${c.no ? `№ ${c.no}` : 'без номера'} — ${c.title}`;
  const caseOpts = (v) => UI.opts(UI.state.cases.slice().sort((a, b) => b.createdAt - a.createdAt).map((c) => [c.id, caseName(c)]), v, '— оберіть —');
  UI.caseName = caseName;

  // ───────── поле ─────────
  let uid = 0;
  function control(f, v) {
    const val = v ?? '';
    switch (f.type) {
      case 'area': return `<textarea data-v rows="${f.rows ?? 5}"${f.max ? ` maxlength="${f.max}"` : ''}>${esc(val)}</textarea>`;
      // Текстове поле: числове не приймає пробілів, а «2.500» читає як два з половиною
      case 'money': return `<input data-v inputmode="decimal" maxlength="24" placeholder="Напр.: 2 500 000" value="${esc(val)}">`;
      case 'num': return `<input data-v type="number" step="1" ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''} value="${esc(val)}">`;
      case 'date': return `<input data-v type="date" max="2099-12-31" value="${esc(UI.localTime(v).slice(0, 10))}">`;
      case 'datetime': return `<input data-v type="datetime-local" max="2099-12-31T23:59" value="${esc(UI.localTime(v))}">`;
      case 'sel': return `<select data-v>${UI.opts(f.options.map((o) => [o.v, o.l]), val, '— оберіть —')}</select>`;
      case 'person': return `<span class="pick"><select data-v>${personOpts(f, val)}</select><button type="button" class="btn" data-add title="Додати людину" aria-label="Додати людину">${UI.icon('plus')}</button></span>`;
      case 'case': return `<span class="pick"><select data-v>${caseOpts(val)}</select><button type="button" class="btn" data-add title="Нова справа" aria-label="Нова справа">${UI.icon('plus')}</button></span>`;
      case 'citizen': return `<span class="duo"><input data-n placeholder="Ім’я та прізвище" maxlength="80" list="dl-people" value="${esc(v?.name)}"><input data-p placeholder="Паспорт" maxlength="20" inputmode="numeric" value="${esc(v?.passport)}"></span>`;
      default: {
        if (!f.suggest) return `<input data-v${f.max ? ` maxlength="${f.max}"` : ''} value="${esc(val)}">`;
        uid += 1;
        return `<input data-v${f.max ? ` maxlength="${f.max}"` : ''} list="dl-${uid}" value="${esc(val)}"><datalist id="dl-${uid}">${f.suggest.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;
      }
    }
  }

  function fieldEl(f, values, changed) {
    const el = document.createElement(['checks', 'list', 'bool', 'person', 'case', 'citizen'].includes(f.type) ? 'div' : 'label');
    el.className = 'f';
    el.dataset.k = f.k;
    const label = `<span class="l">${esc(f.label)}${f.req ? ' <span class="req">*</span>' : ''}</span>`;
    const hint = f.hint ? `<span class="h">${esc(f.hint)}</span>` : '';
    const set = (v) => { values[f.k] = v; changed(); };

    if (f.type === 'bool') {
      el.innerHTML = `<label class="check"><input type="checkbox"${values[f.k] ? ' checked' : ''}><span>${esc(f.label)}${f.req ? ' <span class="req">*</span>' : ''}</span></label>${hint}`;
      $('input', el).onchange = (e) => set(e.target.checked);
    } else if (f.type === 'checks') {
      const cur = new Set(values[f.k] ?? []);
      el.innerHTML = `${label}${f.options.map((o) => `<label class="check"><input type="checkbox" value="${esc(o.v)}"${cur.has(o.v) ? ' checked' : ''}><span>${esc(o.l)}</span></label>`).join('')}${hint}`;
      el.onchange = () => set($$('input:checked', el).map((x) => x.value));
    } else if (f.type === 'list') {
      listField(el, f, values, changed, label, hint);
    } else if (f.type === 'citizen') {
      el.innerHTML = `${label}${control(f, values[f.k])}${hint}`;
      const [n, p] = [$('[data-n]', el), $('[data-p]', el)];
      const push = () => set({ name: n.value, passport: p.value });
      n.oninput = () => {
        // Людина з довідника — паспорт підставляється сам
        const known = UI.state.people.find((x) => x.name === n.value.trim());
        if (known?.passport) p.value = known.passport;
        push();
        // …і теперішня посада, якщо форма її питає
        const post = known && $('[data-k=from] select', el.parentElement);
        const key = known?.ministry ? `${known.position}:${known.ministry}` : known?.position;
        if (post && !post.value && [...post.options].some((o) => o.value === key)) { post.value = key; post.dispatchEvent(new Event('change')); }
      };
      p.oninput = push;
    } else {
      el.innerHTML = `${label}${control(f, values[f.k])}${hint}`;
      const c = $('[data-v]', el);
      c.setAttribute('aria-label', f.label);
      c.addEventListener(c.tagName === 'SELECT' ? 'change' : 'input', () => set(c.value));
      const add = $('[data-add]', el);
      if (add) {
        add.onclick = async () => {
          const id = await (f.type === 'person' ? UI.personModal(null, f.positions) : UI.caseModal());
          if (!id) return;
          await UI.refresh();
          c.innerHTML = f.type === 'person' ? personOpts(f, id) : caseOpts(id);
          set(c.value);
        };
      }
    }
    return el;
  }

  function listField(el, f, values, changed, label, hint) {
    const rows = (values[f.k] = Array.isArray(values[f.k]) ? values[f.k] : f.req ? [{}] : []);
    el.innerHTML = `${label}<div></div><button type="button" class="btn sm">${UI.icon('plus')}Додати рядок</button>${hint}`;
    const box = $('div', el);
    const add = el.querySelector(':scope > button');
    const draw = () => {
      box.replaceChildren(...rows.map((row, i) => {
        const r = document.createElement('div');
        r.className = 'lrow';
        const inner = document.createElement('div');
        inner.append(...f.fields.map((x) => fieldEl(x, row, changed)));
        const del = Object.assign(document.createElement('button'), { type: 'button', className: 'btn sm ghost', title: 'Прибрати рядок', innerHTML: UI.icon('bin') });
        del.onclick = () => { rows.splice(i, 1); draw(); changed(); };
        r.append(inner, del);
        return r;
      }));
      add.disabled = rows.length >= (f.maxRows ?? 20);
    };
    add.onclick = () => { rows.push({}); draw(); changed(); $$('input', box.lastElementChild)[0]?.focus(); };
    draw();
  }

  /** Форма в root; values змінюються на місці, changed() — після кожної зміни. */
  UI.form = (root, fields, values, changed) => {
    for (const f of fields) if (values[f.k] === undefined && f.value !== undefined) values[f.k] = structuredClone(f.value);
    const els = [];
    const vis = () => els.forEach(([f, el]) => el.classList.toggle('hidden', !shown(f, visible(fields, values))));
    root.innerHTML = `<datalist id="dl-people">${UI.state.people.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>`;
    for (const f of fields) {
      const el = fieldEl(f, values, () => { vis(); changed(); });
      els.push([f, el]);
      root.append(el);
    }
    vis();
  };

  // Залежність від прихованого поля не діє (як і під час перевірки введеного)
  function visible(fields, values) {
    const out = {};
    for (const f of fields) if (shown(f, out)) out[f.k] = values[f.k];
    return out;
  }

  // ───────── людина ─────────
  UI.personModal = async (p = null, positions = null) => {
    const { positions: all, ministries } = UI.state.meta;
    const list = [...all.filter((x) => !positions || positions.includes(x.k)).map((x) => [x.k, x.title]), ...(positions ? [] : [['other', 'Інша посада — вписати']])];
    let id = null;
    await UI.modal({
      title: p ? 'Змінити дані' : 'Нова людина',
      html: `<label class="f"><span class="l">Ім’я та прізвище <span class="req">*</span></span><input name="name" maxlength="60" value="${esc(p?.name)}"></label>
        <label class="f"><span class="l">Номер паспорта</span><input name="passport" maxlength="10" inputmode="numeric" value="${esc(p?.passport)}"></label>
        <label class="f"><span class="l">Посада <span class="req">*</span></span><select name="position">${UI.opts(list, p?.position ?? (list.length === 1 ? list[0][0] : ''), '— оберіть —')}</select></label>
        <label class="f" data-m><span class="l">Міністерство</span><select name="ministry">${UI.opts(ministries.map((m) => [m.k, m.nick]), p?.ministry, '—')}</select></label>
        <label class="f" data-t><span class="l">Назва посади <span class="req">*</span></span><input name="title" maxlength="120" value="${esc(p?.title)}"></label>`,
      onOpen: (b) => {
        const sync = () => { const v = $('[name=position]', b).value; $('[data-m]', b).classList.toggle('hidden', v !== 'dep_min'); $('[data-t]', b).classList.toggle('hidden', v !== 'other'); };
        $('[name=position]', b).onchange = sync;
        sync();
      },
      onOk: async (b) => {
        const r = await UI.call('savePerson', { id: p?.id, ...UI.read(b) });
        if (!r) return false;
        id = r.id;
        return true;
      },
    });
    return id;
  };
  UI.read = (b) => Object.fromEntries($$('[name]', b).map((x) => [x.name, x.value]));

  // ───────── судова справа ─────────
  UI.caseModal = async (c = null) => {
    const { kinds, status } = UI.state.meta;
    const own = UI.state.settings.profiles.ogp;
    const prosecutors = [...UI.state.people.filter((p) => ['gp', 'gp_dep', 'pros_sr', 'pros'].includes(p.position)), ...(own.name ? [{ id: 'me:ogp', ...own }] : [])];
    let id = null;
    await UI.modal({
      title: c ? 'Справа' : 'Нова справа', wide: true,
      html: `<div class="cols">
        <label class="f"><span class="l">Вид справи</span><select name="kind">${UI.opts(Object.entries(kinds), c?.kind ?? 'criminal')}</select></label>
        <label class="f"><span class="l">Суд</span><select name="court">${UI.opts([['first', 'Суд першої інстанції'], ['appeal', 'Апеляційний суд']], c?.court ?? (UI.state.settings.profiles.court.position === 'judge_appeal' ? 'appeal' : 'first'))}</select></label>
        <div class="f wide${c ? ' hidden' : ''}" data-ind><button type="button" class="btn sm">${UI.icon('text')}Заповнити з тексту обвинувального акта</button></div>
        <label class="f wide"><span class="l">Предмет справи <span class="req">*</span></span><input name="title" maxlength="200" placeholder="Обвинувачення … за ч. 1 ст. …" value="${esc(c?.title)}"></label>
        <label class="f"><span class="l" data-pl></span><input name="plaintiffName" maxlength="120" value="${esc(c?.plaintiff?.name)}"></label>
        <label class="f" data-pass><span class="l">Паспорт</span><input name="plaintiffPassport" maxlength="20" value="${esc(c?.plaintiff?.passport)}"></label>
        <label class="f" data-pros><span class="l">Прокурор у справі</span><select name="prosecutorId">${UI.opts(prosecutors.map((p) => [p.id, p.name]), c?.plaintiff?.personId, '— не вказано —')}</select></label>
        <label class="f"><span class="l" data-df></span><input name="defendantName" maxlength="200" value="${esc(c?.defendant?.name)}"></label>
        <label class="f"><span class="l">Паспорт</span><input name="defendantPassport" maxlength="20" value="${esc(c?.defendant?.passport)}"></label>
        <label class="f"><span class="l">Номер справи</span><input name="no" maxlength="40" placeholder="Порожньо — присвоїться з першим актом" value="${esc(c?.no)}"></label>
        <label class="f"><span class="l">Стан</span><select name="status">${UI.opts(Object.entries(status), c?.status ?? 'filed')}</select></label>
        <label class="f"><span class="l">Засідання призначено на</span><input name="hearingAt" type="datetime-local" max="2099-12-31T23:59" value="${esc(UI.localTime(c?.hearing?.at))}"></label>
        <label class="f"><span class="l">Місце засідання</span><input name="hearingPlace" maxlength="200" value="${esc(c?.hearing?.place ?? 'Зала судових засідань, Капітолій')}"></label>
        <label class="f wide"><span class="l">Нотатки: вимоги, обставини, докази</span><textarea name="notes" rows="4">${esc(c?.notes)}</textarea></label></div>`,
      onOpen: (b) => {
        const el = (n) => $(`[name=${n}]`, b);
        const sync = () => {
          const crim = el('kind').value === 'criminal';
          $('[data-pl]', b).innerHTML = `${crim ? 'Сторона обвинувачення' : 'Позивач / заявник'} <span class="req">*</span>`;
          $('[data-df]', b).textContent = crim ? 'Обвинувачений (кілька — через кому)' : 'Відповідач';
          $('[data-pros]', b).classList.toggle('hidden', !crim);
          $('[data-pass]', b).classList.toggle('hidden', crim);
          if (crim && !el('plaintiffName').value) el('plaintiffName').value = 'Офіс Генерального прокурора штату NG';
        };
        el('kind').onchange = () => {
          if (el('kind').value !== 'criminal' && el('plaintiffName').value === 'Офіс Генерального прокурора штату NG') el('plaintiffName').value = '';
          sync();
        };
        sync();
        $('[data-ind] button', b).onclick = async () => {
          let text = '';
          const yes = await UI.modal({ title: 'Текст обвинувального акта', html: '<p>Вставте текст акта — обвинувачені, паспорт і стаття підставляться самі. Імена мають бути виділені **так**.</p><textarea rows="10"></textarea>', ok: 'Заповнити', onOk: (x) => { text = $('textarea', x).value; } });
          const x = yes && text.trim() ? await UI.call('parseIndictment', { text }) : null;
          if (!x) return;
          el('kind').value = 'criminal';
          sync();
          el('title').value = `Обвинувачення ${x.name}${x.articles ? ` за ${x.articles}` : ''}`;
          el('defendantName').value = x.name; el('defendantPassport').value = x.passport; el('notes').value = text;
        };
      },
      onOk: async (b) => {
        const v = UI.read(b);
        if (v.kind !== 'criminal') v.prosecutorId = '';
        else v.plaintiffPassport = '';
        const r = await UI.call('saveCase', { id: c?.id, ...v });
        if (!r) return false;
        id = r.id;
        return true;
      },
    });
    return id;
  };

  // ───────── справа прокуратури ─────────
  UI.pcaseModal = async (c = null) => {
    const { from, pstatus } = UI.state.meta;
    let id = null;
    await UI.modal({
      title: c ? 'Справа прокуратури' : 'Нова справа прокуратури', wide: true,
      html: `<div class="cols">
        <label class="f wide"><span class="l">Назва або суть <span class="req">*</span></span><input name="title" maxlength="200" value="${esc(c?.title)}"></label>
        <label class="f"><span class="l">Номер кейс-файлу</span><input name="no" maxlength="60" value="${esc(c?.no)}"></label>
        <label class="f"><span class="l">Від кого надійшла</span><select name="from">${UI.opts(from.map((x) => [x, x]), c?.from ?? 'НПУ')}</select></label>
        <label class="f"><span class="l">Прийнято</span><input name="receivedAt" type="datetime-local" max="2099-12-31T23:59" value="${esc(UI.localTime(c?.receivedAt ?? Date.now()))}"></label>
        <label class="f"><span class="l">Стан</span><select name="status">${UI.opts(Object.entries(pstatus), c?.status ?? 'review')}</select></label>
        <label class="f wide"><span class="l">Матеріали, посилання, нотатки</span><textarea name="materials" rows="6">${esc(c?.materials)}</textarea></label></div>`,
      onOk: async (b) => {
        const r = await UI.call('savePcase', { id: c?.id, ...UI.read(b) });
        if (!r) return false;
        id = r.id;
        return true;
      },
    });
    return id;
  };
})();
