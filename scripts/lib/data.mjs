// Data loading plus the small amount of deterministic logic shared by the runner,
// the dry-run stub and the local verifier. Nothing here calls a model.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const readJson = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));

export function loadData() {
  return {
    residents: readJson('data/residents.json'),
    houses: readJson('data/houses.json'),
    visitors: readJson('data/visitors.json'),
  };
}

// ---------- interests and house vibe (computed, never hand-written) ----------

export const INTERESTS = {
  robotics:    { fields: ['skills'],             data: /robotic/i,                                   text: /robot/i,                           verb: 'work on robotics' },
  cycling:     { fields: ['hobbies', 'weekend'], data: /cycl|\bbikes?\b|\brides\b/i,                 text: /cycl|\bbike|biking/i,              verb: 'cycle' },
  surfing:     { fields: ['hobbies', 'weekend'], data: /surf/i,                                      text: /surf/i,                            verb: 'surf' },
  climbing:    { fields: ['hobbies', 'weekend'], data: /climb|boulder/i,                             text: /climb|boulder/i,                   verb: 'climb' },
  nightlife:   { fields: ['hobbies', 'weekend'], data: /nightlife|late shows|\bDJ|salsa|parties/i,  text: /nightlife|night out|parties|party/i, verb: 'go out at night' },
  fundraising: { fields: ['skills'],             data: /fundrais/i,                                  text: /fundrais|raising a/i,              verb: 'know fundraising' },
  hiking:      { fields: ['hobbies', 'weekend'], data: /\bhik/i,                                     text: /\bhik/i,                           verb: 'hike' },
};

export function residentHas(resident, key) {
  const it = INTERESTS[key];
  return it.fields.some((f) => (resident[f] || []).some((v) => it.data.test(v)));
}

/** vibe[house][interest] = { n, of, phrase } */
export function computeVibe(residents) {
  const vibe = {};
  const houses = [...new Set(residents.map((r) => r.house))];
  for (const house of houses) {
    const rs = residents.filter((r) => r.house === house);
    vibe[house] = {};
    for (const key of Object.keys(INTERESTS)) {
      const n = rs.filter((r) => residentHas(r, key)).length;
      vibe[house][key] = { n, of: rs.length, phrase: `${n} of ${rs.length} residents ${INTERESTS[key].verb}` };
    }
  }
  return vibe;
}

export function interestsIn(text) {
  return Object.keys(INTERESTS).filter((k) => INTERESTS[k].text.test(text));
}

/** Parse "N of M residents <verb>" back into {n, of, key} so it can be recounted. */
export function parseEvidence(s) {
  const m = /^(\d+) of (\d+) residents (.+)$/.exec(String(s).trim());
  if (!m) return null;
  const key = Object.keys(INTERESTS).find((k) => INTERESTS[k].verb === m[3]);
  return key ? { n: +m[1], of: +m[2], key } : null;
}

// ---------- dates, days, slots ----------

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function todayISO() {
  if (process.env.CONCIERGE_TODAY) return process.env.CONCIERGE_TODAY;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const utc = (iso) => new Date(`${iso}T00:00:00Z`);
export const weekdayOf = (iso) => DAYS[utc(iso).getUTCDay()];
export const nights = (from, to) => Math.round((utc(to) - utc(from)) / 86400000);
const isoOf = (d) => d.toISOString().slice(0, 10);

/** Days from today until the next occurrence of a weekday (tomorrow = 1, same weekday next week = 7). */
export function daysUntil(day, today) {
  const t = utc(today).getUTCDay();
  const i = DAYS.indexOf(day);
  return ((i - t + 7) % 7) || 7;
}

/** "by Thursday" -> "Thu", else null */
export function deadlineIn(text) {
  const m = /\bby (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(text);
  return m ? DAYS[DAY_NAMES.indexOf(m[1].toLowerCase())] : null;
}

export const slotDay = (slot) => (/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/.exec(slot || '') || [])[1] || null;
export const isVideoSlot = (slot) => /video/i.test(slot || '');

export function slotMeetsDeadline(slot, deadline, today) {
  if (!deadline) return true;
  const d = slotDay(slot);
  return !!d && daysUntil(d, today) <= daysUntil(deadline, today);
}

/** Exact date range such as "Jan 8-22" or "Jan 28 - Feb 3"; year chosen so it is not in the past. */
export function dateRangeIn(text, today) {
  const mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  const re = new RegExp(`\\b${mon}\\s+(\\d{1,2})\\s*(?:-|–|to|until)\\s*(?:${mon}\\s+)?(\\d{1,2})\\b`, 'i');
  const m = re.exec(text);
  if (!m) return null;
  const m1 = MONTHS.indexOf(m[1].toLowerCase().slice(0, 3));
  const m2 = m[3] ? MONTHS.indexOf(m[3].toLowerCase().slice(0, 3)) : m1;
  let year = utc(today).getUTCFullYear();
  if (utc(today) > new Date(Date.UTC(year, m1, +m[2]))) year += 1;
  const from = new Date(Date.UTC(year, m1, +m[2]));
  const to = new Date(Date.UTC(m2 < m1 ? year + 1 : year, m2, +m[4]));
  return { from: isoOf(from), to: isoOf(to) };
}

// ---------- cards ----------

export function introLimit(card) {
  for (const l of card.limits || []) {
    const m = /max (\d+) intros?\s*\/\s*week/i.exec(l);
    if (m) return +m[1];
  }
  return null;
}

export const atIntroLimit = (card) => {
  const max = introLimit(card);
  return max !== null && card.intros_this_week >= max;
};

export function maxStay(houseCard) {
  for (const r of houseCard.rules || []) {
    const m = /max stay (\d+) nights/i.exec(r);
    if (m) return +m[1];
  }
  return null;
}

// ---------- requester ----------

export function requesterFrom(text, houses) {
  const house = houses.map((h) => h.house).find((h) => text.toLowerCase().includes(h.toLowerCase())) || null;
  const noCar = /\bno car\b|without a car|don'?t have a car|do not have a car/i.test(text);
  return { house, has_car: noCar ? false : null };
}

export function requestType(text) {
  return /\b(house|stay|staying|room|bed)\b/i.test(text) && !/\bintro|introduce|review\b/i.test(text) ? 'house_fit' : 'intro';
}
