// Опис полів форм і перевірка введеного. Ті самі описи отримує інтерфейс і будує з них форми
const { fail, clean, num, amount, kyivParse, LONG } = require('./util');

const opt = (options) => options.map((o) => (Array.isArray(o) ? { v: o[0], l: o[1] } : typeof o === 'string' ? { v: o, l: o } : o));

const F = {
  text: (k, label, o = {}) => ({ k, label, type: 'text', ...o }),
  area: (k, label, o = {}) => ({ k, label, type: 'area', ...o }),
  num: (k, label, o = {}) => ({ k, label, type: 'num', ...o }),
  money: (k, label, o = {}) => ({ k, label, type: 'money', ...o }),
  date: (k, label, o = {}) => ({ k, label, type: 'date', ...o }),
  datetime: (k, label, o = {}) => ({ k, label, type: 'datetime', ...o }),
  sel: (k, label, options, o = {}) => ({ k, label, type: 'sel', options: opt(options), ...o }),
  checks: (k, label, options, o = {}) => ({ k, label, type: 'checks', options: opt(options), ...o }),
  bool: (k, label, o = {}) => ({ k, label, type: 'bool', ...o }),
  person: (k, label, o = {}) => ({ k, label, type: 'person', ...o }),
  citizen: (k, label, o = {}) => ({ k, label, type: 'citizen', ...o }),
  docref: (k, label, o = {}) => ({ k, label, type: 'docref', ...o }),
  case: (k, label, o = {}) => ({ k, label, type: 'case', ...o }),
  list: (k, label, fields, o = {}) => ({ k, label, type: 'list', fields, ...o }),
  info: (text) => ({ k: `_${Math.random().toString(36).slice(2, 7)}`, type: 'info', text }),
};

const shown = (f, v) => {
  if (!f.showIf) return true;
  const cur = v[f.showIf.k];
  const want = [].concat(f.showIf.v);
  return Array.isArray(cur) ? cur.some((x) => want.includes(x)) : want.includes(cur);
};

// ctx: { db } — для перевірки посилань на людей, документи, справи
function normalize(fields, input = {}, ctx = {}) {
  const out = {};
  for (const f of fields) {
    if (f.type === 'info') continue;
    if (!shown(f, out)) continue;
    const raw = input[f.k];
    const empty = raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && !raw.length);
    // lenient — для попереднього перегляду: незаповнені обов’язкові поля не зупиняють побудову бланка
    const need = !ctx.lenient && f.req && !f.optionalIf?.(out);
    let v;
    switch (f.type) {
      case 'text': v = clean(raw, f.max ?? LONG); break;
      case 'area': v = clean(raw, f.max ?? LONG); break;
      case 'num':
      case 'money':
        v = empty ? null : f.type === 'money' ? amount(raw) : num(raw);
        if (!empty && v === null) fail(`«${f.label}»: впишіть суму цифрами, наприклад 2 500 000.`);
        if (v !== null && f.min !== undefined && v < f.min) fail(`«${f.label}»: не менше ${f.min}.`);
        if (v !== null && f.max !== undefined && v > f.max) fail(`«${f.label}»: не більше ${f.max}.`);
        break;
      case 'date':
      case 'datetime':
        v = empty ? null : kyivParse(raw);
        if (!empty && !v) fail(`«${f.label}»: невірна дата.`);
        break;
      case 'sel':
        v = empty ? '' : String(raw);
        if (v && !f.options.some((o) => o.v === v)) fail(`«${f.label}»: оберіть значення зі списку.`);
        break;
      case 'checks':
        v = (Array.isArray(raw) ? raw : []).map(String).filter((x) => f.options.some((o) => o.v === x));
        break;
      case 'bool':
        v = raw === true || raw === 'true' || raw === 'on' || raw === 1;
        if (f.req && !v && !ctx.lenient) fail(`Потрібне підтвердження: «${f.label}».`);
        break;
      case 'person': {
        v = empty ? '' : String(raw);
        if (v && !ctx.db?.get('people', v)) fail(`«${f.label}»: такої особи немає в реєстрі.`);
        break;
      }
      case 'citizen': {
        const o = raw && typeof raw === 'object' ? raw : {};
        v = { name: clean(o.name, 80), passport: clean(o.passport, 20) };
        if (need && !v.name) fail(`«${f.label}»: вкажіть ім’я та прізвище.`);
        if (need && f.passport !== false && !v.passport) fail(`«${f.label}»: вкажіть номер паспорта.`);
        if (!v.name && !v.passport) v = null;
        break;
      }
      case 'docref': {
        v = empty ? '' : String(raw);
        if (v) {
          const d = ctx.db?.get('docs', v);
          if (!d || d.status !== 'published') fail(`«${f.label}»: документ не знайдено серед оприлюднених.`);
          if (f.index && !f.index.includes(d.index)) fail(`«${f.label}»: потрібен документ з індексом ${f.index.join(' / ')}.`);
        }
        break;
      }
      case 'case': {
        v = empty ? '' : String(raw);
        if (v && !ctx.db?.get('cases', v)) fail(`«${f.label}»: справу не знайдено.`);
        break;
      }
      case 'list': {
        const rows = Array.isArray(raw) ? raw.slice(0, f.maxRows ?? 20) : [];
        v = rows.map((r) => normalize(f.fields, r, ctx)).filter((r) => Object.values(r).some((x) => x !== '' && x !== null));
        if (need && !v.length) fail(`«${f.label}»: додайте хоча б один рядок.`);
        break;
      }
      default: v = clean(raw);
    }
    if (need && f.type !== 'bool' && f.type !== 'list' && f.type !== 'citizen' && (v === '' || v === null || (Array.isArray(v) && !v.length))) {
      fail(`Заповніть поле «${f.label}».`);
    }
    out[f.k] = v;
  }
  return out;
}

// Для сайту: без функцій
const publicFields = (fields) => fields.map(({ optionalIf, allow, ...f }) => (f.fields ? { ...f, fields: publicFields(f.fields) } : f));

module.exports = { F, normalize, publicFields, shown };
