// Scheduled job: prepares the morning edition for every topic at 6:00 AM IST.
// 6:00 AM IST = 00:30 UTC (India has no daylight saving, so this never shifts).
import { getStore } from "@netlify/blobs";
import { TOPICS, buildBrief } from "../../lib/brief.mjs";

export default async () => {
  const store = getStore({ name: "brief-editions", consistency: "strong" });
  const results = await Promise.allSettled(
    Object.keys(TOPICS).map(async (id) => {
      const brief = await buildBrief(id);
      if (brief.stories.length) await store.setJSON(id, brief);
      return `${id}: ${brief.stories.length} stories, ai=${brief.ai.ok ? "ok" : brief.ai.reason}`;
    })
  );
  for (const r of results) console.log(r.status === "fulfilled" ? r.value : `failed: ${r.reason}`);
};

export const config = { schedule: "30 0 * * *" };
