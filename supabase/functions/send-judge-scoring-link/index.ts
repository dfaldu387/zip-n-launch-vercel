// send-judge-scoring-link
// The show manager (signed in) emails a judge a private link to score on their own tablet.
//
// Body: { showId, judgeName, origin }
// The judge's email, secret and name ALWAYS come from the saved row in scoring_judge_links,
// never from the call. The caller must be signed in AND allowed to work with this show's
// results (can_post_show_results). A turned-off link is not sent.
//
// The link is  <origin>/judge-scoring/<base64url(showId:linkId:secret)>
// (the page behind it is built in Phase 2).
//
// Deploy: paste into the Supabase dashboard (no shared imports). Needs POSTMARK_API_TOKEN.
// Needs SQL: 20261221150000_scoring_judge_links.sql
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const POSTMARK_API_TOKEN = Deno.env.get("POSTMARK_API_TOKEN") as string;
const SITE_URL = "https://equipatterns.com";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...corsHeaders } });

const esc = (v: unknown): string =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const b64url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    if (!POSTMARK_API_TOKEN) return json({ error: "Email service not configured" }, 500);
    const { showId, judgeName, origin } = await req.json();
    if (!showId || !judgeName) return json({ error: "Missing show or judge." }, 400);
    const base = /^https?:\/\/[^\s/]+$/.test(String(origin || "")) ? String(origin) : SITE_URL;

    // ── Who is asking: signed in AND allowed to work with this show's results ──
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token || token === anonKey) return json({ error: "You must be signed in to do that." }, 401);
    const asCaller = createClient(Deno.env.get("SUPABASE_URL")!, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData } = await asCaller.auth.getUser();
    if (!userData?.user) return json({ error: "You must be signed in to do that." }, 401);
    const { data: allowed, error: allowedError } = await asCaller.rpc("can_post_show_results", { p_show: String(showId) });
    if (allowedError || allowed !== true) return json({ error: "You do not have access to this show." }, 403);

    // ── The saved link and show ────────────────────────────────────────────────
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: link } = await admin.from("scoring_judge_links").select("*").eq("show_id", String(showId)).eq("judge_name", String(judgeName)).maybeSingle();
    if (!link) return json({ error: "Add this judge's email first." }, 404);
    if (!link.is_active) return json({ error: "This judge's link is turned off." }, 409);
    if (!link.email || !String(link.email).includes("@")) return json({ error: "This judge has no email address." }, 400);
    const { data: project } = await admin.from("projects").select("project_name").eq("id", String(showId)).maybeSingle();
    const showName = project?.project_name || "the show";

    const url = `${base}/judge-scoring/${b64url(`${showId}:${link.id}:${link.secret}`)}`;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:24px 12px;background:#eef2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#4f46e5;padding:24px 28px;"><h1 style="margin:0;color:#fff;font-size:22px;">Your scoring link</h1></td></tr>
<tr><td style="padding:22px 28px 6px;"><p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:22px;">Hello ${esc(link.judge_name)}, you are set up to score <strong>${esc(showName)}</strong>. Open the link on your tablet to see your classes.</p></td></tr>
<tr><td align="center" style="padding:18px 28px 6px;"><a href="${esc(url)}" style="display:inline-block;padding:14px 30px;background:#4f46e5;color:#fff;font-size:15px;font-weight:700;text-decoration:none;border-radius:8px;">Open my score sheets</a></td></tr>
<tr><td style="padding:14px 28px 24px;"><p style="margin:0;color:#6b7280;font-size:12px;line-height:18px;">This is your private link. No password is needed, so please do not share it. If you get a newer link, the older one stops working. This is an automated message from EquiPatterns.</p></td></tr>
</table></td></tr></table></body></html>`;

    const r = await fetch("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: { "Accept": "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": POSTMARK_API_TOKEN },
      body: JSON.stringify({ From: "EquiPatterns <Info@equipatterns.com>", To: String(link.email).trim(), Subject: `Your scoring link - ${showName}`, HtmlBody: html, MessageStream: "outbound" }),
    });
    if (!r.ok) {
      console.error("Postmark error:", await r.text());
      return json({ error: "The email could not be sent." }, 502);
    }
    await admin.from("scoring_judge_links").update({ sent_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", link.id);
    return json({ success: true });
  } catch (e: any) {
    console.error("send-judge-scoring-link:", e);
    return json({ error: e.message }, 500);
  }
});
