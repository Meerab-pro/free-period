// week.js — the whole of the scheduling. No UI in here, so it can be tested
// on its own, and no server anywhere: a group's week lives in the link.

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const START_HOUR = 7;          // the grid runs 07:00 to 22:00
const END_HOUR = 22;
const SLOT_MINUTES = 30;
const SLOTS_PER_DAY = ((END_HOUR - START_HOUR) * 60) / SLOT_MINUTES;   // 30
const TOTAL_SLOTS = SLOTS_PER_DAY * DAYS.length;                        // 210

const MAX_PEOPLE = 12;
const MAX_NAME = 24;

function slotIndex(day, slotOfDay) {
  if (!Number.isInteger(day) || day < 0 || day >= DAYS.length) {
    throw new Error('no such day: ' + day);
  }
  if (!Number.isInteger(slotOfDay) || slotOfDay < 0 || slotOfDay >= SLOTS_PER_DAY) {
    throw new Error('no such time: ' + slotOfDay);
  }
  return day * SLOTS_PER_DAY + slotOfDay;
}

function slotLabel(slotOfDay) {
  const mins = START_HOUR * 60 + slotOfDay * SLOT_MINUTES;
  const h = Math.floor(mins / 60), m = mins % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

// The time at the END of a slot, which is what a block's finish time is.
function slotEndLabel(slotOfDay) {
  return slotLabel(slotOfDay + 1 <= SLOTS_PER_DAY ? slotOfDay + 1 : SLOTS_PER_DAY);
}

function emptyWeek() {
  return new Uint8Array(TOTAL_SLOTS);   // 0 = free, 1 = busy
}

function makePerson(name, busy) {
  const n = String(name == null ? '' : name).trim().slice(0, MAX_NAME);
  const b = busy instanceof Uint8Array ? busy : emptyWeek();
  if (b.length !== TOTAL_SLOTS) throw new Error('a week must have ' + TOTAL_SLOTS + ' slots');
  return { name: n || 'Someone', busy: b };
}

// ---------- the link ----------
// A group's whole week packs into the URL, so there is no server, no account
// and nothing to leak. Bits are packed 8 slots to a byte, then base64url.

function packBits(busy) {
  const bytes = new Uint8Array(Math.ceil(TOTAL_SLOTS / 8));
  for (let i = 0; i < TOTAL_SLOTS; i++) {
    if (busy[i]) bytes[i >> 3] |= (1 << (i & 7));
  }
  return bytes;
}

function unpackBits(bytes) {
  const busy = emptyWeek();
  for (let i = 0; i < TOTAL_SLOTS; i++) {
    if (bytes[i >> 3] & (1 << (i & 7))) busy[i] = 1;
  }
  return busy;
}

function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
  const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64 + '==='.slice((b64.length + 3) % 4);
  const bin = typeof atob === 'function' ? atob(pad) : Buffer.from(pad, 'base64').toString('binary');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function encodeGroup(people) {
  if (!Array.isArray(people)) throw new Error('a group is a list of people');
  // People are separated by "." and encodeURIComponent leaves "." alone, so a
  // name like "a.b" would split into two. Escape it explicitly.
  const safeName = n => encodeURIComponent(n).replace(/\./g, '%2E');
  return 'v1.' + people.slice(0, MAX_PEOPLE).map(p =>
    safeName(p.name) + '~' + toB64url(packBits(p.busy))).join('.');
}

// Anything unreadable comes back as an empty group rather than a wrong one.
function decodeGroup(code) {
  if (typeof code !== 'string' || code.indexOf('v1.') !== 0) return [];
  const out = [];
  for (const chunk of code.slice(3).split('.')) {
    const at = chunk.lastIndexOf('~');
    if (at < 0) continue;
    try {
      const name = decodeURIComponent(chunk.slice(0, at));
      const bytes = fromB64url(chunk.slice(at + 1));
      if (bytes.length < Math.ceil(TOTAL_SLOTS / 8)) continue;
      out.push(makePerson(name, unpackBits(bytes)));
    } catch (e) { /* a damaged person is skipped, not guessed at */ }
    if (out.length >= MAX_PEOPLE) break;
  }
  return out;
}

// ---------- finding the time ----------

// How many people are busy in each slot.
function busyCount(people) {
  const count = new Uint8Array(TOTAL_SLOTS);
  for (const p of people) {
    for (let i = 0; i < TOTAL_SLOTS; i++) if (p.busy[i]) count[i]++;
  }
  return count;
}

// Runs of consecutive slots, within one day, where at most `allowBusy` people
// are busy. allowBusy = 0 is "everybody is free".
function findRuns(people, allowBusy) {
  if (!people.length) return [];
  const count = busyCount(people);
  const runs = [];
  for (let d = 0; d < DAYS.length; d++) {
    let start = -1;
    for (let s = 0; s <= SLOTS_PER_DAY; s++) {
      const ok = s < SLOTS_PER_DAY && count[slotIndex(d, s)] <= allowBusy;
      if (ok && start < 0) start = s;
      if (!ok && start >= 0) {
        runs.push(makeRun(people, d, start, s, count));
        start = -1;
      }
    }
  }
  return runs;
}

function makeRun(people, day, from, to, count) {
  // who is busy at any point inside this block, and for how many slots
  const clash = {};
  for (let s = from; s < to; s++) {
    const i = slotIndex(day, s);
    people.forEach((p, idx) => { if (p.busy[i]) clash[idx] = (clash[idx] || 0) + 1; });
  }
  const blockers = Object.keys(clash).map(k => ({
    who: people[+k].name, slots: clash[k], index: +k
  })).sort((a, b) => a.slots - b.slots);
  return {
    day, from, to,
    slots: to - from,
    minutes: (to - from) * SLOT_MINUTES,
    dayName: DAYS[day],
    startLabel: slotLabel(from),
    endLabel: slotLabel(to),
    blockers,
    worksForEveryone: blockers.length === 0
  };
}

// Two orders, because "the longest gap you share" and "the soonest you can
// meet" are different questions. Longest alone favours an empty Sunday, which
// is true and useless. Both are stable: ties break on position in the week,
// so the same group always gets the same answer.
function rankRuns(runs, order) {
  if (order === 'soonest') {
    return runs.slice().sort((a, b) =>
      a.blockers.length - b.blockers.length ||
      a.day - b.day || a.from - b.from || b.slots - a.slots);
  }
  return runs.slice().sort((a, b) =>
    b.slots - a.slots ||
    a.blockers.length - b.blockers.length ||
    a.day - b.day || a.from - b.from);
}

// The whole answer. If nothing suits everyone it says so, and offers the
// blocks that suit all but one — naming exactly who would have to move.
function bestTimes(people, opts) {
  const o = opts || {};
  const minSlots = o.minSlots || 2;          // default: at least an hour
  const limit = o.limit || 5;

  if (!people.length) {
    return { ok: false, why: 'nobody', people: 0,
      says: 'Nobody has put their week in yet.' };
  }
  if (people.length === 1) {
    return { ok: false, why: 'only-one', people: 1,
      says: 'Only one person has filled this in. That is a timetable, not a group — ' +
            'send the link on and I will find a time once somebody else adds theirs.' };
  }

  const fits = findRuns(people, 0).filter(r => r.slots >= minSlots);
  if (fits.length) {
    const soonest = rankRuns(fits, 'soonest');
    const longest = rankRuns(fits, 'longest');
    return { ok: true, kind: 'everyone', people: people.length,
             // the headline: the first time in the week that is long enough
             pick: soonest[0],
             best: soonest.slice(0, limit),
             longest: longest[0],
             count: fits.length,
             needMinutes: minSlots * SLOT_MINUTES };
  }

  const nearly = rankRuns(findRuns(people, 1), 'soonest')
    .filter(r => r.slots >= minSlots && r.blockers.length === 1);
  return {
    ok: false, why: 'no-slot', people: people.length,
    says: 'There is no block of ' + (minSlots * SLOT_MINUTES) + ' minutes where all ' +
          people.length + ' of you are free.',
    nearly: nearly.slice(0, limit)
  };
}

if (typeof module !== 'undefined') {
  module.exports = { DAYS, START_HOUR, END_HOUR, SLOT_MINUTES, SLOTS_PER_DAY,
    TOTAL_SLOTS, MAX_PEOPLE, MAX_NAME, slotIndex, slotLabel, slotEndLabel,
    emptyWeek, makePerson, packBits, unpackBits, toB64url, fromB64url,
    encodeGroup, decodeGroup, busyCount, findRuns, rankRuns, bestTimes };
}
