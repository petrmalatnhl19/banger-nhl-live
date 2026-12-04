import { handleFreshness } from "./handler.mjs";

// The database credential remains inside Supabase. Only this fixed GET is permitted.
Deno.serve((request) => handleFreshness(request, {
  secret: Deno.env.get("CORE43_OBSERVER_TOKEN"),
  read: async () => {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!key) throw new Error("unavailable");
    const result = await fetch("https://xxwqeiuyislnoxsmjuul.supabase.co/rest/v1/core43_rotowire_freshness_monitor?select=latest_snapshot,latest_source_snapshot,snapshot_count&limit=2", {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { apikey: key, Authorization: "Bearer " + key, Accept: "application/json" },
    });
    if (!result.ok) throw new Error("unavailable");
    return await result.json();
  },
}));
