import { parse, status, estimate, bySectors, reportKey, pretty, index, search, dia, fecha, hora, alas, falta, dayStart, ymd, H, DAY } from './core.js';

// Адрес сервера напоминаний. Локально страница и сервер на одном адресе.
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const API = LOCAL ? '/api/' : 'https://45.140.201.86/agua/api/';

const $ = id => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const mem = {
  get(k) {
    try {
      return JSON.parse(localStorage.getItem(k));
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch { /* сохранение недоступно — страница работает и без него */ }
  },
};

// Случайный номер браузера: чтобы не считать одного человека дважды. «t» в начале — проверочный, в счётчики не идёт.
let dev = mem.get('d');
if (!dev || (qs.has('test') && dev[0] !== 't')) {
  const r = crypto.getRandomValues(new Uint8Array(8));
  dev = (qs.has('test') ? 't' : 'a') + [...r].map(b => b.toString(16).padStart(2, '0')).join('');
  mem.set('d', dev);
}
const now = () => Date.now() + (LOCAL ? +(qs.get('shift') || 0) * H : 0); // ?shift=часы — только для локальной проверки

const UA = navigator.userAgent;
const IOS = /iPhone|iPad|iPod/.test(UA);
const INAPP = /FBAN|FBAV|FB_IAB|Instagram/.test(UA);
const PUSH = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function post(p, data) {
  const r = await fetch(API + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ d: dev, ...data }) });
  if (!r.ok) {
    throw new Error(r.status);
  }
  return r.json();
}
const track = (t, c, s) => post('e', { t, c, s }).catch(() => {});

let zones = [];
let z = null;

// ---------- поиск ----------
function showSearch() {
  z = null;
  $('zona').hidden = true;
  $('buscar').hidden = false;
  document.title = '¿Cuándo llega el agua a mi colonia? Tegucigalpa y Comayagüela';
  $('q').value = '';
  renderResults();
}
function renderResults() {
  const text = $('q').value.trim();
  const list = text.length < 2 ? [] : search(zones, text);
  $('res').replaceChildren(...list.map(x => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    const s = document.createElement('small');
    const st = status(x.list, now());
    const near = st.next && Math.round((dayStart(st.next.start) - dayStart(now())) / DAY);
    s.textContent = st.now ? 'ahora toca' : near === 0 ? 'hoy' : near === 1 ? 'mañana' : st.next ? `${dia(st.next.start).slice(0, 3)} ${fecha(st.next.start).replace(/ de (...).*/, ' $1')}` : 'sin fecha';
    b.append(x.title, s);
    b.onclick = () => go(x);
    li.append(b);
    return li;
  }));
  const twin = list.some(x => /calendario \d/i.test(x.title));
  $('msg').textContent = text.length < 2 || (list.length && !twin) ? '' : twin ? 'La UMAPS tiene más de un calendario con el mismo nombre. Elija el que coincide con la última vez que le llegó.' : 'No encontramos ese nombre en la lista de la UMAPS. Pruebe con una sola palabra, o con el nombre de la colonia vecina.';
}
function go(x) {
  history.pushState(null, '', `?c=${x.id}`);
  showZone(x);
}

// ---------- район ----------
const cap = s => s[0].toUpperCase() + s.slice(1);
function cuando(t) {
  const n = Math.round((dayStart(t) - dayStart(now())) / DAY);
  return `${n === 0 ? 'hoy' : n === 1 ? 'mañana' : n === -1 ? 'ayer' : `el ${dia(t)} ${fecha(t)}`}`;
}
function showZone(x) {
  z = x;
  mem.set('c', z.id);
  $('buscar').hidden = true;
  $('zona').hidden = false;
  document.title = `Agua en ${z.title}`;
  $('nombre').textContent = z.title;
  scrollTo(0, 0);
  render();
  renderReminder();
  loadReports();
  track('zone', z.id);
}
function render() {
  const t = now();
  const s = status(z.list, t);
  const e = s.now || s.next;
  const last = z.list[z.list.length - 1];
  const est = e ? null : estimate(z.list, t);
  $('hora').hidden = !e;
  $('falta').textContent = '';
  $('fin').textContent = '';
  if (s.now) {
    $('rotulo').textContent = 'Ahora toca agua, según la UMAPS';
    $('dia').textContent = `Desde ${cuando(e.start)}`;
    $('hora').textContent = hora(e.start);
    $('fin').textContent = `Cierre previsto: ${cuando(e.end)}, ${hora(e.end)}`;
  } else if (e) {
    $('rotulo').textContent = 'Próxima fecha, según la UMAPS';
    $('dia').textContent = `${dia(e.start)} ${fecha(e.start)}`;
    $('hora').textContent = hora(e.start);
    $('falta').textContent = falta(e.start, t);
    $('fin').textContent = `Cierre previsto: ${dia(e.end)} ${fecha(e.end).split(' ')[0]}, ${hora(e.end)}`;
  } else {
    $('rotulo').textContent = last ? `La última fue ${cuando(last.start)}, ${hora(last.start)}` : 'Calendario de la UMAPS';
    $('dia').textContent = 'La UMAPS todavía no publica la próxima fecha';
    if (est) {
      $('fin').textContent = `Si sigue cada ${est.step} días, tocaría cerca del ${fecha(est.day)}. Es un cálculo nuestro, no una fecha de la UMAPS.`;
    }
  }
  if (e && bySectors(z.list)) {
    $('rotulo').textContent = s.now ? 'Ahora reparten por sectores, según la UMAPS' : 'Reparten por sectores, según la UMAPS';
  }
  const later = s.now ? [s.next, ...s.later].filter(Boolean) : s.later;
  $('fechas').replaceChildren(...later.map(x => {
    const li = document.createElement('li');
    const a = document.createElement('span');
    const b = document.createElement('span');
    a.textContent = `${cap(dia(x.start))} ${fecha(x.start)}`;
    b.textContent = hora(x.start);
    li.append(a, b);
    return li;
  }));
  $('mas').hidden = !later.length;
  // Хвост месяца: следующая дата ещё не опубликована
  if (e && !later.length) {
    $('mas').hidden = false;
    const li = document.createElement('li');
    li.textContent = 'La UMAPS todavía no publica más fechas.';
    $('fechas').replaceChildren(li);
  }
}

// ---------- напоминание ----------
const rem = () => mem.get('r') || {};
function setRem(v) {
  const r = rem();
  if (v) {
    r[z.id] = v;
  } else {
    delete r[z.id];
  }
  mem.set('r', r);
}
function renderReminder(note) {
  const on = rem()[z.id];
  const { next } = status(z.list, now());
  const push = PUSH && !INAPP && !IOS;
  $('recordar').hidden = !!on;
  $('quitar').hidden = on !== 'push';
  $('chrome').hidden = true;
  $('ics').hidden = true;
  $('recordar').textContent = next || push ? 'Recordarme' : 'Avíseme cuando haya fecha';
  if (on === 'push') {
    $('explica').textContent = next ? 'Recordatorio activado. Le avisamos el día antes y otra vez pocas horas antes.' : 'Aviso activado. Le escribimos cuando la UMAPS publique la próxima fecha.';
  } else if (on === 'ics') {
    $('explica').textContent = 'Las fechas quedaron en el calendario de su teléfono. Cuando la UMAPS publique otras, vuelva aquí para guardarlas.';
    $('ics').hidden = !next;
  } else if (!next) {
    $('explica').textContent = 'Podemos avisarle cuando la UMAPS publique la próxima fecha.';
    $('recordar').textContent = 'Avíseme cuando haya fecha';
  } else {
    $('explica').textContent = '¿Le avisamos antes? Un recordatorio el día antes y otro pocas horas antes, sin dar su número ni su correo.';
  }
  if (bySectors(z.list)) {
    $('explica').textContent = 'En esta colonia el agua sale casi todos los días, pero por sectores. El calendario de la UMAPS no dice qué día le toca al suyo, por eso aquí no hay recordatorio.';
    $('recordar').hidden = true;
  }
  $('rnota').textContent = note || '';
  $('ics').href = `${API}ics?c=${z.id}`;
}
function offerIcs(note) {
  const { next } = status(z.list, now());
  renderReminder(next ? note : 'En este navegador no se pueden activar avisos. Vuelva a entrar en unos días para ver la fecha.');
  $('recordar').hidden = true;
  $('ics').hidden = !next;
}
const key = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function subscription() {
  const reg = await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  const { k } = await (await fetch(`${API}key`)).json();
  const old = await reg.pushManager.getSubscription();
  if (old) {
    // Подписка, сделанная под другой ключ сервера, уведомлений не получит — делаем новую
    if (b64(old.options.applicationServerKey || new ArrayBuffer(0)) === k) {
      return old;
    }
    await old.unsubscribe();
  }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(k) });
}
$('recordar').onclick = async () => {
  const id = z.id;
  if (INAPP && !IOS) {
    // Встроенный браузер Facebook не умеет уведомления: открываем ту же страницу в Chrome
    track('blocked', id, 'inapp');
    renderReminder('Dentro de Facebook no se pueden activar avisos. Abra esta página en Chrome y toque «Recordarme» otra vez.');
    $('recordar').hidden = true;
    $('chrome').hidden = false;
    $('chrome').href = `intent://${location.host}${location.pathname}?c=${id}&s=chrome#Intent;scheme=https;package=com.android.chrome;end`;
    return;
  }
  if (IOS || !PUSH) {
    track('blocked', id, IOS ? 'ios' : 'nopush');
    offerIcs('Guarde las fechas en el calendario de su teléfono: él le avisará el día antes y pocas horas antes.');
    return;
  }
  $('recordar').disabled = true;
  try {
    if (await Notification.requestPermission() !== 'granted') {
      track('blocked', id, 'denied');
      offerIcs('Su navegador no dio permiso para avisos. Puede guardar las fechas en el calendario del teléfono.');
      return;
    }
    const s = await subscription();
    await post('sub', { c: id, s: { endpoint: s.endpoint, p256dh: b64(s.getKey('p256dh')), auth: b64(s.getKey('auth')) } });
    setRem('push');
    renderReminder();
  } catch {
    track('blocked', id, 'error');
    offerIcs('No pudimos activar el aviso. Puede guardar las fechas en el calendario del teléfono o probar más tarde.');
  } finally {
    $('recordar').disabled = false;
  }
};
$('ics').onclick = () => {
  if (rem()[z.id] !== 'ics') {
    track('remind_ics', z.id);
    setRem('ics');
    setTimeout(renderReminder, 1500);
  }
};
$('chrome').onclick = () => track('chrome', z.id);
$('quitar').onclick = async () => {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const s = await reg?.pushManager.getSubscription();
    await post('unsub', { c: z.id, e: s?.endpoint });
    setRem(null);
    renderReminder('Recordatorio quitado.');
  } catch {
    renderReminder('No se pudo quitar. Revise su conexión y pruebe otra vez.');
  }
};

// ---------- отметки соседей ----------
const myKey = () => `${z.id} ${reportKey(z.list, now()) || ymd(now())}`;
function renderReports(r) {
  const near = reportKey(z.list, now());
  const done = mem.get('w') === myKey();
  const h = r?.last && alas(r.last);
  const n = r?.n || 0;
  let t;
  if (!r) {
    t = 'No pudimos cargar los avisos de los vecinos.';
  } else if (n >= 2) {
    t = `Avisaron ${n} vecinos. El último, ${cuando(r.last)} ${h}`;
  } else if (n === 1) {
    t = done ? 'Usted fue el primero en avisar. Cuando otro vecino lo confirme, lo mostramos a todos.' : `Un vecino avisó ${cuando(r.last)} ${h} Falta que otro lo confirme.`;
  } else {
    t = near ? 'Todavía nadie ha avisado. Cuando le llegue, toque el botón y sus vecinos lo verán aquí.' : 'Cuando le llegue, toque el botón y sus vecinos lo verán aquí.';
  }
  $('vecinos').textContent = t;
  $('llego').disabled = done;
  $('llego').textContent = done ? 'Gracias, ya quedó anotado' : 'Ya me llegó el agua';
}
async function loadReports() {
  const id = z.id;
  let r = null;
  try {
    const x = await fetch(`${API}z?c=${id}&d=${dev}`);
    r = x.ok ? await x.json() : null;
  } catch { /* показываем «не удалось загрузить» */ }
  if (z?.id === id) {
    renderReports(r);
  }
}
$('llego').onclick = async () => {
  $('llego').disabled = true;
  try {
    const r = await post('report', { c: z.id });
    mem.set('w', myKey());
    renderReports(r);
  } catch {
    $('llego').disabled = false;
    $('vecinos').textContent = 'No se pudo enviar. Revise su conexión y pruebe otra vez.';
  }
};

// ---------- поделиться ----------
$('wa').onclick = () => {
  const s = status(z.list, now());
  const e = s.now || s.next;
  const url = `${location.origin}${location.pathname}?c=${z.id}&s=wa`;
  const head = s.now ? `Agua en ${z.title}: según la UMAPS abrieron ${cuando(e.start)} ${alas(e.start)}`
    : e ? `Agua en ${z.title}: ${dia(e.start)} ${fecha(e.start)}, ${hora(e.start)}, según la UMAPS (hora aproximada).`
      : `Agua en ${z.title}: la UMAPS todavía no publica la próxima fecha.`;
  track('share', z.id);
  window.open(`https://wa.me/?text=${encodeURIComponent(`${head} Aquí se ven las fechas y se avisa cuando ya llegó: ${url}`)}`, '_blank', 'noopener');
};

// ---------- запуск ----------
// Свежее расписание — у сервера. Если он молчит 3 секунды или недоступен, берём копию рядом со страницей.
async function schedule() {
  const get = async u => {
    const r = await fetch(u);
    if (!r.ok) {
      throw new Error(r.status);
    }
    return r.json();
  };
  const live = get(`${API}schedule`).catch(() => null);
  return await Promise.race([live, new Promise(r => setTimeout(r, 3000))]) || get('z.json').catch(() => live);
}
function route() {
  const id = +new URLSearchParams(location.search).get('c');
  const x = zones.find(a => a.id === id || a.also.includes(id));
  if (x) {
    showZone(x);
  } else {
    showSearch();
  }
}
$('q').oninput = renderResults;
$('q').onkeydown = ev => {
  if (ev.key === 'Enter') {
    $('res').querySelector('button')?.click();
  }
};
$('cambiar').onclick = () => {
  history.pushState(null, '', location.pathname);
  mem.set('c', null);
  showSearch();
  $('q').focus();
};
addEventListener('popstate', route);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && z) {
    render();
    loadReports();
    track('open', z.id, 'volver');
  }
});
setInterval(() => z && !document.hidden && render(), 60e3);

const src = (qs.get('s') || '').slice(0, 12);
track(src === 'push' ? 'push_open' : 'open', null, src);
try {
  const j = await schedule();
  const lists = j.p.map(parse);
  zones = index(j.z.map(([id, name, p, also]) => ({ id, name, title: pretty(name), list: lists[p], also: also || [] })));
  $('act').textContent = `, leído el ${fecha(Date.parse(j.u))}`;
  const saved = mem.get('c');
  if (!qs.has('c') && saved && zones.some(x => x.id === saved)) {
    history.replaceState(null, '', `?c=${saved}`);
  }
  route();
} catch {
  $('buscar').hidden = false;
  $('msg').textContent = 'No se pudo cargar el calendario. Revise su conexión y vuelva a abrir la página.';
}
