# AI House Concierge: build brief

Single source of truth for every agent working in this folder (Factory droids, Workstream workers, Claude Code).
Read this file first. Work only on the section you are assigned. All data is fictional.

## Goal (Sleigh the Backlog hackathon, Vercel x Factory, submit by 5:45 PM PT Dec 13)

AI House runs co-living houses for ~100 AI builders (Palo Alto, Menlo Park, Mountain View, San Francisco),
plus hubs in Cyprus and Berlin whose members visit. The house manager is the bottleneck for every intro and
every "which house should I stay in?" question. Premise: "You become the people you spend your time with.
AI House exists so you meet the right ones."

The concierge: a request lands as a Vercel Board task. Factory droids match, negotiate from each party's own
card, an independent checker verifies, and the human approves. Nothing reaches a real person until approval.

Judging (equal weight, 1-10): Usefulness, Creativity, Impact. Side challenges we enter:
- Best use of Vercel Board: trace one task from intake through claim and handoffs to a checked result.
- Best use of Factory Primitives: droids produce a useful artifact, and we show how it was validated.

## Hard rules
- Fictional data only. No real names, no scraped data, no keys or secrets in files, logs or screenshots.
- Droids never invent residents, houses, dates or counts. Every claim must trace to data/*.json.
- Agents speak only from their own card. Anything not on the card: decline with "not on my card".
- Keep it small: static site + Node scripts (ESM), no database, no framework, no build step.
- Never deploy or post to Board unless the section says so. Scripts support --dry-run.

## Section 1: Data (data/)
- residents.json: 30 residents across the 4 houses. Fields: id, name, house, skills[], working_on, has_car,
  hobbies[], weekend[] (e.g. "bikes to Stanford", "surfs Santa Cruz"),
  card: { open_to[], available[] (e.g. "Thu 18:00-20:00"), limits[] (e.g. "max 1 intro/week", "no recruiters"),
  intros_this_week }.
  Make houses distinct: Menlo Park = robotics + cycling, Mountain View = surfing, SF = nightlife + climbing,
  Palo Alto = founders/fundraising. Include 3 good robotics reviewers in different houses with different
  availability so matching needs real trade-offs, and one who is already at their intro limit.
- houses.json: 4 house cards { house, beds_open:[{from,to}], rules[] }. Vibe is computed from residents at
  runtime, never hand-written.
- visitors.json: 5 visiting members from the Cyprus and Berlin hubs.

## Section 2: Droids (.factory/droids/)
Each returns JSON only.
- matcher.md: request types "intro" and "house_fit".
  intro: {candidates:[{id, why, opener}]}, max 2, respecting location/has_car/availability.
  house_fit: if dates, what they are building, or weekend interests are missing, return {question:"..."}.
  Otherwise rank houses with counted evidence ("5 of 9 residents bike to Stanford").
- resident.md: speaks only for one resident from their card. {id, decision: accept|decline|counter, slot, reason}.
- house.md: speaks only for one house from its card. {house, decision, dates, reason}.
- checker.md: independent reviewer. Verifies every claim, count and date against data/*.json and the request
  constraints. {result: PASS|FAIL, checks:[{claim, ok, evidence}]}.

## Section 3: Runner (scripts/run.mjs)
`node scripts/run.mjs <TASK_ID> "<request>" [--answer "<text>"] [--dry-run]`
- Calls matcher, then resident.md or house.md for each candidate, then checker, via `droid exec`
  (read-only, model from env DROID_MODEL, routed through AI Gateway).
- Saves every step to results/<TASK_ID>.json (request, steps[], status: awaiting_approval | needs_answer).
- Unless --dry-run, posts a short reply per step with `vercel board reply <TASK_ID> "..."`.
- If matcher returns a question: post it, set status needs_answer, stop. Re-run with --answer to continue.
- If any output fails to parse: post the error and stop.
- `node scripts/approve.mjs <TASK_ID>` sets status approved and runs
  `vercel board tasks complete <TASK_ID> "<summary>. Verified at <SITE_URL>"`.

## Section 4: Site (site/)
One index.html reading results/*.json (copied into site/ at build): a card per request showing the request,
matches with why, each agent's reply, checker PASS/FAIL with evidence, status. Readable on a phone.
Header: "AI House Concierge" + the premise line. Footer: "All residents are fictional. Nobody is contacted
until the house manager approves." Deploy only when told: `vercel deploy site`.

## Section 5: README.md
What it does, the two demo requests, how to run one task, what Factory did and what Vercel did, fictional data note.

## Demo requests
1. intro: "Need someone who knows robotics to review my demo by Thursday. I'm in Palo Alto, no car."
2. house_fit: "I'm with the Berlin hub, visiting the Bay Area in January. Which house should I stay in?"
   Clarifying answer: "Jan 8-22, robotics startup, I cycle and surf."

## Board setup (human runs)
vercel login
vercel board whoami
vercel board channels create aihouse-concierge
vercel board tasks create aihouse-concierge "<request>"
vercel board tasks claim <TASK_ID>

## Schedule (PT)
- 15:00 checkpoint: request 1 dry run returns PASS.
- 16:00: request 1 traced live on Board, site deployed, opens signed out.
- 16:30: request 2 traced (question, answer, house match, PASS). If late, cut it.
- 16:30-17:20: video (3 min max, unlisted YouTube).
- 17:20-17:35: submit, enter both challenges with timestamps, save confirmation.

## Video outline (3 min)
0:00 The task: house manager is the bottleneck for intros and house placement.
0:15 Request 1 lands on Board; claim; matcher; resident agents negotiate from cards; checker PASS; approve.
1:00 The check: open the checker's evidence; show one claim it would catch.
1:30 Request 2: agent asks a question first; then house fit with counted evidence; house agent counters on dates.
2:15 Impact: before (texts back and forth, ~20 min per intro) vs after (minutes, checked). Gateway Logs cost.
2:40 What Factory did (Workstream built it, custom droids run it) and Vercel did (Board, deploy, Gateway).
2:50 Next: requests from Slack via Board sync; resident cards owned by each resident's own agent.
