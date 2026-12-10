// /api/brief?topic=<id> — serves today's morning edition from Netlify Blobs.
// The edition is normally prepared at 6:00 AM IST by the "morning" scheduled function.
// If it's missing (first run, or the job failed), it's built once on demand and saved.
import { getStore } from "@netlify/blobs";
import { TOPICS, buildBrief, editionId } from "../../lib/brief.mjs";

const RETRY_FAILED_AFTER_MS = 15 * 60e3;

export default async (req) => {
  const url = new URL(req.url);
  const topicId = (url.searchParams.get("topic") || "india").toLowerCase();
  if (!TOPICS[topicId]) {
    return Response.json({ error: "Unknown topic", topics: Object.keys(TOPICS) }, { status: 400 });
  }

  const store = getStore({ name: "brief-editions", consistency: "strong" });
  const today = editionId();
  let brief = null;
  try {
    brief = await store.get(topicId, { type: "json" });
  } catch (e) {
    console.log("Blob read failed:", String(e));
  }

  const needsBuild =
    !brief ||
    brief.edition !== today ||
    (!brief.ai?.ok && Date.now() - Date.parse(brief.generatedAt) > RETRY_FAILED_AFTER_MS);

  if (needsBuild) {
    const fresh = await buildBrief(topicId);
    // Keep a good older brief rather than replacing it with an empty one.
    if (fresh.stories.length || !brief) brief = fresh;
    if (fresh.stories.length) {
      try {
        await store.setJSON(topicId, fresh);
      } catch (e) {
        console.log("Blob write failed:", String(e));
      }
    }
  }

  return Response.json(brief, {
    headers: {
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": "public, s-maxage=300",
      "Netlify-Vary": "query=topic",
    },
  });
};

export const config = { path: "/api/brief" };
