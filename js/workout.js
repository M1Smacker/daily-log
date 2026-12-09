// The Workout screen: the day's exercises, a swap for each, two buttons for how it went, and the cardio.
//
// Nothing is logged lift by lift. You read the list, train, then tap "Full workout done" or
// "Minimum done". The day is stored as:
//   workout: { session, minimum, finished, swapped: [exerciseId], lifts }
// swapped is the lifts swapped for their alternative for that day only. lifts is whatever older
// versions of the app saved there: it is kept, never shown, never changed.
// Cardio is stored on the day as cardio: [{ id, type, minutes }].

import * as rules from './rules.js';
import * as store from './store.js';
import { ui, ctx } from './state.js';
import { sessions, withSwaps, altKind, KINDS } from './exercises.js';
import { esc, num, longDate, CHEVRON, actions, forms, app, closeSheet, field, readNumber } from './ui.js';

const range = ([a, b], unit = '') => (a === b ? `${a}${unit}` : `${a} to ${b}${unit}`);
const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;
const restText = ([a, b]) => (b % 60 === 0 && a % 60 === 0 ? `${range([a / 60, b / 60])} min` : range([a, b], ' s'));
const video = (name) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} form`)}`;
const CARDIO_KINDS = [...rules.CARDIO_TYPES, 'Other'];
const MAX_CARDIO = 20; // the most the database accepts on one day

// Everything the screen needs to know about the workout on one day.
function view() {
  const c = ctx();
  const key = ui.workoutDay ?? c.key;
  const days = rules.schedule(c.plan, c.log, c.key);
  const saved = c.data.days[key]?.workout;
  const mark = c.log[key]?.type;
  const marked = mark === 'done' || mark === 'min';
  // A session picked with "Do a different session" counts until the day is marked.
  const pick = !marked && ui.pick?.key === key && sessions[ui.pick.id] ? ui.pick.id : null;
  const sessionId = pick ?? saved?.session ?? days.find((d) => d.key === key)?.session ?? rules.nextUp(days, c.key)?.session;
  if (!sessions[sessionId]) return null;
  const phase = rules.phaseFor(key, c.plan.phases);
  const w = {
    ...(saved ?? {}), session: sessionId, minimum: marked ? mark === 'min' : false, finished: marked,
    swapped: Array.isArray(saved?.swapped) ? saved.swapped : [], lifts: saved?.lifts ?? {},
  };
  const swapped = new Set(w.swapped);
  const lifts = withSwaps(sessions[sessionId], c.plan.swaps).map((ex, i) => {
    const [altName, ...altRest] = (ex.alt ?? '').split(',');
    const today = swapped.has(ex.id) && Boolean(altName.trim()) && !ex.base;
    return {
      ...ex, n: i + 1, planned: rules.setsFor(ex, phase, key, false),
      today, altName: altName.trim(), altNote: altRest.join(',').trim(),
    };
  });
  return { c, key, isToday: key === c.key, phase, w, lifts, session: c.plan.sessions[sessionId] };
}

// ----- The list -----

function swapPart(ex) {
  const parts = [];
  if (ex.altName && !ex.base) {
    parts.push(ex.today
      ? `<div class="note"><b>Swapped for today</b>${esc(ex.altName)}${ex.altNote ? `, ${esc(ex.altNote)}` : ''}. <button type="button" class="link" data-act="unswap-today" data-ex="${ex.id}">Back to ${esc(ex.name)}</button>
         <a class="link" href="${video(ex.altName)}" target="_blank" rel="noopener">Form video for this</a></div>`
      : `<button type="button" class="btn compact" data-act="swap-today" data-ex="${ex.id}">Swap for today: ${esc(ex.altName)}</button>`);
  }
  if (ex.base) {
    parts.push(`<button type="button" class="link" data-act="unswap-lift" data-id="${ex.base}">Go back to the original lift</button>`);
  } else {
    parts.push(`
    <details>
      <summary class="link">Your gym does not have this? Swap it for good</summary>
      <div class="unfold"><form class="stack" data-form="swap-lift" novalidate>
        <input type="hidden" name="id" value="${ex.id}">
        <label class="field"><span>Do this instead</span>
          <input name="name" type="text" maxlength="60" autocomplete="off" value="${esc(ex.altName)}" required>
        </label>
        <button class="btn compact">Swap from now on</button>
      </form></div>
    </details>`);
  }
  return parts.join('');
}

// One exercise. Tapping it shows the details; nothing needs tapping to do the workout.
function row(ex) {
  const open = ui.openLift === ex.id;
  const shown = ex.today ? ex.altName : ex.name;
  return `
    <div class="sheet-lift${open ? ' open' : ''}${ex.today ? ' swapped' : ''}" id="lift-${ex.id}">
      <button type="button" class="sheet-head" data-act="open-lift" data-ex="${ex.id}" aria-expanded="${open}">
        <span class="lift-n">${ex.n}</span>
        <span class="lift-text"><b>${esc(shown)}</b><small>${ex.planned} x ${range(ex.reps)}${ex.per ? ` ${ex.per}` : ''}${ex.today ? ', swapped for today' : ''}</small></span>
        <span class="target"><small>${CHEVRON}</small></span>
      </button>
      ${open ? `
        <div class="unfold${ui.fresh === ex.id ? ' fresh' : ''}"><div class="sheet-more">
          <div class="pair">
            <a class="btn compact" href="${video(shown)}" target="_blank" rel="noopener">Form video</a>
            <button type="button" class="btn compact" data-act="start-rest" data-sec="${ex.rest[1]}">Rest ${clock(ex.rest[1])}</button>
          </div>
          <div class="small muted">Rest about ${restText(ex.rest)} between sets.</div>
          ${ex.note && !ex.today ? `<div class="muted" style="font-size:14px">${esc(ex.note)}</div>` : ''}
          ${swapPart(ex)}
        </div></div>` : ''}
    </div>`;
}

// ----- Cardio -----

// The easy cardio for a day: the target, one tap to log it, what is logged, and a way to log a
// different length. Also drawn on Today once the workout is done.
export function cardioCard(c, key) {
  const day = c.data.days[key] ?? {};
  const minimum = c.log[key]?.type === 'min';
  const minutes = rules.cardioMinutes(c.plan, key, minimum);
  const easy = Boolean(rules.focusFor(c.plan, key));
  const list = Array.isArray(day.cardio) ? day.cardio : [];
  const first = rules.firstWeek(c.plan, key) && !minimum;
  return `
    <section class="card" id="cardio-card">
      <span class="card-title">Cardio</span>
      <span class="card-tag">${easy ? 'optional' : `${minutes} min`}</span>
      <div class="muted" style="font-size:14px">${easy
        ? 'No target in your two easy weeks. Some easy cardio after the weights is still good for belly fat.'
        : `${minutes} minutes after the weights${minimum ? ' (a Minimum day gets the short one)' : ''}. Easy: you can talk, but you could not sing.`}</div>
      ${first && !easy ? '<div class="small muted">First week back, so it is the short one. It grows after that.</div>' : ''}
      <div class="pair">
        <button type="button" class="btn primary" data-act="cardio-quick" data-type="Bike" data-minutes="${minutes}" data-day="${key}">Bike, ${minutes} min</button>
        <button type="button" class="btn" data-act="cardio-quick" data-type="Treadmill walk" data-minutes="${minutes}" data-day="${key}">Treadmill walk, ${minutes} min</button>
      </div>
      ${list.map((x) => `
        <div class="row cardio-row"><span><b>${esc(x.type)}</b>, ${num(x.minutes)} min</span>
          <button type="button" class="btn compact quiet" data-act="remove-cardio" data-id="${esc(x.id)}" data-day="${key}">Remove</button></div>`).join('')}
      <details>
        <summary class="link">Did a different length?</summary>
        <div class="unfold"><form class="stack" data-form="cardio" data-day="${key}" novalidate>
          <div class="field-grid">
            <label class="field"><span>Type</span>
              <select name="type">${CARDIO_KINDS.map((t) => `<option>${t}</option>`).join('')}</select>
            </label>
            ${field('minutes', 'Minutes', '', { decimal: false })}
          </div>
          <button class="btn compact">Add cardio</button>
        </form></div>
      </details>
      <div class="small muted">On the flat treadmill, walk fast rather than run. Steps still come first on days off.</div>
    </section>`;
}

// The plan's cardio starts counting from the first cardio or workout logged.
function startCardioPlan(c, key) {
  if (!rules.isDay(c.plan.cardioFrom)) store.setPlan({ cardioFrom: key });
}

export function logCardio(key, type, minutes) {
  const c = ctx();
  const list = c.data.days[key]?.cardio ?? [];
  if (list.length >= MAX_CARDIO || !(minutes > 0)) return;
  // A double tap is one session, not two.
  const last = list.at(-1);
  if (last && last.type === type && last.minutes === minutes && Date.now() - parseInt(last.id, 36) < 3000) return;
  startCardioPlan(c, key);
  store.setDay(key, { cardio: [...list, { id: Date.now().toString(36), type, minutes: Math.round(minutes) }] });
}

actions['cardio-quick'] = (el) => {
  const type = CARDIO_KINDS.includes(el.dataset.type) ? el.dataset.type : 'Other';
  logCardio(el.dataset.day ?? ctx().key, type, Number(el.dataset.minutes));
};
forms.cardio = (fd, form) => {
  const minutes = readNumber(fd, 'minutes');
  if (!minutes || minutes > 600) return 'Type how many minutes, up to 600.';
  const type = CARDIO_KINDS.includes(fd.get('type')) ? fd.get('type') : 'Other';
  const key = rules.isDay(form?.dataset?.day) ? form.dataset.day : ctx().key;
  if ((ctx().data.days[key]?.cardio ?? []).length >= MAX_CARDIO) return 'That is the most cardio entries one day can hold.';
  logCardio(key, type, Math.round(minutes));
};
actions['remove-cardio'] = (el) => {
  const c = ctx();
  const key = rules.isDay(el.dataset.day) ? el.dataset.day : (ui.workoutDay ?? c.key);
  store.setDay(key, { cardio: (c.data.days[key]?.cardio ?? []).filter((x) => x.id !== el.dataset.id) });
};

// ----- The screen -----

// The effort rule, said once. The first week back is easier on purpose.
function effortNote(v) {
  const first = rules.firstWeek(v.c.plan, v.key);
  const [lo, hi] = first ? [3, 4] : rules.targetRir(v.phase, v.key);
  return `
    <div class="note"><b>${first ? 'First week back, take it easy' : 'How hard'}</b>Stop ${range([lo, hi])} reps short of your limit on every set. When a set feels easy, add a rep next time. When every set reaches the top of the range, add a little weight.${first ? ' The full plan starts next week.' : ''}</div>`;
}

export function workoutView() {
  const v = view();
  if (!v) return { title: 'Workout', sub: 'The plan is complete', body: '<section class="card"><div class="muted">Every session in the plan is done.</div></section>' };
  const past = v.isToday ? '' : `<div class="note"><b>A past session</b>${longDate(v.key)}. <button type="button" class="link" data-act="workout-today">Back to today</button></div>`;
  const rest = `
    <div class="rest-slot${ui.rest ? ' on' : ''}" id="rest">
      <div class="rest-bar">
        <span class="small">Rest</span><span class="big" data-rest-time></span>
        <button type="button" class="btn compact" data-act="rest-more">+30 s</button>
        <button type="button" class="btn compact" data-act="rest-skip">Skip</button>
      </div>
    </div>`;
  const list = v.lifts.map((ex, i) => row(ex) + (i === rules.MIN_EXERCISES - 1 && v.lifts.length > rules.MIN_EXERCISES
    ? '<div class="min-line">Minimum session ends here</div>' : '')).join('');
  const buttons = v.w.finished
    ? `<div class="note"><b>${v.w.minimum ? 'Minimum workout done' : 'Full workout done'}</b>Saved.
        <button type="button" class="link" data-act="reopen-workout">Not done after all? Reopen it</button></div>`
    : `<div class="card raised">
        <div class="card-title">When you are done</div>
        <div class="pair">
          <button type="button" class="btn primary" data-act="finish-workout" data-minimum="false">Full workout done</button>
          <button type="button" class="btn" data-act="finish-workout" data-minimum="true">Minimum done</button>
        </div>
        <div class="small muted">Minimum is the first ${rules.MIN_EXERCISES} exercises with 2 sets each, about 30 minutes. It counts in full.</div>
      </div>`;
  return {
    title: v.session.name,
    sub: `${v.session.about}${v.phase ? `, ${v.phase.name.toLowerCase()}` : ''}`,
    body: `${past}${v.w.finished ? '' : effortNote(v)}${rest}
      <section class="card sheet-card">
        <span class="card-title">The workout</span>
        <span class="card-tag">${v.lifts.length} exercises</span>
        <div class="muted" style="font-size:14px">Read it once, then put the phone away. Tap an exercise for its form video, rest timer and swap.</div>
        <div>${list}</div>
      </section>
      ${buttons}
      ${cardioCard(v.c, v.key)}`,
  };
}

// ----- Saving -----

// Marks a day done, keeping the session it was, so the cycle carries on from there. The
// lifts an older version saved on that day stay as they are.
export function finishDay(key, sessionId, minimum) {
  const c = ctx();
  const saved = c.data.days[key]?.workout;
  const w = { ...(saved ?? {}), lifts: saved?.lifts ?? {}, session: sessionId, minimum, finished: true };
  startCardioPlan(c, key);
  store.setDay(key, { workout: w, session: { type: minimum ? 'min' : 'done' } });
}

const put = (v, w) => store.setDay(v.key, { workout: w });
const swappedWith = (v, id, on) => {
  const now = new Set(v.w.swapped);
  if (on) now.add(id); else now.delete(id);
  return { ...v.w, swapped: [...now] };
};
actions['swap-today'] = (el) => { const v = view(); if (v) put(v, swappedWith(v, el.dataset.ex, true)); };
actions['unswap-today'] = (el) => { const v = view(); if (v) put(v, swappedWith(v, el.dataset.ex, false)); };

// Swapping a lift the gym does not have, for good.
forms['swap-lift'] = (fd) => {
  const name = String(fd.get('name')).trim().slice(0, 60);
  if (!name) return 'Type the name of the lift you will do instead.';
  ui.openLift = null;
  store.setPlan({ swaps: { ...ctx().plan.swaps, [fd.get('id')]: { name, kind: altKind(name) in KINDS ? altKind(name) : 'machine' } } });
};
actions['unswap-lift'] = (el) => {
  const { [el.dataset.id]: gone, ...swaps } = ctx().plan.swaps ?? {};
  ui.openLift = null;
  store.setPlan({ swaps });
};
actions['open-lift'] = (el) => { ui.openLift = ui.openLift === el.dataset.ex ? null : el.dataset.ex; ui.fresh = ui.openLift; app.redraw(); };

actions['finish-workout'] = (el) => {
  const v = view();
  if (!v) return;
  ui.rest = null;
  ui.openLift = null;
  finishDay(v.key, v.w.session, el.dataset.minimum === 'true');
  // Cardio comes after the weights, so the screen moves on to it.
  requestAnimationFrame(() => document.getElementById('cardio-card')
    ?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
};
actions['reopen-workout'] = () => {
  const v = view();
  if (!v) return;
  store.setDay(v.key, { workout: { ...v.w, finished: false }, session: null });
};
actions['workout-today'] = () => { ui.workoutDay = null; ui.openLift = null; ui.nextEnter = 'from-right'; app.redraw(); };
// From Today and from the day sheet.
actions['start-workout'] = (el) => {
  ui.workoutDay = el.dataset.day ?? null;
  ui.pick = el.dataset.session ? { key: ui.workoutDay ?? ctx().key, id: el.dataset.session } : null;
  ui.openLift = null;
  closeSheet();
  if (location.hash === '#workout') { ui.nextEnter = 'from-left'; app.redraw(); }
  else location.hash = 'workout';
};

// ----- Rest timer -----
// Optional. Counts against the clock, so it is still right after the phone was locked.
// It cannot buzz while the phone is locked: a web app is paused in the background.

function startRest(seconds) {
  ui.rest = { endsAt: Date.now() + seconds * 1000 };
  tick();
}
actions['start-rest'] = (el) => startRest(Number(el.dataset.sec));
actions['rest-more'] = () => { if (ui.rest) { ui.rest.endsAt = Math.max(ui.rest.endsAt, Date.now()) + 30000; tick(); } };
actions['rest-skip'] = () => { ui.rest = null; tick(); };

const OVER_SHOWS_MS = 4000;
function tick() {
  const bar = document.getElementById('rest');
  if (!bar) return;
  const left = ui.rest ? Math.ceil((ui.rest.endsAt - Date.now()) / 1000) : null;
  if (left === null || ui.rest.endsAt + OVER_SHOWS_MS < Date.now()) {
    ui.rest = null;
    bar.classList.remove('on'); // the last time stays on it while it slides away
    return;
  }
  bar.classList.add('on');
  bar.classList.toggle('over', left <= 0);
  bar.querySelector('[data-rest-time]').textContent = left > 0 ? clock(left) : 'Rest over';
}
setInterval(tick, 250);
export const refreshRest = tick;
