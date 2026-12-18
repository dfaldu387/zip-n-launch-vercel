// send-contact-notice
// Tells the show's At-show contacts (Notification Settings) when something new arrives:
//   kind "supply_order"    -> a customer placed an at-show hay/shavings order.
//                             Goes to the supply contacts who look after the items ordered.
//   kind "grounds_request" -> a customer sent a grounds request.
//                             Goes to the grounds contacts.
// One email per person (per email address). Each email has the person's private link button,
// so they can update the status in one tap. No prices, no payment, no customer email or phone.
//
// Body: { kind, bookingId?, requestId?, timeZone? }
// The recipients, text and times ALWAYS come from the saved show data, never from the call.
// A notice is sent once per order / request (table contact_notices_sent) and only within
// 30 minutes of the order / request being created. A failure never affects the order.
//
// Deploy: paste into the Supabase dashboard (no shared imports). Needs POSTMARK_API_TOKEN.
// Needs SQL: 20261216120000_contact_notices.sql
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const POSTMARK_API_TOKEN = Deno.env.get("POSTMARK_API_TOKEN") as string;
const SITE_URL = "https://equipatterns.com";
const WINDOW_MS = 30 * 60 * 1000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...corsHeaders } });

const esc = (v: unknown): string =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const b64url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const cleanName = (n: unknown, fallback: string) => String(n || fallback).replace(/\s*[×x]\s*\d+\s*$/, "");

// Written in the SHOW's time zone (Notification Settings > Show time zone) so everyone reads the
// same clock; shows that never set one fall back to the sender's browser zone, then UTC.
const whenText = (iso: string, showZone: unknown, timeZone: unknown) => {
  const fmt = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" } as const;
  const d = new Date(iso);
  const zoneOk = (z: unknown) => { try { new Intl.DateTimeFormat("en-US", { timeZone: String(z) }); return !!z; } catch { return false; } };
  const zone = zoneOk(showZone) ? String(showZone) : zoneOk(timeZone) ? String(timeZone) : "UTC";
  return d.toLocaleString("en-US", { ...fmt, timeZone: zone });
};

const page = (accent: string, heading: string, intro: string, body: string, link: string, buttonLabel: string) => `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:24px 12px;background:#eef2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden;">
<tr><td style="background:${accent};padding:24px 28px;"><h1 style="margin:0;color:#fff;font-size:22px;">${esc(heading)}</h1></td></tr>
<tr><td style="padding:22px 28px 6px;"><p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:22px;">${intro}</p>${body}</td></tr>
${link ? `<tr><td align="center" style="padding:18px 28px 6px;"><a href="${esc(link)}" style="display:inline-block;padding:14px 30px;background:${accent};color:#fff;font-size:15px;font-weight:700;text-decoration:none;border-radius:8px;">${esc(buttonLabel)}</a></td></tr>` : ""}
<tr><td style="padding:14px 28px 24px;"><p style="margin:0;color:#6b7280;font-size:12px;line-height:18px;">${link ? "This is your private link. No password is needed, so please do not share it." : ""} This is an automated message from EquiPatterns.</p></td></tr>
</table></td></tr></table></body></html>`;

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    if (!POSTMARK_API_TOKEN) return json({ error: "Email service not configured" }, 500);
    const { kind, bookingId, requestId, timeZone } = await req.json();
    if (kind !== "supply_order" && kind !== "grounds_request") return json({ error: "Invalid kind" }, 400);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // ── Load what happened ────────────────────────────────────────────────────
    let showId = "";
    let showName = "the show";
    let pd: any = {};
    let createdAt = "";
    let noticeKey = "";
    let booking: any = null;
    let request: any = null;

    if (kind === "supply_order") {
      if (!bookingId) return json({ error: "Missing bookingId" }, 400);
      const { data: project } = await admin
        .from("projects")
        .select("id, project_name, project_data")
        .contains("project_data", { stallingService: { bookings: [{ id: bookingId }] } })
        .limit(1)
        .maybeSingle();
      if (!project) return json({ success: true, skipped: "not_found" });
      booking = (project.project_data?.stallingService?.bookings || []).find((b: any) => b.id === bookingId);
      if (!booking || booking.status === "cancelled") return json({ success: true, skipped: "not_found" });
      // Pre-show supply lines are handled by the booking reference email. This is for at-show orders.
      if (booking.orderType !== "live-supply") return json({ success: true, skipped: "not_at_show_order" });
      showId = project.id; showName = project.project_name || showName; pd = project.project_data || {};
      createdAt = booking.createdAt || booking.created_at || "";
      noticeKey = `supply:${bookingId}`;
    } else {
      if (!requestId) return json({ error: "Missing requestId" }, 400);
      const { data: row } = await admin.from("maintenance_requests").select("*").eq("id", requestId).maybeSingle();
      if (!row || row.status === "cancelled") return json({ success: true, skipped: "not_found" });
      const { data: project } = await admin.from("projects").select("id, project_name, project_data").eq("id", row.show_id).maybeSingle();
      if (!project) return json({ success: true, skipped: "not_found" });
      request = row;
      showId = project.id; showName = project.project_name || showName; pd = project.project_data || {};
      createdAt = row.created_at || "";
      noticeKey = `grounds:${requestId}`;
    }

    // Only brand-new things.
    if (!createdAt || Date.now() - new Date(createdAt).getTime() > WINDOW_MS) return json({ success: true, skipped: "not_new" });

    // Who should hear about it? Group by email so one person gets one email.
    const all: any[] = Array.isArray(pd.notificationContacts) ? pd.notificationContacts : [];
    const wantKind = kind === "supply_order" ? "supply" : "grounds";
    const contacts = all.filter((c) => c && c.phase === "at" && c.kind === wantKind && c.email && String(c.email).includes("@"));
    if (!contacts.length) return json({ success: true, sent: 0 });

    // Send once per order / request. The insert fails if it was already done.
    const { error: dupErr } = await admin.from("contact_notices_sent").insert({ notice_key: noticeKey });
    if (dupErr) return json({ success: true, skipped: "already_sent" });

    const supplies: any[] = Array.isArray(pd.stallingService?.supplies) ? pd.stallingService.supplies : [];
    const secrets = pd.notificationSecrets || {};

    type Person = { email: string; keys: Set<string>; supplyIds: Set<string> };
    const people = new Map<string, Person>();
    for (const c of contacts) {
      const em = String(c.email).trim().toLowerCase();
      const p = people.get(em) || { email: String(c.email).trim(), keys: new Set<string>(), supplyIds: new Set<string>() };
      p.keys.add(String(c.personId || c.id));
      if (kind === "supply_order" && c.supplyId) {
        p.supplyIds.add(String(c.supplyId));
        const su = supplies.find((s) => (s?.id || s?.name) === c.supplyId);
        if (su?.name) p.supplyIds.add(String(su.name));
      }
      people.set(em, p);
    }

    const linkFor = (p: Person) => {
      for (const key of p.keys) {
        if (secrets[key]) return `${SITE_URL}/notify/${b64url(`${showId}:${key}:${secrets[key]}`)}`;
      }
      return "";
    };

    const sendMail = (to: string, subject: string, html: string) =>
      fetch("https://api.postmarkapp.com/email", {
        method: "POST",
        headers: { "Accept": "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": POSTMARK_API_TOKEN },
        body: JSON.stringify({ From: "EquiPatterns <Info@equipatterns.com>", To: to, Subject: subject, HtmlBody: html, MessageStream: "outbound" }),
      });

    const sent: string[] = [];
    const when = whenText(createdAt, pd?.showTimeZone, timeZone);

    for (const p of people.values()) {
      if (kind === "supply_order") {
        const lines = (Array.isArray(booking.items) ? booking.items : [])
          .filter((i: any) => i && i.type === "supply" && Number(i.qty) > 0 && p.supplyIds.has(String(i.refId)));
        if (!lines.length) continue; // nothing in this order is theirs
        const rows = lines.map((i: any) =>
          `<tr><td style="padding:8px 0;border-bottom:1px solid #e6ebf1;color:#111827;font-size:14px;">${esc(cleanName(i.name, "Item"))}</td><td style="padding:8px 0;border-bottom:1px solid #e6ebf1;text-align:right;color:#111827;font-size:14px;font-weight:700;">× ${esc(i.qty)}</td></tr>`).join("");
        const where = [booking.barnName ? `Barn ${booking.barnName}` : "", booking.stallNumber ? `Stall ${booking.stallNumber}` : ""].filter(Boolean).join(" · ");
        const who = booking.stableWith || booking.trainerName || booking.exhibitorName || "";
        const body = `
          <p style="margin:0 0 4px;color:#111827;font-size:16px;font-weight:700;">${esc(booking.exhibitorName || "A customer")}</p>
          ${who && who !== booking.exhibitorName ? `<p style="margin:0 0 4px;color:#374151;font-size:14px;">Stable with: ${esc(who)}</p>` : ""}
          ${where ? `<p style="margin:0 0 4px;color:#374151;font-size:14px;">Deliver to: <strong>${esc(where)}</strong></p>` : ""}
          <p style="margin:0 0 10px;color:#6b7280;font-size:12px;">Order ${esc(String(bookingId).slice(0, 8).toUpperCase())} &middot; ${esc(when)}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>`;
        const html = page("#d97706", "New supply order", `A new at-show order came in for <strong>${esc(showName)}</strong>.`, body, linkFor(p), "Open my orders");
        const r = await sendMail(p.email, `New supply order - ${showName}`, html);
        if (r.ok) sent.push(p.email); else console.error("Postmark error:", await r.text());
      } else {
        const body = `
          <div style="background:#f9fafb;border-radius:6px;padding:14px;margin:6px 0 4px;font-size:14px;">
            <div style="font-size:11px;color:#6b7280;text-transform:uppercase;font-weight:bold;margin-bottom:6px;">Request</div>
            <div><strong>${esc(request.title)}</strong></div>
            ${request.location ? `<div style="color:#6b7280;">${esc(request.location)}</div>` : ""}
            ${request.details ? `<div style="margin-top:6px;">${esc(request.details)}</div>` : ""}
            ${request.priority && request.priority !== "normal" ? `<div style="margin-top:6px;color:#b45309;">Priority: ${esc(request.priority)}</div>` : ""}
            <div style="color:#6b7280;margin-top:6px;">${esc(showName)} &middot; ${esc(when)}</div>
          </div>`;
        const html = page("#2563eb", "New grounds request", `A new grounds request came in for <strong>${esc(showName)}</strong>.`, body, linkFor(p), "Open grounds requests");
        const r = await sendMail(p.email, `New grounds request - ${showName}`, html);
        if (r.ok) sent.push(p.email); else console.error("Postmark error:", await r.text());
      }
    }
    return json({ success: true, sent: sent.length });
  } catch (e: any) {
    console.error("send-contact-notice:", e);
    return json({ error: e.message }, 500);
  }
});
