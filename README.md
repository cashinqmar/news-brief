# The Brief

A personal morning news digest. Every day at **6:00 AM IST**, Claude reads the latest headlines from several news sites, picks the most important stories in each topic and writes:
- a 3–4 bullet **Top line** for the topic, and
- for each story, a one-sentence summary plus **Why it matters** from a business angle.

## How it works

```
6:00 AM IST  scheduled function (netlify/functions/morning.mjs)
        │  for each topic: fetch RSS feeds (Mint, ET, Indian Express, HT, BBC, Guardian, TechCrunch, Inc42…)
        │  parse, de-duplicate, keep the last ~36h, send ~25 candidates to Claude (Haiku)
        │  Claude ranks the 12 most important and writes Top line + summaries (JSON)
        ▼
Netlify Blobs  store "brief-editions", one entry per topic = today's edition
        ▼
/api/brief?topic=india  (netlify/functions/brief.mjs) serves the saved edition instantly.
        │  If today's edition is missing (e.g. the job failed), it builds it once on demand.
        ▼
Static page (public/index.html): tabs, dark mode, mobile-first
```

- `lib/brief.mjs`: feeds, parsing, the Claude call and the edition logic.
- Claude runs 5 times a day in total (once per topic), so the cost is tiny.
- To force a fresh edition early: Netlify → Logs & metrics → Functions → `morning` → Run now.

## Settings

| Environment variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Your Claude API key. Without it the site still works and shows headlines only. |
| `NEWS_MODEL` | Optional. Defaults to `claude-haiku-5-5`. |

Set these in Netlify under **Project configuration → Environment variables** (scope: Functions), then redeploy.

## Add a topic

1. Add an entry to `TOPICS` in `netlify/functions/brief.mjs` with a label and 2–4 RSS feed URLs.
2. Add the same id and label to the `TOPICS` list at the top of the script in `public/index.html`.
