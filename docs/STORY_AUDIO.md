# Story mode: pre-recorded narration

Story mode plays a pre-recorded audio file for each line when one exists, and otherwise uses the
browser's own voice. Recordings give every device the same natural voice in English, Hindi and
Bengali, and they work offline, even where the browser has no Bengali or Hindi voice.

The recordings are made once, on your computer, with a cloud text-to-speech service. The key stays
on your computer: the website only gets the MP3 files and a manifest.

## 1. Get a key (pick one)

**Microsoft Azure Speech** (default; same voices as Edge: Tanishaa, Swara, Neerja)
1. Sign in at https://portal.azure.com (a free account asks for a card to verify identity; the free tier is not charged).
2. Create a resource › search **Speech** › Create. Pricing tier **Free F0**, region **Central India**.
3. Open the resource › **Keys and Endpoint**. Copy **KEY 1** and the **Location/Region** (e.g. `centralindia`).

**Google Cloud Text-to-Speech**
1. At https://console.cloud.google.com create a project and enable **Cloud Text-to-Speech API** (needs a billing account; the monthly free tier covers this script many times over).
2. APIs & Services › Credentials › **Create credentials › API key**. Restrict it to the Text-to-Speech API.

## 2. Put the key in `.env.tts.local`

Copy `.env.tts.example` to `.env.tts.local` in the project folder and fill in your provider.
`.env.tts.local` is git-ignored: it is never committed or deployed.

## 3. Record

```
npm run story:audio -- --dry
npm run story:audio
```

`--dry` shows what would be sent (about 15,500 characters for all three languages) without calling
anything. The real run records only missing or changed lines, waits between requests to stay inside
the free tier (Azure: about 3 s a line, so roughly 6 minutes for everything), and saves after each
file, so it can be stopped and run again. Useful options: `--provider google`, `--lang bn`, `--force`.

Files go to `public/data/story/` (`manifest.json` plus `en/`, `hi/`, `bn/` MP3s, about 7 MB in all).
Commit them with the rest of the app; the next deploy ships them.

## When the story text changes

Edit `src/story/script.js`, then run `npm run story:audio` again. Only the changed lines are
recorded; recordings of lines that no longer exist are deleted. Until then, a changed line simply
uses the browser voice.
