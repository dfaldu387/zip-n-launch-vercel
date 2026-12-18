// send-grounds-request-email — emails the customer about their grounds request.
//
// Deploy by pasting this ONE file into the Supabase dashboard (Edge Functions ->
// Create function -> name: send-grounds-request-email). No imports from _shared.
//
// Body: { requestId, kind: "received" | "repaired" | "further_repairs", notify?: { showId, contactId, secret } }
//
// * "received": sent by the customer's own browser right after they send the form (no login).
//   It is allowed ONCE per request and only within 15 minutes of it being created, so it cannot
//   be used to spam anyone.
// * "repaired" / "further_repairs": sent when the status changes. Either the caller is signed in and
//   able to see the request (the table's row-level security decides), OR the call carries the
//   private link of a grounds contact (notify: { showId, contactId, secret }), which is checked
//   here against the show's saved contacts and secrets (no login needed for field staff).
// * The recipient, name and text ALWAYS come from the saved request, never from the call.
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

const COPY: Record<string, { subject: string; heading: string; color: string; body: string }> = {
  received: {
    subject: "We received your grounds request",
    heading: "Request received",
    color: "#2563eb",
    body: "The show office has your request and will take care of it. We will email you again when it is repaired.",
  },
  repaired: {
    subject: "Your grounds request is repaired",
    heading: "Repaired",
    color: "#16a34a",
    body: "The work on your request is finished. If something is still wrong, please send a new request.",
  },
  further_repairs: {
    subject: "More work is needed on your grounds request",
    heading: "More work needed",
    color: "#dc2626",
    body: "The crew looked at your request and more repair work is needed. The show office is on it and the request stays open.",
  },
};

const html = (c: typeof COPY[string], name: string, showName: string, title: string, place: string, when: string) => `
<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,sans-serif;color:#333;">
  <div style="max-width:600px;margin:0 auto;padding:20px;">
    <div style="background:${c.color};color:white;padding:26px;text-align:center;border-radius:8px 8px 0 0;">
      <h1 style="margin:0;font-size:22px;">${esc(c.heading)}</h1>
    </div>
    <div style="background:#ffffff;padding:26px;border:1px solid #e5e7eb;">
      <p>Hi <strong>${esc(name || "there")}</strong>,</p>
      <p>${esc(c.body)}</p>
      <div style="background:#f9fafb;border-radius:6px;padding:14px;margin:18px 0;font-size:14px;">
        <div style="font-size:11px;color:#6b7280;text-transform:uppercase;font-weight:bold;margin-bottom:6px;">Your request</div>
        <div><strong>${esc(title)}</strong></div>
        ${place ? `<div style="color:#6b7280;">${esc(place)}</div>` : ""}
        <div style="color:#6b7280;">${esc(showName)} &middot; ${esc(when)}</div>
      </div>
    </div>
    <div style="background:#374151;color:#9ca3af;padding:16px;text-align:center;border-radius:0 0 8px 8px;font-size:12px;">
      <p style="margin:0;">This is an automated message from EquiPatterns.</p>
    </div>
  </div>
</body></html>`;

// Email to the show office when a request needs further repairs (it stays open, in red).
const officeHtml = (showName: string, title: string, place: string, details: string, reportedBy: string, lastNote: string, when: string) => `
<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,sans-serif;color:#333;">
  <div style="max-width:600px;margin:0 auto;padding:20px;">
    <div style="background:#dc2626;color:white;padding:26px;text-align:center;border-radius:8px 8px 0 0;">
      <h1 style="margin:0;font-size:22px;">Further repairs necessary</h1>
    </div>
    <div style="background:#ffffff;padding:26px;border:1px solid #e5e7eb;">
      <p>The crew looked at this grounds request and <strong>more repair work is needed</strong>. It stays open in Grounds Maintenance, marked in red.</p>
      <div style="background:#f9fafb;border-radius:6px;padding:14px;margin:18px 0;font-size:14px;">
        <div style="font-size:11px;color:#6b7280;text-transform:uppercase;font-weight:bold;margin-bottom:6px;">Request</div>
        <div><strong>${esc(title)}</strong></div>
        ${place ? `<div style="color:#6b7280;">${esc(place)}</div>` : ""}
        ${details ? `<div style="margin-top:6px;">${esc(details)}</div>` : ""}
        ${reportedBy ? `<div style="color:#6b7280;margin-top:6px;">Reported by ${esc(reportedBy)}</div>` : ""}
        ${lastNote ? `<div style="margin-top:8px;"><span style="color:#6b7280;">Latest note:</span> ${esc(lastNote)}</div>` : ""}
        <div style="color:#6b7280;margin-top:6px;">${esc(showName)} &middot; reported ${esc(when)}</div>
      </div>
    </div>
    <div style="background:#374151;color:#9ca3af;padding:16px;text-align:center;border-radius:0 0 8px 8px;font-size:12px;">
      <p style="margin:0;">This is an automated message from EquiPatterns.</p>
    </div>
  </div>
</body></html>`;

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    if (!POSTMARK_API_TOKEN) return json({ error: "Email service not configured" }, 500);
    const { requestId, kind, notify, timeZone } = await req.json();
    const copy = COPY[String(kind)];
    if (!requestId || !copy) return json({ error: "Missing request data." }, 400);

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: row } = await admin.from("maintenance_requests").select("*").eq("id", requestId).maybeSingle();
    if (!row) return json({ success: true, skipped: "not_found" });
    // The customer is only emailed about their own requests. "Further repairs" also goes to the
    // show office, so it is allowed for office-entered requests too (nobody to tell, just the office).
    const isCustomerReq = row.source === "customer" && !!row.requester_email;
    if (!isCustomerReq && kind !== "further_repairs") return json({ success: true, skipped: "not_a_customer_request" });

    if (kind === "received") {
      const fresh = Date.now() - new Date(row.created_at).getTime() < 15 * 60 * 1000;
      if (row.received_emailed_at || !fresh) return json({ success: true, skipped: "already_sent" });
    } else {
      // Staff only. Two ways in: a private grounds link, or a signed-in office user.
      let currentStatus: string | null = null;
      if (notify && notify.showId && notify.contactId && notify.secret) {
        if (notify.showId !== row.show_id) return json({ error: "This link is not valid." }, 403);
        const { data: proj } = await admin.from("projects").select("project_data").eq("id", row.show_id).maybeSingle();
        const pd = proj?.project_data || {};
        // The link belongs to a person (personKey = personId, or the record id for older records).
        const contact = (Array.isArray(pd.notificationContacts) ? pd.notificationContacts : [])
          .find((c: any) => c && (c.personId || c.id) === notify.contactId && c.kind === "grounds");
        const secret = pd.notificationSecrets?.[notify.contactId];
        if (!contact || !secret || secret !== notify.secret) return json({ error: "This link is not valid." }, 403);
        currentStatus = row.status;
      } else {
        // The caller must be able to read this request through row-level security.
        const authHeader = req.headers.get("Authorization") ?? "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
        if (!token || token === anonKey) return json({ error: "You must be signed in to do that." }, 401);
        const asCaller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
        const { data: visible } = await asCaller.from("maintenance_requests").select("id, status").eq("id", requestId).maybeSingle();
        if (!visible) return json({ error: "You do not have access to this request." }, 403);
        currentStatus = visible.status;
      }
      // Only send the email that matches where the request is now.
      const expected = kind === "repaired" ? "done" : kind;
      if (currentStatus !== expected) return json({ success: true, skipped: "status_changed" });
    }

    const { data: project } = await admin.from("projects").select("project_name, user_id, project_data").eq("id", row.show_id).maybeSingle();
    const showName = project?.project_name || "the show";
    // The time is written in the SHOW's time zone (Notification Settings > Show time zone), so
    // everyone reads the same clock. Shows that never set one fall back to the sender's browser
    // zone, then UTC. The zone name is shown (e.g. "3:42 PM PST") so it is never ambiguous.
    const fmt = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" } as const;
    const created = new Date(row.created_at);
    const zoneOk = (z: unknown) => { try { new Intl.DateTimeFormat("en-US", { timeZone: String(z) }); return !!z; } catch { return false; } };
    const showZone = project?.project_data?.showTimeZone;
    const useZone = zoneOk(showZone) ? String(showZone) : zoneOk(timeZone) ? String(timeZone) : "UTC";
    const when = created.toLocaleString("en-US", { ...fmt, timeZone: useZone });

    const sendMail = (to: string, subject: string, htmlBody: string) =>
      fetch("https://api.postmarkapp.com/email", {
        method: "POST",
        headers: { "Accept": "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": POSTMARK_API_TOKEN },
        body: JSON.stringify({ From: "EquiPatterns <Info@equipatterns.com>", To: to, Subject: subject, HtmlBody: htmlBody, MessageStream: "outbound" }),
      });

    // The office is told when more repair work is needed. It goes to the account that owns the
    // show. A problem here must never undo or block the customer's email.
    if (kind === "further_repairs") {
      try {
        let officeTo = "";
        if (project?.user_id) {
          // The login email lives in the sign-in system, not in the profiles table.
          const { data: owner, error: ownerErr } = await admin.auth.admin.getUserById(project.user_id);
          if (ownerErr) console.error("Owner lookup failed:", ownerErr.message);
          officeTo = String(owner?.user?.email || "").trim();
        }
        if (officeTo) {
          const notes = Array.isArray(row.notes) ? row.notes : [];
          const lastNote = notes.length ? String(notes[notes.length - 1]?.text || "") : "";
          const officeRes = await sendMail(
            officeTo,
            `More repair work needed - ${showName}`,
            officeHtml(showName, row.title, row.location, row.details, row.reported_by, lastNote, when),
          );
          if (!officeRes.ok) console.error("Postmark office error:", await officeRes.text());
        }
      } catch (officeErr) {
        console.error("Office email failed:", officeErr);
      }
    }

    if (!isCustomerReq) return json({ success: true, office: true });

    const response = await sendMail(
      row.requester_email,
      `${copy.subject} - ${showName}`,
      html(copy, row.reported_by, showName, row.title, row.location, when),
    );
    if (!response.ok) {
      console.error("Postmark error:", await response.text());
      return json({ error: "Could not send the email." }, 502);
    }
    if (kind === "received") await admin.from("maintenance_requests").update({ received_emailed_at: new Date().toISOString() }).eq("id", requestId);
    return json({ success: true });
  } catch (error: any) {
    console.error("send-grounds-request-email error:", error);
    return json({ error: error.message }, 500);
  }
});
