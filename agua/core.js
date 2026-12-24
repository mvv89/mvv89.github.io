// Общая логика страницы и сервера: время Гондураса, поиск, ближайшая подача, напоминания.
export const H = 3600e3;
export const DAY = 24 * H;
const TZ = 6 * H; // Гондурас: UTC−6 круглый год, без летнего времени

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ---------- время ----------
const loc = t => new Date(t - TZ);
export const at = (y, m, d, hh = 0, mm = 0) => Date.UTC(y, m - 1, d, hh, mm) + TZ;
export const dayStart = t => Math.floor((t - TZ) / DAY) * DAY + TZ;
export const hourOf = t => loc(t).getUTCHours();
export const ymd = t => loc(t).toISOString().slice(0, 10);
export const mes = t => MESES[loc(t).getUTCMonth()];
export const fecha = t => `${loc(t).getUTCDate()} de ${mes(t)}`;
export const dia = t => DIAS[loc(t).getUTCDay()];
export function hora(t) {
  const d = loc(t);
  const h = d.getUTCHours();
  return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}\u00a0${h < 12 ? 'a.\u00a0m.' : 'p.\u00a0m.'}`;
}
export const alas = t => `${hourOf(t) % 12 === 1 ? 'a la' : 'a las'} ${hora(t)}`;
export function falta(t, now) {
  const dias = Math.round((dayStart(t) - dayStart(now)) / DAY);
  const min = Math.round((t - now) / 60e3);
  if (min < 60) {
    return min <= 1 ? 'Falta 1 minuto' : `Faltan ${min} minutos`;
  }
  const horas = Math.round(min / 60);
  if (dias === 0 || horas <= 12) {
    return `${dias === 0 ? 'Es hoy' : 'Es mañana'}, ${horas === 1 ? 'falta 1 hora' : `faltan ${horas} horas`}`;
  }
  return dias === 1 ? 'Es mañana' : `Faltan ${dias} días`;
}

// ---------- расписание ----------
// Строка вида "20261229 1800 1000;…": дата, открытие, закрытие. Закрытие не позже открытия — значит, на следующий день.
export function parse(p) {
  return p.split(';').filter(Boolean).map(s => {
    const [d, a, b] = s.split(' ');
    const base = [+d.slice(0, 4), +d.slice(4, 6), +d.slice(6, 8)];
    const start = at(...base, +a.slice(0, 2), +a.slice(2));
    let end = at(...base, +b.slice(0, 2), +b.slice(2));
    if (end <= start) {
      end += DAY;
    }
    return { start, end };
  });
}

// now — идёт сейчас по графику, next — ближайшая будущая, prev — последняя закончившаяся
export function status(list, t) {
  return {
    now: list.find(e => e.start <= t && t < e.end) || null,
    next: list.find(e => e.start > t) || null,
    prev: list.filter(e => e.end <= t).pop() || null,
    later: list.filter(e => e.start > t).slice(1),
  };
}

// Примерная дата, когда UMAPS ещё не опубликовал месяц: только при ровном шаге последних подач
export function estimate(list, t) {
  const last = list.slice(-4);
  if (last.length < 3) {
    return null;
  }
  const gaps = last.slice(1).map((e, i) => Math.round((dayStart(e.start) - dayStart(last[i].start)) / DAY));
  const min = Math.min(...gaps);
  const max = Math.max(...gaps);
  if (max - min > 1) {
    return null;
  }
  const step = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1];
  const day = last[last.length - 1].start + step * DAY;
  return day > t ? { step, day } : null;
}

// Вода «почти каждый день» — это очередь секторов внутри района (Villa Nueva, Nueva Suyapa), а какой сектор когда, UMAPS не пишет
export function bySectors(list) {
  const days = [...new Set(list.map(e => dayStart(e.start)))].slice(-12);
  const daily = days.slice(1).filter((d, i) => d - days[i] <= DAY).length;
  return days.length >= 8 && daily > days.length / 2;
}

// К какой подаче относится отметка соседа: подача может сдвинуться на день в обе стороны
export function reportKey(list, t) {
  const near = list
    .filter(e => t >= e.start - DAY && t <= e.end + DAY)
    .map(e => ({ e, d: t < e.start ? e.start - t : t > e.end ? t - e.end : 0 }))
    .sort((a, b) => a.d - b.d)[0];
  return near ? ymd(near.e.start) : null;
}

// Когда напоминать: накануне в 18:00 и за 3 часа (если это ночь — в 21:00 вечером до неё).
// Где вода идёт через день или чаще — только один раз, перед самой подачей.
export function reminders(e, list = []) {
  const eve = dayStart(e.start) - DAY + 18 * H;
  let soon = e.start - 3 * H;
  const h = hourOf(soon);
  if (h >= 22) {
    soon = dayStart(soon) + 21 * H;
  } else if (h < 6) {
    soon = dayStart(soon) - 3 * H;
  }
  const often = list.some(x => x.start < e.start && x.start > e.start - 2.5 * DAY);
  return [...(often ? [] : [{ kind: 'eve', at: eve }]), { kind: 'soon', at: soon }];
}

// ---------- названия и поиск ----------
export const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const SMALL = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'a', 'en', 'parte', 'alta', 'baja', 'media', 'sector', 'sectores', 'zona', 'etapa', 'operado', 'por', 'con', 'junta', 'agua', 'adicional', 'calendario']);
export function pretty(name) {
  let first = true;
  return name.toLowerCase().replace(/[\p{L}\d.]+/gu, w => {
    const keep = !first && SMALL.has(w);
    first = false;
    if (/^(i{1,3}|iv|vi{0,3}|ix)$/.test(w)) {
      return w.toUpperCase();
    }
    return keep ? w : w[0].toUpperCase() + w.slice(1);
  });
}

const PREFIX = /^(col|colonia|bo|bario|barrio|res|resid|residencial|urb|urbanizacion|ald|aldea|rpto|reparto|lot|lotificacion|condominio|condominios)$/;
const STOP = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'en']);
// Звучание по-испански: b=v, s=z=c, ll=y, h немая, qu=k
const sound = w => w.replace(/h/g, '').replace(/qu/g, 'k').replace(/c(?=[ei])/g, 's').replace(/[cq]/g, 'k').replace(/z/g, 's')
  .replace(/v/g, 'b').replace(/ll/g, 'y').replace(/g(?=[ei])/g, 'j').replace(/w/g, 'u').replace(/(.)\1/g, '$1');
const SHORT = { fco: 'francisco', sta: 'santa', sto: 'santo', gral: 'general', sn: 'san', ma: 'maria' };
const words = s => plain(s).replace(/[^a-z0-9ñ]+/g, ' ').trim().split(' ').filter(Boolean).map(w => SHORT[w] || w);
export function tokens(s) {
  const all = words(s);
  const main = all.filter(w => !PREFIX.test(w) && !STOP.has(w));
  return (main.length ? main : all).map(sound);
}

function dist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) {
    return max + 1;
  }
  let pp = [];
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) {
      const eq = a[i - 1] === b[j - 1] ? 0 : 1;
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + eq);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        c[j] = Math.min(c[j], pp[j - 2] + 1);
      }
    }
    pp = p;
    p = c;
  }
  return p[b.length];
}

function scoreWord(q, w) {
  if (q === w) {
    return 0;
  }
  if (w.startsWith(q)) {
    return 0.2;
  }
  if (q.length >= 4 && w.includes(q)) {
    return 0.6;
  }
  const max = q.length <= 3 ? 0 : q.length <= 6 ? 1 : 2;
  if (!max) {
    return Infinity;
  }
  const d = Math.min(dist(q, w, max), w.length > q.length ? dist(q, w.slice(0, q.length), max) + 0.3 : Infinity);
  return d <= max + 0.3 ? 0.5 + d : Infinity;
}

// zones: [{ id, name, tk }] — tk готовит index()
export const index = zones => zones.map(z => ({ ...z, tk: tokens(z.name) }));
export function search(zones, q, limit = 12) {
  const qt = tokens(q);
  if (!qt.length) {
    return [];
  }
  const res = [];
  for (const z of zones) {
    let sum = 0;
    for (const w of qt) {
      sum += Math.min(...z.tk.map(x => scoreWord(w, x)), scoreWord(w, z.tk.join('')) + 0.1);
    }
    if (sum < Infinity) {
      res.push({ z, s: sum + (z.tk[0]?.startsWith(qt[0]) ? 0 : 0.3) + z.tk.length * 0.02 });
    }
  }
  return res.sort((a, b) => a.s - b.s || a.z.name.localeCompare(b.z.name)).slice(0, limit).map(r => r.z);
}
