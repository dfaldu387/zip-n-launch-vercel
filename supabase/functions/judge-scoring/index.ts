// judge-scoring
// What a judge's private link page asks for. The judge is NOT logged in; the link is the key.
//
// Body: { action, token, ... }
//   get   - the show name, the judge's name, the judge's own classes (with the pattern steps and
//           preview the manager's screen saved for them) and how far each one is.
//   maneuvers - the number of maneuvers of a custom pattern class. It belongs to the whole class,
//           so this reads / writes every judge's row of that one class. Writing is refused once a
//           back number has been added to the class.
//   query - runs ONE database call for the score sheet screens (the judge page's stand-in for
//           the Supabase client, see src/lib/judgeDb.js). Only these are allowed:
//             * scoring_entries / scoring_class_results / scoring_class_settings: ONLY this
//               show and ONLY this judge's own sheet keys, read and write. Every select / update /
//               delete is narrowed to them, and every row written must carry them.
//             * scoring_rules, associations, disciplines, patterns, tbl_patterns,
//               tbl_pattern_media, tbl_maneuvers: read only.
//           The Final lock is enforced by the database triggers, which also run here.
//
// The token is base64url(`${showId}:${linkId}:${secret}`), made by send-judge-scoring-link.
// It must match a row in scoring_judge_links that is turned on.
//
// Deploy: paste into the Supabase dashboard (no shared imports).
// Needs SQL: 20261221150000_scoring_judge_links.sql and 20261221160000_scoring_judge_links_sheets.sql
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...corsHeaders } });

const fromB64url = (s: string) => {
  const b = s.replace(/-/g, "+").replace(/_/g, "/");
  return atob(b + "=".repeat((4 - (b.length % 4)) % 4));
};

const sameText = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

const BAD_LINK = "This link is not valid or was turned off. Please ask the show office for a new one.";

const OWN_TABLES = new Set(["scoring_entries", "scoring_class_results", "scoring_class_settings"]);
const READ_ONLY_TABLES = new Set(["scoring_rules", "associations", "disciplines", "patterns", "tbl_patterns", "tbl_pattern_media", "tbl_maneuvers"]);
const NAME = /^[A-Za-z0-9_]+$/;
const COLS = /^[A-Za-z0-9_*,\s]+$/;
const CONFLICT = /^[A-Za-z0-9_,]+$/;
const MAX_ROWS = 500;

class Refused extends Error {}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { action, token, query, sheetKey, config } = await req.json();
    if (action !== "get" && action !== "query" && action !== "maneuvers") return json({ error: "Unknown action." }, 400);

    let showId = "", linkId = "", secret = "";
    try {
      [showId, linkId, secret] = fromB64url(String(token || "")).split(":");
    } catch { return json({ error: BAD_LINK }, 403); }
    if (!showId || !linkId || !secret) return json({ error: BAD_LINK }, 403);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: link } = await admin.from("scoring_judge_links").select("*").eq("id", linkId).eq("show_id", showId).maybeSingle();
    if (!link || !link.is_active || !sameText(String(link.secret), secret)) return json({ error: BAD_LINK }, 403);

    const sheets: any[] = Array.isArray(link.sheets) ? link.sheets : [];
    const keys: string[] = sheets.map((s) => s?.key).filter(Boolean);

    // ── get ────────────────────────────────────────────────────────────────────
    if (action === "get") {
      const { data: project } = await admin.from("projects").select("project_name").eq("id", showId).maybeSingle();

      // How far each of this judge's sheets is. Counts only, no horse or score details.
      const progress: Record<string, { horses: number; done: number; completed: boolean; locked: boolean }> = {};
      keys.forEach((k) => { progress[k] = { horses: 0, done: 0, completed: false, locked: false }; });
      if (keys.length) {
        const { data: entries } = await admin.from("scoring_entries").select("sheet_key, is_done").eq("show_id", showId).in("sheet_key", keys);
        (entries || []).forEach((e: any) => {
          const p = progress[e.sheet_key];
          if (p) { p.horses += 1; if (e.is_done) p.done += 1; }
        });
        const { data: results } = await admin.from("scoring_class_results").select("sheet_key").eq("show_id", showId).in("sheet_key", keys);
        (results || []).forEach((r: any) => { if (progress[r.sheet_key]) progress[r.sheet_key].completed = true; });
        const { data: locks } = await admin.from("scoring_locked_sheets").select("sheet_key").eq("show_id", showId).in("sheet_key", keys);
        (locks || []).forEach((r: any) => { if (progress[r.sheet_key]) progress[r.sheet_key].locked = true; });
      }

      return json({
        showId,
        showName: project?.project_name || "the show",
        judgeName: link.judge_name,
        sheets: sheets.map((s) => ({
          key: s.key, classNumber: s.classNumber ?? null, associationId: s.associationId || "",
          disciplineId: s.disciplineId ?? null, disciplineName: s.disciplineName || "",
          divisionName: s.divisionName || "", subType: s.subType || null, goNumber: s.goNumber || 0, date: s.date || null,
          judgeName: s.judgeName || link.judge_name,
          isCustom: !!s.isCustom, patternSteps: Array.isArray(s.patternSteps) ? s.patternSteps : null,
          preview: s.preview || null,
          ...progress[s.key],
        })),
      });
    }

    // ── maneuvers ──────────────────────────────────────────────────────────────
    if (action === "maneuvers") {
      const sheet = sheets.find((s) => s?.key === sheetKey);
      // classKeys is written by the show manager's screen; a judge cannot change it.
      if (!sheet?.isCustom || !Array.isArray(sheet.classKeys) || !sheet.classKeys.includes(sheet.key)) {
        throw new Refused("The number of maneuvers cannot be changed here yet. Please ask the show office.");
      }
      const classKeys: string[] = sheet.classKeys.map(String);
      const [set, ents] = await Promise.all([
        admin.from("scoring_class_settings").select("custom_maneuvers, updated_at").eq("show_id", showId).in("sheet_key", classKeys),
        admin.from("scoring_entries").select("id").eq("show_id", showId).in("sheet_key", classKeys).limit(1),
      ]);
      if (set.error || ents.error) throw set.error || ents.error;
      const latest = (set.data || []).filter((r: any) => r.custom_maneuvers)
        .sort((a: any, b: any) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))[0];
      const locked = (ents.data || []).length > 0;
      if (config == null) return json({ config: latest?.custom_maneuvers || null, locked, saved: false });
      if (locked) return json({ config: latest?.custom_maneuvers || null, locked, saved: false });

      // Keep only what the screen can send: 12 short names and the hidden numbers.
      const labels = Array.from({ length: 12 }, (_, i) => String(config?.labels?.[i] ?? "").slice(0, 40));
      const off = [...new Set((Array.isArray(config?.off) ? config.off : []).map(Number))]
        .filter((n: any) => Number.isInteger(n) && n >= 1 && n <= 12);
      if (off.length >= 12) throw new Refused("Keep at least one maneuver on.");
      const clean = { labels, off };
      const now = new Date().toISOString();
      const { error } = await admin.from("scoring_class_settings").upsert(
        classKeys.map((key) => ({ show_id: showId, sheet_key: key, custom_maneuvers: clean, updated_at: now })),
        { onConflict: "show_id,sheet_key" },
      );
      if (error) return json({ error: error.message || "Could not save." });
      return json({ config: clean, locked: false, saved: true });
    }

    // ── query ──────────────────────────────────────────────────────────────────
    const q = query || {};
    const table = String(q.table || "");
    const op = String(q.op || "select");
    const own = OWN_TABLES.has(table);
    if (!own && !(READ_ONLY_TABLES.has(table) && op === "select")) throw new Refused("That is not allowed here.");
    if (!["select", "insert", "update", "upsert", "delete"].includes(op)) throw new Refused("That is not allowed here.");
    if (JSON.stringify(q).length > 300000) throw new Refused("That request is too large.");

    const cols = q.cols == null ? "*" : String(q.cols);
    if (!COLS.test(cols)) throw new Refused("That is not allowed here.");
    const filters: any[] = Array.isArray(q.filters) ? q.filters : [];
    filters.forEach((f) => {
      if (!NAME.test(String(f?.col)) || !["eq", "in", "ilike"].includes(f?.type)) throw new Refused("That is not allowed here.");
      if (f.type === "in" && !Array.isArray(f.val)) throw new Refused("That is not allowed here.");
    });

    // Rows a judge writes must be this show and one of this judge's own sheets.
    const checkRow = (row: any) => {
      if (!row || typeof row !== "object") throw new Refused("That is not allowed here.");
      if (String(row.show_id) !== showId || !keys.includes(String(row.sheet_key))) throw new Refused("You can only change your own score sheets.");
    };
    if (own && (op === "insert" || op === "upsert")) {
      const rows = Array.isArray(q.payload) ? q.payload : [q.payload];
      if (rows.length > MAX_ROWS) throw new Refused("That request is too large.");
      rows.forEach(checkRow);
    }
    if (own && op === "update") {
      const p = q.payload || {};
      if ("show_id" in p && String(p.show_id) !== showId) throw new Refused("You can only change your own score sheets.");
      if ("sheet_key" in p && !keys.includes(String(p.sheet_key))) throw new Refused("You can only change your own score sheets.");
    }
    if (own && (op === "update" || op === "delete") && filters.length === 0) throw new Refused("That is not allowed here.");

    let qb: any = admin.from(table);
    if (op === "select") qb = qb.select(cols, { count: q.count === "exact" ? "exact" : undefined, head: !!q.head });
    else if (op === "insert") { qb = qb.insert(q.payload); if (q.returning) qb = qb.select(cols); }
    else if (op === "upsert") {
      const oc = q.onConflict ? String(q.onConflict) : undefined;
      if (oc && !CONFLICT.test(oc)) throw new Refused("That is not allowed here.");
      qb = qb.upsert(q.payload, oc ? { onConflict: oc } : undefined);
      if (q.returning) qb = qb.select(cols);
    } else if (op === "update") { qb = qb.update(q.payload); if (q.returning) qb = qb.select(cols); }
    else qb = qb.delete();

    if (own && op !== "insert" && op !== "upsert") qb = qb.eq("show_id", showId).in("sheet_key", keys);
    filters.forEach((f) => {
      if (f.type === "eq") qb = qb.eq(f.col, f.val);
      else if (f.type === "in") qb = qb.in(f.col, f.val);
      else qb = qb.ilike(f.col, String(f.val));
    });
    (Array.isArray(q.order) ? q.order : []).forEach((o: any) => {
      if (NAME.test(String(o?.col))) qb = qb.order(o.col, { ascending: o.ascending !== false });
    });
    if (Number.isInteger(q.limit) && q.limit > 0 && q.limit <= 1000) qb = qb.limit(q.limit);
    if (q.mode === "single") qb = qb.single();
    else if (q.mode === "maybe") qb = qb.maybeSingle();

    const { data, count, error } = await qb;
    if (error) return json({ error: error.message || "Could not save." });
    return json({ data: data ?? null, count: count ?? null });
  } catch (e: any) {
    if (e instanceof Refused) return json({ error: e.message }, 403);
    console.error("judge-scoring:", e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
