// send-booking-reference-email
// When a customer submits a stall / RV booking, tell the show's Pre-show Stalls and RV
// contacts (Notification Settings). Reference only: no prices, no payment, no buttons, no links.
// A booking with stalls AND RV sends one email to each contact. Failures never affect the booking.
//
// Request body: { bookingId }
// Deploy: paste into the Supabase dashboard (no shared imports). Needs POSTMARK_API_TOKEN.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const POSTMARK_API_TOKEN = Deno.env.get("POSTMARK_API_TOKEN") as string;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...corsHeaders } });

const esc = (v: unknown): string =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const nightsText = (dates: unknown): string => {
  const list = [...new Set(Array.isArray(dates) ? (dates as string[]) : [])].filter(Boolean).sort();
  return list.map((d) => { const [, m, day] = d.split("-").map(Number); return `${MONTHS[m - 1]} ${day}`; }).join(", ");
};
const dayText = (d: unknown): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ""));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : "";
};

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    if (!POSTMARK_API_TOKEN) return json({ error: "Email service not configured" }, 500);
    const { bookingId } = await req.json();
    if (!bookingId) return json({ error: "Missing bookingId" }, 400);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: project } = await admin
      .from("projects")
      .select("id, project_name, project_data")
      .contains("project_data", { stallingService: { bookings: [{ id: bookingId }] } })
      .limit(1)
      .maybeSingle();
    if (!project) return json({ success: true, skipped: "not_found" });

    const pd = project.project_data || {};
    const booking = (pd.stallingService?.bookings || []).find((b: any) => b.id === bookingId);
    if (!booking) return json({ success: true, skipped: "not_found" });

    // Only brand-new bookings (blocks someone replaying the call for an old booking).
    const made = booking.createdAt || booking.created_at;
    if (made && Date.now() - new Date(made).getTime() > 30 * 60 * 1000) return json({ success: true, skipped: "not_new" });

    const items: any[] = Array.isArray(booking.items) ? booking.items : [];
    const contacts: any[] = Array.isArray(pd.notificationContacts) ? pd.notificationContacts : [];
    const showName = project.project_name || "the show";
    const sent: string[] = [];

    for (const kind of ["stalls", "rv"] as const) {
      const itemType = kind === "stalls" ? "stall" : "rv";
      const lines = items.filter((i) => i && i.type === itemType && Number(i.qty) > 0);
      if (!lines.length) continue;
      const to = contacts.filter((c) => c && c.phase === "pre" && c.kind === kind && c.email && String(c.email).includes("@"));
      if (!to.length) continue;

      const label = kind === "stalls" ? "Stall" : "RV";
      const rows = lines.map((i) => {
        const nights = nightsText(i.nightDates);
        const name = String(i.name || label).replace(/\s*[×x]\s*\d+\s*$/, "");
        return `<tr><td style="padding:8px 0;border-bottom:1px solid #e6ebf1;color:#111827;font-size:14px;">${esc(name)}${nights ? `<br><span style="color:#6b7280;font-size:12px;">Nights: ${esc(nights)}</span>` : ""}</td><td style="padding:8px 0;border-bottom:1px solid #e6ebf1;text-align:right;color:#111827;font-size:14px;font-weight:600;">× ${esc(i.qty)}</td></tr>`;
      }).join("");
      const who = [booking.exhibitorName, booking.trainerName ? `Trainer: ${booking.trainerName}` : ""].filter(Boolean).join(" · ");
      const dates = booking.arrivalDate && booking.departureDate ? `${dayText(booking.arrivalDate)} to ${dayText(booking.departureDate)}` : "";
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:24px 12px;background:#eef2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#2563eb;padding:24px 28px;"><p style="margin:0 0 4px;color:#bfdbfe;font-size:12px;letter-spacing:2px;text-transform:uppercase;font-weight:600;">EquiPatterns · For your reference</p>
<h1 style="margin:0;color:#fff;font-size:22px;">New ${label} booking</h1><p style="margin:6px 0 0;color:#dbeafe;font-size:15px;">${esc(showName)}</p></td></tr>
<tr><td style="padding:22px 28px 6px;">
<p style="margin:0 0 4px;color:#111827;font-size:16px;font-weight:700;">${esc(who)}</p>
${dates ? `<p style="margin:0 0 4px;color:#374151;font-size:14px;">Stay: ${esc(dates)}</p>` : ""}
${booking.horseCount ? `<p style="margin:0 0 12px;color:#374151;font-size:14px;">Horses: ${esc(booking.horseCount)}</p>` : ""}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table></td></tr>
<tr><td style="padding:14px 28px 24px;"><p style="margin:0;color:#6b7280;font-size:12px;line-height:18px;">This email is for your information only. No action is needed.</p></td></tr>
</table></td></tr></table></body></html>`;

      for (const c of to) {
        const r = await fetch("https://api.postmarkapp.com/email", {
          method: "POST",
          headers: { "Accept": "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": POSTMARK_API_TOKEN },
          body: JSON.stringify({
            From: "EquiPatterns <Info@equipatterns.com>",
            To: c.email,
            Subject: `New ${label} booking - ${showName}${booking.exhibitorName ? ` (${booking.exhibitorName})` : ""}`,
            HtmlBody: html,
            MessageStream: "outbound",
          }),
        });
        if (r.ok) sent.push(`${kind}:${c.email}`); else console.error("Postmark error:", await r.text());
      }
    }
    return json({ success: true, sent: sent.length });
  } catch (e: any) {
    console.error("send-booking-reference-email:", e);
    return json({ error: e.message }, 500);
  }
});
