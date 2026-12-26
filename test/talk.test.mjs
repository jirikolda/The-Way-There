import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCrew } from '../js/crew.js';
import { blankState, parse, serialize } from '../js/state.js';
import { ask, waitMs, heardOf, storiesOf, chapterOf, achievementOf, progressOf, tellerOf, TALK_GAP_MS } from '../js/talk.js';
import { ROLE_STORIES, TRAIT_STORIES, WEATHER_TALK, OPINIONS, BIOME_TALK, TIME_TALK, ROLE_TALK, CHAT, ROLE_CHAPTERS } from '../js/data/talk-data.js';
import { TRAITS, ROLES } from '../js/data/crew-data.js';
import { WEATHER } from '../js/data/weather-data.js';

const ctx = { weather: 'rain', biome: 3, progress: 0.2, seed: 1, turn: 0 };
const fresh = () => ({ ...blankState('x', 0), crew: generateCrew('x') });

test('every role, trait and weather has something to say, fully gendered', () => {
  for (const r of Object.keys(ROLES)) assert.ok(ROLE_STORIES[r].length);
  for (const t of TRAITS) assert.ok(TRAIT_STORIES[t.id], t.id);
  for (const w of Object.keys(WEATHER)) assert.ok(WEATHER_TALK[w], w);
  for (const role of Object.keys(ROLES)) for (const g of ['m', 'f']) for (const c of [0, 1, 2]) for (const t of storiesOf({ role, g, traits: TRAITS.map((x) => x.id) }, c)) assert.ok(!/[{}|]/.test(t), t);
  for (const t of [...[WEATHER_TALK, BIOME_TALK, TIME_TALK, ROLE_TALK, OPINIONS].flatMap((o) => Object.values(o).flat()), ...CHAT]) assert.ok(!/[{}|]/.test(t.replace(/\{[^|{}]*\|[^|{}]*\}/g, '')), t);
});

test('one new memory per gap, in order; remarks in between', () => {
  const s = fresh(), m = tellerOf(s), t0 = 1e9;
  assert.equal(ask(s, m.id, t0, ctx).text, storiesOf(m, chapterOf(s, m))[0]);
  assert.equal(ask(s, m.id, t0 + 1000, ctx).kind, 'now');
  assert.equal(ask(s, tellerOf(s).id, t0 + TALK_GAP_MS, ctx).kind, 'memory');
  assert.equal(Object.values(s.talk.n).reduce((a, b) => a + b), 2);
  assert.equal(waitMs(s, 0), TALK_GAP_MS); // a clock set back waits one gap at most
});

test('only one random member has the new memory, whoever is tapped first', () => {
  const s = fresh(), picked = new Set();
  for (let i = 0; i < 100; i++) {
    s.talk = { at: 1e9 + i * 7919, n: {} };
    const id = tellerOf(s).id;
    assert.equal(tellerOf(s).id, id);
    picked.add(id);
  }
  assert.equal(picked.size, s.crew.length);
  const now = s.talk.at + TALK_GAP_MS, teller = tellerOf(s).id;
  for (const m of s.crew.filter((x) => x.id !== teller)) assert.equal(ask(s, m.id, now, ctx).kind, 'now');
  assert.equal(ask(s, teller, now, ctx).kind, 'memory');
});

test('talking changes nothing but s.talk, and survives a save', () => {
  const s = fresh(), before = JSON.stringify({ ...s, talk: 0 });
  ask(s, tellerOf(s).id, 5e8, ctx);
  assert.equal(JSON.stringify({ ...s, talk: 0 }), before);
  s.start = 1; s.dest = 2;
  assert.deepEqual(parse(serialize(s)).state.talk, s.talk);
  const old = { ...s, v: 11 }; delete old.talk;
  assert.deepEqual(parse(JSON.stringify(old)).state.talk, { at: 0, n: {} });
});

test('remarks do not repeat within a sitting', () => {
  const s = fresh(), said = new Set(), id = s.crew[0].id;
  s.talk = { at: 1e9, n: {} };
  const heard = Array.from({ length: 50 }, (_, turn) => ask(s, id, 1e9, { ...ctx, phase: 'night', said, turn }).text);
  assert.equal(new Set(heard).size, heard.length);
});

test('chapters: every role story belongs to exactly one', () => {
  for (const [role, chapters] of Object.entries(ROLE_CHAPTERS)) {
    const used = chapters.flatMap((c) => c.lines).sort((a, b) => a - b);
    assert.deepEqual(used, ROLE_STORIES[role].map((_, i) => i + 1), role);
  }
});

test('achievement: only once a person has told the whole chapter', () => {
  const s = fresh(), m = s.crew[0], { max } = progressOf(s, m);
  s.crew = [m]; // the only one left to tell anything
  for (let i = 0; i < max; i++) {
    assert.equal(achievementOf(s, m), null);
    assert.equal(ask(s, m.id, 1e9 + i * TALK_GAP_MS, ctx).kind, 'memory');
  }
  assert.equal(achievementOf(s, m).id, `${m.role}:${chapterOf(s, m)}`);
  assert.ok(max >= 12 && max <= 14, String(max));
});
