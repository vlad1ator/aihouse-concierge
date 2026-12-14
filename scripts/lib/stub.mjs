// Dry-run stand-in for `droid exec`, used when the droid CLI is not available (or with --stub).
// Matcher intro output is canned for demo request 1; everything else is derived from the cards,
// so the stub cannot "invent" anything either. The checker is the deterministic verifier.
import {
  atIntroLimit, computeVibe, dateRangeIn, interestsIn, maxStay, nights, requestType,
} from './data.mjs';
import { verify } from './verify.mjs';

const CANNED_INTRO = {
  type: 'intro',
  candidates: [
    {
      id: 'mp-01',
      slot: 'Tue 18:00-20:00',
      why: 'Robotics and computer vision; open to demo reviews; free Tue 18:00-20:00, before Thursday; 0 of max 2 intros used this week; Menlo Park is a nearby house for Palo Alto, so no car needed.',
      opener: 'Hi Sana, a Palo Alto resident has a robotics demo due Thursday and would value your computer-vision eye. Could they bring it to Menlo Park on Tue 18:00-20:00?',
    },
    {
      id: 'sf-01',
      slot: 'Wed 12:00-12:30 (video only)',
      why: 'Robotics, manipulation and imitation learning; open to demo reviews; free Wed 12:00-12:30 by video, before Thursday; 0 intros used; San Francisco is not nearby without a car, so video.',
      opener: 'Hi Zoe, a Palo Alto resident has a robotics demo due Thursday. Would you give it a 30-minute video review on Wed 12:00-12:30?',
    },
  ],
  excluded: [
    { id: 'pa-02', reason: 'At intro limit: 1 of max 1 intro/week already used (closest match, same house).' },
  ],
};

export function stubDroid(name, input) {
  switch (name) {
    case 'matcher': return stubMatcher(input);
    case 'resident': return stubResident(input);
    case 'house': return stubHouse(input);
    case 'checker': return verify({
      request: input.request, today: input.today, data: input.data,
      matcher: input.matcher, replies: input.replies,
    });
    default: throw new Error(`stub: unknown droid ${name}`);
  }
}

function stubMatcher({ request, today, residents, vibe }) {
  if (requestType(request) === 'house_fit') {
    const dates = dateRangeIn(request, today);
    const building = /\b(startup|building|working on|company)\b/i.exec(request) ? (/([\w-]+ startup)/i.exec(request)?.[1] || 'see request') : null;
    const interests = interestsIn(request);
    const missing = [!dates && 'your exact dates', !building && 'what you are building', interests.length < 2 && 'what you like to do on weekends'].filter(Boolean);
    if (missing.length) {
      return { type: 'house_fit', question: `Happy to help you pick a house. Quick check first: ${missing.join(', ')}?` };
    }
    const v = vibe || computeVibe(residents);
    const ranking = Object.keys(v).map((house) => ({
      house,
      score: Math.round(interests.reduce((s, k) => s + v[house][k].n / v[house][k].of, 0) * 100) / 100,
      evidence: interests.map((k) => v[house][k].phrase),
    })).sort((a, b) => b.score - a.score)
      .map((h) => ({ ...h, why: `Best overlap with ${interests.join(', ')}: ${h.evidence.join('; ')}.` }));
    return { type: 'house_fit', visitor: { dates, building, interests }, ranking };
  }
  return structuredClone(CANNED_INTRO);
}


function stubResident({ resident, proposed_slot }) {
  const { card } = resident;
  if (!card.open_to.includes('demo reviews')) {
    return { id: resident.id, decision: 'decline', slot: null, reason: 'Demo reviews are not on my card.' };
  }
  if (atIntroLimit(card)) {
    return { id: resident.id, decision: 'decline', slot: null, reason: `At my limit: ${card.intros_this_week} intro this week, card says ${card.limits.join(', ')}.` };
  }
  if (card.available.includes(proposed_slot)) {
    return { id: resident.id, decision: 'accept', slot: proposed_slot, reason: `Slot is on my card; limits respected (${card.limits.join(', ') || 'none'}).` };
  }
  return { id: resident.id, decision: 'counter', slot: card.available[0], reason: `"${proposed_slot}" is not on my card; I can do ${card.available[0]}.` };
}

function stubHouse({ house, stay }) {
  const max = maxStay(house);
  for (const w of house.beds_open) {
    const from = stay.from > w.from ? stay.from : w.from;
    let to = stay.to < w.to ? stay.to : w.to;
    if (from >= to) continue;
    if (max !== null && nights(from, to) > max) {
      const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + max); to = d.toISOString().slice(0, 10);
    }
    const full = from === stay.from && to === stay.to;
    return {
      house: house.house,
      decision: full ? 'accept' : 'counter',
      dates: { from, to },
      reason: full
        ? `Beds open ${w.from} to ${w.to}; ${nights(from, to)} nights is within ${max ? `max stay ${max} nights` : 'house rules'}.`
        : `Beds only open ${w.from} to ${w.to}${max ? `, max stay ${max} nights` : ''}; can offer ${from} to ${to} (${nights(from, to)} nights).`,
    };
  }
  return { house: house.house, decision: 'decline', dates: null, reason: `No beds open between ${stay.from} and ${stay.to} on my card.` };
}
