// GET /functions/v1/revenue-report
// Read-only aggregates for the separate revenue dashboard. Server-to-server only:
// authenticated by a dedicated shared secret (Authorization: Bearer), no CORS, no personal data.
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleRevenueReport } from "./handler.ts";

Deno.serve(async (req) => {
  const result = await handleRevenueReport(req.method, req.headers.get("authorization"), {
    token: Deno.env.get("CHEERMATCH_REVENUE_TOKEN"),
    load: async () => {
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
        auth: { persistSession: false },
      });
      const { data, error } = await sb.rpc("revenue_report_events");
      if (error) { console.error("revenue-report source error:", error.message); throw new Error("source"); }
      return data;
    },
  });
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...(result.status === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
    },
  });
});
