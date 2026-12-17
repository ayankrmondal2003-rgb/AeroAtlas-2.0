// Pre-recorded narration: which lines get an audio file, and the key that names each file.
//
// Shared by the generator (scripts/story-audio.mjs, Node) and the player (StoryTour.js, browser),
// so both agree on file names without any build step. The key is a hash of the language and the
// exact text: edit a line and its old recording is simply no longer used (the generator makes a
// new one and removes the stale file).
import { STORY, LOCKED } from './script.js';

/** Every line Nova speaks in a language, once each, in story order. */
export function storyLines(lang) {
  const out = [];
  const add = (t) => { if (t && !out.includes(t)) out.push(t); };
  for (const ch of STORY[lang] || []) {
    for (const b of ch.beats) {
      add(b.say);
      if (b.task) add(b.task.done);
      if (b.quiz) { add(b.quiz.q); add(b.quiz.right); add(b.quiz.wrong); }
    }
  }
  add(LOCKED[lang]?.say);
  return out;
}

/** cyrb53: a small, fast, well-spread 53-bit string hash (same result in Node and browsers). */
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** File key for one line: language + exact text (normalised to NFC so typing differences don't matter). */
export function storyKey(lang, text) {
  return `${lang}-${cyrb53(`${lang}|${String(text).normalize('NFC')}`).toString(36)}`;
}

/** The recording for a line, if the manifest has one made for that language. */
export function recordingFor(manifest, lang, text) {
  const e = manifest?.lines?.[storyKey(lang, text)];
  return e && e.lang === lang && e.file ? e : null;
}
