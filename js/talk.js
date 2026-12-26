// Campfire talk: which memory or opinion a crew member shares. Pure: the caller passes the clock.
// Nothing here touches supplies, morale or the sim; `s.talk` only records what was already heard.

import { hash2, hashString } from './rng.js';
import { active } from './crew.js';
import { TALK_GAP_HOURS, ROLE_STORIES, ROLE_CHAPTERS, TRAIT_STORIES, OPINIONS, WEATHER_TALK, BIOME_TALK, TIME_TALK, ROLE_TALK, CHAT } from './data/talk-data.js';

export const TALK_GAP_MS = TALK_GAP_HOURS * 3600 * 1000;

export const voiced = (text, g) => text.replace(/\{([^|{}]*)\|([^|{}]*)\}/g, (_, m, f) => (g === 'f' ? f : m));

// Which of the role's chapters this person tells on this journey.
export const chapterOf = (s, m) => hashString(`${s.seed}:${s.createdAt}:${m.id}`) % ROLE_CHAPTERS[m.role].length;

// The chapter's role stories in order, with one line per trait after every second one.
export function storiesOf(m, chapter) {
  const all = ROLE_STORIES[m.role], role = ROLE_CHAPTERS[m.role][chapter].lines.map((n) => all[n - 1]), out = [];
  const traits = m.traits.map((t) => TRAIT_STORIES[t]?.[chapter % 2]).filter(Boolean);
  while (role.length || traits.length) out.push(...role.splice(0, 2), ...traits.splice(0, 1));
  return out.map((t) => voiced(t, m.g));
}

const storiesIn = (s, m) => storiesOf(m, chapterOf(s, m));
export const progressOf = (s, m) => ({ n: Math.min(s.talk.n[m.id] || 0, storiesIn(s, m).length), max: storiesIn(s, m).length });
export const heardOf = (s, m) => storiesIn(s, m).slice(0, s.talk.n[m.id] || 0);
export const hasMore = (s, m) => (s.talk.n[m.id] || 0) < storiesIn(s, m).length;

// The achievement earned once everything this person has to tell was heard, else null.
export function achievementOf(s, m) {
  if (hasMore(s, m)) return null;
  const c = chapterOf(s, m);
  return { id: `${m.role}:${c}`, title: ROLE_CHAPTERS[m.role][c].title, name: m.name };
}

// Milliseconds until the next new memory; 0 = now. A clock set backwards never makes the wait longer than one gap.
export const waitMs = (s, now) => (s.talk.at ? Math.max(0, Math.min(TALK_GAP_MS, s.talk.at + TALK_GAP_MS - now)) : 0);

// Who has the next new memory: a random member with something left, the same one until it is told; null if nobody has.
export function tellerOf(s) {
  const left = active(s.crew).filter((m) => hasMore(s, m));
  return left.length ? left[hashString(`${s.seed}:${s.createdAt}:${s.talk.at}`) % left.length] : null;
}

// A remark about the moment. ctx.said (a Set, optional) holds what was already said, so nothing repeats until the pool runs out.
function remark(s, m, ctx, turn) {
  const here = active(s.crew), worries = [];
  const add = (key, on) => { if (on) worries.push(...OPINIONS[key]); };
  add('selfHurt', m.hurt);
  add('hurt', !m.hurt && here.some((x) => x.hurt));
  add('food', s.res.food < 25);
  add('water', s.res.water < 25);
  add('cart', s.res.cart < 30);
  add('low', m.morale < 35);
  add('high', m.morale >= 80);
  add('near', ctx.progress > 0.85);
  const around = [WEATHER_TALK[ctx.weather], BIOME_TALK[ctx.biome], TIME_TALK[ctx.phase], ROLE_TALK[m.role], CHAT].flatMap((l) => l || []);
  const fresh = (list) => list.map((x) => voiced(x, m.g)).filter((x) => !(ctx.said && ctx.said.has(x)));
  // Every third remark is a worry or a joy, if there is one, so they never drown out everything else.
  let pool = fresh(turn % 3 === 0 && worries.length ? worries : around);
  if (!pool.length) pool = fresh(around);
  if (!pool.length) { if (ctx.said) ctx.said.clear(); pool = fresh(around); }
  const text = pool[Math.floor(hash2(turn, m.id, ctx.seed) * pool.length)];
  if (ctx.said) ctx.said.add(text);
  return text;
}

// The player asks member `id`. ctx: { weather, biome, progress 0..1, seed, turn } where turn counts earlier taps.
// Returns { kind: 'memory' | 'now', text } or null; a memory is recorded in s.talk.
export function ask(s, id, now, ctx) {
  const m = active(s.crew).find((x) => x.id === id);
  if (!m) return null;
  if (!waitMs(s, now) && tellerOf(s)?.id === id) {
    const i = s.talk.n[m.id] || 0;
    s.talk = { at: now, n: { ...s.talk.n, [m.id]: i + 1 } };
    return { kind: 'memory', text: storiesIn(s, m)[i] };
  }
  return { kind: 'now', text: remark(s, m, ctx, ctx.turn || 0) };
}
