#!/usr/bin/env node
// Story mode: pre-record Nova's narration as MP3 files, once, on your own computer.
//
//   npm run story:audio -- --dry                       list the lines and character counts, no calls
//   npm run story:audio -- --provider azure             record every language (only missing/changed lines)
//   npm run story:audio -- --provider google --lang bn  record Bengali only
//   add --force to record everything again
//
// Keys are read from environment variables, or from .env.tts.local in the project folder
// (git-ignored by the .env.*.local rule). They are used only by this script, on this machine:
// nothing here is bundled into the website, and the files it writes are just audio + a manifest.
//   Azure Speech:   AZURE_SPEECH_KEY=...   AZURE_SPEECH_REGION=centralindia
//   Google Cloud:   GOOGLE_TTS_KEY=...
// Optional voice overrides: STORY_VOICE_EN / STORY_VOICE_HI / STORY_VOICE_BN.
//
// Output: public/data/story/<lang>/<key>.mp3 and public/data/story/manifest.json. The player uses
// a recording when one exists for the exact line and falls back to the browser's voice otherwise.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGES } from '../src/story/script.js';
import { storyLines, storyKey } from '../src/story/lines.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'story');
const MANIFEST = join(OUT, 'manifest.json');

const VOICES = {
  azure: { en: 'en-IN-NeerjaNeural', hi: 'hi-IN-SwaraNeural', bn: 'bn-IN-TanishaaNeural' },
  google: { en: 'en-IN-Neural2-A', hi: 'hi-IN-Neural2-A', bn: 'bn-IN-Wavenet-A' },
};
const LOCALE = { en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN' };
const DELAY_MS = { azure: 3200, google: 400 }; // Azure's free tier allows about 20 requests a minute

// ------------------------------------------------------------------ arguments and keys
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };

function loadEnvFile() {
  const f = join(ROOT, '.env.tts.local');
  if (!existsSync(f)) return;
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const esc = (s) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ providers
async function azure(text, lang, voice) {
  const key = process.env.AZURE_SPEECH_KEY, region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) throw Error('Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION (environment or .env.tts.local)');
  const ssml = `<speak version="1.0" xml:lang="${LOCALE[lang]}"><voice name="${voice}"><prosody rate="-6%">${esc(text)}</prosody></voice></speak>`;
  const r = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'aeroatlas-story-audio' },
    body: ssml,
  });
  if (!r.ok) throw Object.assign(Error(`Azure ${r.status} ${r.statusText}: ${(await r.text()).slice(0, 200)}`), { status: r.status, retryAfter: +r.headers.get('retry-after') || 0 });
  return Buffer.from(await r.arrayBuffer());
}

async function google(text, lang, voice) {
  const key = process.env.GOOGLE_TTS_KEY;
  if (!key) throw Error('Set GOOGLE_TTS_KEY (environment or .env.tts.local)');
  const r = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({ input: { text }, voice: { languageCode: LOCALE[lang], name: voice }, audioConfig: { audioEncoding: 'MP3', speakingRate: 0.94 } }),
  });
  if (!r.ok) throw Object.assign(Error(`Google ${r.status}: ${(await r.text()).slice(0, 300)}`), { status: r.status, retryAfter: +r.headers.get('retry-after') || 0 });
  return Buffer.from((await r.json()).audioContent, 'base64');
}

const PROVIDERS = { azure, google };

// ------------------------------------------------------------------ main
async function main() {
  loadEnvFile();
  const provider = opt('provider') || (process.env.AZURE_SPEECH_KEY ? 'azure' : process.env.GOOGLE_TTS_KEY ? 'google' : 'azure');
  if (!PROVIDERS[provider]) throw Error(`Unknown provider "${provider}": use azure or google`);
  const langs = (opt('lang') || LANGUAGES.filter((l) => l.ready).map((l) => l.id).join(',')).split(',');
  const dry = flag('dry'), force = flag('force');
  const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { version: 1, lines: {} };
  manifest.lines ||= {};
  manifest.voices ||= {};

  let made = 0, kept = 0, chars = 0;
  for (const lang of langs) {
    const voice = process.env[`STORY_VOICE_${lang.toUpperCase()}`] || VOICES[provider][lang];
    if (!voice) throw Error(`No ${provider} voice for "${lang}"`);
    const lines = storyLines(lang);
    const todo = lines.filter((t) => { const e = manifest.lines[storyKey(lang, t)]; return force || !e || e.voice !== voice || !existsSync(join(OUT, e.file)); });
    const n = todo.reduce((s, t) => s + t.length, 0);
    console.log(`${lang}: ${lines.length} lines, ${todo.length} to record (${n.toLocaleString('en')} characters) · ${provider} ${voice}`);
    if (dry) { chars += n; continue; }
    mkdirSync(join(OUT, lang), { recursive: true });
    for (const [i, text] of todo.entries()) {
      const key = storyKey(lang, text), file = `${lang}/${key}.mp3`;
      for (let attempt = 0; ; attempt++) {
        try {
          const mp3 = await PROVIDERS[provider](text, lang, voice);
          writeFileSync(join(OUT, file), mp3);
          break;
        } catch (e) {
          if ((e.status === 429 || e.status >= 500) && attempt < 5) { const w = (e.retryAfter || 10 * (attempt + 1)) * 1000; console.log(`   busy (${e.status}), waiting ${w / 1000}s`); await sleep(w); continue; }
          throw e;
        }
      }
      manifest.lines[key] = { lang, file, voice, provider, chars: text.length };
      manifest.voices[lang] = { provider, voice };
      manifest.generated = new Date().toISOString();
      writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 1)}\n`); // saved after every file: a stopped run keeps its work
      made++;
      chars += text.length;
      console.log(`   ${i + 1}/${todo.length} ${file}  ${text.slice(0, 50)}${text.length > 50 ? '…' : ''}`);
      if (i < todo.length - 1) await sleep(DELAY_MS[provider]);
    }
    kept += lines.length - todo.length;
  }
  if (dry) { console.log(`\nDry run: ${chars.toLocaleString('en')} characters would be sent. Nothing was called or written.`); return; }

  // drop recordings of lines that no longer exist in the script (this folder holds only generated audio)
  const live = new Set(LANGUAGES.filter((l) => l.ready).flatMap((l) => storyLines(l.id).map((t) => storyKey(l.id, t))));
  let removed = 0;
  for (const [key, e] of Object.entries(manifest.lines)) {
    if (live.has(key)) continue;
    const f = join(OUT, e.file);
    if (existsSync(f)) unlinkSync(f);
    delete manifest.lines[key];
    removed++;
  }
  for (const lang of langs) {
    const dir = join(OUT, lang);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.mp3') && !manifest.lines[f.slice(0, -4)]) { unlinkSync(join(dir, f)); removed++; }
  }
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`\nDone: ${made} recorded, ${kept} already up to date, ${removed} stale removed · ${chars.toLocaleString('en')} characters sent.`);
}

main().catch((e) => { console.error(`\n✖ ${e.message}`); process.exit(1); });
