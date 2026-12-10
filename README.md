# The Brief

A personal news summariser. Pick a topic, and Claude reads the latest headlines from several news sites and writes:
- a 3–4 bullet **Top line** for the topic, and
- for each story, a one-sentence summary plus **Why it matters** from a business angle.

## How it works

```
RSS feeds (The Hindu, Mint, ET, BBC, Guardian, TechCrunch, …)
        │  fetched server-side, parsed, de-duplicated, last ~36h only
        ▼
Netlify Function  /api/brief?topic=india
        │  one call to Claude (Haiku) per topic, JSON output
        ▼
Netlify CDN cache (30 min per topic, so Claude runs at most ~48×/day per topic)
        ▼
Static page (public/index.html): tabs, dark mode, mobile-first
```

- `netlify/functions/brief.mjs`: feeds, parsing, Claude call and caching headers. No dependencies.
- `public/index.html`: the whole frontend in one file.

## Settings

| Environment variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Your Claude API key. Without it the site still works and shows headlines only. |
| `NEWS_MODEL` | Optional. Defaults to `claude-haiku-5-5`. |

Set these in Netlify under **Project configuration → Environment variables** (scope: Functions), then redeploy.

## Add a topic

1. Add an entry to `TOPICS` in `netlify/functions/brief.mjs` with a label and 2–4 RSS feed URLs.
2. Add the same id and label to the `TOPICS` list at the top of the script in `public/index.html`.
