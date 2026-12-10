// The Brief — fetches RSS feeds for a topic, asks Claude for a summary, returns cached JSON.
// Served at /api/brief?topic=<id>

export const TOPICS = {
  india: {
    label: "India",
    feeds: [
      ["Indian Express", "https://indianexpress.com/section/india/feed/"],
      ["Hindustan Times", "https://www.hindustantimes.com/feeds/rss/india-news/rssfeed.xml"],
      ["Mint", "https://www.livemint.com/rss/news"],
    ],
  },
  business: {
    label: "Business & Markets",
    feeds: [
      ["Mint Markets", "https://www.livemint.com/rss/markets"],
      ["Economic Times", "https://economictimes.indiatimes.com/rssfeedstopstories.cms"],
      ["BBC Business", "https://feeds.bbci.co.uk/news/business/rss.xml"],
    ],
  },
  world: {
    label: "World",
    feeds: [
      ["BBC World", "https://feeds.bbci.co.uk/news/world/rss.xml"],
      ["Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml"],
      ["The Guardian", "https://www.theguardian.com/world/rss"],
    ],
  },
  tech: {
    label: "Tech & AI",
    feeds: [
      ["The Verge", "https://www.theverge.com/rss/index.xml"],
      ["TechCrunch", "https://techcrunch.com/feed/"],
      ["Ars Technica", "https://feeds.arstechnica.com/arstechnica/index"],
    ],
  },
  startups: {
    label: "Startups",
    feeds: [
      ["TechCrunch Startups", "https://techcrunch.com/category/startups/feed/"],
      ["Inc42", "https://inc42.com/feed/"],
      ["YourStory", "https://yourstory.com/feed"],
    ],
  },
};

const MAX_CANDIDATES = 25; // sent to Claude, which picks the most important
const MAX_STORIES = 12; // shown
const MAX_PER_SOURCE = 6;
const MAX_AGE_HOURS = 36;

const env = (k) => {
  try {
    if (typeof Netlify !== "undefined" && Netlify.env) return Netlify.env.get(k);
  } catch {}
  return process.env[k];
};

// ---------- RSS / Atom parsing (no dependencies) ----------
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };

export function clean(s = "") {
  let t = String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // decode twice: some feeds double-encode (e.g. &amp;nbsp;)
  for (let pass = 0; pass < 2; pass++) {
    t = t.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === "#") {
        const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
  }
  // entities may have hidden markup (e.g. &lt;p&gt;) — strip tags after decoding
  t = t.replace(/<[^>]*>/g, " ");
  return t.replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
}

function linkOf(block) {
  const text = clean(tag(block, "link"));
  if (text.startsWith("http")) return text;
  const links = [...block.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]);
  const alt = links.find((a) => /rel=["']alternate["']/i.test(a)) || links.find((a) => !/rel=/i.test(a)) || links[0];
  const href = alt && alt.match(/href=["']([^"']+)["']/i);
  return href ? clean(href[1]) : clean(tag(block, "guid"));
}

export function parseFeed(xml, source) {
  const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  return blocks
    .map((b) => {
      const dateStr = clean(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
      const d = dateStr ? new Date(dateStr) : null;
      let desc = clean(tag(b, "description") || tag(b, "summary") || tag(b, "content"));
      if (desc.length > 400) desc = desc.slice(0, 400).replace(/\s\S*$/, "") + "…";
      return {
        title: clean(tag(b, "title")),
        link: linkOf(b),
        source,
        published: d && !isNaN(d) ? d.toISOString() : null,
        snippet: desc,
      };
    })
    .filter((x) => x.title && x.link);
}

async function fetchFeed([source, url]) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; TheBriefBot/1.0)", Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseFeed(await res.text(), source);
  } finally {
    clearTimeout(timer);
  }
}

const norm = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).slice(0, 8).join(" ");

export function selectStories(items, now = Date.now()) {
  const cutoff = now - MAX_AGE_HOURS * 3600e3;
  const fresh = items.filter((i) => !i.published || new Date(i.published).getTime() >= cutoff);
  const pool = (fresh.length >= 5 ? fresh : items).sort(
    (a, b) => (b.published ? Date.parse(b.published) : 0) - (a.published ? Date.parse(a.published) : 0)
  );
  const seen = new Set();
  const perSource = {};
  const out = [];
  for (const it of pool) {
    const key = norm(it.title);
    if (seen.has(key)) continue;
    if ((perSource[it.source] || 0) >= MAX_PER_SOURCE) continue;
    seen.add(key);
    perSource[it.source] = (perSource[it.source] || 0) + 1;
    out.push(it);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

// ---------- Claude ----------
export function extractJSON(text) {
  const s = text.indexOf("{");
  const e = text.lastIndexOf("}");
  if (s < 0 || e <= s) throw new Error("No JSON in model output");
  return JSON.parse(text.slice(s, e + 1));
}

async function summarise(topicLabel, stories) {
  const key = env("ANTHROPIC_API_KEY");
  if (!key) return { ok: false, reason: "no-key" };
  const base = (env("ANTHROPIC_BASE_URL") || "https://api.anthropic.com").replace(/\/$/, "");
  const model = env("NEWS_MODEL") || "claude-haiku-5-5";

  const list = stories
    .map((s, i) => `[${i}] ${s.title} (${s.source})${s.snippet ? `\n    ${s.snippet}` : ""}`)
    .join("\n");

  const prompt = `You are writing a morning news brief for an MBA student in India heading into management consulting.
Topic: ${topicLabel}. Today's stories (from RSS feeds):

${list}

Pick the ${MAX_STORIES} most significant stories for this reader (policy, economy, business, geopolitics, technology, major national events). Skip minor local crime, campus events, obituaries, listicles and trivia. Order them from most to least important.

Return ONLY valid JSON, no markdown, in exactly this shape:
{"topline": ["3-4 short bullets capturing the most important developments across these stories"],
 "stories": [{"i": <index>, "summary": "one plain-English sentence on what happened", "why": "one short line on why it matters, through a business / economy / strategy lens"}]}
Use only facts present in the headlines and snippets; do not invent numbers or details. Keep each summary under 30 words and each "why" under 20 words.`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch(`${base}/v1/messages`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 6000, thinking: { type: "disabled" }, messages: [{ role: "user", content: prompt }] }),
    });
    if (!res.ok) return { ok: false, reason: `api-${res.status}`, detail: (await res.text()).slice(0, 300) };
    const data = await res.json();
    const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    let parsed;
    try {
      parsed = extractJSON(text);
    } catch (e) {
      return { ok: false, reason: "bad-json", detail: `${e} | stop=${data.stop_reason} | ${text.slice(0, 200)}` };
    }
    return { ok: true, model: data.model || model, ...parsed };
  } catch (e) {
    return { ok: false, reason: e.name === "AbortError" ? "timeout" : "error", detail: String(e).slice(0, 300) };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Handler ----------
export default async (req) => {
  const url = new URL(req.url);
  const topicId = (url.searchParams.get("topic") || "india").toLowerCase();
  const topic = TOPICS[topicId];
  if (!topic) {
    return Response.json({ error: "Unknown topic", topics: Object.keys(TOPICS) }, { status: 400 });
  }

  const results = await Promise.allSettled(topic.feeds.map(fetchFeed));
  const items = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  const failedSources = results
    .map((r, i) => (r.status === "rejected" ? topic.feeds[i][0] : null))
    .filter(Boolean);
  const stories = selectStories(items);

  let ai = { ok: false, reason: "no-stories" };
  if (stories.length) ai = await summarise(topic.label, stories);

  let shown = stories.slice(0, MAX_STORIES);
  if (ai.ok && Array.isArray(ai.stories)) {
    const picked = [];
    const used = new Set();
    for (const s of ai.stories) {
      const idx = Number(s.i);
      const st = stories[idx];
      if (!st || used.has(idx)) continue;
      used.add(idx);
      picked.push({ ...st, summary: s.summary, why: s.why });
    }
    if (picked.length) shown = picked.slice(0, MAX_STORIES);
  }

  const body = {
    topic: topicId,
    label: topic.label,
    generatedAt: new Date().toISOString(),
    ai: ai.ok ? { ok: true, model: ai.model } : { ok: false, reason: ai.reason, detail: ai.detail },
    topline: ai.ok && Array.isArray(ai.topline) ? ai.topline : [],
    stories: shown,
    failedSources,
  };
  if (!ai.ok && ai.detail) console.log("AI summary failed:", ai.reason, ai.detail);

  // Cache on Netlify's CDN so Claude runs at most ~once per 30 min per topic.
  const good = ai.ok && stories.length;
  return Response.json(body, {
    headers: {
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": good
        ? "public, durable, s-maxage=1800, stale-while-revalidate=3600"
        : "public, durable, s-maxage=300",
      "Netlify-Vary": "query=topic",
    },
  });
};

export const config = { path: "/api/brief" };
