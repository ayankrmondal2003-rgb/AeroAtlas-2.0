import test from 'node:test';
import assert from 'node:assert/strict';
import { STORY, ACTIONS, LANGUAGES, LOCKED, UI } from '../src/story/script.js';
import { hasFeature } from '../src/workspace/entitlements.js';

test('story mode is an Institutional feature', () => {
  assert.equal(hasFeature('institutional', 'storyTour'), true);
  assert.equal(hasFeature('pro', 'storyTour'), false);
  assert.equal(hasFeature('explorer', 'storyTour'), false);
});

test('story script: every ready language is complete and well formed', () => {
  for (const l of LANGUAGES.filter((x) => x.ready)) {
    const chs = STORY[l.id];
    assert.ok(chs?.length >= 3, `${l.id}: chapters`);
    assert.ok(LOCKED[l.id]?.say && LOCKED[l.id]?.text, `${l.id}: locked text`);
    assert.equal(chs[0].free, true, 'chapter 1 is the free preview');
    assert.ok(chs.slice(1).every((c) => !c.free), 'later chapters need the plan');
    for (const ch of chs) {
      assert.ok(ch.title && ch.beats.length, ch.id);
      for (const b of ch.beats) {
        assert.ok(b.say?.trim(), `${ch.id}: every beat says something`);
        assert.ok(b.say.split(/\s+/).length <= 80, `${ch.id}: lines stay short enough to read: ${b.say.slice(0, 30)}`);
        if (b.act) assert.ok(ACTIONS.includes(b.act), `${ch.id}: unknown action ${b.act}`);
        if (b.quiz) {
          assert.equal(b.quiz.options.filter((o) => o.correct).length, 1, 'one right answer');
          assert.ok(b.quiz.right && b.quiz.wrong);
        }
        if (b.task) assert.ok(b.task.hint && b.task.done && b.task.id);
      }
    }
  }
  assert.ok(UI.en.guide && UI.hi.guide);
});

test('story script: the same story structure in every translation', () => {
  const shape = (chs) => chs.map((c) => c.beats.map((b) => `${b.act || ''}:${b.arg || ''}:${!!b.quiz}:${!!b.task}`).join('|'));
  for (const id of Object.keys(STORY)) assert.deepEqual(shape(STORY[id]), shape(STORY.en), id);
});

test('story script: Hindi is complete, in Devanagari, with the same right answers', () => {
  assert.ok(LANGUAGES.find((l) => l.id === 'hi').ready);
  const beats = (id) => STORY[id].flatMap((c) => c.beats);
  for (const b of beats('hi')) assert.match(b.say, /[ऀ-ॿ]/, `Hindi line: ${b.say.slice(0, 30)}`);
  const right = (id) => beats(id).filter((b) => b.quiz).map((b) => b.quiz.options.findIndex((o) => o.correct));
  assert.deepEqual(right('hi'), right('en'));
  for (const k of Object.keys(UI.en)) assert.ok(k in UI.hi, `Hindi UI string ${k}`);
  assert.equal(typeof UI.hi.done(1, 2), 'string');
});

test('story script: Bengali is complete, in Bengali script, with the same right answers', () => {
  assert.ok(LANGUAGES.find((l) => l.id === 'bn').ready);
  const beats = (id) => STORY[id].flatMap((c) => c.beats);
  for (const b of beats('bn')) assert.match(b.say, /[\u0980-\u09FF]/, `Bengali line: ${b.say.slice(0, 30)}`);
  const right = (id) => beats(id).filter((b) => b.quiz).map((b) => b.quiz.options.findIndex((o) => o.correct));
  assert.deepEqual(right('bn'), right('en'));
  for (const lang of ['hi', 'bn']) for (const k of Object.keys(UI.en)) assert.ok(k in UI[lang], `${lang} UI string ${k}`);
  assert.ok(LOCKED.bn.say && LOCKED.bn.text);
});

test('speech fix: हैं / मैं get a spelling voices say right, same length, captions untouched', async () => {
  const { speechText } = await import('../src/story/script.js');
  assert.equal(speechText('hi', 'मैं नोवा हूँ। ये ग्रह हैं।'), 'मैन नोवा हूँ। ये ग्रह हैन।');
  const t = STORY.hi[0].beats[0].say;
  assert.equal(speechText('hi', t).length, t.length, 'word highlighting stays in step');
  assert.equal(speechText('en', "I'm here"), "I'm here");
  assert.ok(STORY.hi.flatMap((c) => c.beats).some((b) => b.say.includes('हैं')), 'captions keep the real spelling');
});

test('recorded narration: every spoken line has a stable, unique file key', async () => {
  const { storyLines, storyKey, recordingFor } = await import('../src/story/lines.js');
  for (const l of LANGUAGES.filter((x) => x.ready)) {
    const lines = storyLines(l.id);
    const spoken = STORY[l.id].flatMap((c) => c.beats.flatMap((b) => [b.say, b.task?.done, b.quiz?.q, b.quiz?.right, b.quiz?.wrong])).filter(Boolean);
    for (const t of [...spoken, LOCKED[l.id].say]) assert.ok(lines.includes(t), `${l.id}: recorded line missing: ${t.slice(0, 30)}`);
    const keys = lines.map((t) => storyKey(l.id, t));
    assert.equal(new Set(keys).size, keys.length, `${l.id}: keys are unique`);
    assert.ok(keys.every((k) => /^[a-z]{2}-[0-9a-z]+$/.test(k)), 'keys are safe file names');
  }
  const t = STORY.hi[0].beats[0].say;
  assert.equal(storyKey('hi', t), storyKey('hi', t), 'same line, same key');
  assert.notEqual(storyKey('hi', t), storyKey('bn', t), 'the language is part of the key');
  assert.notEqual(storyKey('en', 'Hello.'), storyKey('en', 'Hello!'), 'an edited line gets a new recording');
  const m = { lines: { [storyKey('bn', 'নমস্কার')]: { lang: 'bn', file: 'bn/x.mp3' } } };
  assert.equal(recordingFor(m, 'bn', 'নমস্কার').file, 'bn/x.mp3');
  assert.equal(recordingFor(m, 'bn', 'অন্য'), null, 'no recording → browser voice');
  assert.equal(recordingFor(null, 'bn', 'নমস্কার'), null, 'no manifest yet → browser voice');
});
