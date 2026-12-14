// Deterministic recount of every claim the droids make, straight from data/*.json.
// Used as the checker in dry-run stub mode, and as a second, model-free check in live mode.
import {
  atIntroLimit, computeVibe, dateRangeIn, deadlineIn, interestsIn, introLimit, isVideoSlot,
  maxStay, nights, parseEvidence, requesterFrom, slotMeetsDeadline,
} from './data.mjs';

const j = (v) => JSON.stringify(v);

export function verify({ request, today, data, matcher, replies }) {
  const checks = matcher.type === 'house_fit'
    ? verifyHouseFit({ request, today, data, matcher, replies })
    : verifyIntro({ request, today, data, matcher, replies });
  return { result: checks.every((c) => c.ok) ? 'PASS' : 'FAIL', checks };
}

function verifyIntro({ request, today, data, matcher, replies }) {
  const checks = [];
  const add = (claim, ok, evidence) => checks.push({ claim, ok: !!ok, evidence });
  const byId = Object.fromEntries(data.residents.map((r) => [r.id, r]));
  const houseCard = Object.fromEntries(data.houses.map((h) => [h.house, h]));
  const req = requesterFrom(request, data.houses);
  const deadline = deadlineIn(request);
  const allSkills = [...new Set(data.residents.flatMap((r) => r.skills))];
  const neededSkills = allSkills.filter((s) => request.toLowerCase().includes(s.toLowerCase()));
  const needsDemoReview = /review/i.test(request) && /demo/i.test(request);
  const cands = matcher.candidates || [];

  add(`At most 2 candidates (${cands.length} returned)`, cands.length >= 1 && cands.length <= 2, `candidates = ${j(cands.map((c) => c.id))}`);

  for (const c of cands) {
    const r = byId[c.id];
    if (!r) { add(`${c.id} exists`, false, `no resident with id ${c.id} in residents.json`); continue; }
    add(`${c.id} is ${r.name}, ${r.house}`, true, `residents.json: ${j({ id: r.id, name: r.name, house: r.house })}`);
    if (neededSkills.length) {
      add(`${c.id} knows ${neededSkills.join(', ')}`, neededSkills.every((s) => r.skills.includes(s)), `${c.id}.skills = ${j(r.skills)}`);
    }
    if (needsDemoReview) {
      add(`${c.id} is open to demo reviews`, r.card.open_to.includes('demo reviews'), `${c.id}.card.open_to = ${j(r.card.open_to)}`);
    }
    const max = introLimit(r.card);
    add(`${c.id} is under the weekly intro limit`, !atIntroLimit(r.card),
      `${c.id}.card.intros_this_week = ${r.card.intros_this_week}, limit = ${max === null ? 'none' : `max ${max}/week`}`);
    add(`"${c.slot}" is on ${c.id}'s card`, r.card.available.includes(c.slot), `${c.id}.card.available = ${j(r.card.available)}`);
    if (deadline) {
      add(`"${c.slot}" is before the deadline (by ${deadline}, today ${today})`, slotMeetsDeadline(c.slot, deadline, today), `request says "by ${deadline}"`);
    }
    if (req.house && req.has_car === false) {
      const near = r.house === req.house || (houseCard[req.house]?.nearby_houses || []).includes(r.house);
      add(`${c.id} is reachable from ${req.house} without a car`, near || isVideoSlot(c.slot),
        near ? `houses.json ${req.house}.nearby_houses = ${j(houseCard[req.house].nearby_houses)}` : `slot is video: "${c.slot}"`);
    }
  }

  for (const x of matcher.excluded || []) {
    const r = byId[x.id];
    if (!r) { add(`excluded ${x.id} exists`, false, `no resident with id ${x.id}`); continue; }
    if (/limit/i.test(x.reason)) {
      add(`${x.id} excluded: at intro limit`, atIntroLimit(r.card), `${x.id}.card.intros_this_week = ${r.card.intros_this_week}, limits = ${j(r.card.limits)}`);
    } else if (/deadline|after|too late/i.test(x.reason)) {
      add(`${x.id} excluded: no slot before ${deadline}`, !r.card.available.some((s) => slotMeetsDeadline(s, deadline, today)), `${x.id}.card.available = ${j(r.card.available)}`);
    } else {
      add(`${x.id} excluded: ${x.reason}`, true, 'reason not machine-checkable; shown to the house manager');
    }
  }

  for (const rep of replies) {
    const r = byId[rep.id];
    if (!r) { add(`reply from ${rep.id} matches a resident`, false, `no resident ${rep.id}`); continue; }
    const ok = rep.decision === 'decline' || r.card.available.includes(rep.slot);
    const consistent = rep.decision !== 'accept' || !atIntroLimit(r.card);
    add(`${r.name}'s agent: ${rep.decision}${rep.slot ? ` ${rep.slot}` : ''} is consistent with the card`, ok && consistent,
      `${rep.id}.card.available = ${j(r.card.available)}, intros_this_week = ${r.card.intros_this_week}`);
  }
  return checks;
}

function verifyHouseFit({ request, today, data, matcher, replies }) {
  const checks = [];
  const add = (claim, ok, evidence) => checks.push({ claim, ok: !!ok, evidence });
  const vibe = computeVibe(data.residents);
  const cardOf = Object.fromEntries(data.houses.map((h) => [h.house, h]));
  const asked = dateRangeIn(request, today);
  const want = matcher.visitor?.dates;

  add('Visitor dates match the request', asked && want && asked.from === want.from && asked.to === want.to,
    `request -> ${j(asked)}; matcher -> ${j(want)}`);
  const askedInterests = interestsIn(request);
  add('Interests match the request', j([...askedInterests].sort()) === j([...(matcher.visitor?.interests || [])].sort()),
    `request -> ${j(askedInterests)}; matcher -> ${j(matcher.visitor?.interests)}`);

  for (const h of matcher.ranking || []) {
    if (!cardOf[h.house]) { add(`${h.house} exists`, false, 'not in houses.json'); continue; }
    for (const ev of h.evidence || []) {
      const p = parseEvidence(ev);
      if (!p) { add(`${h.house}: "${ev}"`, false, 'evidence is not in "N of M residents <verb>" form, cannot recount'); continue; }
      const real = vibe[h.house][p.key];
      add(`${h.house}: "${ev}"`, real.n === p.n && real.of === p.of, `recount from residents.json: ${real.phrase}`);
    }
  }
  const scores = (matcher.ranking || []).map((h) => h.score);
  add('Ranking is in score order', scores.every((s, i) => i === 0 || scores[i - 1] >= s), `scores = ${j(scores)}`);

  for (const rep of replies) {
    const card = cardOf[rep.house];
    if (!card) { add(`reply from ${rep.house} matches a house`, false, 'not in houses.json'); continue; }
    if (rep.decision === 'decline') { add(`${rep.house}: decline`, !card.beds_open.some((w) => w.from <= asked.to && w.to >= asked.from), `beds_open = ${j(card.beds_open)}`); continue; }
    const d = rep.dates || {};
    const inWindow = card.beds_open.some((w) => w.from <= d.from && d.to <= w.to);
    const inRequest = asked && asked.from <= d.from && d.to <= asked.to;
    const max = maxStay(card);
    const n = d.from && d.to ? nights(d.from, d.to) : NaN;
    const fullFit = asked && d.from === asked.from && d.to === asked.to;
    add(`${rep.house}: ${rep.decision} ${d.from} to ${d.to} (${n} nights)`,
      inWindow && inRequest && (max === null || n <= max) && (rep.decision === 'accept') === fullFit,
      `beds_open = ${j(card.beds_open)}; ${max ? `max stay ${max} nights` : 'no max stay'}; requested ${asked?.from} to ${asked?.to}`);
  }
  return checks;
}
