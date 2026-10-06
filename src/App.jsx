import React, { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";

/* ─── SUPABASE CLIENT ────────────────────────────────────── */
// Set in .env:  VITE_SUPABASE_URL  and  VITE_SUPABASE_ANON_KEY
const SUPABASE_URL      = import.meta.env.VITE_SUPABASE_URL      ?? "";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const uid = () => (crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 9) + Date.now().toString(36));


/* ─── EMAIL (Resend) ──────────────────────────────────────── */
const SCHED_EMAIL   = "Schedule@cardinalsoccerclub.org";

async function sendEmail({ to, subject, html }) {
  // Routes through the server-side `send-email` Edge Function so the Resend
  // key stays on the server and is never shipped to the browser.
  // Returns true/false so callers (and the error banner) can react to failures.
  try {
    const { data, error } = await sb.functions.invoke("send-email", { body: { to, subject, html } });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(String(data.error));
    return true;
  } catch (e) {
    console.error("[CSC] Email error:", e.message);
    reportSaveError("Notification email failed to send. Check Supabase → Edge Functions → send-email → Logs.");
    return false;
  }
}

/* ─── SERVER-SIDE PIN SERVICE ─────────────────────────────────
   PINs are invisible to the browser's database key. All PIN reads/writes go
   through the admin-pins Edge Function, authorized by the signed-in PIN
   (held in memory only, never persisted or stored in React state). */
let ADMIN_PIN = null;
async function adminPins(action, payload = {}) {
  try {
    const { data, error } = await sb.functions.invoke("admin-pins",
      { body: { adminPin: ADMIN_PIN, action, ...payload } });
    if (error) throw new Error(error.message);
    if (!data?.ok) throw new Error(data?.error || "PIN service error");
    return data;
  } catch (e) {
    reportSaveError(`PIN action failed: ${e.message}`);
    return null;
  }
}

/* ─── VISIBLE ERROR BANNER ────────────────────────────────────
   Saves/emails used to fail silently (console only). Any failure now
   surfaces as a dismissible banner so volunteers actually see it. */
let _saveErrListener = null;
function reportSaveError(msg) {
  if (_saveErrListener) _saveErrListener(msg);
  else console.error("[CSC]", msg);
}
function SaveErrorBanner() {
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    if (_saveErrListener) return;          // only one active listener
    _saveErrListener = setMsg;
    return () => { if (_saveErrListener === setMsg) _saveErrListener = null; };
  }, []);
  if (!msg) return null;
  return (
    <div style={{ position:"fixed", left:"50%", transform:"translateX(-50%)", bottom:18, zIndex:9999,
      background:"#AE1C44", color:"#fff", padding:"12px 18px", borderRadius:12,
      boxShadow:"0 8px 24px rgba(0,0,0,.3)", display:"flex", gap:14, alignItems:"center",
      maxWidth:"92vw", fontSize:13.5, lineHeight:1.4 }}>
      <span>{msg}</span>
      <button onClick={() => setMsg(null)} style={{ background:"rgba(255,255,255,.18)", border:"none",
        color:"#fff", borderRadius:8, padding:"6px 12px", cursor:"pointer", fontWeight:600, flexShrink:0 }}>
        Dismiss
      </button>
    </div>
  );
}

/* ─── CHANGE ALERTS (Phase 2) ─────────────────────────────────
   Who to notify when a game changes, what changed, and the email body. */
function gameRecipients(game, teams = [], users = []) {
  const out = [], seen = new Set();
  const add = (name, email, role, flagMissing) => {
    const e = String(email || "").trim();
    if (!e) { if (flagMissing) out.push({ name: name || "—", email:"", role, missing:true }); return; }
    if (seen.has(e.toLowerCase())) return;
    seen.add(e.toLowerCase());
    out.push({ name: name || "—", email: e, role });
  };
  const home = teams.find(t => t.id === game.homeTeamId);
  if (home) add(home.coachName, home.coachEmail, `Coach · ${home.name}`, true);
  const away = teams.find(t => t.id === game.awayTeamId);
  if (away) add(away.coachName, away.coachEmail, `Coach · ${away.name}`, true);
  users.filter(u => u.role === "referee").forEach(u => add(u.name, u.email, "Referee Assigner"));
  users.filter(u => u.role === "admin" || u.role === "scheduler")
       .forEach(u => add(u.name, u.email, "League"));
  return out;
}
function practiceRecipients(practice, teams = [], users = []) {
  const out = [], seen = new Set();
  const add = (name, email, role, flagMissing) => {
    const e = String(email || "").trim();
    if (!e) { if (flagMissing) out.push({ name: name || "—", email:"", role, missing:true }); return; }
    if (seen.has(e.toLowerCase())) return;
    seen.add(e.toLowerCase());
    out.push({ name: name || "—", email: e, role });
  };
  const team = teams.find(t => t.id === practice.teamId);
  if (team) add(team.coachName, team.coachEmail, `Coach · ${team.name}`, true);
  users.filter(u => u.role === "admin" || u.role === "scheduler")
       .forEach(u => add(u.name, u.email, "League"));
  return out;
}
/* Find existing bookings that clash with a candidate slot on a field+date.
   durMin: assumed length of the candidate if it has no end time. */
function overlappingPractices({ fieldId, date, time, endTime }, practices = [], durMin = 60) {
  const s = timeToMin(time);
  const e = endTime ? timeToMin(endTime) : (s >= 0 ? s + durMin : -1);
  return practices.filter(p => {
    if (p.fieldId !== fieldId || p.date !== date) return false;
    const bs = timeToMin(p.time);
    const be = p.endTime ? timeToMin(p.endTime) : (bs >= 0 ? bs + 60 : -1);
    return s >= 0 && bs >= 0 && s < be && bs < e;
  });
}
function findFieldConflicts({ fieldId, date, time, endTime, excludeGameId }, games = [], practices = [], blocked = [], durMin = 90) {
  const s = timeToMin(time);
  const e = endTime ? timeToMin(endTime) : (s >= 0 ? s + durMin : -1);
  const hit = (bs, be) => s >= 0 && bs >= 0 && s < be && bs < e;
  const out = [];
  games.forEach(g => {
    if (g.id === excludeGameId || g.date !== date || g.fieldId !== fieldId) return;
    const bs = timeToMin(g.time), be = g.endTime ? timeToMin(g.endTime) : (bs >= 0 ? bs + 90 : -1);
    if (hit(bs, be)) out.push(`${g.time || "?"} game: ${g.homeTeamName || "?"} vs ${g.awayTeamName || "?"}`);
  });
  practices.forEach(p => {
    if (p.date !== date || p.fieldId !== fieldId) return;
    const bs = timeToMin(p.time);
    const be = p.endTime ? timeToMin(p.endTime) : (bs >= 0 ? bs + 60 : -1);
    if (hit(bs, be)) out.push(`${p.time || "?"} practice: ${p.teamName || "Team"}`);
  });
  blocked.forEach(b => {
    if (b.date !== date || b.fieldId !== fieldId) return;
    const bs = b.startTime ? timeToMin(b.startTime) : 0, be = b.endTime ? timeToMin(b.endTime) : 1440;
    if (hit(bs, be)) out.push(`blocked${b.startTime ? ` ${b.startTime}` : " all day"}: ${b.reason || ""}`);
  });
  return out;
}

/* When field blocks are created, find affected bookings, recipients, and
   build the "field unavailable" notice for the confirm-first modal. */
function blockNotify(entries, games, practices, teams, users, fields, locationName) {
  const s0 = en => en.startTime ? timeToMin(en.startTime) : 0;
  const e0 = en => en.endTime ? timeToMin(en.endTime) : 1440;
  const affG = [], affP = [];
  entries.forEach(en => {
    games.forEach(g => {
      if (g.fieldId !== en.fieldId || g.date !== en.date) return;
      const bs = timeToMin(g.time), be = g.endTime ? timeToMin(g.endTime) : (bs >= 0 ? bs + 90 : -1);
      if (bs >= 0 && bs < e0(en) && s0(en) < be) affG.push(g);
    });
    practices.forEach(p => {
      if (p.fieldId !== en.fieldId || p.date !== en.date) return;
      const bs = timeToMin(p.time);
      const be = p.endTime ? timeToMin(p.endTime) : bs + 60;
      if (bs >= 0 && bs < e0(en) && s0(en) < be) affP.push(p);
    });
  });
  if (!affG.length && !affP.length) return null;

  // One bundle per person: their OWN affected events only. Coaches collect just
  // their team's; league staff/referees accumulate everything they're attached to.
  const recMap = new Map();
  const addRec = (r, ev, kind) => {
    const key = (r.email || r.name).toLowerCase();
    if (!recMap.has(key)) recMap.set(key, { ...r, evG: [], evP: [] });
    (kind === "g" ? recMap.get(key).evG : recMap.get(key).evP).push(ev);
  };
  affG.forEach(g => gameRecipients(g, teams, users).forEach(r => addRec(r, g, "g")));
  affP.forEach(p => practiceRecipients(p, teams, users).forEach(r => addRec(r, p, "p")));

  const f = fields.find(x => x.id === entries[0].fieldId);
  const siteName = locationName ? `${locationName} — all fields` : (f?.name || "Field");
  const dates = [...new Set(entries.map(en => en.date))];
  const windowTxt = entries[0].startTime ? `${entries[0].startTime}–${entries[0].endTime || ""}` : "all day";
  const reason = entries[0].reason || entries[0].eventType || "";
  const fieldName = id => fields.find(x => x.id === id)?.name || "";
  const li = (when, what, where) => `<tr>
    <td style="padding:5px 12px 5px 0;font-size:13px;color:#938C90;white-space:nowrap">${when}</td>
    <td style="padding:5px 0;font-size:14px;color:#231F20;font-weight:600">${what}${where ? ` <span style="color:#938C90;font-weight:400">&middot; ${where}</span>` : ""}</td></tr>`;
  const subject = `Field unavailable: ${siteName} (${dates.join(", ")})`;
  const htmlFor = (R) => {
    const rows = [
      ...R.evG.map(g => li(`${g.date} ${normTime(g.time) || g.time || ""}`,
        `${g.homeTeamName || "?"} vs ${g.awayTeamName || "?"}`, fieldName(g.fieldId))),
      ...R.evP.map(p => li(`${p.date} ${normTime(p.time) || p.time || ""}`,
        `${p.teamName || "Team"} practice`, fieldName(p.fieldId))),
    ].join("");
    return cscEmailBrand("Field unavailable", `
    <div style="font-size:19px;font-weight:bold;color:#231F20;margin-bottom:6px">${siteName}</div>
    <p style="margin:0 0 14px;color:#231F20;font-size:14px">${dates.join(", ")} &middot; ${windowTxt}${reason ? ` &mdash; ${reason}` : ""}</p>
    <p style="margin:0 0 8px;color:#938C90;font-size:12px;font-weight:bold;letter-spacing:1px">YOUR AFFECTED EVENTS — THESE CANNOT HAPPEN AS SCHEDULED</p>
    <table cellpadding="0" cellspacing="0" style="width:100%">${rows}</table>
    <p style="margin-top:14px;color:#231F20;font-size:13.5;line-height:1.6">
      <strong>What to do:</strong> please plan on these being cancelled. Log in at
      <a href="https://schedule.cardinalsoccerclub.org" style="color:#D02350;font-weight:bold">schedule.cardinalsoccerclub.org</a>
      to request a new practice time, or our scheduler will follow up with rescheduled times.</p>`);
  };
  const recipients = [...recMap.values()].map(R => ({
    name: R.name, email: R.email, role: R.role, missing: R.missing,
    count: R.evG.length + R.evP.length,
    subject, html: R.missing ? "" : htmlFor(R),
  }));
  const total = affG.length + affP.length;
  return { recipients,
    custom: { perRecipient: true, title: "Field blocked — notify affected",
      headline: `${siteName} unavailable`,
      subline: `${dates.join(", ")} · ${windowTxt}${reason ? ` · ${reason}` : ""} · affects ${total} event${total > 1 ? "s" : ""}` } };
}
function buildInviteEmail(team, pin) {
  const APP_URL = "https://schedule.cardinalsoccerclub.org";
  const subject = `Your Cardinal Soccer Club scheduling login — ${team.name}`;
  const html = cscEmailBrand("Welcome, coach!", `
    <p style="margin:0 0 12px;font-size:15px;color:#231F20">Hi ${team.coachName || "Coach"},</p>
    <p style="margin:0 0 16px;font-size:14px;color:#231F20;line-height:1.6">
      You're the coach contact for <strong>${team.name}</strong>${team.ageGroup ? ` (${team.ageGroup})` : ""}.
      Use the club's scheduling app to see your game & practice schedule and request practice times.</p>
    <table cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 16px">
      <tr><td style="padding:6px 0;font-size:13px;color:#938C90;width:88px">App</td>
          <td style="padding:6px 0"><a href="${APP_URL}" style="color:#D02350;font-weight:bold;font-size:14px">${APP_URL.replace("https://","")}</a></td></tr>
      <tr><td style="padding:6px 0;font-size:13px;color:#938C90">Your PIN</td>
          <td style="padding:6px 0"><span style="font-family:monospace;font-size:20px;letter-spacing:4px;font-weight:bold;color:#231F20;background:#F4F6F9;padding:4px 12px;border-radius:8px">${pin}</span></td></tr>
    </table>
    <p style="margin:0 0 6px;font-size:13px;color:#5A5358;line-height:1.7">
      <strong>1.</strong> Open the link on your phone (tip: Share &rarr; Add to Home Screen)<br>
      <strong>2.</strong> Enter your PIN &mdash; that's the whole login</p>
    <p style="margin:12px 0 0;font-size:12px;color:#938C90">Keep your PIN private. Need a reset? Contact your league scheduler.</p>`);
  return { subject, html };
}

/* Staff/admin-role welcome email — role-aware description of what their login does. */
function buildUserInviteEmail(u, pin) {
  const APP_URL = "https://schedule.cardinalsoccerclub.org";
  const ROLE_TITLE = { admin:"Administrator", scheduler:"Field Scheduler", staff:"Staff",
                       fieldmanager:"Field Manager", referee:"Referee Assigner" };
  const ROLE_BLURB = {
    admin:        "You have full administration: teams, fields, schedules, users, and exports.",
    scheduler:    "You'll review and approve practice requests and keep the field schedule current.",
    staff:        "You can manage teams, fields, the schedule, the generator, and practice requests.",
    fieldmanager: "You'll track field lining and see each field's schedule.",
    referee:      "You'll see the full game schedule with filters, print/PDF, and CSV export for assignments.",
  };
  const title = ROLE_TITLE[u.role] || u.role;
  const subject = `Your Cardinal Soccer Club scheduling login — ${title}`;
  const html = cscEmailBrand("Welcome aboard!", `
    <p style="margin:0 0 12px;font-size:15px;color:#231F20">Hi ${u.name || "there"},</p>
    <p style="margin:0 0 16px;font-size:14px;color:#231F20;line-height:1.6">
      You've been set up as <strong>${title}</strong> in the club's scheduling app.
      ${ROLE_BLURB[u.role] || ""}</p>
    <table cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 16px">
      <tr><td style="padding:6px 0;font-size:13px;color:#938C90;width:88px">App</td>
          <td style="padding:6px 0"><a href="${APP_URL}" style="color:#D02350;font-weight:bold;font-size:14px">${APP_URL.replace("https://","")}</a></td></tr>
      <tr><td style="padding:6px 0;font-size:13px;color:#938C90">Your PIN</td>
          <td style="padding:6px 0"><span style="font-family:monospace;font-size:20px;letter-spacing:4px;font-weight:bold;color:#231F20;background:#F4F6F9;padding:4px 12px;border-radius:8px">${pin}</span></td></tr>
    </table>
    <p style="margin:0 0 6px;font-size:13px;color:#5A5358;line-height:1.7">
      <strong>1.</strong> Open the link (on your phone: Share &rarr; Add to Home Screen)<br>
      <strong>2.</strong> Enter your PIN &mdash; that's the whole login</p>
    <p style="margin:12px 0 0;font-size:12px;color:#938C90">Keep your PIN private &mdash; you can change it any time from the sidebar.</p>`);
  return { subject, html };
}

/* Is this event's field blocked (a real closure, not an imported entry) at its time? */
function isFieldClosed(x, blocked = []) {
  const s = timeToMin(x.time);
  // games default to the same 90-minute hold findFieldConflicts assumes
  const dur = (x._type === "game" || x.homeTeamId || x.homeTeamName) ? 90 : 60;
  const e = x.endTime ? timeToMin(x.endTime) : (s >= 0 ? s + dur : -1);
  return blocked.some(b => {
    if (b.eventType || b.fieldId !== x.fieldId || b.date !== x.date) return false;
    const bs = b.startTime ? timeToMin(b.startTime) : 0, be = b.endTime ? timeToMin(b.endTime) : 1440;
    return s < 0 ? true : (s < be && bs < e);
  });
}
function ClosedBadge() {
  return <span style={{ fontSize:10, padding:"2px 7px", borderRadius:8, background:"#D02350",
    color:"#fff", fontWeight:700, letterSpacing:0.5, whiteSpace:"nowrap" }}>FIELD CLOSED</span>;
}

function gameChanges(oldG, newG) {
  const ch = [];
  // canonical compare: "6:00" → "6:00 PM" normalization is not a change
  const timeDiff = (a, b) => {
    const x = timeToMin(a), y = timeToMin(b);
    return (x >= 0 && y >= 0) ? x !== y : (a || "") !== (b || "");
  };
  if (oldG.date !== newG.date)        ch.push({ field: "Date",  from: oldG.date || "—",      to: newG.date || "—" });
  if (timeDiff(oldG.time, newG.time)) ch.push({ field: "Time",  from: oldG.time || "—",      to: newG.time || "—" });
  if (oldG.fieldId !== newG.fieldId)  ch.push({ field: "Field", from: oldG.fieldName || "—", to: newG.fieldName || "—" });
  if (oldG.homeTeamId !== newG.homeTeamId) ch.push({ field: "Home team", from: oldG.homeTeamName || "—", to: newG.homeTeamName || "—" });
  if (oldG.awayTeamId !== newG.awayTeamId) ch.push({ field: "Away team", from: oldG.awayTeamName || "—", to: newG.awayTeamName || "—" });
  return ch;
}
/* Shared branded email shell — every outgoing email uses this chrome. */
function cscEmailBrand(head, inner) {
  const LOGO_URL = "https://schedule.cardinalsoccerclub.org/crest.png";   // crest.png must live in the repo's public/ folder
  const logo = LOGO_URL
    ? `<img src="${LOGO_URL}" width="44" height="44" alt="" style="display:block;margin:0 auto 8px">`
    : "";
  return `
  <div style="background:#F4F6F9;padding:28px 12px;font-family:Arial,Helvetica,sans-serif">
    <table cellpadding="0" cellspacing="0" align="center" style="width:100%;max-width:560px;margin:0 auto">
      <tr><td style="background:#D02350;border-radius:14px 14px 0 0;padding:22px 28px;text-align:center">
        ${logo}
        <div style="color:#ffffff;font-size:19px;font-weight:bold;letter-spacing:2px">CARDINAL SOCCER CLUB</div>
        <div style="color:#F7C3D2;font-size:11px;letter-spacing:2px;margin-top:3px">SCHEDULE NOTICE</div>
      </td></tr>
      <tr><td style="background:#ffffff;padding:26px 28px;border:1px solid #ECEEF3;border-top:none;border-radius:0 0 14px 14px">
        <div style="font-size:12px;font-weight:bold;letter-spacing:1.5px;color:#D02350;text-transform:uppercase;margin-bottom:10px">${head}</div>
        ${inner}
      </td></tr>
      <tr><td style="padding:16px 10px;text-align:center;color:#938C90;font-size:11px;line-height:1.6">
        Automated notice from Cardinal Soccer Club scheduling.<br>
        Questions? Reply to this email or contact your league scheduler.
      </td></tr>
    </table>
  </div>`;
}

function buildAlertEmail(kind, game, changes = [], note = "") {
  // Optional hosted logo: upload crest.png to your site's /public folder and
  // set this to its full URL (e.g. "https://your-app.vercel.app/crest.png").
  // Left empty, emails use the text-branded header (renders everywhere).
  const LOGO_URL = "";

  const vs    = game._practice ? `${game.teamName || "Team"} — Practice`
              : `${game.homeTeamName || "TBD"} vs ${game.awayTeamName || "TBD"}`;
  const when  = `${game.date || "TBD"}${game.time ? ` at ${game.time}` : ""}`;
  const where = game.fieldName || "TBD";
  const Noun  = game._practice ? "Practice" : "Game";
  const head  = kind === "new" ? `New ${Noun.toLowerCase()} scheduled`
              : kind === "cancel" ? `${Noun} cancelled` : `${Noun} schedule change`;

  const row = (label, value) => `
    <tr><td style="padding:6px 0;font-size:13px;color:#938C90;width:88px">${label}</td>
        <td style="padding:6px 0;font-size:14px;color:#231F20;font-weight:600">${value}</td></tr>`;

  const noteHtml = note ? `<p style="margin:12px 0 0;padding:10px 12px;background:#FDF0F4;border-radius:8;
      font-size:13.5px;color:#231F20;line-height:1.5"><strong>Note from the club:</strong> ${note}</p>` : "";
  let middle = "";
  if (kind === "cancel") {
    middle = `<p style="margin:0 0 14px;font-size:15px;color:#231F20">
        This ${Noun.toLowerCase()} has been <strong style="color:#D02350">cancelled</strong>.</p>
      <table cellpadding="0" cellspacing="0" style="width:100%">${row("Was", `${when} &middot; ${where}`)}</table>`;
  } else if (kind === "new") {
    middle = `<table cellpadding="0" cellspacing="0" style="width:100%">
        ${row("When", when)}${row("Where", where)}${game.ageGroup ? row("Age", game.ageGroup) : ""}</table>`;
  } else {
    middle = `<table cellpadding="0" cellspacing="0" style="width:100%;margin-bottom:12px">` +
      changes.map(c => `
        <tr><td style="padding:7px 0;font-size:13px;color:#938C90;width:88px">${c.field}</td>
            <td style="padding:7px 0;font-size:14px">
              <span style="color:#938C90;text-decoration:line-through">${c.from}</span>
              &nbsp;&rarr;&nbsp;<strong style="color:#D02350">${c.to}</strong></td></tr>`).join("") +
      `</table>
      <div style="border-top:1px solid #ECEEF3;padding-top:12px">
        <table cellpadding="0" cellspacing="0" style="width:100%">
          ${row("Now", `${when} &middot; ${where}`)}</table></div>`;
  }

  const logo = LOGO_URL
    ? `<img src="${LOGO_URL}" width="44" height="44" alt="" style="display:block;margin:0 auto 8px">`
    : "";

  const html = cscEmailBrand(head,
    `<div style="font-size:19px;font-weight:bold;color:#231F20;margin-bottom:16px">${vs}${game.ageGroup && !game._practice ? ` &middot; ${game.ageGroup}` : ""}</div>
    ${middle}${noteHtml}`);

  return { subject: `${head}: ${vs}${game.date ? ` (${game.date})` : ""}`, html };
}


/* ─── ROW MAPPERS  (JS camelCase ↔ Postgres snake_case) ──── */
const mapLeague = {
  toRow:   l => ({ id:l.id, name:l.name, sport:l.sport, age_groups:l.ageGroups }),
  fromRow: r => ({ id:r.id, name:r.name, sport:r.sport, ageGroups:r.age_groups ?? [] }),
};
const mapUser = {   // NOTE: pin column is server-only (admin-pins function)
  toRow:   u => ({ id:u.id, name:u.name, role:u.role, email:u.email??null, invited_at:u.invitedAt??null }),
  fromRow: r => ({ id:r.id, name:r.name, role:r.role, email:r.email??"", invitedAt:r.invited_at??"" }),
};
const mapTeam = {   // NOTE: pin column is server-only (admin-pins function)
  toRow:   t => ({ id:t.id, name:t.name, age_group:t.ageGroup, coach_name:t.coachName, coach_email:t.coachEmail??null, league_id:t.leagueId, crossbar_code:t.crossbarCode??null, invited_at:t.invitedAt??null }),
  fromRow: r => ({ id:r.id, name:r.name, ageGroup:r.age_group, coachName:r.coach_name, coachEmail:r.coach_email??"", leagueId:r.league_id, crossbarCode:r.crossbar_code??"", invitedAt:r.invited_at??"" }),
};
const mapLining = {
  toRow:   l => ({ id:l.id, field_id:l.fieldId, lined_at:l.linedAt, lined_by:l.linedBy??null }),
  fromRow: r => ({ id:r.id, fieldId:r.field_id, linedAt:r.lined_at, linedBy:r.lined_by??null }),
};
const mapRequest = {
  toRow: r => ({
    id:r.id,               team_id:r.teamId,          team_name:r.teamName,
    coach_name:r.coachName??null, coach_email:r.coachEmail??null,
    field_id:r.fieldId,    field_name:r.fieldName,
    date:r.date,           start_time:r.startTime,    end_time:r.endTime,
    notes:r.notes??null,   status:r.status,           scheduler_note:r.schedulerNote??null,
    created_at:r.createdAt??null, decided_by:r.decidedBy??null,
    alt_field_id:r.altFieldId??null, alt_field_name:r.altFieldName??null,
    alt_date:r.altDate??null, alt_start_time:r.altStartTime??null, alt_end_time:r.altEndTime??null,
    age_group:r.ageGroup??null, league_id:r.leagueId??null,
  }),
  fromRow: r => ({
    id:r.id,               teamId:r.team_id,          teamName:r.team_name,
    coachName:r.coach_name??"",  coachEmail:r.coach_email??"",
    fieldId:r.field_id,    fieldName:r.field_name,
    date:r.date,           startTime:r.start_time,    endTime:r.end_time,
    notes:r.notes??"",     status:r.status,           schedulerNote:r.scheduler_note??"",
    createdAt:r.created_at??"",   decidedBy:r.decided_by??"",
    altFieldId:r.alt_field_id??"",  altFieldName:r.alt_field_name??"",
    altDate:r.alt_date??"",  altStartTime:r.alt_start_time??"",  altEndTime:r.alt_end_time??"",
    ageGroup:r.age_group??"",  leagueId:r.league_id??"",
  }),
};
const mapField = {
  toRow:   f => ({ id:f.id, name:f.name, location:f.location, address:f.address??null, types:f.types??[], is_gym:f.isGym??false, practice_capacity:f.practiceCapacity??2, crossbar_facility:f.crossbarFacility??null, crossbar_space:f.crossbarSpace??null }),
  fromRow: r => ({ id:r.id, name:r.name, location:r.location, address:r.address??"", types:r.types??[], isGym:r.is_gym??false, practiceCapacity:r.practice_capacity??2, crossbarFacility:r.crossbar_facility??"", crossbarSpace:r.crossbar_space??"" }),
};
const mapGame = {
  toRow: g => ({
    id:g.id,
    home_team_id:g.homeTeamId,   home_team_name:g.homeTeamName,
    away_team_id:g.awayTeamId,   away_team_name:g.awayTeamName,
    field_id:g.fieldId,          field_name:g.fieldName,
    date:g.date, time:g.time,    end_time:g.endTime??null,
    age_group:g.ageGroup,        created_by:g.createdBy??null,
    status:g.status,             league_id:g.leagueId,
  }),
  fromRow: r => ({
    id:r.id,
    homeTeamId:r.home_team_id,   homeTeamName:r.home_team_name,
    awayTeamId:r.away_team_id,   awayTeamName:r.away_team_name,
    fieldId:r.field_id,          fieldName:r.field_name,
    date:r.date, time:r.time,    endTime:r.end_time??"",
    ageGroup:r.age_group,        createdBy:r.created_by??"",
    status:r.status,             leagueId:r.league_id,
  }),
};
const mapBlocked = {
  toRow:   b => ({ id:b.id, field_id:b.fieldId, date:b.date, type:b.type, start_time:b.startTime||null, end_time:b.endTime||null, reason:b.reason||null, event_type:b.eventType||null }),
  fromRow: r => ({ id:r.id, fieldId:r.field_id, date:r.date, type:r.type, startTime:r.start_time??"", endTime:r.end_time??"", reason:r.reason??"", eventType:r.event_type??"" }),
};
const mapPractice = {
  toRow: p => ({
    id:p.id,         team_id:p.teamId,         team_name:p.teamName,
    coach_name:p.coachName??null,
    field_id:p.fieldId,  field_name:p.fieldName,
    date:p.date,     time:p.time,              end_time:p.endTime??null,
    age_group:p.ageGroup, full_field:p.fullField??false, created_by:p.createdBy??null,
    notes:p.notes??null, league_id:p.leagueId??null,
  }),
  fromRow: r => ({
    id:r.id,         teamId:r.team_id,         teamName:r.team_name,
    coachName:r.coach_name??"",
    fieldId:r.field_id,  fieldName:r.field_name,
    date:r.date,     time:r.time,              endTime:r.end_time??"",
    fullField:!!r.full_field, createdBy:r.created_by??"",
    ageGroup:r.age_group,
    notes:r.notes??"",   leagueId:r.league_id??"",
  }),
};

/* ─── SYNC HELPER ─────────────────────────────────────────── */
// Diffs newArr vs oldArr → deletes removed rows, upserts new/changed rows.
/* Supabase caps each query at 1000 rows; fetch in pages so large tables
   (imported seasons, recurring blocks) always load completely. */
async function fetchAll(table, cols = "*") {
  const out = [], PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from(table).select(cols).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    out.push(...(data || []));
    if (!data || data.length < PAGE) return { data: out, error: null };
  }
}

async function syncTable(table, newArr, oldArr, mapper) {
  let ok = true;
  const oldById  = new Map((oldArr ?? []).map(x => [x.id, x]));
  const newIds   = new Set((newArr ?? []).map(x => x.id));
  const toDelete = [...oldById.keys()].filter(id => !newIds.has(id));
  // Diff-aware: only rows that are new or actually changed go over the wire —
  // never the whole table. (toRow output is compared, so UI-only fields
  // can't cause phantom writes.)
  const changed = (newArr ?? []).filter(r => {
    const old = oldById.get(r.id);
    if (!old) return true;
    try { return JSON.stringify(mapper.toRow(r)) !== JSON.stringify(mapper.toRow(old)); }
    catch { return true; }
  });
  if (toDelete.length) {
    const { error } = await sb.from(table).delete().in("id", toDelete);
    if (error) { ok = false; console.error(`[CSC] delete ${table}:`, error.message); }
  }
  if (changed.length) {
    const { error } = await sb.from(table).upsert(changed.map(mapper.toRow), { onConflict: "id" });
    if (error) { ok = false; console.error(`[CSC] upsert ${table}:`, error.message); }
  }
  if (!ok) reportSaveError(
    "That change didn't save to the database. Check your connection and try the edit again.");
  return ok;
}

/* ─── CONSTANTS ───────────────────────────────────────────── */
const AGE_GROUPS = ["U6", "U8", "U10"];
const SPORT_FORMATS = {
  outdoor: {
    U4:"3v3", U6:"4v4", U8:"7v7", U10:"7v7", U12:"9v9", U14:"11v11", U16:"11v11", U18:"11v11",
    // Travel (gendered)
    U9B:"7v7",  U9G:"7v7",  U10B:"7v7",  U10G:"7v7",  U11B:"9v9",  U11G:"9v9",
    U12B:"9v9", U12G:"9v9", U13B:"11v11", U13G:"11v11", U14B:"11v11", U14G:"11v11",
    // City league
    "U12 Coed":"9v9", "U14 Coed":"11v11",
  },
  futsal:  { U4:"3v3", U6:"3v3", U8:"4v4", U10:"5v5", U12:"5v5", U14:"5v5",  U16:"5v5",  U18:"5v5"  },
};
const getFormatMap = lg => SPORT_FORMATS[lg?.sport] || SPORT_FORMATS.outdoor;
const SEED_LEAGUE_ID  = "outdoor-rec-001";
const TRAVEL_LEAGUE_ID = "travel-001";
const CITY_LEAGUE_ID   = "city-001";
const ALL_AGE_GROUPS = [...new Set([
  // Rec
  "U6","U8","U10",
  // Travel (Boys / Girls)
  "U9B","U9G","U10B","U10G","U11B","U11G","U12B","U12G","U13B","U13G","U14B","U14G",
  // City
  "U12G","U14G","U12 Coed","U14 Coed",
])];
const DAY_LABELS  = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

/* ─── THEME + LOGOS + LOGIN (Sticker Book) ─── */
const CSC_CREST    = "data:image/png;base64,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";
const CSC_WORDMARK = "data:image/png;base64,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";
const CSC_LINEART  = "data:image/png;base64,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";

/* ── Palette. Existing inline styles read these keys, so repointing the
   values reskins the whole app at once. navy is now "ink" (soft black),
   bg is the soft canvas, gold becomes a warm amber used only for accents. */
const C = {
  red:"#D02350",  redHover:"#AE1C44",  navy:"#231F20",
  gold:"#F59E0B", bg:"#F4F6F9",        white:"#fff",
  border:"#ECEEF3", muted:"#938C90",   text:"#231F20",
  sub:"#5A5358",  success:"#10B981",   warn:"#F59E0B", danger:"#EF4444",
};

/* ── Token sheet + utility classes. This is the design system; lean on the
   CSS variables and .csc-* classes as you convert each screen. ── */
function CSCTheme() {
  return (<>
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600;700&family=DM+Sans:wght@400;500;600;700&family=DM+Mono:wght@400;500&display=swap');

      :root{
        --red:#D02350; --red-deep:#AE1C44; --red-soft:#FAE4EA; --red-glow:rgba(208,35,80,.28);
        --ink:#231F20; --ink-2:#5A5358; --ink-faint:#938C90;
        --canvas:#F4F6F9; --surface:#fff; --line:#ECEEF3;

        /* age/league tag colors (Tags mode) */
        --t-rec:#D02350; --t-travel:#0EA5A0; --t-city:#7C5CFC;
        --t-u6:#0EA5E9; --t-u8:#F59E0B; --t-u10:#22C55E; --t-u12:#7C5CFC; --t-u14:#EC4899;

        --ok:#10B981; --warn:#F59E0B; --danger:#EF4444; --partial:#8B5CF6;

        --sticker:0 6px 18px rgba(35,31,32,.10);
        --sticker-sm:0 3px 10px rgba(35,31,32,.08);
        --sticker-red:0 8px 20px var(--red-glow);

        --r-lg:20px; --r-md:14px; --r-sm:10px;
        --font-display:'Fredoka',sans-serif;
        --font-body:'DM Sans',sans-serif;
        --font-mono:'DM Mono',ui-monospace,monospace;
      }

      *{box-sizing:border-box;}
      /* neutralize Vite starter-template CSS (index.css) that centers/pads #root */
      #root{ text-align:left; max-width:none; width:100%; margin:0; padding:0; display:block; }
      body{ display:block; place-items:unset; margin:0; }
      body{font-family:var(--font-body); color:var(--ink); background:var(--canvas);
        -webkit-font-smoothing:antialiased;}
      button{font-family:var(--font-body);}
      input,select{font-family:var(--font-body);}
      :focus-visible{outline:2.5px solid var(--red); outline-offset:2px; border-radius:6px;}
      @media (prefers-reduced-motion:reduce){*{transition:none!important; animation:none!important;}}

      /* reusable classes (use as you convert screens) */
      .csc-card{background:var(--surface); border:1.5px solid var(--line); border-radius:var(--r-md);
        box-shadow:var(--sticker-sm); transition:transform .14s, box-shadow .14s;}
      .csc-card:hover{transform:translateY(-3px); box-shadow:var(--sticker);}
      .csc-btn{font-family:var(--font-display); font-weight:600; font-size:14px; letter-spacing:.3px;
        color:#fff; background:var(--red); border:none; border-radius:var(--r-sm); cursor:pointer;
        padding:11px 20px; box-shadow:var(--sticker-red); transition:transform .12s, background .12s;}
      .csc-btn:hover{background:var(--red-deep); transform:translateY(-1px);}
      .csc-btn:active{transform:translateY(1px);}
      .csc-btn[disabled]{background:#D6D3D5; box-shadow:none; cursor:not-allowed;}
      .csc-tag{font-family:var(--font-mono); font-size:11px; font-weight:500; padding:3px 10px;
        border-radius:20px; background:var(--canvas); color:var(--ink-2); white-space:nowrap;}
      html,body{overflow-x:hidden;}

      /* ── Mobile layout: rail becomes a sticky top bar with scrollable nav ── */
      @media (max-width:900px){
        .csc-shell{ flex-direction:column !important; height:auto !important; min-height:100vh; }
        .csc-rail{ width:100% !important; flex-direction:row !important; flex-wrap:wrap !important;
          align-items:center !important; position:sticky; top:0; z-index:40;
          box-shadow:0 4px 16px rgba(35,31,32,.10) !important; }
        .csc-rail > div:first-child{ border-bottom:none !important; padding:10px 12px 6px !important;
          flex:1 1 auto; }
        .csc-rail select{ width:auto !important; min-width:110px; margin:0 10px !important; }
        .csc-nav{ flex:1 1 100% !important; display:flex !important; flex-direction:row !important;
          overflow-x:auto !important; padding:2px 8px 10px !important; gap:4px;
          -webkit-overflow-scrolling:touch; }
        .csc-nav button{ width:auto !important; white-space:nowrap !important; flex-shrink:0;
          padding:9px 13px !important; }
        /* hide the sidebar stat grids on phones — nav space matters more */
        .csc-rail div[style*="grid-template"]{ display:none !important; }
        .csc-main{ padding:14px 12px !important; }
        input, select, textarea{ font-size:16px !important; }  /* stops iOS zoom-on-focus */
        .csc-btn{ padding:12px 18px; }
      }
      @media (max-width:520px){
        .csc-main{ padding:12px 10px !important; }
      }

      .sched-del{opacity:0; transition:opacity .12s;}
      .sched-row:hover .sched-del{opacity:1;}
    `}</style>
    <SaveErrorBanner />
  </>);
}

/* ── Logo helpers ── */
function Logo({ size=40 }) {
  return <img src={CSC_CREST} alt="Cardinal Soccer Club" width={size} height={size}
    style={{ objectFit:"contain", display:"block" }} />;
}
function Wordmark({ width=230 }) {
  return <img src={CSC_WORDMARK} alt="Cardinal Soccer Club"
    style={{ width, maxWidth:"78%", height:"auto", display:"block", margin:"0 auto" }} />;
}

/* Tag color resolver — give an age group (or league name) a friendly tint.
   Used by team cards etc. Falls back to the neutral .csc-tag look. */
function tagTint(key) {
  const map = { U6:"--t-u6", U8:"--t-u8", U10:"--t-u10", U12:"--t-u12", U14:"--t-u14",
                Rec:"--t-rec", Travel:"--t-travel", City:"--t-city" };
  const v = map[key] || (/^U\d+/.test(key) ? "--t-u8" : null);
  if (!v) return {};
  return { background:`color-mix(in srgb, var(${v}) 16%, #fff)`, color:`var(${v})` };
}

/* ═══════════════════════════════════════════════════════════════════════
   LOGIN SCREEN  (reskinned — same logic, sticker-book look)
   ═══════════════════════════════════════════════════════════════════════ */
function LoginScreen({ onLogin }) {
  const [pin,   setPin]   = useState("");
  const [error, setError] = useState("");
  const [busy,  setBusy]  = useState(false);

  const attempt = async () => {
    if (busy || !pin) return;
    setBusy(true); setError("");
    try {
      const { data, error: fnErr } = await sb.functions.invoke("login", { body: { pin } });
      if (fnErr) throw fnErr;
      if (data?.ok && data.user) { ADMIN_PIN = pin; onLogin(data.user); return; }
      if (data?.reason === "locked")
        setError(`Too many tries. Try again in about ${data.minutes || 10} min.`);
      else
        setError("That PIN didn't match. Check it and try again.");
      setPin("");
    } catch (e) {
      setError("Couldn't reach the login service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center",
      background:"var(--canvas)", position:"relative", padding:20 }}>
      <CSCTheme />
      {/* faint warm corner glow */}
      <div style={{ position:"fixed", inset:0, pointerEvents:"none",
        background:"radial-gradient(60vmax 40vmax at 92% -8%, rgba(208,35,80,.06), transparent 70%)" }} />

      <div style={{ width:392, maxWidth:"100%", background:"var(--surface)", borderRadius:"var(--r-lg)",
        padding:"40px 38px 34px", boxShadow:"var(--sticker)", border:"1.5px solid var(--line)",
        textAlign:"center", position:"relative" }}>
        <Wordmark width={230} />
        <div style={{ color:"var(--ink-faint)", fontSize:13.5, marginTop:2 }}>League Management</div>

        <label htmlFor="csc-pin" style={{ display:"block", textAlign:"left", fontSize:11, fontWeight:700,
          letterSpacing:1, color:"var(--ink-2)", margin:"28px 0 8px" }}>Enter your PIN</label>
        <input
          id="csc-pin" type="password" inputMode="numeric" value={pin} autoFocus maxLength={6}
          onChange={e => { setPin(e.target.value); setError(""); }}
          onKeyDown={e => e.key === "Enter" && attempt()}
          placeholder="••••"
          style={{ width:"100%", padding:15, fontFamily:"var(--font-mono)", fontSize:24, letterSpacing:12,
            textAlign:"center", color:"var(--ink)", background:"var(--canvas)",
            border:`1.5px solid ${error ? "var(--red)" : "var(--line)"}`, borderRadius:"var(--r-sm)",
            outline:"none", boxSizing:"border-box", transition:"border-color .15s" }}
        />
        {error && <div style={{ color:"var(--red)", fontSize:13, marginTop:8 }}>{error}</div>}

        <button onClick={attempt} disabled={busy} className="csc-btn"
          style={{ width:"100%", padding:14, marginTop:18, fontSize:16 }}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </div>
    </div>
  );
}


/* ─── TIME HELPERS ────────────────────────────────────────── */
/* Canonicalize a user-typed time to "h:mm AM/PM"; leaves unparseable input as-is. */
/* True when a nonempty time string can't be parsed — save points refuse these
   loudly, because unparseable times are invisible to conflict/capacity checks. */
function badTime(t) { return !!t && timeToMin(t) < 0; }
/* Week bounds (Sun–Sat, matching the calendar grid) containing a date. */
function weekOf(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  const start = new Date(d); start.setDate(d.getDate() - d.getDay());
  const end   = new Date(start); end.setDate(start.getDate() + 6);
  const iso = x => x.toISOString().slice(0, 10);
  return { ws: iso(start), we: iso(end) };
}
/* Pending requests whose date has passed need no decision or email — they're
   hidden from active queues (still in the DB and coach history). */
function staleReq(r) {
  return r.status === "pending" && r.date < new Date().toISOString().slice(0, 10);
}
/* Chronological comparator: parses times so "9:00 AM" sorts before "1:00 PM";
   unparseable/blank times sink to the end. */
function byTime(a, b) {
  const x = timeToMin(a?.time), y = timeToMin(b?.time);
  if (x < 0 && y < 0) return 0;
  if (x < 0) return 1;
  if (y < 0) return -1;
  return x - y;
}
function normTime(t) {
  const m = timeToMin(t);
  if (m < 0) return t || "";
  const h24 = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${h24 < 12 ? "AM" : "PM"}`;
}
function timeToMin(t) {
  if (!t) return -1;
  // Take only the first time token if a range was passed (e.g. "6:00 PM - 7:00 PM")
  const first = String(t).split(/[-–—]/)[0].trim().toUpperCase();
  // Accept "H:MM", "HH:MM", "H", "HH" with optional AM/PM
  const m = first.match(/^(\d{1,2})[:;.]?(\d{2})?\s*(AM|PM)?$/);
  if (!m) return -1;
  let [, h, min, p] = m; h = parseInt(h); min = min ? parseInt(min) : 0;
  if (p === "PM" && h !== 12) h += 12;
  else if (p === "AM" && h === 12) h = 0;
  else if (!p && h >= 1 && h < 9) {
    // No AM/PM given. Club fields open ~9am, so a bare time before 9
    // is far more likely PM (e.g. "6:00" = 6 PM practice). Times 9–12
    // stay morning; 13–23 are already unambiguous 24-hour values.
    h += 12;
  }
  return h * 60 + min;
}
function minToTime(m) {
  const h = Math.floor(m/60), mn = m%60, period = h>=12?"PM":"AM";
  const disp = h>12?h-12:h===0?12:h;
  return `${disp}:${String(mn).padStart(2,"0")} ${period}`;
}
/* Display a stored time string consistently with how we parse it
   (so "06:00" shows as "6:00 PM", matching the availability logic). */
function fmtTime(t) {
  if (!t) return "";
  const m = timeToMin(t);
  return m >= 0 ? minToTime(m) : String(t);
}
/* Format a start–end range for display. */
function fmtRange(start, end) {
  const s = fmtTime(start), e = fmtTime(end);
  if (s && e) return `${s}–${e}`;
  return s || e || "";
}
function practiceOverlapsBlock(practiceTime, block, durMin = 60) {
  if (block.type === "full" || !block.startTime) return true;
  const ps = timeToMin(practiceTime), pe = ps + durMin;
  const bs = timeToMin(block.startTime), be = timeToMin(block.endTime);
  return ps < be && pe > bs;
}

/* ─── SHARED FIELD STATUS ──────────────────────────────────────
   Single source of truth for a field's availability on a date.
   Used by both the Fields tile view and the Field Calendar so they
   never disagree. Practices are slot-limited by capacity, measured
   as PEAK CONCURRENT occupancy (two non-overlapping practices = 1
   slot used at peak, not 2). Games book the whole field. */
const STATUS_COLORS = {
  blocked: "#EF4444",  // C.danger
  game:    "#F59E0B",  // C.warn
  open:    "#10B981",  // C.success
  partial: "#8B5CF6",
  full:    "#F59E0B",  // C.warn
};
function computeFieldStatus({ fieldId, date, cap = 2, blocked = [], games = [], practices = [] }) {
  const dayB = blocked.filter(b => b.fieldId === fieldId && b.date === date);

  // Full-day block → unavailable
  if (dayB.some(b => b.type === "full" || !b.startTime)) {
    const rb = dayB.find(b => (b.type === "full" || !b.startTime) && b.reason);
    return { state:"blocked", label:"Blocked", color:STATUS_COLORS.blocked, peak:0, cap, windows:[],
             reason: rb?.reason || "" };
  }

  // Game books the whole field
  const gameBlock = dayB.find(b => b.eventType === "game" || b.eventType === "unavailable");
  const realGame  = games.find(g => g.fieldId === fieldId && g.date === date);
  if (gameBlock || realGame) {
    const t = realGame?.time || gameBlock?.startTime || "";
    return { state:"game", label:"Game", color:STATUS_COLORS.game, peak:0, cap, windows:[], gameTime:t };
  }

  // Practice windows in minutes {s, e}
  const windows = [
    ...dayB
      .filter(b => b.eventType === "practice" && b.startTime)
      .map(b => {
        const s = timeToMin(b.startTime);
        const e = b.endTime ? timeToMin(b.endTime) : s + 60;
        return s >= 0 ? { s, e: e >= 0 ? e : s + 60, w: 1 } : null;
      }),
    ...practices
      .filter(p => p.fieldId === fieldId && p.date === date && p.time)
      .map(p => {
        const s = timeToMin(p.time);
        const e = p.endTime ? timeToMin(p.endTime) : s + 60;
        // a scrimmage (fullField) occupies every slot on the field
        return s >= 0 ? { s, e: e >= 0 ? e : s + 60, w: p.fullField ? cap : 1 } : null;
      }),
  ].filter(Boolean);

  const count = dayB.filter(b => b.eventType === "practice").length
    + practices.filter(p => p.fieldId === fieldId && p.date === date).length;

  if (count === 0)
    return { state:"open", label:"Open", color:STATUS_COLORS.open, peak:0, cap, windows:[] };

  // Peak concurrent occupancy across all windows
  const peak = windows.length
    ? Math.max(...windows.map(w => windows.filter(o => o.s < w.e && o.e > w.s).reduce((n, o) => n + (o.w || 1), 0)))
    : count;  // fall back to raw count if no parseable times

  if (peak < cap)
    return { state:"partial", label:`${peak}/${cap} slots`, color:STATUS_COLORS.partial, peak, cap, windows };
  return { state:"full", label:`${peak}/${cap} slots`, color:STATUS_COLORS.full, peak, cap, windows };
}

/* ─── CSC FIELDS ──────────────────────────────────────────── */
const CSC_FIELDS = [
  { name:"MCMINN 9v9",                       location:"McMinn Park",            types:["9v9"],          practiceCapacity:2 },
  { name:"MCMINN 4V4",                        location:"McMinn Park",            types:["4v4"],          practiceCapacity:2 },
  { name:"Lake Elementary 7v7 North",         location:"Lake Elementary School", types:["7v7"],          practiceCapacity:2 },
  { name:"Lake Elementary 7v7 South",         location:"Lake Elementary School", types:["7v7"],          practiceCapacity:2 },
  { name:"RIDGE 11v11",                       location:"Ridge Road Park",        types:["11v11"],        practiceCapacity:2 },
  { name:"Lake Catholic HS (Turf Field)",     location:"Lake Catholic HS",       types:["9v9","11v11"],  practiceCapacity:2 },
  { name:"MENTOR HIGH SCHOOL (Turf Field)",   location:"Mentor High School",     types:["9v9","11v11"],  practiceCapacity:2 },
  { name:"SHORE 9V9",                         location:"Shore Cultural Centre",  types:["9v9"],          practiceCapacity:2 },
  { name:"SHORE 7V7 (Field 1)",               location:"Shore Cultural Centre",  types:["7v7"],          practiceCapacity:2 },
  { name:"SHORE 7V7 (Field 2)",               location:"Shore Cultural Centre",  types:["7v7"],          practiceCapacity:2 },
  { name:"SHORE 4v4",                         location:"Shore Cultural Centre",  types:["4v4"],          practiceCapacity:2 },
];

/* ─── ROUND-ROBIN ALGORITHM ───────────────────────────────── */
function roundRobin(teams) {
  const arr = [...teams];
  if (arr.length % 2) arr.push(null);
  const n = arr.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++)
      if (arr[i] && arr[n - 1 - i]) pairs.push([arr[i], arr[n - 1 - i]]);
    rounds.push(pairs);
    arr.splice(1, 0, arr.pop());
  }
  return rounds;
}

function gameDates(start, end, dayNums) {
  const dates = [], cur = new Date(start + "T12:00:00"), fin = new Date(end + "T12:00:00");
  while (cur <= fin) {
    if (dayNums.includes(cur.getDay()))
      dates.push(cur.toISOString().split("T")[0]);
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

/* ─── SEED DATA ───────────────────────────────────────────── */
function buildSeed() {
  return {
    leagues: [
      { id:SEED_LEAGUE_ID,   name:"Rec",    sport:"outdoor", ageGroups:["U6","U8","U10"] },
      { id:TRAVEL_LEAGUE_ID,  name:"Travel", sport:"outdoor", ageGroups:["U9B","U9G","U10B","U10G","U11B","U11G","U12B","U12G","U13B","U13G","U14B","U14G"] },
      { id:CITY_LEAGUE_ID,    name:"City",   sport:"outdoor", ageGroups:["U10G","U12G","U14G","U12 Coed","U14 Coed"] },
    ],
    users:  [{ id:"admin", name:"League Admin", role:"admin", pin:"0000" }],
    teams:  [
      { id:uid(), name:"Red Cardinals",   ageGroup:"U6",  coachName:"Coach Smith",    pin:"1111", leagueId:SEED_LEAGUE_ID },
      { id:uid(), name:"Blue Jays",        ageGroup:"U6",  coachName:"Coach Jones",    pin:"2222", leagueId:SEED_LEAGUE_ID },
      { id:uid(), name:"Green Hawks",      ageGroup:"U6",  coachName:"Coach Davis",    pin:"3333", leagueId:SEED_LEAGUE_ID },
      { id:uid(), name:"Yellow Finches",   ageGroup:"U8",  coachName:"Coach Wilson",   pin:"4444", leagueId:SEED_LEAGUE_ID },
      { id:uid(), name:"Purple Martins",   ageGroup:"U8",  coachName:"Coach Brown",    pin:"5555", leagueId:SEED_LEAGUE_ID },
      { id:uid(), name:"Silver Eagles",    ageGroup:"U10", coachName:"Coach Moore",    pin:"7777", leagueId:SEED_LEAGUE_ID },
      { id:uid(), name:"Gold Falcons",     ageGroup:"U10", coachName:"Coach Anderson", pin:"8888", leagueId:SEED_LEAGUE_ID },
    ],
    fields: [
      { id:uid(), name:"Cardinal Field A",   location:"Mentor Sports Park",  types:["4v4","7v7"] },
      { id:uid(), name:"Cardinal Field B",   location:"Mentor Sports Park",  types:["4v4","7v7"] },
      { id:uid(), name:"Cardinal Field C",   location:"Mentor Sports Park",  types:["4v4","7v7","9v9"] },
      { id:uid(), name:"Wildwood Field 1",   location:"Wildwood Park",       types:["4v4","7v7"] },
      { id:uid(), name:"Wildwood Field 2",   location:"Wildwood Park",       types:["4v4","7v7"] },
      { id:uid(), name:"Mentor HS Field",    location:"Mentor High School",  types:["9v9","11v11"] },
      { id:uid(), name:"Lake Shore Field",   location:"Lake Shore Park",     types:["4v4","7v7"] },
      { id:uid(), name:"Civic Center A",     location:"Civic Center",        types:["4v4"] },
      { id:uid(), name:"Civic Center B",     location:"Civic Center",        types:["4v4"] },
      { id:uid(), name:"Community Park",     location:"Community Park",      types:["4v4","7v7"] },
    ],
    games:     [],
    blocked:   [],
    practices: [],
  };
}

/* ═══════════════════════════════════════════════════════════
   ROOT APP
═══════════════════════════════════════════════════════════ */
export default function App() {
  const [ready,     setReady]     = useState(false);
  const [dbError,   setDbError]   = useState("");
  const [user,      setUser]      = useState(null);
  const [teams,     setTeams]     = useState([]);
  const [fields,    setFields]    = useState([]);
  const [games,     setGames]     = useState([]);
  const [blocked,   setBlocked]   = useState([]);
  const [users,     setUsers]     = useState([]);
  const [liningLogs, setLiningLogs] = useState([]);
  const [practices, setPractices] = useState([]);
  const [leagues,   setLeagues]   = useState([]);
  const [requests,  setRequests]  = useState([]);

  /* ── Initial load from Supabase ── */
  useEffect(() => {
    (async () => {
      if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
        setDbError("Supabase credentials missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
        setReady(true);
        return;
      }

      try {
        const [
          { data: lData, error: lErr },
          { data: uData, error: uErr },
          { data: tData, error: tErr },
          { data: fData, error: fErr },
          { data: gData, error: gErr },
          { data: bData, error: bErr },
          { data: pData, error: pErr },
          { data: rData, error: rErr },
          { data: liData, error: liErr },
        ] = await Promise.all([
          fetchAll("leagues"),
          fetchAll("users", "id,name,role,email,invited_at"),
          fetchAll("teams", "id,name,age_group,coach_name,coach_email,league_id,crossbar_code,invited_at"),
          fetchAll("fields"),
          fetchAll("games"),
          fetchAll("blocked"),
          fetchAll("practices"),
          fetchAll("field_requests"),
          fetchAll("field_lining"),
        ]);

        if (lErr) { setDbError(`Supabase error: ${lErr.message}`); setReady(true); return; }
        // Any table failing to load must stop us here: continuing would render
        // an empty app (and could even trigger a bogus first-run re-seed).
        const loadErrs = [["users",uErr],["teams",tErr],["fields",fErr],["games",gErr],
          ["blocked",bErr],["practices",pErr],["field_requests",rErr],["field_lining",liErr]]
          .filter(([,e]) => e);
        if (loadErrs.length) {
          setDbError(`Supabase error loading ${loadErrs.map(([t]) => t).join(", ")}: ${loadErrs[0][1].message}`);
          setReady(true); return;
        }

        let l = (lData  ?? []).map(mapLeague.fromRow);
        let u = (uData  ?? []).map(mapUser.fromRow);
        let t = (tData  ?? []).map(mapTeam.fromRow);
        let f = (fData  ?? []).map(mapField.fromRow);
        let g = (gData  ?? []).map(mapGame.fromRow);
        let b = (bData  ?? []).map(mapBlocked.fromRow);
        let p = (pData  ?? []).map(mapPractice.fromRow);
        let r = (rData  ?? []).map(mapRequest.fromRow);
        let li = (liData ?? []).map(mapLining.fromRow);

        /* ── First-run seed (empty DB) ── */
        if (!u.length) {
          const s = buildSeed();
          await Promise.all([
            sb.from("users").insert(s.users.map(mapUser.toRow)),
            sb.from("leagues").insert(s.leagues.map(mapLeague.toRow)),
            sb.from("teams").insert(s.teams.map(mapTeam.toRow)),
            sb.from("fields").insert(s.fields.map(mapField.toRow)),
          ]);
          l = s.leagues; u = s.users; t = s.teams; f = s.fields;
        }

        /* ── Migration guard: ensure at least one league ── */
        if (!l.length) {
          const def = { id:SEED_LEAGUE_ID, name:"Outdoor Rec", sport:"outdoor", ageGroups:["U6","U8","U10"] };
          await sb.from("leagues").upsert(mapLeague.toRow(def), { onConflict:"id" });
          l = [def];
        }

        setLeagues(l); setUsers(u); setTeams(t); setFields(f);
        setGames(g);   setBlocked(b); setPractices(p); setRequests(r); setLiningLogs(li);
      } catch (e) {
        setDbError(`Failed to connect to Supabase: ${e.message}`);
      }
      setReady(true);
    })();
  }, []);

  /* ── Live sync: when ANY client changes a table, refetch just that table.
     Debounced so a bulk save (which upserts the whole array) collapses into
     one fetch. Self-echo is harmless — it re-pulls identical data. ── */
  useEffect(() => {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return;
    const wired = {
      leagues:        { map: mapLeague,   set: setLeagues   },
      // users & teams intentionally NOT live-synced: realtime payloads would
      // carry PIN columns over the wire. They're removed from the publication.
      fields:         { map: mapField,    set: setFields    },
      games:          { map: mapGame,     set: setGames     },
      blocked:        { map: mapBlocked,  set: setBlocked   },
      practices:      { map: mapPractice, set: setPractices },
      field_requests: { map: mapRequest,  set: setRequests  },
      field_lining:   { map: mapLining,   set: setLiningLogs },
    };
    const timers = {};
    const refetch = (name) => {
      clearTimeout(timers[name]);
      timers[name] = setTimeout(async () => {
        const { data, error } = await fetchAll(name);
        if (!error && data) wired[name].set(data.map(wired[name].map.fromRow));
      }, 250);
    };
    const channel = sb.channel("csc-live");
    Object.keys(wired).forEach(name =>
      channel.on("postgres_changes", { event:"*", schema:"public", table:name }, () => refetch(name)));
    channel.subscribe();
    return () => {
      Object.values(timers).forEach(clearTimeout);
      sb.removeChannel(channel);
    };
  }, []);

  /* ── Updaters: diff → Supabase, then update local state ── */
  const upTeams     = async v => { await syncTable("teams",         v, teams,     mapTeam);     setTeams(v);     };
  const upFields    = async v => { await syncTable("fields",        v, fields,    mapField);    setFields(v);    };
  const upGames     = async v => { await syncTable("games",         v, games,     mapGame);     setGames(v);     };
  const upBlocked   = async v => { await syncTable("blocked",       v, blocked,   mapBlocked);  setBlocked(v);   };
  const upUsers     = async v => { await syncTable("users",         v, users,     mapUser);     setUsers(v);     };
  const upPractices = async v => { await syncTable("practices",     v, practices, mapPractice); setPractices(v); };
  const upLeagues   = async v => { await syncTable("leagues",       v, leagues,   mapLeague);   setLeagues(v);   };
  const upRequests   = async v => { await syncTable("field_requests",v, requests,  mapRequest);  setRequests(v);  };
  const upLiningLogs = async v => { await syncTable("field_lining",   v, liningLogs, mapLining);   setLiningLogs(v);};

  if (!ready) return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center",
      height:"100vh", background:"var(--canvas)", flexDirection:"column", gap:16 }}>
      <CSCTheme />
      <Logo size={72} />
      <div style={{ color:"var(--ink)", fontFamily:"var(--font-display)", fontSize:18, letterSpacing:1 }}>
        LOADING CARDINAL SOCCER CLUB…
      </div>
    </div>
  );

  if (dbError) return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center",
      height:"100vh", background:"var(--canvas)", flexDirection:"column", gap:16, padding:32 }}>
      <CSCTheme />
      <div style={{ display:"flex", justifyContent:"center" }}><Icon name="alert-triangle" size={48} color={C.warn} /></div>
      <img src={CSC_LINEART} alt="" style={{ width:120, opacity:.9 }} />
      <div style={{ color:"var(--ink)", fontFamily:"var(--font-display)", fontSize:20, letterSpacing:1, textAlign:"center" }}>
        DATABASE CONNECTION ERROR
      </div>
      <div style={{ color:"var(--ink-2)", fontSize:14, maxWidth:480, textAlign:"center", lineHeight:1.7 }}>
        {dbError}
      </div>
      <div style={{ color:"var(--red)", fontSize:12, marginTop:8 }}>
        See SUPABASE_SETUP.md for configuration instructions.
      </div>
    </div>
  );

  const common = { teams, fields, games, blocked, users, practices, leagues, requests, liningLogs,
                   upTeams, upFields, upGames, upBlocked, upUsers, upPractices, upLeagues, upRequests, upLiningLogs };

  if (!user) return <LoginScreen onLogin={setUser} />;
  if (user.role === "admin")     return <AdminDashboard     {...common} user={user} onLogout={() => setUser(null)} />;
  if (user.role === "scheduler") return <SchedulerDashboard {...common} user={user} onLogout={() => setUser(null)} />;
  if (user.role === "staff")        return <StaffDashboard        {...common} user={user} onLogout={() => setUser(null)} />;
  if (user.role === "fieldmanager") return <FieldManagerDashboard {...common} user={user} onLogout={() => setUser(null)} />;
  if (user.role === "referee")      return <RefereeDashboard      {...common} user={user} onLogout={() => setUser(null)} />;
  return <CoachDashboard {...common} user={user} onLogout={() => setUser(null)} />;
}

/* ═══════════════════════════════════════════════════════════
   LOGIN SCREEN
═══════════════════════════════════════════════════════════ */
const pill = { background:"var(--canvas)", color:"var(--ink-2)", padding:"2px 8px", borderRadius:7, fontFamily:"var(--font-mono)", fontSize:11 };

/* ═══════════════════════════════════════════════════════════
   ADMIN DASHBOARD
═══════════════════════════════════════════════════════════ */
function AdminDashboard(props) {
  const { onLogout, teams, fields, games, blocked, practices, leagues, requests,
        upTeams, upGames, upPractices, users, upUsers, user } = props;
  const [tab, setTab] = useState("teams");
  const [activeLeagueId, setActiveLeagueId] = useState(leagues[0]?.id || "");
  const [pinModal, setPinModal] = useState(false);

  const effectiveId  = activeLeagueId || leagues[0]?.id || "";
  const activeLeague = leagues.find(l => l.id === effectiveId) || leagues[0] || null;

  // Filtered data — each child only sees its league
  const leagueTeams     = teams.filter(t => t.leagueId === effectiveId);
  const leagueGames     = games.filter(g => g.leagueId === effectiveId);
  const leaguePractices = practices.filter(p => p.leagueId === effectiveId);

  // Wrapper updaters preserve other leagues' data
  const adminUpTeams     = async v => upTeams([...teams.filter(t => t.leagueId !== effectiveId), ...v]);
  const adminUpGames     = async v => upGames([...games.filter(g => g.leagueId !== effectiveId), ...v]);
  const adminUpPractices = async v => upPractices([...practices.filter(p => p.leagueId !== effectiveId), ...v]);

  const adminProps = {
    ...props,
    teams:       leagueTeams,
    games:       leagueGames,
    practices:   leaguePractices,
    upTeams:     adminUpTeams,
    upGames:     adminUpGames,
    upPractices: adminUpPractices,
    activeLeagueId: effectiveId,
    activeLeague,
  };

  const NAV = [
    { id:"teams",     icon:"ti-users", label:"Teams" },
    { id:"fields",    icon:"ti-map-pin", label:"Fields" },
    { id:"schedule",  icon:"ti-calendar", label:"Schedule" },
    { id:"refview",   icon:"ti-whistle",  label:"Referee View" },
    { id:"crossbar",  icon:"ti-upload",   label:"Crossbar Export" },
    { id:"generator", icon:"ti-bolt", label:"Generator" },
    { id:"practices", icon:"ti-clipboard-list", label:"Practices" },
    { id:"requests",  icon:"ti-inbox", label:"Field Requests" },
    { id:"leagues",   icon:"ti-trophy", label:"Leagues" },
    { id:"users",     icon:"ti-key", label:"Users & Access" },
  ];

  const pendingReqs = requests.filter(r => r.status === "pending" && !staleReq(r));
  const stats = [
    { label:"Teams",     value:leagueTeams.length },
    { label:"Fields",    value:fields.length },
    { label:"Games",     value:leagueGames.length },
    { label:"Pending",   value:pendingReqs.length, highlight: pendingReqs.length > 0 },
  ];

  return (
    <div className="csc-shell" style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      {/* ─ Sidebar ─ */}
      <div className="csc-rail" style={{ width:228, background:C.white, display:"flex", flexDirection:"column", flexShrink:0,
        boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"18px 18px 14px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <Logo size={38} />
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:700, fontSize:15, lineHeight:1 }}>CARDINAL</div>
              <div style={{ color:C.red, fontSize:9.5, fontWeight:700, letterSpacing:2.2, marginTop:2 }}>SOCCER CLUB</div>
              <div style={{ color:"var(--ink-faint)", fontSize:10.5, fontWeight:700, letterSpacing:1, marginTop:3 }}>ADMIN PANEL</div>
            </div>
          </div>
          {/* League switcher */}
          <select value={effectiveId}
            onChange={e => { setActiveLeagueId(e.target.value); setTab("teams"); }}
            style={{ width:"100%", padding:"8px 10px", background:C.white,
              color:"var(--ink)", border:"1.5px solid var(--line)", borderRadius:8,
              fontSize:13, fontWeight:600, outline:"none", cursor:"pointer",
              fontFamily:"var(--font-body)" }}>
            {leagues.map(l => (
              <option key={l.id} value={l.id} style={{ background:C.white, color:"var(--ink)" }}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <nav className="csc-nav" style={{ flex:1, padding:"14px 10px" }}>
          {NAV.map(n => (
            <button key={n.id} onClick={() => setTab(n.id)} style={{
              width:"100%", display:"flex", alignItems:"center", gap:10, padding:"10px 12px",
              background: tab===n.id ? C.red : "transparent",
              color: tab===n.id ? C.white : "var(--ink-2)",
              border:"none", borderRadius:8, fontSize:14, fontWeight:500,
              cursor:"pointer", marginBottom:3, textAlign:"left",
              boxShadow: tab===n.id ? "0 2px 8px rgba(200,16,46,0.4)" : "none",
              transition:"all 0.15s",
            }}><Icon name={n.icon.replace("ti-","")} size={16} />{n.label}</button>
          ))}
        </nav>

        {/* Stats */}
        <div style={{ padding:"14px 14px", borderTop:"1px solid var(--line)", borderBottom:"1px solid var(--line)" }}>
          {stats.map(s => (
            <div key={s.label} style={{ display:"flex", justifyContent:"space-between", padding:"4px 0", fontSize:12 }}>
              <span style={{ color:"var(--ink-faint)" }}>{s.label}</span>
              <span style={{ color: s.highlight ? C.red : "var(--ink)", fontWeight:600 }}>{s.value}</span>
            </div>
          ))}
        </div>

        <div style={{ padding:"12px 10px", display:"flex", flexDirection:"column", gap:6 }}>
          <button onClick={() => setPinModal(true)} style={{ width:"100%", padding:"9px",
            background:"rgba(232,180,0,0.15)", color:C.gold, border:"1px solid rgba(232,180,0,0.3)",
            borderRadius:8, fontSize:13, cursor:"pointer", fontWeight:600 }}>
            Change PIN
          </button>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px", background:C.white,
            color:"var(--ink-2)", border:"none", borderRadius:8, fontSize:13, cursor:"pointer" }}>
            ← Sign Out
          </button>
        </div>
      </div>

      {/* ─ Change PIN Modal ─ */}
      {pinModal && (
        <ChangePinModal
          user={user} users={users} upUsers={upUsers}
          onClose={() => setPinModal(false)} />
      )}

      {/* ─ Content ─ */}
      <div className="csc-main" style={{ flex:1, overflow:"auto", padding:28 }}>
        {tab==="teams"     && <TeamsManager    {...adminProps} />}
        {tab==="fields"    && <FieldsManager   {...adminProps} games={props.games} practices={props.practices} teams={props.teams} />}
        {tab==="schedule"  && <ScheduleViewer  {...adminProps} allGames={props.games} allPractices={props.practices} allTeams={props.teams} />}
        {tab==="refview"   && <RefereeSchedule games={leagueGames} blocked={blocked} fields={fields} />}
        {tab==="crossbar"  && <CrossbarExport teams={teams} fields={fields} games={games} practices={practices} upTeams={props.upTeams} upFields={props.upFields} />}
        {tab==="generator" && <ScheduleGenerator {...adminProps} allGames={props.games} allPractices={props.practices} onDone={() => setTab("schedule")} />}
        {tab==="practices" && <PracticesAdmin  {...adminProps} />}
        {tab==="requests"  && <SchedulerRequests {...adminProps} allGames={props.games} allPractices={props.practices} />}
        {tab==="leagues"   && <LeaguesManager  {...props} />}
        {tab==="users"     && <UsersManager    {...props} />}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   TEAMS MANAGER
═══════════════════════════════════════════════════════════ */
function TeamsManager({ teams, upTeams, activeLeagueId, activeLeague }) {
  const [modal,   setModal]   = useState(null);
  const [filter,  setFilter]  = useState("All");
  const [search,  setSearch]  = useState("");
  const [confirm, setConfirm] = useState(null);

  const leagueAGs = activeLeague?.ageGroups || AGE_GROUPS;
  const fmtMap    = getFormatMap(activeLeague);

  const filtered = teams
    .filter(t => filter==="All" || t.ageGroup===filter)
    .filter(t => !search || t.name.toLowerCase().includes(search.toLowerCase()) ||
                 t.coachName.toLowerCase().includes(search.toLowerCase()));

  const handleSave = async (fromForm) => {
    const { pin, ...team } = fromForm;
    const isNewTeam = !team.id;
    const id = team.id || uid();
    const nextTeams = team.id
      ? teams.map(t => t.id===id ? { ...t, ...team } : t)
      : [...teams, { ...team, id, leagueId:activeLeagueId }];
    await upTeams(nextTeams);
    if (pin) await adminPins("set", { table:"teams", id, pin });
    setModal(null);
    // new team with an email → offer the welcome email as part of the flow
    if (isNewTeam && fromForm.coachEmail && pin) {
      setConfirm({
        title: "Send welcome email?",
        detail: `${fromForm.name} — email ${fromForm.coachName || "the coach"} their app link and PIN now?`,
        message: "You can also do this later with the team card's Invite button.",
        confirmLabel: "Send welcome email",
        onConfirm: () => inviteOne({ ...fromForm, id }, nextTeams),
      });
    }
  };
  const [pinMap, setPinMap] = useState(null);   // id -> pin, when revealed
  const [inviting, setInviting] = useState(null);   // null | "one:<id>" | "bulk:<i>/<n>" | "done:<s>/<n>"
  const fetchPins = async () => {
    if (pinMap) return pinMap;
    const r = await adminPins("list", { table:"teams" });
    return r ? Object.fromEntries(r.pins.map(x => [x.id, x.pin])) : null;
  };
  const inviteOne = async (team, list = teams) => {
    if (!team.coachEmail) { reportSaveError(`${team.name} has no coach email on file.`); return; }
    setInviting("one:" + team.id);
    const pins = await fetchPins();
    const pin = pins?.[team.id];
    if (!pin) { reportSaveError(`${team.name} has no PIN set yet — edit the team and generate one.`); setInviting(null); return; }
    const { subject, html } = buildInviteEmail(team, pin);
    const ok = await sendEmail({ to: team.coachEmail, subject, html });
    if (ok) {
      const stamp = new Date().toISOString();
      await upTeams(list.map(tm => tm.id === team.id ? { ...tm, invitedAt: stamp } : tm));
    }
    setInviting(null);
  };
  const inviteAll = () => {
    const target  = teams.filter(tm => tm.coachEmail && !tm.invitedAt);
    const already = teams.filter(tm => tm.invitedAt).length;
    const noEmail = teams.filter(tm => !tm.coachEmail && !tm.invitedAt).length;
    if (!target.length) {
      reportSaveError(noEmail
        ? `No one to invite — ${noEmail} team${noEmail===1?" has":"s have"} no coach email, the rest are already invited.`
        : "Everyone with an email has already been invited. Use a card's Invited ✓ button to re-send to one coach.");
      return;
    }
    setConfirm({
      title: "Email invites to coaches",
      detail: `${target.length} coach${target.length===1?"":"es"} will receive their app link and PIN.`,
      sub: [already ? `${already} already invited — skipped.` : "",
            noEmail ? `${noEmail} without a coach email — skipped.` : ""].filter(Boolean).join(" "),
      message: "Each email contains that team's PIN. Send?",
      confirmLabel: "Send invites",
      onConfirm: async () => {
        const pins = await fetchPins();
        if (!pins) return;
        let sent = 0; const stamps = {};
        for (let i = 0; i < target.length; i++) {
          const tm = target[i];
          setInviting(`bulk:${i + 1}/${target.length}`);
          if (pins[tm.id]) {
            const { subject, html } = buildInviteEmail(tm, pins[tm.id]);
            const ok = await sendEmail({ to: tm.coachEmail, subject, html });
            if (ok) { sent++; stamps[tm.id] = new Date().toISOString(); }
          }
          await new Promise(res => setTimeout(res, 650));   // respect Resend rate limits
        }
        if (Object.keys(stamps).length)
          await upTeams(teams.map(tm => stamps[tm.id] ? { ...tm, invitedAt: stamps[tm.id] } : tm));
        setInviting(`done:${sent}/${target.length}`);
        setTimeout(() => setInviting(cur => cur?.startsWith("done") ? null : cur), 6000);
      },
    });
  };
  const togglePins = async () => {
    if (pinMap) return setPinMap(null);
    const r = await adminPins("list", { table:"teams" });
    if (r) setPinMap(Object.fromEntries(r.pins.map(x => [x.id, x.pin])));
  };

  const handleDelete = (team) => {
    setConfirm({
      title: "Delete Team",
      detail: team.name,
      sub: team.coachName ? `Coach ${team.coachName}` : null,
      message: "Their scheduled games will remain on the schedule. This can't be undone.",
      confirmLabel: "Yes, delete team",
      onConfirm: () => upTeams(teams.filter(t => t.id !== team.id)),
    });
  };

  return (
    <div>
      <PageHeader title="Teams"
        subtitle={`${teams.length} teams · ${leagueAGs.join(" · ")} · ${activeLeague?.name||""}`}
        action={<div style={{ display:"flex", gap:8, alignItems:"center" }}>
          {inviting?.startsWith("bulk") && <span style={{ fontSize:12.5, color:C.sub }}>Sending {inviting.slice(5)}…</span>}
          {inviting?.startsWith("done") && <span style={{ fontSize:12.5, color:"#10B981", fontWeight:700 }}>✓ Invites sent {inviting.slice(5)}</span>}
          <Btn outline onClick={inviteAll} disabled={!!inviting}>✉ Email invites</Btn>
          <Btn onClick={() => setModal({})}>＋ Add Team</Btn>
        </div>} />

      <div style={{ display:"flex", gap:8, marginBottom:20, flexWrap:"wrap", alignItems:"center" }}>
        {["All",...leagueAGs].map(g => (
          <Chip key={g} active={filter===g} onClick={() => setFilter(g)}>{g}</Chip>
        ))}
        <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search teams…"
          style={{ marginLeft:"auto", padding:"7px 14px", border:`1px solid ${C.border}`,
            borderRadius:20, fontSize:13, outline:"none", width:180, fontFamily:"var(--font-body)" }} />
      </div>

      {leagueAGs.map(ag => {
        const grp = filtered.filter(t => t.ageGroup===ag);
        if (!grp.length) return null;
        const fmt = fmtMap[ag] || ag;
        return (
          <div key={ag} style={{ marginBottom:28 }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
              <span style={{ ...tagTint(ag), fontFamily:"var(--font-display)",
                fontWeight:600, fontSize:12.5, padding:"4px 12px", borderRadius:20, letterSpacing:0.5 }}>{ag}</span>
              <span style={{ fontSize:13, color:C.muted }}>
                {grp.length} team{grp.length!==1?"s":""} · {fmt} format
              </span>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))", gap:12 }}>
              {grp.map(team => (
                <div key={team.id} style={{ background:C.white, borderRadius:"var(--r-md)", padding:"18px",
                  border:`1.5px solid ${C.border}`, boxShadow:"var(--sticker-sm)" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
                    <div>
                      <div style={{ fontFamily:"var(--font-display)", fontWeight:600, fontSize:17, color:"var(--ink)" }}>{team.name}</div>
                      <div style={{ fontSize:13, color:C.muted, marginTop:3 }}>
                        {team.coachName||"No coach assigned"}
                      </div>
                    </div>
                    <div style={{ display:"flex", gap:4 }}>
                      <button onClick={() => inviteOne(team)} disabled={!!inviting}
                        title={team.invitedAt ? `Invited ${new Date(team.invitedAt).toLocaleDateString()} — click to re-send`
                          : team.coachEmail ? "Email this coach their app link + PIN" : "No coach email on file"}
                        style={{ border:`1.5px solid ${team.invitedAt ? "#10B981" : C.border}`, background:C.white,
                          color: team.invitedAt ? "#10B981" : (team.coachEmail ? C.red : C.muted),
                          borderRadius:8, padding:"4px 10px", fontSize:11.5, fontWeight:700, cursor:"pointer" }}>
                        {inviting === "one:"+team.id ? "…" : team.invitedAt ? "Invited ✓" : "Invite"}
                      </button>
                      <IconBtn onClick={() => setModal(team)} title="Edit" icon="ti-pencil" />
                      <IconBtn onClick={() => handleDelete(team)} title="Delete" icon="ti-trash" danger />
                    </div>
                  </div>
                  <div style={{ marginTop:12, paddingTop:12, borderTop:`1px solid ${C.border}`,
                    display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                    <span style={{ fontSize:12, color:C.muted, cursor:"pointer" }} onClick={togglePins}
                      title={pinMap ? "Hide PINs" : "Show PINs (verified with the server)"}>
                      PIN:&nbsp;<code style={{ background:C.bg, padding:"2px 7px", borderRadius:5,
                        fontFamily:"var(--font-mono)", fontSize:13, color:pinMap ? C.text : C.muted }}>
                        {pinMap ? (pinMap[team.id] || "—") : "•••• show"}</code>
                    </span>
                    <span style={{ fontSize:11, background:"var(--canvas)", color:"var(--ink-2)",
                      padding:"3px 9px", borderRadius:12, fontWeight:600, fontFamily:"var(--font-mono)" }}>{fmt}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {filtered.length===0 && <EmptyState icon="ti-users" msg="No teams found. Add your first team!" />}

      {modal!==null && (
        <Modal title={modal.id ? "Edit Team" : "Add Team"} onClose={() => setModal(null)}>
          <TeamForm initial={modal} ageGroups={leagueAGs} onSave={handleSave} onClose={() => setModal(null)} />
        </Modal>
      )}

      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

function TeamForm({ initial, ageGroups, onSave, onClose }) {
  const [v, setV] = useState({ name:"", ageGroup:ageGroups[0]||"U6", coachName:"", coachEmail:"", pin:"", ...initial });
  useEffect(() => {   // new team: pre-fill a server-verified unique PIN
    if (!initial?.id) adminPins("suggest", { table:"teams", len:4 })
      .then(r => r?.pin && setV(p => p.pin ? p : ({ ...p, pin: r.pin })));
  }, []);
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));
  const pinOk = initial?.id ? (!v.pin.trim() || v.pin.trim().length >= 4) : v.pin.trim().length >= 4;
  const valid = v.name.trim() && v.coachName.trim() && pinOk;
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
      <FInput label="Team Name"   value={v.name}       onChange={set("name")}       placeholder="e.g. Red Cardinals" />
      <div>
        <Label>AGE GROUP</Label>
        <div style={{ display:"flex", gap:8, marginTop:8, flexWrap:"wrap" }}>
          {ageGroups.map(g => (
            <button key={g} onClick={() => setV(p=>({...p,ageGroup:g}))} style={{
              padding:"8px 14px", border:`1px solid ${v.ageGroup===g?C.red:C.border}`,
              background:v.ageGroup===g?C.red:C.white, color:v.ageGroup===g?C.white:C.sub,
              borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer"
            }}>{g}</button>
          ))}
        </div>
      </div>
      <FInput label="Coach Name"  value={v.coachName}  onChange={set("coachName")}  placeholder="e.g. Coach Smith" />
      <FInput label="Coach Email" value={v.coachEmail||""} onChange={set("coachEmail")} placeholder="e.g. coach@email.com" type="email" />
      <div>
        <Label>{initial?.id ? "COACH PIN (BLANK = KEEP CURRENT)" : "COACH PIN"}</Label>
        <div style={{ display:"flex", gap:8, alignItems:"center", marginTop:8 }}>
          <input value={v.pin} onChange={set("pin")} placeholder={initial?.id ? "unchanged" : "e.g. 1234"} type="text" maxLength={8}
            style={{ ...inp, flex:1, fontFamily:"var(--font-mono)", fontSize:15, letterSpacing:2 }} />
          <button type="button" onClick={() => adminPins("suggest", { table:"teams", len:4 }).then(r => r?.pin && setV(p => ({ ...p, pin: r.pin })))}
            style={{ padding:"9px 14px", border:`1.5px solid ${C.border}`, background:C.white, color:C.red,
              borderRadius:"var(--r-sm)", fontSize:13, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }}>
            Generate
          </button>
        </div>
      </div>
      <div style={{ display:"flex", gap:10, marginTop:6 }}>
        <Btn onClick={() => valid && onSave(v)} full disabled={!valid}>Save Team</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
      {!valid && <div style={{ fontSize:12, color:C.muted, textAlign:"center" }}>Fill in all fields and a PIN of at least 4 digits</div>}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   CHANGE PIN MODAL
═══════════════════════════════════════════════════════════ */
function ChangePinModal({ user, users, upUsers, onClose }) {
  const [current, setCurrent] = useState("");
  const [newPin,  setNewPin]  = useState("");
  const [confirm, setConfirm] = useState("");
  const [err,     setErr]     = useState("");
  const [success, setSuccess] = useState(false);

  const handleSave = async () => {
    setErr("");
    if (newPin.length < 4) { setErr("New PIN must be at least 4 digits."); return; }
    if (newPin !== confirm) { setErr("New PINs don't match."); return; }
    try {
      const { data, error } = await sb.functions.invoke("admin-pins",
        { body: { adminPin: current, action:"set", table:"users", id:user.id, pin:newPin } });
      if (error) throw new Error(error.message);
      if (!data?.ok) throw new Error(data?.error === "auth" ? "Current PIN is incorrect." : (data?.error || "Couldn't update PIN."));
      ADMIN_PIN = newPin;
      setSuccess(true);
      setTimeout(onClose, 1500);
    } catch (e) { setErr(e.message); }
  };

  return (
    <Modal title="Change Admin PIN" onClose={onClose}>
      {success ? (
        <div style={{ textAlign:"center", padding:"24px 0" }}>
          <div style={{ display:"flex", justifyContent:"center", marginBottom:12 }}><Icon name="circle-check" size={36} color={C.success} /></div>
          <div style={{ fontFamily:"var(--font-display)", fontSize:18, color:C.success }}>PIN UPDATED!</div>
        </div>
      ) : (
        <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
          <FInput label="Current PIN" type="password" value={current}
            onChange={e => setCurrent(e.target.value)} placeholder="••••" />
          <FInput label="New PIN (4+ digits)" type="password" value={newPin}
            onChange={e => setNewPin(e.target.value)} placeholder="••••" />
          <FInput label="Confirm New PIN" type="password" value={confirm}
            onChange={e => setConfirm(e.target.value)} placeholder="••••" />
          {err && (
            <div style={{ padding:"10px 12px", background:"#FEF2F2", border:"1px solid #FCA5A5",
              borderRadius:8, fontSize:12, color:C.danger }}>{err}</div>
          )}
          <div style={{ display:"flex", gap:10, marginTop:4 }}>
            <Btn onClick={handleSave} full disabled={!current || !newPin || !confirm}>Save New PIN</Btn>
            <Btn onClick={onClose} outline>Cancel</Btn>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ═══════════════════════════════════════════════════════════
   FIELDS MANAGER
═══════════════════════════════════════════════════════════ */
function FieldsManager({ fields, blocked, games, practices = [], teams = [], users = [], upFields, upBlocked, activeLeague }) {
  const [blockAlert, setBlockAlert] = useState(null);
  const [modal,     setModal]    = useState(null);
  const [blockFor,  setBlockFor] = useState(null);
  const [blockLoc,  setBlockLoc] = useState(null);   // location-wide block
  const [groupBy,   setGroupBy]  = useState("location");   // "location" | "type"
  const [blockV,    setBlockV]   = useState({ date:"", type:"full", startTime:"", endTime:"", reason:"",
    repeat:false, repeatDays:[], repeatUntil:"" });
  const [viewDate,  setViewDate] = useState(new Date().toISOString().split("T")[0]);
  const [expanded,  setExpanded] = useState(null);  // field id whose tile is expanded
  const [importing, setImporting] = useState(false);
  const [confirm,   setConfirm]  = useState(null);
  const importRef = React.useRef();

  const handleSave = async (f) => {
    await upFields(f.id ? fields.map(x => x.id===f.id ? f : x) : [...fields, {...f, id:uid()}]);
    setModal(null);
  };
  const handleDelete = (field) => {
    const fieldBlocks = blocked.filter(b => b.fieldId===field.id).length;
    setConfirm({
      title: "Delete Field",
      detail: field.name,
      sub: field.location || null,
      message: fieldBlocks
        ? `This field has ${fieldBlocks} schedule ${fieldBlocks===1?"entry":"entries"} that will also be removed. This can't be undone.`
        : "This can't be undone.",
      confirmLabel: "Yes, delete field",
      onConfirm: async () => {
        await upFields(fields.filter(f => f.id!==field.id));
        if (fieldBlocks) await upBlocked(blocked.filter(b => b.fieldId !== field.id));
      },
    });
  };
  const handleBlock = async () => {
    if (!blockV.date) { reportSaveError("Pick a date for the block."); return; }
    if (blockV.type==="window" && (!blockV.startTime || !blockV.endTime)) { reportSaveError("Time-window blocks need a start and end time."); return; }
    if (blockV.repeat && (!blockV.repeatDays.length || !blockV.repeatUntil)) { reportSaveError("Repeating blocks need at least one weekday and a \"repeat until\" date."); return; }
    const bDates = blockV.repeat
      ? expandWeeklyDates(blockV.date, blockV.repeatUntil, blockV.repeatDays).slice(0, 60)
      : [blockV.date];
    const { repeat, repeatDays, repeatUntil, ...bv } = blockV;
    const entries = bDates.map(d => ({ id:uid(), fieldId:blockFor, ...bv, date:d,
      startTime: normTime(bv.startTime), endTime: normTime(bv.endTime) }));
    await upBlocked([...blocked, ...entries]);
    const bn = blockNotify(entries, games, practices, teams, users, fields);
    if (bn) setBlockAlert(bn);
    setBlockFor(null);
    setBlockV({ date:"", type:"full", startTime:"", endTime:"", reason:"", repeat:false, repeatDays:[], repeatUntil:"" });
  };
  const unblock = async (id) => await upBlocked(blocked.filter(b => b.id !== id));
  const setB = k => e => setBlockV(p => ({...p, [k]:e.target.value}));

  const handleBlockLoc = async () => {
    if (!blockV.date) { reportSaveError("Pick a date for the block."); return; }
    if (blockV.type === "window" && (!blockV.startTime || !blockV.endTime)) { reportSaveError("Time-window blocks need a start and end time."); return; }
    if (blockV.repeat && (!blockV.repeatDays.length || !blockV.repeatUntil)) { reportSaveError("Repeating blocks need at least one weekday and a \"repeat until\" date."); return; }
    const bDates = blockV.repeat
      ? expandWeeklyDates(blockV.date, blockV.repeatUntil, blockV.repeatDays).slice(0, 60)
      : [blockV.date];
    const { repeat, repeatDays, repeatUntil, ...bv } = blockV;
    const locFields = fields.filter(f => (f.location || "Other") === blockLoc);
    const entries = locFields.flatMap(f => bDates.map(d => ({ id: uid(), fieldId: f.id, ...bv, date: d,
      startTime: normTime(bv.startTime), endTime: normTime(bv.endTime) })));
    await upBlocked([...blocked, ...entries]);
    const bn = blockNotify(entries, games, practices, teams, users, fields, blockLoc);
    if (bn) setBlockAlert(bn);
    setBlockLoc(null);
    setBlockV({ date:"", type:"full", startTime:"", endTime:"", reason:"", repeat:false, repeatDays:[], repeatUntil:"" });
  };

  // group fields for the grid; headers injected as full-width grid items.
  // "location" = physical grouping (blocking lives here). "type" = format
  // grouping: a field appears under EVERY type it supports (types is an array).
  const grouped = (() => {
    if (groupBy === "type") {
      const typeSort = (a, b) => {
        const na = parseInt(a), nb = parseInt(b);
        if (!isNaN(na) && !isNaN(nb)) return na - nb;
        if (!isNaN(na)) return -1;
        if (!isNaN(nb)) return 1;
        return a.localeCompare(b);
      };
      const allTypes = [...new Set(fields.flatMap(f => f.types || []))].sort(typeSort);
      return allTypes.flatMap(tp => {
        const flds = fields.filter(f => (f.types || []).includes(tp))
          .slice().sort((a, b) => a.name.localeCompare(b.name));
        return [
          { _header: true, loc: `${tp} fields`, count: flds.length, _noBlock: true },
          ...flds.map(f => ({ ...f, _gkey: `${tp}:${f.id}` })),
        ];
      });
    }
    const by = {};
    fields.forEach(f => { const k = f.location || "Other"; (by[k] = by[k] || []).push(f); });
    return Object.keys(by).sort().flatMap(loc => [
      { _header: true, loc, count: by[loc].length },
      ...by[loc].slice().sort((a, b) => a.name.localeCompare(b.name)),
    ]);
  })();

  const handleImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const data = JSON.parse(await file.text());
      if (!data.fields || !data.blocked) throw new Error("Invalid format — expected {fields, blocked}");
      const existingNames = new Set(fields.map(f => f.name.toLowerCase().trim()));
      const newFields = data.fields
        .filter(f => !existingNames.has(f.name.toLowerCase().trim()))
        .map(f => ({...f, id:uid()}));
      const mergedFields = [...fields, ...newFields];
      const nameToId = {};
      mergedFields.forEach(f => { nameToId[f.name.toLowerCase().trim()] = f.id; });
      const existingKeys = new Set(blocked.map(b => `${b.fieldId}|${b.date}|${b.startTime}|${b.reason}`));
      const newBlocked = data.blocked
        .map(b => ({...b, id:uid(), type:"window", fieldId: nameToId[b.fieldName?.toLowerCase().trim()] || b.fieldId }))
        .filter(b => b.fieldId && !existingKeys.has(`${b.fieldId}|${b.date}|${b.startTime}|${b.reason}`));
      await upFields(mergedFields);
      await upBlocked([...blocked, ...newBlocked]);
      const bn = blockNotify(newBlocked, games, practices, teams, users, fields);
      if (bn) setBlockAlert(bn);
      alert(`✅ Imported ${newFields.length} new fields and ${newBlocked.length} schedule entries.`);
    } catch (err) {
      alert("❌ Import failed: " + err.message);
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  const fmtBlock = (b) => {
    const d = new Date(b.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"});
    if (b.type==="window" && b.startTime && b.endTime) return `${d} · ${fmtRange(b.startTime, b.endTime)}`;
    return `${d} · All Day`;
  };

  // Capacity-aware status for the selected date (uses shared helper)
  const getSlotStatus = (field) => {
    const cap = field.practiceCapacity ?? 2;
    const s = computeFieldStatus({
      fieldId: field.id, date: viewDate, cap, blocked, games, practices,
    });

    // Add a human time detail on top of the shared status
    let detail = "";
    if (s.state === "blocked")      detail = s.reason ? `All day — ${s.reason}` : "All day";
    else if (s.state === "game")    detail = s.gameTime ? `Kickoff ${s.gameTime}` : "";
    else if (s.state === "open")    detail = "All day";
    else if (s.windows.length) {
      const earliest = Math.min(...s.windows.map(w => w.s));
      const latest   = Math.max(...s.windows.map(w => w.e));
      detail = `Busy ${minToTime(earliest)}–${minToTime(latest)}`;
    } else {
      detail = s.peak === 1 ? "1 practice booked" : `${s.peak} practices booked`;
    }

    return { label: s.label, color: s.color, detail };
  };

  return (
    <div>
      <PageHeader title="Fields" subtitle={`${fields.length} fields configured across all locations`}
        action={
          <div style={{ display:"flex", gap:8 }}>
            <input ref={importRef} type="file" accept=".json" onChange={handleImport} style={{ display:"none" }} />
            <Btn onClick={() => importRef.current?.click()} outline disabled={importing}>
              {importing ? "Importing…" : "Import Schedule"}
            </Btn>
            <div style={{ display:"flex", background:C.bg, borderRadius:9, padding:3,
              border:`1px solid ${C.border}`, marginRight:4 }}>
              {[["location","By location"],["type","By type"]].map(([v,l]) => (
                <button key={v} onClick={() => setGroupBy(v)} style={{
                  padding:"6px 13px", borderRadius:7, border:"none", cursor:"pointer",
                  fontSize:13, fontWeight:600, fontFamily:"var(--font-body)",
                  background: groupBy===v ? C.white : "transparent",
                  color: groupBy===v ? C.red : C.sub,
                  boxShadow: groupBy===v ? "var(--sticker-sm)" : "none" }}>{l}</button>
              ))}
            </div>
            <Btn onClick={() => setModal({})}>＋ Add Field</Btn>
          </div>
        } />

      <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:20,
        background:C.white, padding:"14px 18px", borderRadius:10, border:`1px solid ${C.border}` }}>
        <span style={{ fontSize:13, fontWeight:600, color:C.text }}>Check availability for:</span>
        <input type="date" value={viewDate} onChange={e=>setViewDate(e.target.value)}
          style={{ padding:"6px 12px", border:`1px solid ${C.border}`, borderRadius:8, fontSize:13,
            fontFamily:"var(--font-body)", outline:"none" }} />
        <span style={{ fontSize:13, color:C.muted }}>
          {new Date(viewDate+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})}
        </span>
        <div style={{ marginLeft:"auto", display:"flex", gap:12, fontSize:12, color:C.muted }}>
          {[["#3B6D11","Open"],["#8B5CF6","Partial"],["#F59E0B","Full"],["#EF4444","Blocked"]].map(([color,label]) => (
            <span key={label} style={{ display:"flex", alignItems:"center", gap:5, color:C.muted }}>
              <span style={{ width:8, height:8, borderRadius:"50%", background:color, flexShrink:0 }} />
              {label}
            </span>
          ))}
        </div>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))", gap:10 }}>
        {grouped.map(item => {
          if (item._header) return (
            <div key={"loc-" + item.loc} style={{ gridColumn:"1 / -1", display:"flex", alignItems:"center",
              gap:10, marginTop:8, borderBottom:`1.5px solid ${C.border}`, paddingBottom:8 }}>
              <span style={{ fontFamily:"var(--font-display)", fontWeight:700, fontSize:17, color:"var(--ink)" }}>
                {item.loc}</span>
              <span className="csc-tag" style={{ fontSize:10.5 }}>{item.count} field{item.count!==1?"s":""}</span>
              {!item._noBlock && (
                <button onClick={() => setBlockLoc(item.loc)}
                  style={{ marginLeft:"auto", border:`1.5px solid ${C.border}`, background:C.white, color:C.red,
                    borderRadius:8, padding:"5px 12px", fontSize:12, fontWeight:700, cursor:"pointer" }}>
                  Block location
                </button>
              )}
            </div>
          );
          const field = item;
          const cap       = field.practiceCapacity ?? 2;
          const slot      = getSlotStatus(field);
          const isOpen    = expanded === field.id;
          // tint background lightly to match status
          const tint = `${slot.color}0D`;

          return (
            <div key={field._gkey || field.id} style={{ background:C.white, borderRadius:11,
              border:`1px solid ${C.border}`, borderLeft:`3px solid ${slot.color}`,
              overflow:"hidden", boxShadow: isOpen ? "0 4px 14px rgba(0,0,0,0.10)" : "0 1px 3px rgba(0,0,0,0.04)",
              transition:"box-shadow 0.12s", alignSelf:"start" }}>

              {/* Tile head — click to expand */}
              <div onClick={() => setExpanded(isOpen ? null : field.id)}
                style={{ padding:"11px 13px", cursor:"pointer", background: isOpen ? tint : C.white }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8 }}>
                  <div style={{ minWidth:0 }}>
                    <div style={{ fontWeight:700, fontSize:13, color:C.text,
                      whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{field.name}</div>
                    <div style={{ fontSize:11, color:C.muted, marginTop:1 }}>{field.location}</div>
                  </div>
                  <Icon name={isOpen ? "chevron-up" : "chevron-down"} size={15} color={C.muted} />
                </div>
                <div style={{ display:"flex", alignItems:"center", gap:9, marginTop:8, flexWrap:"wrap" }}>
                  <span style={{ display:"inline-block", fontSize:11, padding:"2px 9px",
                    borderRadius:20, background:`${slot.color}1A`, color:slot.color, fontWeight:700 }}>
                    {slot.label}
                  </span>
                  {slot.detail && (
                    <span style={{ fontSize:11, color:C.muted, fontWeight:500 }}>{slot.detail}</span>
                  )}
                </div>
              </div>

              {/* Expanded detail */}
              {isOpen && (
                <div style={{ padding:"12px 13px", borderTop:`1px solid ${C.border}`, background:"#FAFBFC" }}>
                  <div style={{ display:"flex", gap:5, flexWrap:"wrap", alignItems:"center", marginBottom:10 }}>
                    {field.types.map(t => (
                      <span key={t} style={{ fontSize:11, padding:"2px 7px", borderRadius:10,
                        background:"#EEF2FF", color:"#4F46E5", fontWeight:600 }}>{t}</span>
                    ))}
                    <span style={{ fontSize:10, padding:"2px 6px", borderRadius:10,
                      background:"#F3F4F6", color:C.sub, fontWeight:600 }}>
                      {cap === 1 ? "1 practice slot" : `${cap} practice slots`}
                    </span>
                  </div>

                  {field.address && (
                    <a href={`https://maps.google.com/?q=${encodeURIComponent(field.address)}`}
                      target="_blank" rel="noreferrer"
                      style={{ fontSize:11, color:"#4F46E5", display:"block", marginBottom:10, textDecoration:"none" }}>
                      {field.address}
                    </a>
                  )}

                  {(() => {
                    // Everything happening on this field on the SELECTED date
                    const dayBlocks = blocked
                      .filter(b => b.fieldId===field.id && b.date===viewDate)
                      .map(b => ({
                        id:b.id, kind:"block",
                        label: b.eventType==="game" ? "Game" : b.eventType==="practice" ? "Practice" : "Block",
                        time: (b.startTime && b.endTime) ? fmtRange(b.startTime, b.endTime) : "All day",
                        detail: b.reason || "",
                        removable: true,
                      }));
                    const dayGames = games
                      .filter(g => g.fieldId===field.id && g.date===viewDate)
                      .map(g => ({
                        id:g.id, kind:"game", label:"Game",
                        time: g.time || "",
                        detail: `${g.homeTeamName} vs ${g.awayTeamName}`,
                        removable: false,
                      }));
                    const dayPractices = practices
                      .filter(p => p.fieldId===field.id && p.date===viewDate)
                      .map(p => ({
                        id:p.id, kind:"practice", label:"Practice",
                        time: p.time || "",
                        detail: p.teamName + (p.coachName ? ` · ${p.coachName}` : ""),
                        removable: false,
                      }));
                    const dayItems = [...dayBlocks, ...dayGames, ...dayPractices]
                      .sort(byTime);
                    const colorFor = k => k==="game" ? C.warn : k==="practice" ? "#185FA5" : C.danger;

                    return (
                      <div style={{ marginBottom:10 }}>
                        <div style={{ fontSize:10, fontWeight:700, color:C.muted, letterSpacing:0.5, marginBottom:5 }}>
                          {fmtDate(viewDate, {weekday:"long", month:"long", day:"numeric"}).toUpperCase()}
                        </div>
                        {dayItems.length === 0 ? (
                          <div style={{ fontSize:12, color:C.muted, padding:"6px 0", fontStyle:"italic" }}>
                            Nothing scheduled — field is open all day.
                          </div>
                        ) : dayItems.map(it => (
                          <div key={it.id} style={{ display:"flex", justifyContent:"space-between",
                            alignItems:"flex-start", fontSize:12, color:C.text, padding:"4px 0",
                            borderBottom:`1px solid ${C.border}` }}>
                            <div style={{ display:"flex", gap:7, alignItems:"flex-start" }}>
                              <span style={{ width:7, height:7, borderRadius:"50%", background:colorFor(it.kind),
                                flexShrink:0, marginTop:5 }} />
                              <div>
                                <div style={{ fontWeight:500 }}>
                                  {it.label}{it.time ? ` · ${it.time}` : ""}
                                </div>
                                {it.detail && <div style={{ fontSize:11, color:C.muted }}>{it.detail}</div>}
                              </div>
                            </div>
                            {it.removable && (
                              <button onClick={() => unblock(it.id)} style={{ color:C.danger, background:"none",
                                border:"none", cursor:"pointer", fontSize:11, flexShrink:0, marginLeft:8 }}>✕</button>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  <div style={{ display:"flex", gap:6 }}>
                    <button onClick={() => { setBlockFor(field.id); setBlockV({date:"",type:"full",startTime:"",endTime:"",reason:""}); }} style={{
                      flex:1, padding:"7px", background:C.white, border:`1px dashed ${C.border}`,
                      borderRadius:8, fontSize:12, color:C.muted, cursor:"pointer" }}>
                      ＋ Block Time
                    </button>
                    <IconBtn onClick={() => setModal(field)} title="Edit" icon="ti-pencil" />
                    <IconBtn onClick={() => handleDelete(field)} title="Delete" icon="ti-trash" danger />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {fields.length === 0 && <EmptyState icon="ti-map-pin" msg="No fields configured yet. Add your first venue." />}

      {modal!==null && (
        <Modal title={modal.id ? "Edit Venue" : "Add Venue"} onClose={() => setModal(null)}>
          <FieldForm initial={modal} onSave={handleSave} onClose={() => setModal(null)} activeLeague={activeLeague} />
        </Modal>
      )}
      {blockLoc && (
        <Modal title={`Block all fields — ${blockLoc}`} onClose={() => setBlockLoc(null)}>
          <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
            <div style={{ fontSize:13, color:C.sub, lineHeight:1.6 }}>
              Blocks <strong>{fields.filter(f => (f.location||"Other")===blockLoc).length} fields</strong>:{" "}
              {fields.filter(f => (f.location||"Other")===blockLoc).map(f => f.name).join(" · ")}
            </div>
            <FInput label="Date" type="date" value={blockV.date} onChange={setB("date")} />
            <div>
              <Label>TYPE</Label>
              <div style={{ display:"flex", gap:8, marginTop:8 }}>
                <Chip active={blockV.type==="full"} onClick={() => setBlockV(p => ({...p, type:"full"}))}>All day</Chip>
                <Chip active={blockV.type==="window"} onClick={() => setBlockV(p => ({...p, type:"window"}))}>Time window</Chip>
              </div>
            </div>
            {blockV.type === "window" && (
              <div style={{ display:"flex", gap:10 }}>
                <FInput label="Start" type="text" value={blockV.startTime} onChange={setB("startTime")} placeholder="e.g. 5:00 PM" />
                <FInput label="End"   type="text" value={blockV.endTime}   onChange={setB("endTime")}   placeholder="e.g. 8:00 PM" />
              </div>
            )}
            <div>
              <label style={{ display:"flex", alignItems:"center", gap:8, fontSize:13.5, fontWeight:600,
                color:C.text, cursor:"pointer" }}>
                <input type="checkbox" checked={blockV.repeat || false} onChange={e => setBlockV(p => ({ ...p,
                  repeat: e.target.checked,
                  repeatDays: e.target.checked && !(p.repeatDays || []).length && p.date
                    ? [new Date(p.date + "T12:00:00").getDay()] : (p.repeatDays || []) }))} />
                Repeats weekly
              </label>
              {blockV.repeat && (
                <div style={{ marginTop:10, display:"flex", flexDirection:"column", gap:10 }}>
                  <div style={{ display:"flex", gap:6 }}>
                    {["Su","Mo","Tu","We","Th","Fr","Sa"].map((d, i) => (
                      <button key={d} type="button" onClick={() => setBlockV(p => ({ ...p,
                        repeatDays: (p.repeatDays || []).includes(i)
                          ? p.repeatDays.filter(x => x !== i) : [...(p.repeatDays || []), i] }))}
                        style={{ width:38, height:34, borderRadius:9, fontSize:12, fontWeight:700, cursor:"pointer",
                          border:`1.5px solid ${(blockV.repeatDays || []).includes(i) ? C.red : C.border}`,
                          background: (blockV.repeatDays || []).includes(i) ? C.red : C.white,
                          color: (blockV.repeatDays || []).includes(i) ? C.white : C.sub }}>{d}</button>
                    ))}
                  </div>
                  <FInput label="Repeat until" type="date" value={blockV.repeatUntil || ""}
                    onChange={e => setBlockV(p => ({ ...p, repeatUntil: e.target.value }))} />
                </div>
              )}
            </div>
            <FInput label="Reason" value={blockV.reason} onChange={setB("reason")} placeholder="e.g. Rain — grounds closed" />
            <div style={{ display:"flex", gap:10 }}>
              <Btn full onClick={handleBlockLoc}
                disabled={!blockV.date || (blockV.type==="window" && (!blockV.startTime || !blockV.endTime))
                  || (blockV.repeat && (!blockV.repeatDays.length || !blockV.repeatUntil))}>
                Block location</Btn>
              <Btn outline onClick={() => setBlockLoc(null)}>Cancel</Btn>
            </div>
          </div>
        </Modal>
      )}

      {blockFor && (
        <Modal title="Block Field Time" onClose={() => setBlockFor(null)}>
          <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
            <div style={{ fontSize:14, color:C.sub }}>
              Field: <strong>{fields.find(f=>f.id===blockFor)?.name}</strong>
            </div>
            <FInput label="Date" type="date" value={blockV.date} onChange={setB("date")} />
            <div>
              <Label>BLOCK TYPE</Label>
              <div style={{ display:"flex", gap:8, marginTop:8 }}>
                {[["full","Full Day"],["window","Time Window"]].map(([val,lbl]) => (
                  <button key={val} onClick={() => setBlockV(p=>({...p,type:val}))} style={{
                    flex:1, padding:"9px", border:`1px solid ${blockV.type===val?C.danger:C.border}`,
                    background:blockV.type===val?C.danger:C.white, color:blockV.type===val?C.white:C.sub,
                    borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer"
                  }}>{lbl}</button>
                ))}
              </div>
            </div>
            {blockV.type==="window" && (
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
                <FInput label="Start Time" type="text" value={blockV.startTime}
                  onChange={setB("startTime")} placeholder="e.g. 9:00 AM" />
                <FInput label="End Time" type="text" value={blockV.endTime}
                  onChange={setB("endTime")} placeholder="e.g. 12:00 PM" />
              </div>
            )}
            <div>
              <label style={{ display:"flex", alignItems:"center", gap:8, fontSize:13.5, fontWeight:600,
                color:C.text, cursor:"pointer" }}>
                <input type="checkbox" checked={blockV.repeat || false} onChange={e => setBlockV(p => ({ ...p,
                  repeat: e.target.checked,
                  repeatDays: e.target.checked && !(p.repeatDays || []).length && p.date
                    ? [new Date(p.date + "T12:00:00").getDay()] : (p.repeatDays || []) }))} />
                Repeats weekly
              </label>
              {blockV.repeat && (
                <div style={{ marginTop:10, display:"flex", flexDirection:"column", gap:10 }}>
                  <div style={{ display:"flex", gap:6 }}>
                    {["Su","Mo","Tu","We","Th","Fr","Sa"].map((d, i) => (
                      <button key={d} type="button" onClick={() => setBlockV(p => ({ ...p,
                        repeatDays: (p.repeatDays || []).includes(i)
                          ? p.repeatDays.filter(x => x !== i) : [...(p.repeatDays || []), i] }))}
                        style={{ width:38, height:34, borderRadius:9, fontSize:12, fontWeight:700, cursor:"pointer",
                          border:`1.5px solid ${(blockV.repeatDays || []).includes(i) ? C.red : C.border}`,
                          background: (blockV.repeatDays || []).includes(i) ? C.red : C.white,
                          color: (blockV.repeatDays || []).includes(i) ? C.white : C.sub }}>{d}</button>
                    ))}
                  </div>
                  <FInput label="Repeat until" type="date" value={blockV.repeatUntil || ""}
                    onChange={e => setBlockV(p => ({ ...p, repeatUntil: e.target.value }))} />
                </div>
              )}
            </div>
            <FInput label="Reason (optional)" type="text" value={blockV.reason}
              onChange={setB("reason")} placeholder="e.g. Travel team practice, Tournament, Maintenance" />
            <div style={{ padding:"10px 12px", background:"#FFF8F0", border:"1px solid #FED7AA",
              borderRadius:8, fontSize:12, color:"#92400E" }}>
              <strong>Full Day</strong> blocks the entire field for all uses.
              <strong> Time Window</strong> blocks a specific window — coaches will see a warning if their request overlaps it.
            </div>
            <div style={{ display:"flex", gap:10 }}>
              <Btn onClick={handleBlock} full>Save Block</Btn>
              <Btn onClick={() => setBlockFor(null)} outline>Cancel</Btn>
            </div>
          </div>
        </Modal>
      )}

      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />

      {blockAlert && <NotifyModal kind="cancel" recipients={blockAlert.recipients} custom={blockAlert.custom} onClose={() => setBlockAlert(null)} />}
    </div>
  );
}
function FieldForm({ initial, onSave, onClose, activeLeague }) {
  const ALL_TYPES = ["4v4","7v7","9v9","11v11"];
  const isFutsal  = activeLeague?.sport === "futsal";
  const [v, setV] = useState({
    name:"", location:"", address:"",
    types: isFutsal ? ["gym"] : ["4v4","7v7"], isGym: isFutsal,
    practiceCapacity: 2,
    ...initial
  });
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));
  const toggleType = t => setV(p => ({...p, types:p.types.includes(t) ? p.types.filter(x=>x!==t) : [...p.types,t]}));
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
      <FInput label="Venue Name"      value={v.name}     onChange={set("name")}     placeholder={isFutsal ? "e.g. Mentor Fieldhouse" : "e.g. Cardinal Field A"} />
      <FInput label="FACILITY / PARK" value={v.location} onChange={set("location")} placeholder={isFutsal ? "e.g. Mentor Indoor Sports" : "e.g. Mentor Sports Park"} />
      <FInput label="STREET ADDRESS"  value={v.address}  onChange={set("address")}  placeholder="e.g. 1234 Mentor Ave, Mentor, OH 44060" />
      {isFutsal ? (
        <div style={{ padding:"10px 14px", background:"#EEF2FF", border:"1px solid #C7D2FE",
          borderRadius:8, fontSize:13, color:"#4338CA" }}>
          <strong>Gym / Indoor Venue</strong> — no field format required for Futsal
        </div>
      ) : (
        <>
          <div>
            <Label>SUPPORTED FORMATS</Label>
            <div style={{ display:"flex", gap:8, marginTop:8 }}>
              {ALL_TYPES.map(t => (
                <button key={t} onClick={() => toggleType(t)} style={{
                  flex:1, padding:"8px", border:`1px solid ${v.types.includes(t)?C.red:C.border}`,
                  background:v.types.includes(t)?C.red:C.white,
                  color:v.types.includes(t)?C.white:C.sub,
                  borderRadius:8, fontSize:12, fontWeight:600, cursor:"pointer"
                }}>{t}</button>
              ))}
            </div>
          </div>
          <div>
            <Label>PRACTICE SLOTS (teams sharing the field simultaneously)</Label>
            <div style={{ display:"flex", gap:8, marginTop:8 }}>
              {[1,2].map(n => (
                <button key={n} onClick={() => setV(p=>({...p,practiceCapacity:n}))} style={{
                  flex:1, padding:"9px",
                  border:`1px solid ${v.practiceCapacity===n?"#8B5CF6":C.border}`,
                  background:v.practiceCapacity===n?"#8B5CF6":C.white,
                  color:v.practiceCapacity===n?C.white:C.sub,
                  borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer"
                }}>{n === 1 ? "1 — Exclusive" : "2 — Split field"}</button>
              ))}
            </div>
            <div style={{ fontSize:11, color:C.muted, marginTop:6 }}>
              Most outdoor fields fit 2 teams practicing simultaneously on opposite halves.
            </div>
          </div>
        </>
      )}
      <div style={{ display:"flex", gap:10, marginTop:6 }}>
        <Btn onClick={() => v.name && v.location && onSave({...v, types: isFutsal ? ["gym"] : v.types})} full>Save Venue</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════════
   SCHEDULE VIEWER  — Calendar + Day Detail + List
═══════════════════════════════════════════════════════════ */
function NotifyModal({ kind, game = {}, changes = [], recipients = [], custom, onClose }) {
  const reachable = recipients.filter(r => !r.missing);
  const [sending, setSending] = useState(false);
  const [sent, setSent]       = useState(false);
  const [fail, setFail]       = useState(false);
  const [prog, setProg]       = useState(null);
  const [sentSet]             = useState(() => new Set());   // survives Retry
  const [note, setNote]       = useState("");
  const { subject, html }     = custom?.email || (custom?.perRecipient ? { subject:"", html:"" } : buildAlertEmail(kind, game, changes, note));
  const vs    = custom?.headline || (game._practice ? `${game.teamName || "Team"} — Practice`
              : `${game.homeTeamName || "TBD"} vs ${game.awayTeamName || "TBD"}`);
  const sub   = custom?.subline || `${game.date || "TBD"}${game.time ? ` · ${game.time}` : ""} · ${game.fieldName || "TBD"}`;
  const title = custom?.title || (kind === "new" ? (game._practice ? "Notify about new practice" : "Notify about new game")
              : kind === "cancel" ? "Notify about cancellation" : "Notify about this change");

  const send = async () => {
    setSending(true); setFail(false);
    // note is folded into subject/html via the live rebuild above
    if (custom?.perRecipient) {
      let anyFail = false;
      for (let i = 0; i < reachable.length; i++) {
        const r = reachable[i];
        if (sentSet.has(r.email)) continue;          // Retry skips already-sent
        setProg(`${i + 1}/${reachable.length}`);
        const good = await sendEmail({ to: r.email, subject: r.subject, html: r.html });
        if (good) sentSet.add(r.email); else anyFail = true;
        if (i < reachable.length - 1) await new Promise(res => setTimeout(res, 650));
      }
      setSending(false); setProg(null);
      if (!anyFail) { setSent(true); setTimeout(onClose, 1000); }
      else setFail(true);
      return;
    }
    const ok = await sendEmail({ to: reachable.map(r => r.email), subject, html });
    setSending(false);
    if (ok) { setSent(true); setTimeout(onClose, 1000); }
    else setFail(true);
  };

  return (
    <Modal title={title} onClose={onClose}>
      <div style={{ fontSize:15, fontWeight:600, color:C.text, marginBottom:4 }}>{vs}</div>
      <div style={{ fontSize:13, color:C.sub, marginBottom:14 }}>{sub}</div>

      {kind === "change" && changes.length > 0 && (
        <div style={{ background:C.bg, borderRadius:"var(--r-sm)", padding:"12px 14px", marginBottom:16 }}>
          {changes.map((c, i) => (
            <div key={i} style={{ fontSize:13, color:C.text, marginBottom:i<changes.length-1?6:0 }}>
              <strong>{c.field}:</strong>{" "}
              <span style={{ color:C.muted, textDecoration:"line-through" }}>{c.from}</span>{" → "}
              <span style={{ color:C.red, fontWeight:600 }}>{c.to}</span>
            </div>
          ))}
        </div>
      )}

      <Label>WILL NOTIFY {reachable.length} {reachable.length === 1 ? "PERSON" : "PEOPLE"}</Label>
      <div style={{ marginTop:8, marginBottom:18, maxHeight:200, overflowY:"auto",
        border:`1.5px solid ${C.border}`, borderRadius:"var(--r-sm)" }}>
        {recipients.map((r, i) => (
          <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
            padding:"9px 12px", borderBottom:i<recipients.length-1?`1px solid ${C.border}`:"none" }}>
            <div style={{ opacity: r.missing ? 0.55 : 1 }}>
              <div style={{ fontSize:13.5, fontWeight:600, color:C.text }}>{r.name}</div>
              <div style={{ fontSize:11.5, color: r.missing ? C.red : C.muted, fontStyle: r.missing ? "italic" : "normal" }}>
                {r.missing ? "no email on file — contact directly" : r.email}
              </div>
              {r.count > 0 && <div style={{ fontSize:11, color:C.muted }}>
                {r.count} affected event{r.count !== 1 ? "s" : ""}</div>}
            </div>
            <span className="csc-tag" style={{ fontSize:10.5 }}>{r.role}</span>
          </div>
        ))}
      </div>

      {fail && <div style={{ color:C.red, fontSize:13, marginBottom:10 }}>
        The email didn't go through. You can retry, or skip and contact people directly.</div>}
      <div style={{ display:"flex", gap:10 }}>
      {!custom && (
        <div style={{ marginBottom:14 }}>
          <Label>ADD A NOTE (OPTIONAL — INCLUDED IN THE EMAIL)</Label>
          <input value={note} onChange={e => setNote(e.target.value)}
            placeholder="e.g. Moved for the Opening Day event at Shore"
            style={{ width:"100%", padding:"9px 12px", borderRadius:9, marginTop:6,
              border:`1px solid ${C.border}`, fontSize:13.5, fontFamily:"var(--font-body)",
              outline:"none", boxSizing:"border-box" }} />
        </div>
      )}
        <Btn onClick={send} full disabled={sending || sent || reachable.length === 0}>
          {sent ? "Sent ✓" : sending ? (prog ? `Sending ${prog}…` : "Sending…") : fail ? "Retry failed sends" : `Send notification`}
        </Btn>
        <Btn onClick={onClose} outline disabled={sending}>Skip</Btn>
      </div>
    </Modal>
  );
}

function ScheduleViewer({ games, practices = [], blocked = [], fields = [], teams = [], users = [], leagues = [],
                          allGames = null, allPractices = null, allTeams = null,
                          upGames, upPractices, upBlocked, activeLeagueId, activeLeague, user = null }) {
  // conflict machinery must see EVERY league's bookings — fields are shared
  const scanGames = allGames || games, scanPractices = allPractices || practices;
  const today      = new Date().toISOString().split("T")[0];
  const [view,     setView]     = useState("calendar");
  const [selDate,  setSelDate]  = useState(today);
  const [calYear,  setCalYear]  = useState(new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(new Date().getMonth()); // 0-indexed
  // List-view filters
  const [filterType,   setFilterType]   = useState("all");
  const [filterAG,     setFilterAG]     = useState("All");
  const [search,       setSearch]       = useState("");
  const [confirm,      setConfirm]      = useState(null);
  const [gameModal,    setGameModal]    = useState(null);  // manual add-game form
  const [notify,       setNotify]       = useState(null);  // pending change-alert
  const [practiceModal, setPracticeModal] = useState(null);
  const [viewAll, setViewAll] = useState(false);   // whole-club field schedule (read-only)
  const [quickBlock, setQuickBlock] = useState(null);   // fieldId being blocked from the day view
  const [moveTarget, setMoveTarget] = useState(null);   // event being moved to another field
  const [moveField,  setMoveField]  = useState("");
  // Capacity-aware move verdicts: games need a clear field; practices share up
  // to the field's practiceCapacity (scrimmages reserve it outright).
  const moveStatus = (fid) => {
    if (!moveTarget) return { kind:"open", label:"Open" };
    const win = { fieldId: fid, date: moveTarget.date, time: moveTarget.time,
                  endTime: moveTarget.endTime, excludeGameId: moveTarget.id };
    const dur = moveTarget._type === "game" ? 90 : 60;
    const hard = findFieldConflicts(win, scanGames, [], blocked, dur);
    if (hard.some(c => c.startsWith("blocked"))) return { kind:"bad", label:"Blocked" };
    if (hard.length) return { kind:"bad", label: hard[0] };
    const pr = overlappingPractices(win, scanPractices, dur)
      .filter(p => p.id !== moveTarget.id);
    if (moveTarget._type === "game")
      return pr.length
        ? { kind:"bad", label:`${pr.length} practice${pr.length > 1 ? "s" : ""} there — move them first` }
        : { kind:"open", label:"Open" };
    const sc = pr.find(p => p.fullField);
    if (sc) return { kind:"bad", label:`Reserved — scrimmage: ${sc.teamName || ""}` };
    const cap = fields.find(f => f.id === fid)?.practiceCapacity ?? 2;
    if (pr.length >= cap) return { kind:"bad", label:`Full (${pr.length}/${cap})` };
    if (pr.length) return { kind:"share",
      label:`${pr[0].teamName || "Another team"} there (${pr.length}/${cap}) — room to share` };
    return { kind:"open", label:"Open" };
  };
  const doMove = async () => {
    const f = fields.find(ff => ff.id === moveField);
    if (!f || !moveTarget) return;
    const { _type, _source, ...ev } = moveTarget;
    const updated = { ...ev, fieldId: f.id, fieldName: f.name };
    setMoveTarget(null); setMoveField("");
    if (_type === "game") await saveGame(updated);
    else await savePractice(updated);
  };
  const [qbV, setQbV] = useState({ type:"full", startTime:"", endTime:"", reason:"" });
  const announceSchedules = () => {
    const lgName = activeLeague?.name || "";
    const recipients = teams.map(tm => {
      const tGames = games
        .filter(g => g.homeTeamId === tm.id || g.awayTeamId === tm.id)
        .sort((a, b) => a.date.localeCompare(b.date) || timeToMin(a.time) - timeToMin(b.time));
      if (!tGames.length) return null;   // teams with no games get no email
      const { subject, html } = buildTeamScheduleEmail(tm, tGames, fields, lgName);
      return { name: tm.coachName || tm.name, email: tm.coachEmail || "",
               role: `Coach · ${tm.name}`, missing: !tm.coachEmail,
               count: tGames.length, subject, html };
    }).filter(Boolean);
    if (!recipients.length) {
      reportSaveError("No games scheduled in this league yet — generate or add games first.");
      return;
    }
    setNotify({ kind:"cancel", game:{}, changes:[], recipients,
      custom:{ perRecipient: true, title: "Send schedule announcements",
        headline: `${lgName || "League"} game schedules`,
        subline: `${recipients.length} team${recipients.length !== 1 ? "s" : ""} · each coach receives only their own game list` } });
  };
  const saveQuickBlock = async () => {
    if (qbV.type === "window" && (!qbV.startTime || !qbV.endTime)) return;
    const entry = { id: uid(), fieldId: quickBlock, date: selDate, ...qbV,
      startTime: normTime(qbV.startTime), endTime: normTime(qbV.endTime) };
    await upBlocked([...blocked, entry]);
    const bn = blockNotify([entry], allGames || games, allPractices || practices,
      allTeams || teams, users, fields);
    if (bn) setNotify({ kind:"cancel", game:{}, changes:[], recipients: bn.recipients, custom: bn.custom });
    setQuickBlock(null);
    setQbV({ type:"full", startTime:"", endTime:"", reason:"" });
  };
  const dispGames     = viewAll ? scanGames     : games;
  const dispPractices = viewAll ? scanPractices : practices;
  const [teamFilter, setTeamFilter] = useState("");
  const fGames     = teamFilter ? dispGames.filter(g => g.homeTeamId === teamFilter || g.awayTeamId === teamFilter) : dispGames;
  const fPractices = teamFilter ? dispPractices.filter(p => p.teamId === teamFilter) : dispPractices;
  const lgName = (id) => leagues.find(l => l.id === id)?.name || "";

  // ── Normalise all sources into one array ─────────────────
  const importedBlocked = blocked.filter(b => b.eventType === "game" || b.eventType === "practice");

  const allEvents = [
    ...fGames.map(g => ({ ...g, _type:"game", _source:"app" })),
    ...fPractices.map(p => ({ ...p, _type:"practice", _source:"app", status:"confirmed" })),
    ...(teamFilter ? [] : importedBlocked).map(b => ({
      id: b.id, _type: b.eventType, _source:"imported",
      date: b.date, time: b.startTime, endTime: b.endTime,
      fieldId: b.fieldId, fieldName: b.fieldName || fields.find(f => f.id === b.fieldId)?.name || "",
      reason: b.reason, status: b.eventType==="game" ? "scheduled" : "confirmed",
      ageGroup: b.reason?.match(/^(U\d+)/i)?.[1]?.toUpperCase() || "",
      teamName:     b.eventType==="practice" ? b.reason : "",
      homeTeamName: b.eventType==="game" ? (b.reason?.split(/\s+vs\.?\s+/i)[0]?.trim()||b.reason) : "",
      awayTeamName: b.eventType==="game" ? (b.reason?.split(/\s+vs\.?\s+/i)[1]?.trim()||"") : "",
    })),
  ];

  const eventsOnDate = (d) => allEvents.filter(x => x.date === d);

  // Other leagues' bookings on this date — fields are shared, so the calendar
  // shows their field usage (read-only) instead of hiding it.
  const otherLeagueOnDate = (d) => {
    if (viewAll) return [];
    return [
      ...(allGames || []).filter(x => x.date === d && x.leagueId && x.leagueId !== activeLeagueId)
        .map(x => ({ time:x.time, endTime:x.endTime, label:`${x.homeTeamName || "?"} vs ${x.awayTeamName || "?"}`,
                     field:x.fieldName, lg:lgName(x.leagueId) || "Other league" })),
      ...(allPractices || []).filter(x => x.date === d && x.leagueId && x.leagueId !== activeLeagueId)
        .map(x => ({ time:x.time, endTime:x.endTime, label:`${x.teamName || "Team"} practice`,
                     field:x.fieldName, lg:lgName(x.leagueId) || "Other league" })),
    ].sort(byTime);
  };

  // ── Calendar helpers ──────────────────────────────────────
  const prevMonth = () => { if (calMonth===0){setCalMonth(11);setCalYear(y=>y-1);}else setCalMonth(m=>m-1); };
  const nextMonth = () => { if (calMonth===11){setCalMonth(0);setCalYear(y=>y+1);}else setCalMonth(m=>m+1); };

  const buildCalGrid = () => {
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth+1, 0).getDate();
    const cells = [];
    for (let i=0; i<firstDay; i++) cells.push(null);
    for (let d=1; d<=daysInMonth; d++) {
      const iso = `${calYear}-${String(calMonth+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
      cells.push(iso);
    }
    return cells;
  };

  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const DAYS   = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

  // ── Field availability for a given date ──────────────────
  const fieldStatusForDate = (fieldId, date) => {
    const cap = fields.find(f=>f.id===fieldId)?.practiceCapacity ?? 2;
    const s = computeFieldStatus({ fieldId, date, cap, blocked, games: scanGames, practices: scanPractices });
    return { label: s.label, color: s.color };
  };

  // ── Delete helpers ────────────────────────────────────────
  // One entry point for any list row; figures out type and confirms.
  const removeEvent = (x) => {
    const isImp  = x._source === "imported";
    const isGame = x._type === "game";
    const label  = isGame
      ? `${x.homeTeamName||"Game"}${x.awayTeamName?` vs ${x.awayTeamName}`:""}`
      : isImp ? (x.reason || "Imported entry")
      : `${x.teamName||"Practice"} practice`;
    const when = `${fmtDate(x.date)}${x.time?` · ${fmtTime(x.time)}`:""}`;
    setConfirm({
      title: isGame ? "Remove Game" : x._type==="practice" ? "Remove Practice" : "Remove Entry",
      detail: label,
      sub: when,
      message: "This removes it from the schedule. This can't be undone.",
      confirmLabel: "Yes, remove",
      onConfirm: async () => {
        if (isImp) return upBlocked(blocked.filter(b=>b.id!==x.id));
        if (isGame) {
          await upGames(games.filter(g=>g.id!==x.id));
          const recipients = gameRecipients(x, teams, users);
          if (recipients.length) setNotify({ kind:"cancel", game:x, changes:[], recipients });
          return;
        }
        await upPractices(practices.filter(p=>p.id!==x.id));
        const pRec = practiceRecipients(x, teams, users);
        if (pRec.length) setNotify({ kind:"cancel", game:{ ...x, _practice:true }, changes:[], recipients:pRec });
        return;
      },
      ...(() => {
        if (isImp || isGame) return {};
        const series = futureSeriesMatches(x, practices);
        const extra = series.length - 1;
        if (extra <= 0) return {};
        return {
          message: `This session repeats — ${extra} more matching session${extra>1?"s":""} after this date. Remove just this one, or this and all future ones?`,
          altLabel: `This + ${extra} future`,
          onAlt: async () => {
            const ids = new Set(series.map(s => s.id));
            await upPractices(practices.filter(p => !ids.has(p.id)));
            const pRec = practiceRecipients(x, teams, users);
            if (pRec.length) {
              const { subject, html } = buildSeriesCancelEmail(x, series, x.fieldName);
              setNotify({ kind:"cancel", game:{ ...x, _practice:true }, changes:[], recipients:pRec,
                custom:{ title:"Notify about cancelled series",
                  headline:`${x.teamName || "Team"} — ${series.length} sessions cancelled`,
                  subline:`${x.time}${x.endTime?`–${x.endTime}`:""} · ${x.fieldName || ""} · through ${series[series.length-1].date}`,
                  email:{ subject, html } } });
            }
          },
        };
      })(),
    });
  };

  // Manually add a single game (for Travel/City teams whose games aren't generated)
  const savePractice = async (p) => {
    const { repeat, ...pv } = p;
    if (badTime(pv.time) || badTime(pv.endTime)) {
      reportSaveError(`Couldn't understand the time "${badTime(pv.time) ? pv.time : pv.endTime}" — use a format like 6:00 PM.`);
      return;
    }
    pv.time = normTime(pv.time); pv.endTime = normTime(pv.endTime);
    pv.createdBy = pv.createdBy || user?.name || "";
    const team = teams.find(tm => tm.id === pv.teamId);
    const base = { ...pv, leagueId: activeLeagueId,
      teamName: team?.name || pv.teamName || "", coachName: team?.coachName || "",
      ageGroup: team?.ageGroup || pv.ageGroup || "" };

    if (repeat && !pv.id) {   // ── recurring series ──
      const dates = expandWeeklyDates(pv.date, repeat.until, repeat.days);
      // Blocks are hard (field is closed → date skipped). Overlapping bookings
      // are ADVISORY, matching the rest of the app — clubs share fields for
      // practices deliberately, so those dates are created and labelled shared.
      const seriesCap = fields.find(f => f.id === pv.fieldId)?.practiceCapacity ?? 2;
      const plan = dates.map(d => {
        const w = { fieldId: pv.fieldId, date: d, time: pv.time, endTime: pv.endTime };
        const clashes = findFieldConflicts(w, scanGames, scanPractices, blocked, 60);
        // Hard: blocks AND games — a game fills the whole field. Only
        // practice-vs-practice overlap is shareable (up to the field's capacity).
        const blockClash = clashes.find(c => c.startsWith("blocked") || c.includes(" game: ")) || null;
        const oPr = blockClash ? [] : overlappingPractices(w, scanPractices, 60);
        const scHit = !blockClash && (oPr.find(p => p.fullField) || (pv.fullField && oPr[0]));
        const hard2 = blockClash || (scHit ? `${normTime(scHit.time) || scHit.time} ${scHit.fullField ? "scrimmage" : "practice"}: ${scHit.teamName || ""}` : null);
        const nShare = hard2 ? 0 : oPr.length;
        return { date: d, blockClash: hard2,
                 shareClash: blockClash ? null : (clashes[0] || null),
                 overCap: !blockClash && nShare >= seriesCap };
      });
      const create  = plan.filter(x => !x.blockClash);
      const skipped = plan.filter(x => x.blockClash);
      const shared  = create.filter(x => x.shareClash);
      const overCap = create.filter(x => x.overCap);
      if (!create.length) {
        reportSaveError("Every date in that series is unavailable (field blocked or a game is scheduled) — pick another field or time.");
        return;
      }
      setPracticeModal(null);
      const fname = fields.find(f => f.id === pv.fieldId)?.name || "";
      setConfirm({
        title: "Create recurring practices",
        detail: `${base.teamName}: ${create.length} session${create.length > 1 ? "s" : ""} · ${pv.time}${pv.endTime ? `–${pv.endTime}` : ""} · ${fname}`,
        sub: [
          skipped.length ? `Skipping ${skipped.length} unavailable date${skipped.length > 1 ? "s" : ""} (blocked or game scheduled): ${skipped.slice(0, 3).map(x => x.date).join(", ")}${skipped.length > 3 ? " …" : ""}.` : "",
          shared.length ? `${shared.length} date${shared.length > 1 ? "s" : ""} share the field with existing bookings (e.g. ${shared[0].date}: ${shared[0].shareClash}).` : "",
          overCap.length ? `⚠ ${overCap.length} date${overCap.length > 1 ? "s" : ""} would EXCEED the field's practice capacity (${seriesCap}/field): ${overCap.slice(0, 3).map(x => x.date).join(", ")}${overCap.length > 3 ? " …" : ""}.` : "",
          dates.length >= 60 ? "Series capped at 60 sessions — check the end date if you expected more." : "",
        ].filter(Boolean).join(" "),
        message: "Each session is its own practice, so single dates can be moved or cancelled later (with notices). Field sharing is fine for half-field practices.",
        confirmLabel: `Create ${create.length} practices`,
        onConfirm: async () => {
          const rows = create.map(x => ({ ...base, id: uid(), date: x.date }));
          await upPractices([...practices, ...rows]);
          const recipients = practiceRecipients(base, teams, users);
          if (recipients.length) {
            const { subject, html } = buildSeriesEmail(base, rows, skipped, fname, shared);
            setNotify({ kind: "new", game: { ...base, _practice: true }, changes: [], recipients,
              custom: { title: "Notify about practice schedule",
                headline: `${base.teamName} — Practice series`,
                subline: `${rows.length} sessions · ${pv.time}${pv.endTime ? `–${pv.endTime}` : ""} · ${fname}`,
                email: { subject, html } } });
          }
        },
      });
      return;
    }

    const practice = { ...base, id: pv.id || uid() };
    const old = pv.id ? practices.find(x => x.id === pv.id) : null;
    await upPractices(pv.id ? practices.map(x => x.id === pv.id ? practice : x) : [...practices, practice]);
    setPracticeModal(null);
    const recipients = practiceRecipients(practice, teams, users);
    if (recipients.length) {
      const flagged = { ...practice, _practice: true };
      if (!old) setNotify({ kind:"new", game: flagged, changes: [], recipients });
      else {
        const changes = gameChanges(old, practice);
        if (changes.length) setNotify({ kind:"change", game: flagged, changes, recipients });
      }
    }
  };

  const saveGame = async (g) => {
    const game = {
      ...g,
      id: g.id || uid(),
      leagueId: activeLeagueId,
      createdBy: g.createdBy || user?.name || "",
      status: g.status || "scheduled",
      fieldName: fields.find(f => f.id === g.fieldId)?.name || g.fieldName || "",
    };
    const old = g.id ? games.find(x => x.id === g.id) : null;
    await upGames(g.id ? games.map(x => x.id===g.id ? game : x) : [...games, game]);
    setGameModal(null);
    // Phase 2: offer to notify affected parties
    const recipients = gameRecipients(game, teams, users);
    if (recipients.length) {
      if (!old) {
        setNotify({ kind:"new", game, changes:[], recipients });
      } else {
        const changes = gameChanges(old, game);
        if (changes.length) setNotify({ kind:"change", game, changes, recipients });
      }
    }
  };

  // ── Export ────────────────────────────────────────────────
  const exportCSV = () => {
    const rows=[["Type","Source","Date","Time","Age","Team/Home","Opponent/Coach","Field","Status"]];
    allEvents.sort((a,b)=>a.date.localeCompare(b.date)).forEach(x=>{
      rows.push([x._type==="game"?"Game":"Practice",x._source==="imported"?"Imported":"App",
        x.date,x.time||"",x.ageGroup||"",
        x._type==="game"?x.homeTeamName:x.teamName,
        x._type==="game"?x.awayTeamName:(x.coachName||""),
        x.fieldName||"",x.status||""]);
    });
    const csv=rows.map(r=>r.map(c=>`"${String(c||"").replace(/"/g,'""')}"`).join(",")).join("\n");
    const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
    a.download="schedule.csv";a.click();
  };

  const ageGroups = [...new Set(allEvents.map(x=>x.ageGroup).filter(Boolean))].sort();

  // ── Day detail panel ─────────────────────────────────────
  const DayDetail = ({ date }) => {
    const evts = eventsOnDate(date).sort(byTime);
    const others = otherLeagueOnDate(date);
    const d    = new Date(date+"T12:00:00");
    const isToday = date === today;
    return (
      <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`,
        overflow:"hidden", marginTop:16 }}>
        {/* Day header */}
        <div style={{ padding:"14px 20px", background: isToday ? C.navy : C.bg,
          borderBottom:`1px solid ${C.border}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <span style={{ fontFamily:"var(--font-display)", fontSize:20, fontWeight:700,
              color: isToday ? C.white : C.navy }}>
              {d.toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})}
            </span>
            {isToday && <span style={{ marginLeft:10, fontSize:11, background:C.gold, color:C.navy,
              padding:"2px 8px", borderRadius:10, fontWeight:700 }}>TODAY</span>}
          </div>
          <span style={{ fontSize:13, color: isToday?"rgba(255,255,255,0.6)":C.muted }}>
            {evts.length} event{evts.length!==1?"s":""}
          </span>
        </div>

        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:0 }}>
          {/* Events list */}
          <div style={{ padding:"16px 20px", borderRight:`1px solid ${C.border}` }}>
            <div style={{ fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8, marginBottom:12 }}>
              EVENTS
            </div>
            {evts.length === 0
              ? <div style={{ fontSize:13, color:C.muted, fontStyle:"italic" }}>Nothing scheduled</div>
              : evts.map(x => {
                  const isGame = x._type === "game";
                  const isImp  = x._source === "imported";
                  return (
                    <div key={x.id} style={{ display:"flex", justifyContent:"space-between",
                      alignItems:"flex-start", padding:"9px 0", borderBottom:`1px solid ${C.border}` }}>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
                          <span style={{ width:8,height:8,borderRadius:"50%",background:isGame?C.danger:"#185FA5",flexShrink:0,display:"inline-block" }} />
                          <span style={{ fontSize:13, fontWeight:600, color:C.text }}>
                            {isGame
                              ? `${x.homeTeamName||x.reason} vs ${x.awayTeamName||""}`
                              : `${x.teamName||x.reason}${x.fullField ? " · SCRIMMAGE" : ""}`}
                          </span>
                          {x.ageGroup && (
                            <span style={{ fontSize:10, padding:"1px 6px", borderRadius:8,
                              background:isGame?C.red:"#DCFCE7",
                              color:isGame?C.white:C.success, fontWeight:700 }}>{x.ageGroup}</span>
                          )}
                          {isImp && <span style={{ fontSize:10, padding:"1px 6px", borderRadius:8,
                            background:"#EDE9FE", color:"#6D28D9", fontWeight:600 }}>IMPORTED</span>}
                          {isFieldClosed(x, blocked) && <ClosedBadge />}
                        </div>
                        <div style={{ fontSize:12, color:C.muted, marginTop:3 }}>
                          {x.time?fmtTime(x.time):"—"}{x.endTime?`–${fmtTime(x.endTime)}`:""} · {x.fieldName||"—"}
                        </div>
                      </div>
                      {viewAll && x.leagueId && <span className="csc-tag" style={{ fontSize:10, marginLeft:8, flexShrink:0 }}>{lgName(x.leagueId)}</span>}
                      {!viewAll && x._source !== "imported" && x._type === "game" && (
                        <button onClick={() => {
                            const { _type, _source, ...ev } = x;
                            setGameModal(ev);
                          }}
                          title="Edit game (time, opponents, anything)"
                          style={{ border:`1.5px solid ${C.border}`, background:C.white, color:C.red,
                            borderRadius:7, padding:"2px 9px", fontSize:11, fontWeight:700,
                            cursor:"pointer", marginLeft:8, flexShrink:0 }}>
                          Edit
                        </button>
                      )}
                      {!viewAll && x._source !== "imported" && (
                        <button onClick={() => { setMoveTarget(x); setMoveField(""); }}
                          title="Move to another field"
                          style={{ border:`1.5px solid ${C.border}`, background:C.white, color:C.red,
                            borderRadius:7, padding:"2px 9px", fontSize:11, fontWeight:700,
                            cursor:"pointer", marginLeft:8, flexShrink:0 }}>
                          Move
                        </button>
                      )}
                      {!viewAll && <button onClick={() => removeEvent(x)}
                        style={{ background:"none", border:"none", cursor:"pointer",
                          color:C.muted, fontSize:14, marginLeft:8, flexShrink:0 }}>✕</button>}
                    </div>
                  );
                })
            }

            {others.length > 0 && (
              <div style={{ marginTop:18 }}>
                <div style={{ fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8, marginBottom:10 }}>
                  OTHER LEAGUES ON THESE FIELDS
                </div>
                {others.map((o, i) => (
                  <div key={i} style={{ display:"flex", alignItems:"center", gap:8, padding:"7px 0",
                    borderBottom: i < others.length-1 ? `1px solid ${C.border}` : "none" }}>
                    <span style={{ fontFamily:"var(--font-mono)", fontSize:12, color:C.muted, width:120, flexShrink:0 }}>
                      {o.time ? fmtTime(o.time) : "—"}{o.endTime ? `–${fmtTime(o.endTime)}` : ""}</span>
                    <span style={{ fontSize:13, color:C.sub }}>{o.label}</span>
                    <span className="csc-tag" style={{ fontSize:10, marginLeft:"auto" }}>{o.lg}</span>
                    <span style={{ fontSize:11.5, color:C.muted }}>{o.field || ""}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Field availability */}
          <div style={{ padding:"16px 20px" }}>
            <div style={{ fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8, marginBottom:12 }}>
              FIELD AVAILABILITY
            </div>
            {fields.length === 0
              ? <div style={{ fontSize:13, color:C.muted, fontStyle:"italic" }}>No fields configured</div>
              : fields.map(f => {
                  const st       = fieldStatusForDate(f.id, date);
                  const fieldEvts = evts.filter(x => x.fieldId === f.id)
                    .sort(byTime);
                  return (
                    <div key={f.id} style={{ padding:"10px 0", borderBottom:`1px solid ${C.border}` }}>
                      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                        <div>
                          <div style={{ fontSize:13, fontWeight:600, color:C.text }}>{f.name}</div>
                          <div style={{ fontSize:11, color:C.muted }}>{f.location}</div>
                        </div>
                        <div style={{ display:"flex", alignItems:"center", gap:6, flexShrink:0, marginLeft:8 }}>
                          <span style={{ fontSize:12, padding:"3px 10px", borderRadius:10, fontWeight:700,
                            background:`${st.color}18`, color:st.color }}>
                            {st.label}
                          </span>
                          {st.state === "blocked" && st.reason && (
                            <span style={{ fontSize:11, color:C.muted, marginLeft:6, maxWidth:140,
                              overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}
                              title={st.reason}>
                              {st.reason}
                            </span>
                          )}
                          {!viewAll && (blocked.some(b => b.fieldId === f.id && b.date === date && !b.eventType) ? (
                            <button onClick={() => setConfirm({
                                title: "Remove block",
                                detail: `${f.name} — ${fmtDate(date)}`,
                                message: "Re-opens this field for the day. Anyone previously notified is NOT auto-emailed.",
                                confirmLabel: "Yes, unblock",
                                onConfirm: () => upBlocked(blocked.filter(b =>
                                  !(b.fieldId === f.id && b.date === date && !b.eventType))),
                              })} title={`Unblock ${f.name} on ${date}`}
                              style={{ border:"1.5px solid #AE1C44", background:"#AE1C44", color:"#fff",
                                borderRadius:7, padding:"3px 9px", fontSize:11, fontWeight:700, cursor:"pointer" }}>
                              Unblock
                            </button>
                          ) : (
                            <button onClick={() => { setQbV({ type:"full", startTime:"", endTime:"", reason:"" }); setQuickBlock(f.id); }} title={`Block ${f.name} on ${date}`}
                              style={{ border:`1.5px solid ${C.border}`, background:C.white, color:C.red,
                                borderRadius:7, padding:"3px 9px", fontSize:11, fontWeight:700, cursor:"pointer" }}>
                              Block
                            </button>
                          ))}
                        </div>
                      </div>
                      {fieldEvts.length > 0 && (
                        <div style={{ marginTop:7, paddingLeft:8,
                          borderLeft:`3px solid ${st.color}` }}>
                          {fieldEvts.map(x => (
                            <div key={x.id} style={{ fontSize:12, color:C.sub,
                              padding:"3px 0", display:"flex", alignItems:"center", gap:6 }}>
                              <span style={{ width:8,height:8,borderRadius:"50%",background:x._type==="game"?C.danger:"#185FA5",flexShrink:0,display:"inline-block" }} />
                              <span style={{ fontWeight:600, color:C.text }}>
                                {x._type==="game"
                                  ? `${x.homeTeamName||x.reason}${x.awayTeamName ? ` vs ${x.awayTeamName}` : ""}${x.fullField ? " · SCRIMMAGE" : ""}`
                                  : `${x.teamName||x.reason}${x.fullField ? " · SCRIMMAGE" : ""}`}
                              </span>
                              {x.ageGroup && (
                                <span style={{ fontSize:10, padding:"1px 5px", borderRadius:6,
                                  background:x._type==="game"?C.red:"#DCFCE7",
                                  color:x._type==="game"?C.white:C.success, fontWeight:700 }}>
                                  {x.ageGroup}
                                </span>
                              )}
                              <span style={{ color:C.muted, marginLeft:"auto", whiteSpace:"nowrap" }}>
                                {x.time?fmtTime(x.time):""}{x.endTime ? `–${fmtTime(x.endTime)}` : ""}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
            }
          </div>
        </div>
      </div>
    );
  };

  // ── Calendar view ─────────────────────────────────────────
  const CalendarView = () => {
    const cells = buildCalGrid();
    return (
      <div>
        {/* Month nav */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between",
          marginBottom:16, background:C.white, padding:"14px 20px",
          borderRadius:12, border:`1px solid ${C.border}` }}>
          <button onClick={prevMonth} style={{ background:"none", border:`1px solid ${C.border}`,
            borderRadius:8, padding:"6px 14px", cursor:"pointer", fontSize:14, color:C.sub }}>←</button>
          <span style={{ fontFamily:"var(--font-display)", fontSize:20, fontWeight:700, color:C.navy }}>
            {MONTHS[calMonth]} {calYear}
          </span>
          <button onClick={nextMonth} style={{ background:"none", border:`1px solid ${C.border}`,
            borderRadius:8, padding:"6px 14px", cursor:"pointer", fontSize:14, color:C.sub }}>→</button>
        </div>

        {/* Day labels */}
        <div style={{ display:"grid", gridTemplateColumns:"repeat(7,1fr)", gap:4, marginBottom:4 }}>
          {DAYS.map(d => (
            <div key={d} style={{ textAlign:"center", fontSize:11, fontWeight:700,
              color:C.muted, letterSpacing:0.8, padding:"4px 0" }}>{d}</div>
          ))}
        </div>

        {/* Calendar grid */}
        <div style={{ display:"grid", gridTemplateColumns:"repeat(7,1fr)", gap:4 }}>
          {cells.map((iso, i) => {
            if (!iso) return <div key={`empty-${i}`} />;
            const evts  = eventsOnDate(iso);
            const gCnt  = evts.filter(x=>x._type==="game").length;
            const pCnt  = evts.filter(x=>x._type==="practice").length;
            const isT   = iso === today;
            const isSel = iso === selDate;
            return (
              <div key={iso} onClick={() => setSelDate(iso)}
                style={{ minHeight:72, padding:"6px 8px", borderRadius:10, cursor:"pointer",
                  border:`2px solid ${isSel?C.red:isT?C.navy:C.border}`,
                  background: isSel?"#FFF0F3": isT?"#F0F4FF": C.white,
                  transition:"all 0.1s" }}>
                <div style={{ fontWeight:700, fontSize:13,
                  color: isT?C.navy: isSel?C.red: C.text, marginBottom:4 }}>
                  {parseInt(iso.split("-")[2])}
                </div>
                {gCnt > 0 && (
                  <div style={{ fontSize:11, color:C.red, fontWeight:600, marginBottom:2 }}>
                    {gCnt} game{gCnt!==1?"s":""}
                  </div>
                )}
                {pCnt > 0 && (
                  <div style={{ fontSize:11, color:C.success, fontWeight:600 }}>
                    {pCnt} practice{pCnt!==1?"s":""}
                  </div>
                )}
                {(() => { const o = otherLeagueOnDate(iso).length; return o > 0 ? (
                  <div style={{ fontSize:10.5, color:C.muted, fontWeight:600 }}>
                    {o} other league{o!==1?"s":""}
                  </div>
                ) : null; })()}
              </div>
            );
          })}
        </div>

        {/* Day detail */}
        <DayDetail date={selDate} />
      </div>
    );
  };

  // ── List view ─────────────────────────────────────────────
  const ListItems = allEvents
    .filter(x => filterType==="all" || x._type===filterType)
    .filter(x => filterAG==="All" || x.ageGroup===filterAG)
    .filter(x => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (x.homeTeamName||"").toLowerCase().includes(q) ||
             (x.awayTeamName||"").toLowerCase().includes(q) ||
             (x.teamName||"").toLowerCase().includes(q) ||
             (x.reason||"").toLowerCase().includes(q);
    })
    .sort((a,b) => a.date !== b.date ? a.date.localeCompare(b.date) : byTime(a, b));

  // ── Render ────────────────────────────────────────────────
  return (
    <div>
      <PageHeader
        title="Schedule"
        subtitle={`${fGames.length} game${fGames.length!==1?"s":""} · ${fPractices.length} practice${fPractices.length!==1?"s":""}${teamFilter ? "" : ` · ${importedBlocked.length} imported`}${viewAll ? " · all leagues (read-only — switch to a league to edit)" : ""}`}
        action={
          <div style={{ display:"flex", gap:8 }}>
            <select value={teamFilter} onChange={e => setTeamFilter(e.target.value)}
              style={{ padding:"8px 10px", borderRadius:9, border:`1px solid ${teamFilter ? C.red : C.border}`,
                fontSize:13, fontFamily:"var(--font-body)", fontWeight:600, background:C.white,
                color: teamFilter ? C.red : C.sub, maxWidth:180 }}>
              <option value="">All teams</option>
              {(viewAll ? (allTeams || teams) : teams).slice()
                .sort((a, b) => a.name.localeCompare(b.name))
                .map(tm => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
            </select>
            {(allGames || allPractices) && (
              <div style={{ display:"flex", background:C.bg, borderRadius:9, padding:3, border:`1px solid ${C.border}` }}>
                {[[false, activeLeague?.name || "This league"],[true, "All leagues"]].map(([v,l]) => (
                  <button key={l} onClick={() => { setViewAll(v); setTeamFilter(""); }} style={{
                    padding:"6px 14px", borderRadius:7, border:"none", cursor:"pointer",
                    fontSize:13, fontWeight:600, fontFamily:"var(--font-body)",
                    background: viewAll===v ? C.white : "transparent",
                    color: viewAll===v ? C.red : C.sub,
                    boxShadow: viewAll===v ? "var(--sticker-sm)" : "none" }}>{l}</button>
                ))}
              </div>
            )}
            {!viewAll && (
            <div style={{ display:"flex", gap:8 }}>
              <Btn onClick={() => setGameModal({ date: selDate })}>＋ Add Game</Btn>
              <Btn outline onClick={() => setPracticeModal({ date: selDate })}>＋ Add Practice</Btn>
            </div>
            )}
            {!viewAll && <Btn onClick={announceSchedules} outline>📣 Announce</Btn>}
            <Btn onClick={exportCSV} outline>Export CSV</Btn>
            <div style={{ display:"flex", background:C.bg, borderRadius:9, padding:3, border:`1px solid ${C.border}` }}>
              {[["calendar","Calendar"],["list","List"]].map(([v,l]) => (
                <button key={v} onClick={() => setView(v)} style={{
                  padding:"6px 16px", borderRadius:7, border:"none", cursor:"pointer",
                  fontFamily:"var(--font-body)", fontSize:13, fontWeight:600,
                  background: view===v ? C.white : "transparent",
                  color: view===v ? C.navy : C.muted,
                  boxShadow: view===v ? "0 1px 4px rgba(0,0,0,0.1)" : "none",
                  transition:"all 0.15s",
                }}>{l}</button>
              ))}
            </div>
          </div>
        } />

      {view === "calendar" && <CalendarView />}

      {view === "list" && (
        <div>
          <div style={{ display:"flex", gap:8, marginBottom:16, flexWrap:"wrap", alignItems:"center" }}>
            {[["all","All"],["game","Games"],["practice","Practices"]].map(([v,l]) => (
              <Chip key={v} active={filterType===v} onClick={() => setFilterType(v)}>{l}</Chip>
            ))}
            <div style={{ width:1, background:C.border, height:24 }} />
            {["All",...ageGroups].map(g => (
              <Chip key={g} active={filterAG===g} onClick={() => setFilterAG(g)}>{g}</Chip>
            ))}
            <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search teams…"
              style={{ marginLeft:"auto", padding:"7px 14px", border:`1px solid ${C.border}`,
                borderRadius:20, fontSize:13, outline:"none", width:180, fontFamily:"var(--font-body)" }} />
          </div>

          {ListItems.length === 0
            ? <EmptyState icon="ti-calendar" msg="No results match your filters." />
            : (() => {
                // Group events by date, preserving sort order
                const groups = [];
                let cur = null;
                ListItems.forEach(x => {
                  if (!cur || cur.date !== x.date) {
                    cur = { date: x.date, items: [] };
                    groups.push(cur);
                  }
                  cur.items.push(x);
                });
                return (
                  <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`, overflow:"hidden" }}>
                    {groups.map(grp => (
                      <div key={grp.date}>
                        <div style={{ padding:"9px 18px", background:C.bg,
                          borderBottom:`1px solid ${C.border}`, borderTop:`1px solid ${C.border}`,
                          fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8 }}>
                          {fmtDate(grp.date).toUpperCase()} · {grp.items.length} EVENT{grp.items.length!==1?"S":""}
                        </div>
                        <table style={{ width:"100%", borderCollapse:"collapse" }}>
                          <tbody>
                            {grp.items.map((x, i) => {
                              const isGame = x._type==="game";
                              const isImp  = x._source==="imported";
                              return (
                                <tr key={x.id} className="sched-row" style={{ borderBottom:`1px solid ${C.border}`,
                                  background: isImp?(i%2===0?"#FAFBFF":"#F5F3FF"):(i%2===0?C.white:"#FAFBFC") }}>
                                  <td style={{ padding:"10px 10px 10px 18px", width:28 }}>
                                    <span style={{ width:8,height:8,borderRadius:"50%",background:isGame?C.danger:"#185FA5",flexShrink:0,display:"inline-block" }} />
                                  </td>
                                  <td style={{ padding:"10px 14px", fontSize:13, fontWeight:600, color:C.text, whiteSpace:"nowrap", width:90 }}>
                                    {x.time?fmtTime(x.time):"—"}{x.endTime?`–${fmtTime(x.endTime)}`:""}
                                  </td>
                                  <td style={{ padding:"10px 14px", width:60 }}>
                                    {x.ageGroup && <span style={{ fontSize:11, padding:"2px 8px", borderRadius:10,
                                      background:isGame?C.red:"#10B98120", color:isGame?C.white:C.success,
                                      fontWeight:700 }}>{x.ageGroup}</span>}
                                  </td>
                                  <td style={{ padding:"10px 14px", fontSize:13, color:C.text, maxWidth:280 }}>
                                    {isImp
                                      ? <span style={{ color:C.sub }}>{x.reason}</span>
                                      : isGame
                                        ? <><span style={{ fontWeight:600 }}>{x.homeTeamName}</span>
                                            <span style={{ color:C.muted }}> vs </span>
                                            <span style={{ color:C.sub }}>{x.awayTeamName}</span></>
                                        : <><span style={{ fontWeight:600 }}>{x.teamName}</span>
                                            <span style={{ color:C.muted, fontSize:12 }}> · practice</span>
                                            {x.coachName&&<span style={{ color:C.muted, fontSize:12 }}> · {x.coachName}</span>}</>
                                    }
                                    {isImp&&<span style={{ marginLeft:8, fontSize:10, padding:"1px 6px", borderRadius:8,
                                      background:"#EDE9FE", color:"#6D28D9", fontWeight:600 }}>IMPORTED</span>}
                                    {isFieldClosed(x, blocked) && <span style={{ marginLeft:8 }}><ClosedBadge /></span>}
                                  </td>
                                  <td style={{ padding:"10px 14px", fontSize:13, color:C.muted }}>{x.fieldName||"—"}</td>
                                  <td style={{ padding:"10px 14px", width:40, textAlign:"right" }}>
                                    {viewAll
                                      ? (x.leagueId ? <span className="csc-tag" style={{ fontSize:10 }}>{lgName(x.leagueId)}</span> : null)
                                      : <span className="sched-del">
                                          <IconBtn onClick={() => removeEvent(x)}
                                            title="Remove" icon="ti-trash" danger />
                                        </span>}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                );
              })()
          }
        </div>
      )}

      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />

      {gameModal !== null && (
        <Modal title={gameModal.id ? "Edit Game" : "Add Game"} onClose={() => setGameModal(null)}>
          <GameForm initial={gameModal} teams={teams} fields={fields}
            games={scanGames} practices={scanPractices} blocked={blocked}
            activeLeague={activeLeague} onSave={saveGame} onClose={() => setGameModal(null)} />
        </Modal>
      )}

      {practiceModal !== null && (
        <Modal title="Add Practice" onClose={() => setPracticeModal(null)}>
          <PracticeForm initial={practiceModal} teams={teams} fields={fields} blocked={blocked}
            games={scanGames} allPractices={scanPractices} onSave={savePractice} onClose={() => setPracticeModal(null)} />
        </Modal>
      )}

      {moveTarget && (
        <Modal title={`Move — ${moveTarget._type === "game"
            ? `${moveTarget.homeTeamName || "Game"} vs ${moveTarget.awayTeamName || ""}`
            : `${moveTarget.teamName || "Team"} practice`}`}
          onClose={() => setMoveTarget(null)}>
          <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
            <div style={{ fontSize:13, color:C.sub }}>
              {fmtDate(moveTarget.date)}{moveTarget.time ? ` · ${fmtTime(moveTarget.time)}` : ""}
              {moveTarget.endTime ? `–${fmtTime(moveTarget.endTime)}` : ""} · currently {moveTarget.fieldName || "—"}
              {moveTarget.createdBy ? ` · added by ${moveTarget.createdBy}` : ""}
            </div>
            <div>
              <Label>NEW FIELD</Label>
              <div style={{ display:"flex", flexDirection:"column", gap:6, marginTop:8,
                maxHeight:300, overflowY:"auto" }}>
                {fields.map(f => {
                  const current = f.id === moveTarget.fieldId;
                  const st = current ? { kind:"cur", label:"current" } : moveStatus(f.id);
                  const sel = moveField === f.id;
                  return (
                    <button key={f.id} disabled={current} onClick={() => setMoveField(f.id)}
                      style={{ textAlign:"left", padding:"9px 12px", borderRadius:9, cursor: current ? "default" : "pointer",
                        border:`1.5px solid ${sel ? C.red : C.border}`,
                        background: sel ? "#FDF0F4" : C.white, opacity: current ? 0.45 : 1 }}>
                      <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                        <span style={{ fontWeight:700, fontSize:13.5, color:C.text }}>{f.name}</span>
                        <span style={{ fontSize:11, color:C.muted }}>{f.location}</span>
                        <span style={{ marginLeft:"auto", fontSize:11.5, fontWeight:700,
                          color: st.kind === "cur" ? C.muted : st.kind === "bad" ? C.danger
                               : st.kind === "share" ? "#92400E" : "#166534" }}>
                          {st.label}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
            {moveField && moveStatus(moveField).kind === "share" && (
              <div style={{ padding:"8px 12px", background:"#FFF8E6", border:"1px solid #F5C97B",
                borderRadius:8, fontSize:12, color:"#92400E" }}>
                Half-field share — {moveStatus(moveField).label}; moving here makes it full
                ({(fields.find(f => f.id === moveField)?.practiceCapacity ?? 2)}/{(fields.find(f => f.id === moveField)?.practiceCapacity ?? 2)}).
                Fine for practices; both teams see each other on the schedule.
              </div>
            )}
            {moveField && moveStatus(moveField).kind === "bad" && (
              <div style={{ padding:"8px 12px", background:"#FEE2E2", border:"1px solid #FCA5A5",
                borderRadius:8, fontSize:12, color:C.danger }}>
                {moveStatus(moveField).label} — moving anyway is allowed, but this one's a real
                conflict, not a share.
              </div>
            )}
            <div style={{ display:"flex", gap:10 }}>
              <Btn full onClick={doMove} disabled={!moveField}>
                Move {moveTarget._type === "game" ? "game" : "practice"}</Btn>
              <Btn outline onClick={() => setMoveTarget(null)}>Cancel</Btn>
            </div>
          </div>
        </Modal>
      )}

      {quickBlock && (
        <Modal title={`Block ${fields.find(f => f.id === quickBlock)?.name || "field"} — ${fmtDate(selDate)}`}
          onClose={() => setQuickBlock(null)}>
          <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
            <div>
              <Label>TYPE</Label>
              <div style={{ display:"flex", gap:8, marginTop:8 }}>
                <Chip active={qbV.type==="full"} onClick={() => setQbV(p => ({...p, type:"full"}))}>All day</Chip>
                <Chip active={qbV.type==="window"} onClick={() => setQbV(p => ({...p, type:"window"}))}>Time window</Chip>
              </div>
            </div>
            {qbV.type === "window" && (
              <div style={{ display:"flex", gap:10 }}>
                <FInput label="Start" type="text" value={qbV.startTime}
                  onChange={e => setQbV(p => ({...p, startTime:e.target.value}))} placeholder="e.g. 5:00 PM" />
                <FInput label="End" type="text" value={qbV.endTime}
                  onChange={e => setQbV(p => ({...p, endTime:e.target.value}))} placeholder="e.g. 8:00 PM" />
              </div>
            )}
            <FInput label="Reason" value={qbV.reason}
              onChange={e => setQbV(p => ({...p, reason:e.target.value}))} placeholder="e.g. Rain — grounds closed" />
            <div style={{ display:"flex", gap:10 }}>
              <Btn full onClick={saveQuickBlock}
                disabled={qbV.type==="window" && (!qbV.startTime || !qbV.endTime)}>Block field</Btn>
              <Btn outline onClick={() => setQuickBlock(null)}>Cancel</Btn>
            </div>
          </div>
        </Modal>
      )}

      {notify && <NotifyModal {...notify} onClose={() => setNotify(null)} />}
    </div>
  );
}

/* Manual single-game entry — used for Travel/City teams whose games
   aren't generated, but still need to occupy field time. */
function GameForm({ initial, teams, fields, activeLeague, games = [], practices = [], blocked = [], onSave, onClose }) {
  const ageGroups = activeLeague?.ageGroups || [];
  const [v, setV] = useState({
    date:"", time:"", endTime:"",
    homeTeamId:"", homeTeamName:"",
    awayTeamId:"", awayTeamName:"",
    fieldId:"", ageGroup: ageGroups[0] || "",
    ...initial,
  });
  const [awayMode, setAwayMode] = useState(initial?.awayTeamId ? "roster" : "text");

  const set = (k, val) => setV(s => ({ ...s, [k]: val }));

  const pickHome = (id) => {
    const t = teams.find(x => x.id === id);
    setV(s => ({ ...s, homeTeamId:id, homeTeamName:t?.name || "",
      ageGroup: t?.ageGroup || s.ageGroup }));
  };
  const pickAway = (id) => {
    const t = teams.find(x => x.id === id);
    setV(s => ({ ...s, awayTeamId:id, awayTeamName:t?.name || "" }));
  };

  const [overrideBlock, setOverrideBlock] = useState(false);
  const blockHit = !!(v.date && v.fieldId) && blocked.some(b => {
    if (b.date !== v.date || b.fieldId !== v.fieldId) return false;
    const s = timeToMin(v.time), e = v.endTime ? timeToMin(v.endTime) : (s >= 0 ? s + 90 : -1);
    const bs = b.startTime ? timeToMin(b.startTime) : 0, be = b.endTime ? timeToMin(b.endTime) : 1440;
    return s >= 0 && s < be && bs < e;
  });
  const valid = v.date && v.time && v.homeTeamName && v.awayTeamName && v.fieldId
    && (!blockHit || overrideBlock);

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      <div style={{ display:"flex", gap:10 }}>
        <div style={{ flex:1 }}>
          <Label>DATE</Label>
          <input type="date" value={v.date} onChange={e=>set("date",e.target.value)} style={{ ...inp, width:"100%", marginTop:6 }} />
        </div>
        <div style={{ width:120 }}>
          <Label>START</Label>
          <input type="time" value={to24(v.time)} onChange={e=>set("time",from24(e.target.value))} style={{ ...inp, width:"100%", marginTop:6 }} />
        </div>
        <div style={{ width:120 }}>
          <Label>END</Label>
          <input type="time" value={to24(v.endTime)} onChange={e=>set("endTime",from24(e.target.value))} style={{ ...inp, width:"100%", marginTop:6 }} />
        </div>
      </div>
      <div style={{ display:"flex", gap:6, alignItems:"center", marginTop:-6 }}>
        <span style={{ fontSize:11.5, color:C.muted }}>Length:</span>
        {[["1 hr",60],["1.5 hr",90],["2 hr",120]].map(([lbl,mins]) => (
          <button key={mins} type="button" onClick={() => {
            if (!v.time) return;
            const [h,m] = to24(v.time).split(":").map(Number);
            const tot = h*60 + m + mins;
            set("endTime", from24(`${String(Math.floor(tot/60)%24).padStart(2,"0")}:${String(tot%60).padStart(2,"0")}`));
          }} style={chip(false)}>{lbl}</button>
        ))}
        <span style={{ fontSize:11, color:C.muted }}>or set End directly</span>
      </div>

      {blockHit && (
        <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:C.red,
          fontWeight:600, cursor:"pointer", background:"#FDF0F4", padding:"10px 12px",
          borderRadius:"var(--r-sm)", border:"1.5px solid #D02350" }}>
          <input type="checkbox" checked={overrideBlock} onChange={e => setOverrideBlock(e.target.checked)}
            style={{ marginTop:2 }} />
          <span>This field is <u>blocked</u> at that time. Check to schedule anyway (override the block).</span>
        </label>
      )}

      {(() => {   /* live double-booking check for the chosen field + date */
        if (!v.date || !v.fieldId) return null;
        const s = timeToMin(v.time);
        const e = v.endTime ? timeToMin(v.endTime) : (s >= 0 ? s + 90 : -1);
        const overlaps = (bs, be) => s >= 0 && bs >= 0 && s < be && bs < e;
        const items = [
          ...games.filter(g => g.id !== v.id && g.date === v.date && g.fieldId === v.fieldId)
            .map(g => { const bs = timeToMin(g.time), be = g.endTime ? timeToMin(g.endTime) : (bs >= 0 ? bs + 90 : -1);
              return { label:`${g.homeTeamName || "?"} vs ${g.awayTeamName || "?"}`,
                       when:`${g.time || "?"}${g.endTime ? `–${g.endTime}` : ""}`, hit: overlaps(bs, be) }; }),
          ...practices.filter(p => p.date === v.date && p.fieldId === v.fieldId)
            .map(p => { const bs = timeToMin(p.time);
              const be = p.endTime ? timeToMin(p.endTime) : (bs >= 0 ? bs + 60 : -1);
              return { label:`${p.teamName || "Team"} practice`, when:`${p.time || "?"}${p.endTime ? `–${p.endTime}` : ""}`, hit: overlaps(bs, be) }; }),
          ...blocked.filter(b => b.date === v.date && b.fieldId === v.fieldId)
            .map(b => { const bs = b.startTime ? timeToMin(b.startTime) : 0, be = b.endTime ? timeToMin(b.endTime) : 1440;
              return { label: b.reason || "Field blocked", when: b.startTime ? `${b.startTime}–${b.endTime || ""}` : "all day", hit: overlaps(bs, be) }; }),
        ];
        if (!items.length) return null;
        const hits = items.some(i => i.hit);
        return (
          <div style={{ background: hits ? "#FDF0F4" : "#FFF8E6",
            border: `1.5px solid ${hits ? "#D02350" : "#F59E0B"}`,
            borderRadius: "var(--r-sm)", padding: "10px 12px", fontSize: 12.5 }}>
            <div style={{ fontWeight: 700, color: hits ? "#D02350" : "#92400E", marginBottom: 4 }}>
              {hits ? "⚠ Time conflict on this field" : "This field already has bookings that day"}
            </div>
            {items.map((i, ix) => (
              <div key={ix} style={{ color: i.hit ? "#D02350" : C.sub, fontWeight: i.hit ? 600 : 400 }}>
                {i.when} — {i.label}
              </div>
            ))}
          </div>
        );
      })()}

      <div>
        <Label>HOME TEAM</Label>
        <select value={v.homeTeamId} onChange={e=>pickHome(e.target.value)}
          style={{ ...inp, width:"100%", marginTop:6, background:C.white }}>
          <option value="">— Select home team —</option>
          {teams.map(t => <option key={t.id} value={t.id}>{t.name} ({t.ageGroup})</option>)}
        </select>
      </div>

      <div>
        <Label>OPPONENT</Label>
        <div style={{ display:"flex", gap:6, margin:"6px 0" }}>
          <button onClick={()=>setAwayMode("roster")} style={chip(awayMode==="roster")}>From roster</button>
          <button onClick={()=>setAwayMode("text")}   style={chip(awayMode==="text")}>External team</button>
        </div>
        {awayMode==="roster" ? (
          <select value={v.awayTeamId} onChange={e=>pickAway(e.target.value)}
            style={{ ...inp, width:"100%", background:C.white }}>
            <option value="">— Select opponent —</option>
            {teams.filter(t=>t.id!==v.homeTeamId).map(t => <option key={t.id} value={t.id}>{t.name} ({t.ageGroup})</option>)}
          </select>
        ) : (
          <input value={v.awayTeamName} placeholder="Opponent name (e.g. Lakeside United)"
            onChange={e=>setV(s=>({ ...s, awayTeamId:"", awayTeamName:e.target.value }))}
            style={{ ...inp, width:"100%" }} />
        )}
      </div>

      <div style={{ display:"flex", gap:10 }}>
        <div style={{ flex:1 }}>
          <Label>FIELD</Label>
          <select value={v.fieldId} onChange={e=>set("fieldId",e.target.value)}
            style={{ ...inp, width:"100%", marginTop:6, background:C.white }}>
            <option value="">— Select field —</option>
            {fields.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </div>
        <div style={{ width:140 }}>
          <Label>AGE GROUP</Label>
          <select value={v.ageGroup} onChange={e=>set("ageGroup",e.target.value)}
            style={{ ...inp, width:"100%", marginTop:6, background:C.white }}>
            {ageGroups.map(ag => <option key={ag} value={ag}>{ag}</option>)}
          </select>
        </div>
      </div>

      <div style={{ display:"flex", gap:10, marginTop:4 }}>
        <Btn onClick={() => valid && onSave(v)} full disabled={!valid}>Save Game</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
    </div>
  );
}

/* Convert stored display time ("6:00 PM") <-> 24h input value ("18:00") */
function to24(t) {
  const m = timeToMin(t);
  if (m < 0) return "";
  return `${String(Math.floor(m/60)).padStart(2,"0")}:${String(m%60).padStart(2,"0")}`;
}
function from24(hhmm) {
  if (!hhmm) return "";
  const [h,mn] = hhmm.split(":").map(Number);
  return minToTime(h*60+mn);
}

/* ═══════════════════════════════════════════════════════════
   SCHEDULE GENERATOR
═══════════════════════════════════════════════════════════ */
function ScheduleGenerator({ teams, fields, games, practices = [], blocked = [], allGames = null, allPractices = null, upGames, onDone, activeLeague, activeLeagueId, user = null }) {
  const leagueAGs = activeLeague?.ageGroups || AGE_GROUPS;
  const fmtMap    = getFormatMap(activeLeague);

  const [ageGroup,      setAgeGroup]      = useState(leagueAGs[0] || "U6");
  const [startDate,     setStartDate]     = useState("");
  const [endDate,       setEndDate]       = useState("");
  const [gamesPerTeam,  setGamesPerTeam]  = useState(8);
  const [days,          setDays]          = useState([6]);
  const [slots,      setSlots]      = useState(["9:00 AM","10:30 AM","12:00 PM"]);
  const [skipDates,  setSkipDates]  = useState([]);   // league-scoped: this run only, no blocks involved
  const [newSkip,    setNewSkip]    = useState("");
  const [newSlot,    setNewSlot]    = useState("");
  const [preview,    setPreview]    = useState(null);
  const [err,        setErr]        = useState("");
  const [saved,      setSaved]      = useState(false);

  const groupTeams = teams.filter(t => t.ageGroup === ageGroup);
  const format     = fmtMap[ageGroup] || ageGroup;
  const isFutsalLg = activeLeague?.sport === "futsal";
  const formatFields = (isFutsalLg
    ? fields.filter(f => f.types?.includes("gym") || f.isGym)
    : fields.filter(f => f.types.includes(format)))
    .slice().sort((a, b) => (a.location || "").localeCompare(b.location || "") || a.name.localeCompare(b.name));
  // Manual field selection: exclusion set, so default is "all compatible fields on"
  // and stale ids from other formats are harmlessly ignored.
  const [exclFields, setExclFields] = useState(() => new Set());
  const toggleField = (id) => setExclFields(prev => {
    const nx = new Set(prev);
    nx.has(id) ? nx.delete(id) : nx.add(id);
    return nx;
  });

  const generate = () => {
    setErr(""); setSaved(false); setConflictAck(false);
    if (!startDate || !endDate)   { setErr("Select a start and end date."); return; }
    if (new Date(endDate) < new Date(startDate)) { setErr("End date must be after start date."); return; }
    if (groupTeams.length < 2)    { setErr(`Need at least 2 ${ageGroup} teams to generate a schedule.`); return; }
    if (!days.length)             { setErr("Select at least one game day."); return; }
    if (!slots.length)            { setErr("Add at least one time slot."); return; }

    if (!formatFields.length) {
      setErr(isFutsalLg
        ? `No gyms configured. Add gym venues in the Fields tab first.`
        : `No fields support ${format} for ${ageGroup}. Add compatible fields first.`);
      return;
    }
    const compatFields = formatFields.filter(f => !exclFields.has(f.id));
    if (!compatFields.length) {
      setErr("All compatible fields are turned off below — turn at least one back on.");
      return;
    }

    const baseRounds = roundRobin(groupTeams);
    // Build exactly gamesPerTeam rounds, cycling passes and flipping home/away each pass
    const allRounds = [];
    let pass = 0;
    while (allRounds.length < gamesPerTeam) {
      const remaining = gamesPerTeam - allRounds.length;
      const slice = baseRounds.slice(0, remaining);
      if (pass % 2 === 0) allRounds.push(...slice);
      else allRounds.push(...slice.map(r => r.map(([h,a]) => [a,h])));
      pass++;
      if (!baseRounds.length) break;
    }

    const allDatesRaw = gameDates(startDate, endDate, days);
    const skipSet   = new Set(skipDates);
    const allDates  = allDatesRaw.filter(d => !skipSet.has(d));
    const userSkipped = allDatesRaw.length - allDates.length;
    if (!allDates.length) {
      setErr(allDatesRaw.length
        ? "Every game date in the range is in your skip list — remove some skip dates."
        : "No valid game dates in selected range for chosen day(s).");
      return;
    }

    // ── Block/booking avoidance ──────────────────────────────
    // For each date, find every OPEN (slot, field) combo, scanning blocks and
    // existing games/practices across ALL leagues. Fully-blocked dates
    // (holidays, tournament weekends) are skipped entirely.
    const scanG = allGames || games, scanP = allPractices || practices;
    const openCombos = (d) => {
      const out = [];
      slots.forEach(tm => compatFields.forEach(f => {
        if (!findFieldConflicts({ fieldId: f.id, date: d, time: tm }, scanG, scanP, blocked, 90).length)
          out.push({ f, tm });
      }));
      return out;
    };
    const dateCombos = allDates.map(d => ({ d, combos: openCombos(d) }));
    const skippedDates = dateCombos.filter(x => !x.combos.length).map(x => x.d);
    const usable = dateCombos.filter(x => x.combos.length);
    if (!usable.length) { setErr("Every date in the range is fully blocked or booked."); return; }

    const newGames = [], tightDates = [];
    for (let dIdx = 0; dIdx < Math.min(usable.length, allRounds.length); dIdx++) {
      const { d, combos } = usable[dIdx];
      allRounds[dIdx].forEach(([home, away], gi) => {
        const c = combos[gi];   // next open field+slot, fields filled per slot
        if (!c) tightDates.push(d);
        const f  = c ? c.f  : compatFields[gi % compatFields.length];
        const tm = c ? c.tm : slots[Math.floor(gi / compatFields.length) % slots.length];
        newGames.push({
          id:           uid(),
          homeTeamId:   home.id,   homeTeamName: home.name,
          awayTeamId:   away.id,   awayTeamName: away.name,
          fieldId:      f.id,      fieldName:    f.name,
          date:         d,         time:         tm,
          ageGroup,     status:"scheduled",
          leagueId:     activeLeagueId,
          createdBy:    user?.name || "",
        });
      });
    }
    setPreview(newGames);

    const notes = [];
    if (userSkipped)
      notes.push(`excluded ${userSkipped} skip date${userSkipped > 1 ? "s" : ""} for this league (${skipDates.filter(d => allDatesRaw.includes(d)).join(", ")})`);
    if (skippedDates.length)
      notes.push(`skipped ${skippedDates.length} fully blocked/booked date${skippedDates.length>1?"s":""} (${skippedDates.join(", ")})`);
    if (usable.length < gamesPerTeam)
      notes.push(`only ${usable.length} open dates for ${gamesPerTeam} games/team — extend the range or reduce games per team`);
    if (tightDates.length)
      notes.push(`${[...new Set(tightDates)].join(", ")}: more games than open field/slot combos — overflow placed on busy slots and will be flagged at save`);
    setErr(notes.length ? "Note: " + notes.join(" · ") : "");
  };

  const [conflictAck, setConflictAck] = useState(false);
  const confirm = async () => {
    if (!conflictAck) {
      const clashes = [];
      const seenSlot = new Set();
      preview.forEach(g => {
        const key = `${g.date}|${g.fieldId}|${g.time}`;
        if (seenSlot.has(key))
          clashes.push(`${g.date} ${g.time} on ${fields.find(f=>f.id===g.fieldId)?.name || "field"} — two generated games share this slot`);
        seenSlot.add(key);
        const c = findFieldConflicts(g, allGames || games, allPractices || practices, blocked);
        if (c.length) clashes.push(`${g.date} ${g.time} on ${fields.find(f=>f.id===g.fieldId)?.name || "field"} — ${c[0]}`);
      });
      if (clashes.length) {
        setConflictAck(true);
        setErr(`⚠ ${clashes.length} generated game${clashes.length>1?"s":""} clash with existing bookings (games, practices, or blocks): ` +
          clashes.slice(0,3).join(" · ") + (clashes.length>3 ? ` · +${clashes.length-3} more` : "") +
          ". Adjust dates/slots/fields, or click Save again to create them anyway.");
        return;
      }
    }
    await upGames([...games, ...preview]);
    setSaved(true);
    setTimeout(onDone, 1200);
  };

  const toggleDay = d => setDays(p => p.includes(d) ? p.filter(x=>x!==d) : [...p,d]);
  const totalGames     = groupTeams.length > 1
    ? (groupTeams.length % 2 === 0 ? groupTeams.length/2 : Math.floor(groupTeams.length/2)) * gamesPerTeam
    : 0;

  return (
    <div>
      <PageHeader title="Schedule Generator"
        subtitle={`${activeLeague?.name||"League"} · auto-build round-robin schedules`} />
      <div style={{ display:"grid", gridTemplateColumns:"340px 1fr", gap:20, alignItems:"start" }}>

        <div style={{ background:C.white, borderRadius:12, padding:22, border:`1px solid ${C.border}` }}>
          <SectionLabel>AGE GROUP</SectionLabel>
          <div style={{ display:"flex", gap:8, marginBottom:16, flexWrap:"wrap" }}>
            {leagueAGs.map(g => (
              <button key={g} onClick={() => { setAgeGroup(g); setPreview(null); setSaved(false); }} style={{
                padding:"8px 14px", border:`1px solid ${ageGroup===g?C.red:C.border}`,
                background:ageGroup===g?C.red:C.white, color:ageGroup===g?C.white:C.sub,
                borderRadius:8, fontSize:13, fontWeight:700, cursor:"pointer"
              }}>{g}</button>
            ))}
          </div>
          <div style={{ fontSize:12, color:C.muted, marginBottom:18, padding:"8px 10px",
            background:C.bg, borderRadius:8 }}>
            {groupTeams.length} teams · {format} format · {totalGames} total games
          </div>

          <div style={{ marginBottom:16 }}>
            <SectionLabel>GAMES PER TEAM THIS SEASON</SectionLabel>
            <div style={{ display:"flex", gap:6, marginTop:8, flexWrap:"wrap" }}>
              {[6,7,8,9,10].map(n => (
                <button key={n} onClick={() => { setGamesPerTeam(n); setPreview(null); }} style={{
                  flex:1, padding:"9px", border:`1px solid ${gamesPerTeam===n?C.red:C.border}`,
                  background:gamesPerTeam===n?C.red:C.white, color:gamesPerTeam===n?C.white:C.sub,
                  borderRadius:8, fontSize:14, fontWeight:700, cursor:"pointer"
                }}>{n}</button>
              ))}
            </div>
            <div style={{ fontSize:11, color:C.muted, marginTop:6 }}>
              Each team plays {gamesPerTeam} games · {totalGames} games on the schedule
            </div>
          </div>

          <FInput label="Season Start" type="date" value={startDate}
            onChange={e=>{setStartDate(e.target.value);setPreview(null);}} />
          <div style={{ marginTop:12 }}>
            <FInput label="Season End" type="date" value={endDate}
              onChange={e=>{setEndDate(e.target.value);setPreview(null);}} />
          </div>

          <div style={{ marginTop:16 }}>
            <SectionLabel>GAME DAYS</SectionLabel>
            <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:8 }}>
              {DAY_LABELS.map((d,i) => (
                <button key={d} onClick={() => toggleDay(i)} style={{
                  padding:"6px 10px", borderRadius:8, fontSize:12, fontWeight:700, cursor:"pointer",
                  border:`1px solid ${days.includes(i)?C.red:C.border}`,
                  background:days.includes(i)?C.red:C.white,
                  color:days.includes(i)?C.white:C.sub
                }}>{d}</button>
              ))}
            </div>
          </div>

          <div style={{ marginTop:16 }}>
            <SectionLabel>SKIP DATES (THIS LEAGUE ONLY — NO GAMES ON THESE DAYS)</SectionLabel>
            <div style={{ marginBottom:16 }}>
              <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                <input type="date" value={newSkip} onChange={e => setNewSkip(e.target.value)}
                  style={{ padding:"8px 10px", borderRadius:9, border:`1px solid ${C.border}`,
                    fontSize:13, fontFamily:"var(--font-body)" }} />
                <Btn outline onClick={() => {
                  if (newSkip && !skipDates.includes(newSkip)) setSkipDates(p => [...p, newSkip].sort());
                  setNewSkip("");
                }}>Add</Btn>
              </div>
              {skipDates.length > 0 && (
                <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:8 }}>
                  {skipDates.map(d => (
                    <span key={d} style={{ display:"inline-flex", alignItems:"center", gap:6,
                      padding:"5px 10px", borderRadius:8, fontSize:12, fontWeight:700,
                      background:"#FDF0F4", color:C.red, border:`1px solid ${C.red}` }}>
                      {d}
                      <button onClick={() => setSkipDates(p => p.filter(x => x !== d))}
                        style={{ border:"none", background:"none", color:C.red, cursor:"pointer",
                          fontSize:13, fontWeight:800, padding:0, lineHeight:1 }}>✕</button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <SectionLabel>FIELDS TO USE</SectionLabel>
            <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginBottom:16 }}>
              {formatFields.length === 0 && (
                <span style={{ fontSize:12.5, color:C.muted }}>
                  No {isFutsalLg ? "gyms" : `${format} fields`} configured yet.</span>
              )}
              {formatFields.map(f => {
                const on = !exclFields.has(f.id);
                return (
                  <button key={f.id} type="button" onClick={() => toggleField(f.id)}
                    title={f.location || ""}
                    style={{ padding:"7px 13px", borderRadius:9, fontSize:12.5, fontWeight:700,
                      cursor:"pointer", border:`1.5px solid ${on ? C.red : C.border}`,
                      background: on ? C.red : C.white, color: on ? C.white : C.sub }}>
                    {on ? "✓ " : ""}{f.name}
                  </button>
                );
              })}
            </div>
            <SectionLabel>TIME SLOTS</SectionLabel>
            <div style={{ marginTop:8, marginBottom:8 }}>
              {slots.map((s,i) => (
                <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                  fontSize:13, color:C.text, padding:"5px 8px", borderBottom:`1px solid ${C.border}` }}>
                  {s}
                  <button onClick={() => setSlots(p => p.filter((_,j)=>j!==i))} style={{
                    color:C.danger, background:"none", border:"none", cursor:"pointer", fontSize:14 }}>✕</button>
                </div>
              ))}
            </div>
            <div style={{ display:"flex", gap:8 }}>
              <input value={newSlot} onChange={e=>setNewSlot(e.target.value)}
                onKeyDown={e=>e.key==="Enter"&&newSlot&&!slots.includes(newSlot)&&(setSlots(p=>[...p,newSlot]),setNewSlot(""))}
                placeholder="e.g. 9:00 AM"
                style={{ flex:1, padding:"7px 10px", border:`1px solid ${C.border}`,
                  borderRadius:8, fontSize:13, outline:"none", fontFamily:"var(--font-body)" }} />
              <button onClick={() => { if(newSlot&&!slots.includes(newSlot)){setSlots(p=>[...p,newSlot]);setNewSlot("");} }} style={{
                padding:"7px 14px", background:C.red, color:C.white, border:"none",
                borderRadius:8, cursor:"pointer", fontSize:13, fontWeight:600 }}>＋</button>
            </div>
          </div>

          {err && (
            <div style={{ marginTop:14, padding:"10px 12px", background:"#FEF2F2",
              border:"1px solid #FCA5A5", borderRadius:8, fontSize:12, color:C.danger }}>{err}</div>
          )}

          <button onClick={generate} style={{ width:"100%", marginTop:16, padding:"12px",
            background:C.navy, color:C.white, border:"none", borderRadius:10,
            fontSize:15, fontWeight:700, fontFamily:"var(--font-display)", letterSpacing:1,
            cursor:"pointer", boxShadow:"0 4px 12px rgba(13,27,42,0.3)" }}>
            PREVIEW SCHEDULE
          </button>
        </div>

        <div>
          {saved ? (
            <div style={{ background:"#DCFCE7", border:`1px solid ${C.success}`, borderRadius:12,
              padding:40, textAlign:"center" }}>
              <div style={{ display:"flex", justifyContent:"center", marginBottom:12 }}><Icon name="circle-check" size={40} color={C.success} /></div>
              <div style={{ fontFamily:"var(--font-display)", fontSize:22, color:C.success }}>SCHEDULE SAVED!</div>
              <div style={{ color:C.sub, marginTop:8 }}>Redirecting to Schedule view…</div>
            </div>
          ) : !preview ? (
            <div style={{ background:C.white, borderRadius:12, border:`2px dashed ${C.border}`,
              padding:60, textAlign:"center" }}>
              <div style={{ display:"flex", justifyContent:"center", marginBottom:16 }}><Icon name="bolt" size={44} color={C.muted} /></div>
              <div style={{ fontFamily:"var(--font-display)", fontSize:22, color:C.navy, marginBottom:8 }}>
                READY TO GENERATE
              </div>
              <div style={{ fontSize:14, color:C.muted }}>
                Configure your season settings on the left, then preview your schedule.
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:14 }}>
                <div>
                  <div style={{ fontFamily:"var(--font-display)", fontSize:20, color:C.navy }}>
                    {ageGroup} PREVIEW — {preview.length} GAMES · {gamesPerTeam} GAMES/TEAM
                  </div>
                  <div style={{ fontSize:13, color:C.muted, marginTop:2 }}>
                    {new Set(preview.map(g=>g.date)).size} game days · {fields.filter(f=>f.types.includes(format)).length} compatible fields
                  </div>
                </div>
                <div style={{ display:"flex", gap:8 }}>
                  <Btn onClick={() => { setPreview(null); setConflictAck(false); }} outline>← Revise</Btn>
                  <Btn onClick={confirm}>Confirm & Save</Btn>
                </div>
              </div>
              <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`,
                overflow:"hidden", maxHeight:520, overflowY:"auto" }}>
                <table style={{ width:"100%", borderCollapse:"collapse" }}>
                  <thead style={{ position:"sticky", top:0 }}>
                    <tr style={{ background:C.navy }}>
                      {["#","Date","Time","Home","Away","Field"].map(h => (
                        <th key={h} style={{ padding:"10px 14px", textAlign:"left",
                          fontSize:10, fontWeight:700, color:"rgba(255,255,255,0.55)", letterSpacing:0.8 }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((g,i) => (
                      <tr key={g.id} style={{ borderBottom:`1px solid ${C.border}`, background:i%2===0?C.white:"#FAFBFC" }}>
                        <td style={{ padding:"9px 14px", fontSize:12, color:C.muted }}>{i+1}</td>
                        <td style={{ padding:"9px 14px", fontSize:13, fontWeight:600, color:C.text }}>
                          {new Date(g.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})}
                        </td>
                        <td style={{ padding:"9px 14px", fontSize:13, color:C.sub }}>{fmtTime(g.time)}</td>
                        <td style={{ padding:"9px 14px", fontSize:13, fontWeight:500 }}>{g.homeTeamName}</td>
                        <td style={{ padding:"9px 14px", fontSize:13, color:C.sub }}>vs {g.awayTeamName}</td>
                        <td style={{ padding:"9px 14px", fontSize:13, color:C.muted }}>{g.fieldName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   COACH DASHBOARD
═══════════════════════════════════════════════════════════ */
function CoachDashboard({ user, teams, fields, games, blocked, practices, upPractices,
                          requests, upRequests, onLogout }) {
  const [tab, setTab] = useState("schedule");
  const team       = teams.find(t => t.id === user.teamId);
  const myGames    = games
    .filter(g => g.homeTeamId===user.teamId || g.awayTeamId===user.teamId)
    .sort((a,b) => a.date.localeCompare(b.date));
  const myPractices = practices
    .filter(p => p.teamId === user.teamId)
    .sort((a,b) => a.date.localeCompare(b.date));
  const upcoming  = myGames.filter(g => new Date(g.date+"T23:59:59") >= new Date());
  const past      = myGames.filter(g => new Date(g.date+"T23:59:59") <  new Date());
  const upcomingP = myPractices.filter(p => new Date(p.date+"T23:59:59") >= new Date());

  return (
    <div className="csc-shell" style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      <div className="csc-rail" style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <Logo size={38} />
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:600, fontSize:13, lineHeight:1.3 }}>
                {team?.name||"My Team"}
              </div>
              <div style={{ color:"var(--ink-faint)", fontSize:10.5, fontWeight:700, letterSpacing:1, marginTop:3 }}>
                {team?.ageGroup} · COACH
              </div>
            </div>
          </div>
        </div>
        <nav className="csc-nav" style={{ flex:1, padding:"14px 10px" }}>
          {[
            {id:"schedule",  icon:"ti-calendar", label:"My Schedule"},
            {id:"practices", icon:"ti-clipboard-list", label:"Practices"},
            {id:"fields",    icon:"ti-map-pin", label:"Field Calendar"},
          ].map(n => (
            <button key={n.id} onClick={() => setTab(n.id)} style={{
              width:"100%", display:"flex", alignItems:"center", gap:10, padding:"10px 12px",
              background:tab===n.id?C.red:"transparent", color:tab===n.id?C.white:"var(--ink-2)",
              border:"none", borderRadius:8, fontSize:14, fontWeight:500, cursor:"pointer",
              marginBottom:3, textAlign:"left", transition:"all 0.15s",
              boxShadow:tab===n.id?"0 2px 8px rgba(200,16,46,0.4)":"none"
            }}><Icon name={n.icon.replace("ti-","")} size={16} />{n.label}</button>
          ))}
        </nav>
        <div style={{ padding:"14px", borderTop:"1px solid var(--line)",
          borderBottom:"1px solid var(--line)" }}>
          {[
            ["Upcoming games", upcoming.length],
            ["Practices",      upcomingP.length],
            ["Past games",     past.length],
          ].map(([l,v]) => (
            <div key={l} style={{ display:"flex", justifyContent:"space-between", padding:"3px 0", fontSize:12 }}>
              <span style={{ color:"var(--ink-faint)" }}>{l}</span>
              <span style={{ color:"var(--ink)", fontWeight:600 }}>{v}</span>
            </div>
          ))}
        </div>
        <div style={{ padding:"12px 10px" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:C.white, color:"var(--ink-2)",
            border:"none", borderRadius:8, fontSize:13, cursor:"pointer" }}>← Sign Out</button>
        </div>
      </div>

      <div className="csc-main" style={{ flex:1, overflow:"auto", padding:28 }}>
        {tab==="schedule" && (
          <div>
            <PageHeader title={team?.name||"My Schedule"}
              subtitle={`${upcoming.length} upcoming · ${past.length} completed`} />
            {myGames.length===0
              ? <EmptyState icon="ti-calendar" msg="No games scheduled for your team yet. Check back soon!" />
              : (
                <div>
                  {upcoming.length > 0 && (
                    <div style={{ marginBottom:28 }}>
                      <SectionLabel style={{ marginBottom:12 }}>UPCOMING GAMES</SectionLabel>
                      <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:10 }}>
                        {upcoming.map(g => <GameCard key={g.id} game={g} teamId={user.teamId} blocked={blocked} />)}
                      </div>
                    </div>
                  )}
                  {past.length > 0 && (
                    <div>
                      <SectionLabel style={{ marginBottom:12 }}>PAST GAMES</SectionLabel>
                      <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:10, opacity:0.6 }}>
                        {past.map(g => <GameCard key={g.id} game={g} teamId={user.teamId} past blocked={blocked} />)}
                      </div>
                    </div>
                  )}
                </div>
              )
            }
          </div>
        )}
        {tab==="practices" && (
          <PracticesCoach
            user={user} team={team} practices={myPractices} allPractices={practices}
            fields={fields} blocked={blocked} games={games}
            upPractices={upPractices} requests={requests} upRequests={upRequests} />
        )}
        {tab==="fields" && (
          <FieldCalendarView fields={fields} blocked={blocked} games={games} practices={practices} />
        )}
      </div>
    </div>
  );
}

function GameCard({ game, teamId, past, blocked = [] }) {
  const closed = isFieldClosed(game, blocked);
  const isHome = game.homeTeamId === teamId;
  const opp    = isHome ? game.awayTeamName : game.homeTeamName;
  const d      = new Date(game.date+"T12:00:00");
  const sColor = game.status==="scheduled"?C.success:game.status==="rescheduled"?C.warn:C.danger;
  return (
    <div style={{ background:C.white, borderRadius:12, padding:"16px 20px",
      border:`1px solid ${C.border}`, display:"flex", alignItems:"center", gap:16,
      boxShadow:"0 1px 4px rgba(0,0,0,0.04)" }}>
      <div style={{ textAlign:"center", minWidth:52, flexShrink:0 }}>
        <div style={{ fontFamily:"var(--font-display)", fontSize:26, color:C.navy, lineHeight:1 }}>{d.getDate()}</div>
        <div style={{ fontSize:11, fontWeight:700, color:C.muted, textTransform:"uppercase" }}>
          {d.toLocaleDateString("en-US",{month:"short"})}
        </div>
        <div style={{ fontSize:10, color:C.muted }}>
          {d.toLocaleDateString("en-US",{weekday:"short"})}
        </div>
      </div>
      <div style={{ width:3, height:44, background:C.red, borderRadius:3, flexShrink:0 }} />
      <div style={{ flex:1 }}>
        <div style={{ fontWeight:700, fontSize:15, color:C.text }}>
          {isHome ? "Home" : "Away"} vs <span style={{ color:C.red }}>{opp}</span>
        </div>
        <div style={{ fontSize:13, color:C.muted, marginTop:3 }}>
          {fmtTime(game.time)} &nbsp;·&nbsp; {game.fieldName}
          {closed && <span style={{ marginLeft:8 }}><ClosedBadge /></span>}
        </div>
      </div>
      <div style={{ textAlign:"right", flexShrink:0 }}>
        <span style={{ fontSize:11, padding:"4px 10px", borderRadius:12,
          background:`${sColor}18`, color:sColor, fontWeight:700, textTransform:"capitalize",
          display:"block" }}>{game.status}</span>
        <span style={{ fontSize:11, color:C.muted, marginTop:4, display:"block" }}>{game.ageGroup}</span>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   FIELD CALENDAR (shared read-only view)
═══════════════════════════════════════════════════════════ */
function FieldCalendarView({ fields, blocked, games, practices = [] }) {
  const [groupBy, setGroupBy] = useState("type");   // coaches think in formats first
  const grouped = (() => {
    if (groupBy === "type") {
      const typeSort = (a, b) => {
        const na = parseInt(a), nb = parseInt(b);
        if (!isNaN(na) && !isNaN(nb)) return na - nb;
        if (!isNaN(na)) return -1;
        if (!isNaN(nb)) return 1;
        return a.localeCompare(b);
      };
      const allTypes = [...new Set(fields.flatMap(f => f.types || []))].sort(typeSort);
      return allTypes.flatMap(tp => {
        const flds = fields.filter(f => (f.types || []).includes(tp))
          .slice().sort((a, b) => a.name.localeCompare(b.name));
        return [{ _header: true, loc: `${tp} fields`, count: flds.length },
                ...flds.map(f => ({ ...f, _gkey: `${tp}:${f.id}` }))];
      });
    }
    const by = {};
    fields.forEach(f => { const k = f.location || "Other"; (by[k] = by[k] || []).push(f); });
    return Object.keys(by).sort().flatMap(loc => [
      { _header: true, loc, count: by[loc].length },
      ...by[loc].slice().sort((a, b) => a.name.localeCompare(b.name)),
    ]);
  })();
  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const dayGames     = games.filter(g => g.date===date);
  const dayPractices = practices.filter(p => p.date===date);
  const dayBlocked   = blocked.filter(b => b.date===date);

  return (
    <div>
      <PageHeader title="Field Calendar" subtitle="Daily field availability at a glance"
        action={
          <div style={{ display:"flex", background:C.bg, borderRadius:9, padding:3, border:`1px solid ${C.border}` }}>
            {[["type","By type"],["location","By location"]].map(([v,l]) => (
              <button key={v} onClick={() => setGroupBy(v)} style={{
                padding:"6px 13px", borderRadius:7, border:"none", cursor:"pointer",
                fontSize:13, fontWeight:600, fontFamily:"var(--font-body)",
                background: groupBy===v ? C.white : "transparent",
                color: groupBy===v ? C.red : C.sub,
                boxShadow: groupBy===v ? "var(--sticker-sm)" : "none" }}>{l}</button>
            ))}
          </div>
        } />
      <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:24,
        background:C.white, padding:"14px 18px", borderRadius:10, border:`1px solid ${C.border}` }}>
        <span style={{ fontSize:13, fontWeight:600, color:C.text }}>Viewing:</span>
        <input type="date" value={date} onChange={e=>setDate(e.target.value)}
          style={{ padding:"7px 12px", border:`1px solid ${C.border}`, borderRadius:8,
            fontSize:14, fontFamily:"var(--font-body)", outline:"none" }} />
        <span style={{ fontSize:14, color:C.sub }}>
          {new Date(date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric"})}
        </span>
        <div style={{ marginLeft:"auto", display:"flex", gap:12, fontSize:12 }}>
          {[["#3B6D11","Open"],["#C8102E","Game"],["#185FA5","Practice"],["#888780","Blocked"]].map(([color,label]) => (
            <span key={label} style={{ display:"flex", alignItems:"center", gap:5, color:C.muted }}>
              <span style={{ width:8, height:8, borderRadius:"50%", background:color, flexShrink:0 }} />
              {label}
            </span>
          ))}
        </div>
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))", gap:12 }}>
        {grouped.map(item => {
          if (item._header) return (
            <div key={"h-" + item.loc} style={{ gridColumn:"1 / -1", display:"flex", alignItems:"center",
              gap:10, marginTop:8, borderBottom:`1.5px solid ${C.border}`, paddingBottom:8 }}>
              <span style={{ fontFamily:"var(--font-display)", fontWeight:700, fontSize:17, color:"var(--ink)" }}>
                {item.loc}</span>
              <span className="csc-tag" style={{ fontSize:10.5 }}>{item.count} field{item.count!==1?"s":""}</span>
            </div>
          );
          const field = item;
          const cap        = field.practiceCapacity ?? 2;
          const fBlocks    = dayBlocked.filter(b => b.fieldId===field.id);
          const isFullDay  = fBlocks.some(b => b.type==="full" || !b.startTime);
          const gameBlocks = fBlocks.filter(b => (b.eventType==="game"||b.eventType==="unavailable") && b.type==="window");
          const pracBlocks = fBlocks.filter(b => b.eventType==="practice" && b.type==="window");
          const fWindows   = fBlocks.filter(b => !b.eventType && b.type==="window" && b.startTime);
          const fGames     = dayGames.filter(g => g.fieldId===field.id);
          const fPractices = dayPractices.filter(p => p.fieldId===field.id);
          const pracSlotsUsed = pracBlocks.length + fPractices.reduce((n, p) => n + (p.fullField ? cap : 1), 0);
          const hasGame    = fGames.length > 0 || gameBlocks.length > 0;

          let borderCol, statusLabel;
          if (isFullDay)                { borderCol=C.danger;
            const rb = fBlocks.find(b => (b.type==="full" || !b.startTime) && b.reason);
            statusLabel = rb?.reason ? `Blocked — ${rb.reason}` : "Blocked all day"; }
          else if (hasGame)             { borderCol=C.warn;      statusLabel="Game scheduled"; }
          else if (fWindows.length)     { borderCol=C.warn;      statusLabel=`${fWindows.length} time block${fWindows.length>1?"s":""}`; }
          else if (pracSlotsUsed >= cap && cap > 0) { borderCol=C.warn; statusLabel=`Full (${pracSlotsUsed}/${cap} slots)`; }
          else if (pracSlotsUsed > 0)   { borderCol="#8B5CF6";   statusLabel=`${pracSlotsUsed}/${cap} slots used`; }
          else                          { borderCol=C.success;   statusLabel="Open"; }

          return (
            <div key={field._gkey || field.id} style={{ background:C.white, borderRadius:12, overflow:"hidden",
              border:`1px solid ${C.border}`, borderTop:`4px solid ${borderCol}` }}>
              <div style={{ padding:"12px 14px" }}>
                <div style={{ fontWeight:700, fontSize:14, color:C.text }}>{field.name}</div>
                <div style={{ fontSize:12, color:C.muted, marginTop:2 }}>{field.location}</div>
                {field.address && (
                  <a href={`https://maps.google.com/?q=${encodeURIComponent(field.address)}`}
                    target="_blank" rel="noreferrer"
                    style={{ fontSize:11, color:"#4F46E5", marginTop:2, display:"block", textDecoration:"none" }}>
                    {field.address}
                  </a>
                )}
                <div style={{ marginTop:8, display:"flex", gap:4, flexWrap:"wrap" }}>
                  {field.types.map(t => (
                    <span key={t} style={{ fontSize:10, padding:"2px 7px", borderRadius:10,
                      background:"#EEF2FF", color:"#4F46E5", fontWeight:600 }}>{t}</span>
                  ))}
                  <span style={{ marginLeft:"auto", fontSize:11, fontWeight:700, color:borderCol }}>{statusLabel}</span>
                </div>
              </div>
              {fWindows.length > 0 && (
                <div style={{ borderTop:`1px solid ${C.border}`, padding:"8px 14px", background:"#FFF1F2" }}>
                  <div style={{ fontSize:10, fontWeight:700, color:C.danger, letterSpacing:0.5, marginBottom:4 }}>BLOCKED WINDOWS</div>
                  {fWindows.map(b => (
                    <div key={b.id} style={{ fontSize:12, color:C.danger, padding:"2px 0" }}>
                      {fmtRange(b.startTime, b.endTime)}{b.reason ? ` · ${b.reason}` : ""}
                    </div>
                  ))}
                </div>
              )}
              {(gameBlocks.length > 0 || fGames.length > 0) && (
                <div style={{ borderTop:`1px solid ${C.border}`, padding:"8px 14px", background:"#FFFBEB" }}>
                  <div style={{ fontSize:10, fontWeight:700, color:C.warn, letterSpacing:0.5, marginBottom:4 }}>GAMES</div>
                  {gameBlocks.map(b => (
                    <div key={b.id} style={{ fontSize:12, color:C.sub, padding:"2px 0" }}>
                      {fmtRange(b.startTime, b.endTime)} · {b.reason}
                    </div>
                  ))}
                  {fGames.map(g => (
                    <div key={g.id} style={{ fontSize:12, color:C.sub, padding:"2px 0" }}>
                      {fmtTime(g.time)} — <strong>{g.homeTeamName}</strong> vs {g.awayTeamName}
                      <span style={{ marginLeft:6, background:C.red, color:"#fff",
                        fontSize:10, padding:"1px 5px", borderRadius:8 }}>{g.ageGroup}</span>
                    </div>
                  ))}
                </div>
              )}
              {(fPractices.length > 0 || pracBlocks.length > 0) && (
                <div style={{ borderTop:`1px solid ${C.border}`, padding:"8px 14px", background:"#F0FDF4" }}>
                  <div style={{ fontSize:10, fontWeight:700, color:C.success, letterSpacing:0.5, marginBottom:4 }}>
                    PRACTICES · {pracSlotsUsed}/{cap} slots used
                    {pracSlotsUsed < cap && <span style={{ color:"#8B5CF6", marginLeft:6, fontWeight:600 }}>· {cap-pracSlotsUsed} still open</span>}
                  </div>
                  {pracBlocks.map(b => (
                    <div key={b.id} style={{ fontSize:12, color:C.sub, padding:"2px 0" }}>
                      {fmtRange(b.startTime, b.endTime)} · <strong>{b.reason}</strong>
                    </div>
                  ))}
                  {fPractices.map(p => (
                    <div key={p.id} style={{ fontSize:12, color:C.sub, padding:"2px 0" }}>
                      {fmtTime(p.time)} · 1 hr — <strong>{p.teamName}</strong>
                      <span style={{ marginLeft:6, background:C.success, color:"#fff",
                        fontSize:10, padding:"1px 5px", borderRadius:8 }}>{p.ageGroup}</span>
                    </div>
                  ))}
                </div>
              )}
              {!isFullDay && !fWindows.length && !hasGame && pracSlotsUsed === 0 && (
                <div style={{ borderTop:`1px solid ${C.border}`, padding:"10px 14px" }}>
                  <div style={{ fontSize:12, color:C.muted }}>No bookings scheduled</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PRACTICES — ADMIN VIEW
═══════════════════════════════════════════════════════════ */
function PracticesAdmin({ practices, teams, fields, upPractices }) {
  const [filterAG, setFilterAG] = useState("All");
  const [search,   setSearch]   = useState("");
  const [confirm,  setConfirm]  = useState(null);

  const filtered = practices
    .filter(p => filterAG==="All" || p.ageGroup===filterAG)
    .filter(p => !search || p.teamName.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b) => a.date !== b.date ? a.date.localeCompare(b.date) : byTime(a, b));

  const del = (p) => {
    setConfirm({
      title: "Remove Practice",
      detail: `${p.teamName||"Practice"}`,
      sub: `${fmtDate(p.date)}${p.time?` · ${fmtTime(p.time)}`:""}`,
      message: "This removes the practice from the schedule and emails the coach a cancellation notice. This can't be undone.",
      confirmLabel: "Yes, remove practice",
      onConfirm: async () => {
        await upPractices(practices.filter(x => x.id!==p.id));
        const team = teams.find(tm => tm.id === p.teamId);
        if (team?.coachEmail) {
          const { subject, html } = buildAlertEmail("cancel", { ...p, _practice: true });
          sendEmail({ to: team.coachEmail, subject, html });
        }
      },
    });
  };

  return (
    <div>
      <PageHeader title="All Practices" subtitle={`${practices.length} practices scheduled across all teams`} />
      <div style={{ display:"flex", gap:8, marginBottom:20, flexWrap:"wrap", alignItems:"center" }}>
        {["All",...AGE_GROUPS].map(g => <Chip key={g} active={filterAG===g} onClick={() => setFilterAG(g)}>{g}</Chip>)}
        <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search teams…"
          style={{ marginLeft:"auto", padding:"7px 14px", border:`1px solid ${C.border}`,
            borderRadius:20, fontSize:13, outline:"none", width:180, fontFamily:"var(--font-body)" }} />
      </div>
      {filtered.length===0
        ? <EmptyState icon="ti-clipboard-list" msg="No practices scheduled yet. Coaches schedule their own practices from their dashboard." />
        : (
          <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`, overflow:"hidden" }}>
            <table style={{ width:"100%", borderCollapse:"collapse" }}>
              <thead>
                <tr style={{ background:C.navy }}>
                  {["Date","Time","Team","Coach","Field","Notes",""].map(h => (
                    <th key={h} style={{ padding:"11px 14px", textAlign:"left",
                      fontSize:10, fontWeight:700, color:"rgba(255,255,255,0.55)", letterSpacing:0.8 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((p,i) => {
                  const isPast = new Date(p.date+"T23:59:59") < new Date();
                  return (
                    <tr key={p.id} style={{ borderBottom:`1px solid ${C.border}`,
                      background:i%2===0?C.white:"#FAFBFC", opacity:isPast?0.55:1 }}>
                      <td style={{ padding:"10px 14px", fontSize:13, fontWeight:600, color:C.text }}>
                        {new Date(p.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})}
                      </td>
                      <td style={{ padding:"10px 14px", fontSize:13, color:C.sub }}>{fmtTime(p.time)}</td>
                      <td style={{ padding:"10px 14px", fontSize:13, color:C.text, fontWeight:500 }}>
                        <span style={{ fontSize:10, background:C.success, color:"#fff",
                          padding:"1px 6px", borderRadius:8, marginRight:6 }}>{p.ageGroup}</span>
                        {p.teamName}
                      </td>
                      <td style={{ padding:"10px 14px", fontSize:13, color:C.muted }}>{p.coachName||"—"}</td>
                      <td style={{ padding:"10px 14px", fontSize:13, color:C.muted }}>{p.fieldName}</td>
                      <td style={{ padding:"10px 14px", fontSize:12, color:C.muted, maxWidth:160,
                        overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.notes||"—"}</td>
                      <td style={{ padding:"10px 14px" }}>
                        <IconBtn onClick={() => del(p)} title="Remove" icon="ti-trash" danger />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      }

      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PRACTICES — COACH VIEW  (now a field request flow)
═══════════════════════════════════════════════════════════ */
function PracticesCoach({ user, team, practices, allPractices, fields, blocked, games,
                          upPractices, requests, upRequests }) {
  const [modal,   setModal]   = useState(null);
  const [confirm, setConfirm] = useState(null);

  const myRequests = requests
    .filter(r => r.teamId === user.teamId)
    .sort((a,b) => (a.createdAt || "").localeCompare(b.createdAt || ""));

  const upcoming = practices.filter(p => new Date(p.date+"T23:59:59") >= new Date());
  const past     = practices.filter(p => new Date(p.date+"T23:59:59") <  new Date());

  const pending  = myRequests.filter(r => r.status === "pending");
  const decided  = myRequests.filter(r => r.status !== "pending");

  const handleSubmit = async (reqIn) => {
    const { repeat, repeatDays, repeatUntil, ...req } = reqIn;
    const dates = (repeat && repeatDays?.length && repeatUntil)
      ? expandWeeklyDates(req.date, repeatUntil, repeatDays).slice(0, 30)   // sanity cap
      : [req.date];
    if (!dates.length) { reportSaveError("No dates match that repeat pattern."); return; }
    if (badTime(req.startTime) || badTime(req.endTime)) {
      reportSaveError(`Couldn't understand the time "${badTime(req.startTime) ? req.startTime : req.endTime}" — use a format like 6:00 PM.`);
      return;
    }
    const stamp = new Date().toISOString();
    const base = {
      ...req,
      startTime:  normTime(req.startTime),
      endTime:    normTime(req.endTime),
      teamId:     user.teamId,
      teamName:   team?.name||"My Team",
      ageGroup:   team?.ageGroup||"",
      coachName:  team?.coachName||user.name,
      coachEmail: user.coachEmail||team?.coachEmail||"",
      leagueId:   team?.leagueId||"",
      status:     "pending",
      createdAt:  stamp,
    };
    const fulls = dates.map(d => ({ ...base, id: uid(), date: d }));
    await upRequests([...requests, ...fulls]);

    // One email to the scheduler covering the whole batch
    const dateList = dates.map(d =>
      new Date(d+"T12:00:00").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"})).join(", ");
    await sendEmail({
      to: SCHED_EMAIL,
      subject: `New Practice Request — ${base.teamName}${dates.length>1?` (${dates.length} dates)`:""}`,
      html: cscEmailBrand("New practice request", `
        <p><strong>Team:</strong> ${base.teamName} (${base.ageGroup})</p>
        <p><strong>Coach:</strong> ${base.coachName}</p>
        <p><strong>Requested Field:</strong> ${base.fieldName}</p>
        <p><strong>${dates.length>1?`Dates (${dates.length})`:"Date"}:</strong> ${dateList}</p>
        <p><strong>Time:</strong> ${fmtTime(base.startTime)} – ${fmtTime(base.endTime)}</p>
        ${base.notes ? `<p><strong>Notes:</strong> ${base.notes}</p>` : ""}
        ${dates.length>1 ? `<p style="color:#5A5358;font-size:13px">Each date is a separate request — approve or suggest alternatives per date.</p>` : ""}
        <p><a href="${window.location.origin}" style="color:#D02350;font-weight:bold">Log in to review &rarr;</a></p>
      `),
    });
    setModal(null);
  };

  const cancelRequest = (r) => {
    setConfirm({
      title: "Cancel Request",
      detail: r.fieldName || "Field request",
      sub: `${fmtDate(r.date)}${r.startTime?` · ${fmtRange(r.startTime, r.endTime)}`:""}`,
      message: "This withdraws your field request. This can't be undone.",
      confirmLabel: "Yes, cancel request",
      onConfirm: () => upRequests(requests.filter(x => x.id !== r.id)),
    });
  };

  const delPractice = (p) => {
    const series = futureSeriesMatches(p, allPractices);
    const extra = series.length - 1;
    setConfirm({
      title: "Delete Practice",
      detail: p.fieldName || "Practice",
      sub: `${fmtDate(p.date)}${p.time?` · ${fmtTime(p.time)}`:""}`,
      message: extra > 0
        ? `This session repeats — ${extra} more matching session${extra>1?"s":""} after this date. Delete just this one, or this and all future ones? Your scheduler is notified either way.`
        : "This removes the confirmed practice and notifies your scheduler. This can't be undone.",
      confirmLabel: "Just this session",
      onConfirm: async () => {
        await upPractices(allPractices.filter(x => x.id !== p.id));
        const { subject, html } = buildAlertEmail("cancel", { ...p, _practice: true });
        sendEmail({ to: SCHED_EMAIL, subject, html });
      },
      ...(extra > 0 ? {
        altLabel: `This + ${extra} future`,
        onAlt: async () => {
          const ids = new Set(series.map(x => x.id));
          await upPractices(allPractices.filter(x => !ids.has(x.id)));
          const { subject, html } = buildSeriesCancelEmail(p, series, p.fieldName);
          sendEmail({ to: SCHED_EMAIL, subject, html });
        },
      } : {}),
    });
  };

  return (
    <div>
      <PageHeader title="Practices & Field Requests"
        subtitle={`${upcoming.length} confirmed · ${pending.length} pending approval`}
        action={<Btn onClick={() => setModal({})}>＋ Request Field</Btn>} />

      {/* Pending requests */}
      {pending.length > 0 && (
        <div style={{ marginBottom:28 }}>
          <SectionLabel style={{ marginBottom:10 }}>AWAITING APPROVAL</SectionLabel>
          <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:10 }}>
            {pending.map(r => (
              <RequestStatusCard key={r.id} req={r} onCancel={() => cancelRequest(r)} />
            ))}
          </div>
        </div>
      )}

      {/* Confirmed practices */}
      {upcoming.length > 0 && (
        <div style={{ marginBottom:28 }}>
          <SectionLabel style={{ marginBottom:10 }}>CONFIRMED PRACTICES</SectionLabel>
          <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:10 }}>
            {upcoming.map(p => (
              <PracticeCard key={p.id} practice={p} onDelete={() => delPractice(p)} blocked={blocked} />
            ))}
          </div>
        </div>
      )}

      {/* Decided requests (denied / alternatives offered) */}
      {decided.filter(r => r.status !== "approved").length > 0 && (
        <div style={{ marginBottom:28 }}>
          <SectionLabel style={{ marginBottom:10 }}>PAST REQUESTS</SectionLabel>
          <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:10, opacity:0.7 }}>
            {decided.filter(r => r.status !== "approved").map(r => (
              <RequestStatusCard key={r.id} req={r} />
            ))}
          </div>
        </div>
      )}

      {past.length > 0 && (
        <div style={{ opacity:0.6 }}>
          <SectionLabel style={{ marginBottom:10 }}>PAST PRACTICES</SectionLabel>
          <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:10 }}>
            {past.map(p => <PracticeCard key={p.id} practice={p} past />)}
          </div>
        </div>
      )}

      {!pending.length && !upcoming.length && !past.length && (
        <div style={{ textAlign:"center", padding:"60px 20px", background:C.white,
          borderRadius:12, border:`2px dashed ${C.border}` }}>
          <div style={{ display:"flex", justifyContent:"center", marginBottom:14 }}><Icon name="clipboard-list" size={44} color={C.muted} /></div>
          <div style={{ fontFamily:"var(--font-display)", fontSize:20, color:C.navy, marginBottom:8 }}>
            NO PRACTICES YET
          </div>
          <div style={{ fontSize:14, color:C.muted, marginBottom:20 }}>
            Submit a field request and the field scheduler will confirm your time.
          </div>
          <Btn onClick={() => setModal({})}>＋ Request a Field</Btn>
        </div>
      )}

      {modal !== null && (
        <Modal title="Request Practice Field" onClose={() => setModal(null)}>
          <FieldRequestForm
            fields={fields} blocked={blocked} games={games} practices={allPractices} requests={requests}
            teamId={user.teamId} onSave={handleSubmit} onClose={() => setModal(null)} />
        </Modal>
      )}

      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

function PracticeCard({ practice: p, onEdit, onDelete, past, blocked = [] }) {
  const closed = isFieldClosed(p, blocked);
  const d = new Date(p.date+"T12:00:00");
  return (
    <div style={{ background:C.white, borderRadius:12, padding:"16px 20px",
      border:`1px solid ${C.border}`, display:"flex", alignItems:"center", gap:16,
      boxShadow:"0 1px 4px rgba(0,0,0,0.04)" }}>
      <div style={{ textAlign:"center", minWidth:52, flexShrink:0 }}>
        <div style={{ fontFamily:"var(--font-display)", fontSize:26, color:C.navy, lineHeight:1 }}>{d.getDate()}</div>
        <div style={{ fontSize:11, fontWeight:700, color:C.muted, textTransform:"uppercase" }}>
          {d.toLocaleDateString("en-US",{month:"short"})}
        </div>
        <div style={{ fontSize:10, color:C.muted }}>{d.toLocaleDateString("en-US",{weekday:"short"})}</div>
      </div>
      <div style={{ width:3, height:44, background:C.success, borderRadius:3, flexShrink:0 }} />
      <div style={{ flex:1 }}>
        <div style={{ fontWeight:700, fontSize:15, color:C.text }}>Practice Session</div>
        <div style={{ fontSize:13, color:C.muted, marginTop:3 }}>
          {fmtTime(p.time)}{p.endTime ? `–${fmtTime(p.endTime)}` : " · 1 hr"} · {p.fieldName}
          {closed && <span style={{ marginLeft:8 }}><ClosedBadge /></span>}
        </div>
        {p.notes && (
          <div style={{ fontSize:12, color:C.sub, marginTop:4, fontStyle:"italic" }}>"{p.notes}"</div>
        )}
      </div>
      {!past && (
        <div style={{ display:"flex", gap:6, flexShrink:0 }}>
          {onEdit && <IconBtn onClick={onEdit} title="Edit" icon="ti-pencil" />}
          <IconBtn onClick={onDelete} title="Delete" icon="ti-trash" danger />
        </div>
      )}
    </div>
  );
}

function expandWeeklyDates(start, until, days) {   // days: 0=Sun … 6=Sat
  const out = [];
  const d = new Date(start + "T12:00:00");
  const end = new Date(until + "T12:00:00");
  while (d <= end && out.length < 60) {   // 60-session safety cap
    if (days.includes(d.getDay())) out.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() + 1);
  }
  return out;
}
/* Future sessions matching this practice's pattern: same team, field, time,
   and weekday, on this date or later. Includes the practice itself. */
function futureSeriesMatches(p, practices = []) {
  const wd = new Date(p.date + "T12:00:00").getDay();
  const pm = timeToMin(p.time);   // canonical minutes — matches "6:00" to "6:00 PM" across legacy rows
  return practices.filter(x =>
    x.teamId === p.teamId && x.fieldId === p.fieldId &&
    (pm >= 0 ? timeToMin(x.time) === pm : x.time === p.time) &&
    x.date >= p.date && new Date(x.date + "T12:00:00").getDay() === wd
  ).sort((a, b) => a.date.localeCompare(b.date));
}
function buildTeamScheduleEmail(team, tGames, fields, leagueName) {
  const fName = id => { const f = fields.find(x => x.id === id); return f ? `${f.name}${f.location ? ` (${f.location})` : ""}` : "TBD"; };
  const fmtD = d => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday:"short", month:"short", day:"numeric" });
  const rows = tGames.map(g => {
    const home = g.homeTeamId === team.id;
    const opp = home ? (g.awayTeamName || "TBD") : (g.homeTeamName || "TBD");
    return `<tr>
      <td style="padding:6px 12px 6px 0;font-size:13px;color:#938C90;white-space:nowrap">${fmtD(g.date)}</td>
      <td style="padding:6px 12px 6px 0;font-size:13px;color:#231F20;white-space:nowrap">${normTime(g.time) || g.time || ""}</td>
      <td style="padding:6px 12px 6px 0;font-size:14px;color:#231F20;font-weight:600">${home ? "vs" : "@"} ${opp}</td>
      <td style="padding:6px 0;font-size:12.5px;color:#938C90">${fName(g.fieldId)}</td></tr>`;
  }).join("");
  const subject = `${team.name} — ${leagueName ? leagueName + " " : ""}Game Schedule (${tGames.length} game${tGames.length !== 1 ? "s" : ""})`;
  const html = cscEmailBrand("Game schedule", `
    <div style="font-size:19px;font-weight:bold;color:#231F20;margin-bottom:4px">${team.name}</div>
    ${leagueName ? `<p style="margin:0 0 14px;color:#938C90;font-size:13px">${leagueName}</p>` : ""}
    <table cellpadding="0" cellspacing="0" style="width:100%">${rows}</table>
    <p style="margin-top:16px;color:#231F20;font-size:13px;line-height:1.6">
      "vs" = your team is home &middot; "@" = away. Any schedule changes will be emailed to you automatically.
      Log in at <a href="https://schedule.cardinalsoccerclub.org" style="color:#D02350;font-weight:bold">schedule.cardinalsoccerclub.org</a>
      for practices and the full calendar.</p>`);
  return { subject, html };
}
function buildSeriesCancelEmail(base, rows, fieldName) {
  const range = `${base.time}${base.endTime ? `–${base.endTime}` : ""}`;
  const subject = `Practices cancelled: ${base.teamName} — ${rows.length} session${rows.length>1?"s":""}`;
  const list = rows.map(r => `<tr><td style="padding:4px 12px 4px 0;font-size:13px;color:#938C90;white-space:nowrap">${r.date}</td>
    <td style="padding:4px 0;font-size:13px;color:#231F20">${range}</td></tr>`).join("");
  const html = cscEmailBrand("Practices cancelled", `
    <div style="font-size:19px;font-weight:bold;color:#231F20;margin-bottom:6px">${base.teamName}</div>
    <p style="margin:0 0 14px;color:#231F20;font-size:14px">${range} &middot; ${fieldName || base.fieldName || ""}</p>
    <p style="margin:0 0 8px;color:#938C90;font-size:12px;font-weight:bold;letter-spacing:1px">CANCELLED SESSIONS</p>
    <table cellpadding="0" cellspacing="0" style="width:100%">${list}</table>`);
  return { subject, html };
}
function buildSeriesEmail(base, rows, skipped, fieldName, shared = []) {
  const range = `${base.time}${base.endTime ? `–${base.endTime}` : ""}`;
  const subject = `Practice schedule: ${base.teamName} — ${rows.length} sessions`;
  const list = rows.map(r => `<tr><td style="padding:4px 0;font-size:13px;color:#231F20">${r.date}</td>
    <td style="padding:4px 0;font-size:13px;color:#938C90">${range}</td></tr>`).join("");
  const html = cscEmailBrand("Practice schedule", `
    <div style="font-size:19px;font-weight:bold;color:#231F20;margin-bottom:6px">${base.teamName}</div>
    <p style="margin:0 0 14px;color:#231F20;font-size:14px">${range} &middot; ${fieldName}</p>
    <table cellpadding="0" cellspacing="0" style="width:100%">${list}</table>
    ${skipped.length ? `<p style="margin:14px 0 0;font-size:12.5px;color:#D02350">
      Skipped (field blocked or game scheduled): ${skipped.map(s => s.date).join(", ")}</p>` : ""}
    ${(shared && shared.length) ? `<p style="margin:10px 0 0;font-size:12.5px;color:#5A5358">
      Shared field (another booking at the same time): ${shared.map(s => s.date).join(", ")}</p>` : ""}
    <p style="margin-top:14px;color:#938C90;font-size:12px">Single sessions may still move — you'll get a notice if one does.</p>`);
  return { subject, html };
}
function pracEnd(time, mins) {
  const s = timeToMin(time);
  if (s < 0) return "";
  const tot = s + (mins || 60);
  return from24(`${String(Math.floor(tot/60)%24).padStart(2,"0")}:${String(tot%60).padStart(2,"0")}`);
}
function PracticeForm({ initial, fields, blocked, games, allPractices, teamId, teams, onSave, onClose }) {
  const [v, setV] = useState({
    date:"", time:"5:00 PM", fieldId:"", fieldName:"", duration:60, notes:"",
    repeat:false, repeatDays:[], repeatUntil:"", ...initial
  });
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));

  const getFieldBlockStatus = (fieldId) => {
    if (!v.date) return { blocked:false, windows:[] };
    const dayBlocks = blocked.filter(b => b.fieldId===fieldId && b.date===v.date);
    const fullDay   = dayBlocks.some(b => b.type==="full" || !b.startTime);
    if (fullDay) return { blocked:true, windows:[] };
    const overlapping = v.time
      ? dayBlocks.filter(b => b.type==="window" && practiceOverlapsBlock(v.time, b, v.duration || 60))
      : [];
    return { blocked:false, windows:overlapping };
  };

  const fieldBusy = (fieldId) => {
    if (!v.date) return [];
    const fGames     = games.filter(g => g.fieldId===fieldId && g.date===v.date);
    const fPractices = allPractices.filter(p => p.fieldId===fieldId && p.date===v.date && p.id!==initial?.id);
    return [...fGames.map(g=>`Game ${fmtTime(g.time)}`), ...fPractices.map(p=>`Practice ${fmtTime(p.time)} ${p.teamName}`)];
  };

  const handleFieldChange = (e) => {
    const f = fields.find(x => x.id===e.target.value);
    setV(p => ({...p, fieldId:e.target.value, fieldName:f?.name||""}));
  };

  const [overrideBlock, setOverrideBlock] = useState(false);
  const blockHit = !!(v.date && v.fieldId) && blocked.some(b => {
    if (b.date !== v.date || b.fieldId !== v.fieldId) return false;
    const s = timeToMin(v.time);
    const bs = b.startTime ? timeToMin(b.startTime) : 0, be = b.endTime ? timeToMin(b.endTime) : 1440;
    return s >= 0 && s < be && bs < s + (v.duration || 60);
  });
  const valid = v.date && v.time && v.fieldId && (!teams || v.teamId)
    && (!blockHit || overrideBlock)
    && (!v.repeat || (v.repeatDays.length && v.repeatUntil));

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      {teams && (
        <div>
          <Label>TEAM</Label>
          <select value={v.teamId||""} onChange={e => {
            const tm = teams.find(x => x.id === e.target.value);
            setV(p => ({ ...p, teamId:e.target.value, teamName:tm?.name||"", ageGroup:tm?.ageGroup||"" }));
          }} style={{ ...inp, width:"100%", marginTop:6, background:C.white }}>
            <option value="">— Select team —</option>
            {teams.map(tm => <option key={tm.id} value={tm.id}>{tm.name} ({tm.ageGroup})</option>)}
          </select>
        </div>
      )}
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
        <FInput label="Date" type="date" value={v.date} onChange={set("date")} />
        <FInput label="Start Time" type="text" value={v.time}
          onChange={set("time")} placeholder="e.g. 5:00 PM" />
      </div>

      <div>
        <Label>DURATION</Label>
        <div style={{ display:"flex", gap:8, alignItems:"center", marginTop:8 }}>
          {[["1 hr",60],["1.5 hr",90],["2 hr",120]].map(([lbl,mins]) => (
            <button key={mins} type="button" onClick={() => setV(p => ({ ...p, duration:mins }))}
              style={{ padding:"7px 16px", borderRadius:20, fontSize:13, fontWeight:600, cursor:"pointer",
                border:`1.5px solid ${v.duration===mins ? C.red : C.border}`,
                background: v.duration===mins ? C.red : C.white,
                color: v.duration===mins ? C.white : C.sub }}>{lbl}</button>
          ))}
          <span style={{ fontSize:12, color:C.muted }}>
            {v.time ? `ends ${pracEnd(v.time, v.duration)}` : ""}</span>
        </div>
      </div>

      <label style={{ display:"flex", alignItems:"center", gap:8, fontSize:13.5, fontWeight:600,
        color:C.text, cursor:"pointer", marginTop:2 }}>
        <input type="checkbox" checked={v.fullField || false}
          onChange={e => setV(p => ({ ...p, fullField: e.target.checked }))} />
        Scrimmage — reserves the whole field (no sharing)
      </label>
      {teams && !initial?.id && (
        <div>
          <label style={{ display:"flex", alignItems:"center", gap:8, fontSize:13.5, fontWeight:600,
            color:C.text, cursor:"pointer" }}>
            <input type="checkbox" checked={v.repeat} onChange={e => setV(p => ({ ...p,
              repeat: e.target.checked,
              repeatDays: e.target.checked && !p.repeatDays.length && p.date
                ? [new Date(p.date + "T12:00:00").getDay()] : p.repeatDays }))} />
            Repeats weekly
          </label>
          {v.repeat && (
            <div style={{ marginTop:10, display:"flex", flexDirection:"column", gap:10 }}>
              <div style={{ display:"flex", gap:6 }}>
                {["Su","Mo","Tu","We","Th","Fr","Sa"].map((d, i) => (
                  <button key={d} type="button" onClick={() => setV(p => ({ ...p,
                    repeatDays: p.repeatDays.includes(i)
                      ? p.repeatDays.filter(x => x !== i) : [...p.repeatDays, i] }))}
                    style={{ width:38, height:34, borderRadius:9, fontSize:12, fontWeight:700, cursor:"pointer",
                      border:`1.5px solid ${v.repeatDays.includes(i) ? C.red : C.border}`,
                      background: v.repeatDays.includes(i) ? C.red : C.white,
                      color: v.repeatDays.includes(i) ? C.white : C.sub }}>{d}</button>
                ))}
              </div>
              <FInput label="Repeat until" type="date" value={v.repeatUntil}
                onChange={e => setV(p => ({ ...p, repeatUntil: e.target.value }))} />
            </div>
          )}
        </div>
      )}

      <div>
        <Label>FIELD</Label>
        <select value={v.fieldId} onChange={handleFieldChange} style={{
          width:"100%", padding:"10px 12px", border:`1px solid ${C.border}`,
          borderRadius:8, fontSize:14, marginTop:8, outline:"none",
          fontFamily:"var(--font-body)", background:C.white }}>
          <option value="">— Select a field —</option>
          {fields.map(f => {
            const { blocked:blk, windows } = getFieldBlockStatus(f.id);
            const busy = fieldBusy(f.id);
            return (
              <option key={f.id} value={f.id}>
                {f.name} · {f.location}{blk?" — Blocked":windows.length?` — Overlaps block`:busy.length?` — ${busy.length} booking${busy.length>1?"s":""}` : ""}
              </option>
            );
          })}
        </select>

        {v.fieldId && v.date && (() => {
          const { blocked:blk, windows } = getFieldBlockStatus(v.fieldId);
          const busy = fieldBusy(v.fieldId);
          if (blk) return (
            <div style={{ marginTop:8, padding:"10px 12px", background:"#FEF2F2",
              border:"1px solid #FCA5A5", borderRadius:8, fontSize:12, color:C.danger }}>
              This field is blocked all day on {fmtDate(v.date, {month:"long",day:"numeric"})}.
              Please choose a different field or date.
            </div>
          );
          if (windows.length) return (
            <div style={{ marginTop:8, padding:"10px 12px", background:"#FEF2F2",
              border:"1px solid #FCA5A5", borderRadius:8, fontSize:12, color:C.danger }}>
              Your practice time overlaps a blocked window:&nbsp;
              {windows.map(w => `${w.startTime}–${w.endTime}${w.reason?` (${w.reason})`:""}`).join(", ")}.
              Adjust your start time or pick a different field.
            </div>
          );
          if (busy.length) return (
            <div style={{ marginTop:8, padding:"10px 12px", background:"#FFFBEB",
              border:"1px solid #FCD34D", borderRadius:8, fontSize:12, color:"#92400E" }}>
              Other bookings this day: {busy.join(", ")}. Confirm there's no time conflict.
            </div>
          );
          return (
            <div style={{ marginTop:8, padding:"8px 12px", background:"#F0FDF4",
              border:"1px solid #86EFAC", borderRadius:8, fontSize:12, color:C.success }}>
              Field looks open for your practice time.
            </div>
          );
        })()}
      </div>

      <FInput label="Notes (optional)" type="text" value={v.notes}
        onChange={set("notes")} placeholder="e.g. Bring cones, focus on passing drills" />

      {blockHit && (
        <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:C.red,
          fontWeight:600, cursor:"pointer", background:"#FDF0F4", padding:"10px 12px",
          borderRadius:"var(--r-sm)", border:"1.5px solid #D02350" }}>
          <input type="checkbox" checked={overrideBlock} onChange={e => setOverrideBlock(e.target.checked)}
            style={{ marginTop:2 }} />
          <span>This field is <u>blocked</u> at that time. Check to schedule anyway (override the block).</span>
        </label>
      )}

      <div style={{ display:"flex", gap:10, marginTop:4 }}>
        <Btn onClick={() => valid && onSave({ ...v, endTime: pracEnd(v.time, v.duration),
          repeat: v.repeat ? { days: v.repeatDays, until: v.repeatUntil } : null })} full disabled={!valid}>
          {v.repeat ? "Create series" : "Save Practice"}</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
      {!valid && <div style={{ fontSize:12, color:C.muted, textAlign:"center" }}>Select a date, time, and field to continue</div>}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   LEAGUES MANAGER
═══════════════════════════════════════════════════════════ */
function LeaguesManager({ leagues, upLeagues, teams, games, practices, upGames, upPractices }) {
  const [modal,   setModal]   = useState(null);
  const [confirm, setConfirm] = useState(null);

  const handleSave = async (lg) => {
    await upLeagues(lg.id
      ? leagues.map(l => l.id===lg.id ? lg : l)
      : [...leagues, { ...lg, id:uid() }]);
    setModal(null);
  };

  const handleDelete = (lg) => {
    if (teams.some(t => t.leagueId===lg.id)) {
      alert("Remove all teams from this league before deleting it.");
      return;
    }
    const g = games.filter(x => x.leagueId===lg.id).length;
    const p = practices.filter(x => x.leagueId===lg.id).length;
    const counts = [g && `${g} game${g!==1?"s":""}`, p && `${p} practice${p!==1?"s":""}`].filter(Boolean);
    setConfirm({
      title: "Delete League",
      detail: lg.name,
      sub: lg.sport==="futsal" ? "Futsal" : "Outdoor",
      message: counts.length
        ? `This also removes ${counts.join(" and ")} in this league. This can't be undone.`
        : "This can't be undone.",
      confirmLabel: "Yes, delete league",
      onConfirm: async () => {
        await upLeagues(leagues.filter(l => l.id!==lg.id));
        if (g) await upGames(games.filter(x => x.leagueId !== lg.id));
        if (p) await upPractices(practices.filter(x => x.leagueId !== lg.id));
      },
    });
  };

  return (
    <div>
      <PageHeader title="Leagues" subtitle={`${leagues.length} league${leagues.length!==1?"s":""} configured`}
        action={<Btn onClick={() => setModal({})}>＋ Add League</Btn>} />

      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(300px,1fr))", gap:16 }}>
        {leagues.map(lg => {
          const lgTeams     = teams.filter(t => t.leagueId===lg.id);
          const lgGames     = games.filter(g => g.leagueId===lg.id);
          const lgPractices = practices.filter(p => p.leagueId===lg.id);
          return (
            <div key={lg.id} style={{ background:C.white, borderRadius:14, overflow:"hidden",
              border:`1px solid ${C.border}`, boxShadow:"0 2px 8px rgba(0,0,0,0.06)" }}>
              <div style={{ background:lg.sport==="futsal"?C.navy:C.red, padding:"18px 20px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                  <div>
                    <div style={{ fontFamily:"var(--font-display)", fontSize:20, color:C.white, fontWeight:700 }}>
                      {lg.name}
                    </div>
                    <div style={{ fontSize:12, color:"rgba(255,255,255,0.7)", marginTop:4, letterSpacing:0.5 }}>
                      {lg.sport==="futsal"?"FUTSAL":"OUTDOOR"} · {lg.ageGroups?.join(" · ")}
                    </div>
                  </div>
                  <div style={{ display:"flex", gap:6 }}>
                    <IconBtn onClick={() => setModal(lg)} title="Edit" icon="ti-pencil" />
                    {leagues.length > 1 && <IconBtn onClick={() => handleDelete(lg)} title="Delete" icon="ti-trash" danger />}
                  </div>
                </div>
              </div>
              <div style={{ padding:"16px 20px", display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:12 }}>
                {[["Teams",lgTeams.length],["Games",lgGames.length],["Practices",lgPractices.length]].map(([l,v]) => (
                  <div key={l} style={{ textAlign:"center", padding:"10px 6px",
                    background:C.bg, borderRadius:10 }}>
                    <div style={{ fontFamily:"var(--font-display)", fontSize:22, color:C.navy, fontWeight:700 }}>{v}</div>
                    <div style={{ fontSize:11, color:C.muted }}>{l}</div>
                  </div>
                ))}
              </div>
              <div style={{ padding:"0 20px 16px" }}>
                <div style={{ fontSize:12, color:C.muted }}>
                  Age groups: {lg.ageGroups?.join(", ")||"None set"}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {leagues.length===0 && <EmptyState icon="ti-trophy" msg="No leagues yet. Add your first league!" />}

      {modal!==null && (
        <Modal title={modal.id?"Edit League":"Add League"} onClose={() => setModal(null)}>
          <LeagueForm initial={modal} onSave={handleSave} onClose={() => setModal(null)} />
        </Modal>
      )}

      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

function LeagueForm({ initial, onSave, onClose }) {
  const [v, setV] = useState({
    name:"", sport:"outdoor", ageGroups:["U6","U8","U10"], ...initial
  });
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));
  const toggleAG = ag => setV(p => ({...p,
    ageGroups: p.ageGroups.includes(ag) ? p.ageGroups.filter(x=>x!==ag) : [...p.ageGroups, ag]
  }));

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      <FInput label="League Name" value={v.name} onChange={set("name")} placeholder="e.g. Outdoor Rec, Futsal Winter" />

      <div>
        <Label>SPORT</Label>
        <div style={{ display:"flex", gap:8, marginTop:8 }}>
          {[["outdoor","Outdoor"],["futsal","Futsal"],["other","Other"]].map(([val,lbl]) => (
            <button key={val} onClick={() => setV(p=>({...p,sport:val}))} style={{
              flex:1, padding:"9px 6px", border:`1px solid ${v.sport===val?C.red:C.border}`,
              background:v.sport===val?C.red:C.white, color:v.sport===val?C.white:C.sub,
              borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer"
            }}>{lbl}</button>
          ))}
        </div>
        {v.sport==="futsal" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#EEF2FF", borderRadius:8,
            fontSize:12, color:"#4F46E5" }}>
            Futsal formats: U6→3v3, U8→4v4, U10→5v5, U12+→5v5
          </div>
        )}
      </div>

      <div>
        <Label>AGE GROUPS</Label>
        <div style={{ display:"flex", gap:8, marginTop:8, flexWrap:"wrap" }}>
          {ALL_AGE_GROUPS.map(ag => (
            <button key={ag} onClick={() => toggleAG(ag)} style={{
              padding:"7px 12px", border:`1px solid ${v.ageGroups.includes(ag)?C.red:C.border}`,
              background:v.ageGroups.includes(ag)?C.red:C.white,
              color:v.ageGroups.includes(ag)?C.white:C.sub,
              borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer"
            }}>{ag}</button>
          ))}
        </div>
        {v.ageGroups.length===0 && (
          <div style={{ fontSize:12, color:C.danger, marginTop:6 }}>Select at least one age group.</div>
        )}
      </div>

      <div style={{ display:"flex", gap:10, marginTop:4 }}>
        <Btn onClick={() => v.name && v.ageGroups.length && onSave(v)} full
          disabled={!v.name || !v.ageGroups.length}>Save League</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   FIELD REQUEST FORM  (coach submits)
═══════════════════════════════════════════════════════════ */
function FieldRequestForm({ fields, blocked, games, practices = [], requests, teamId, onSave, onClose }) {
  const [v, setV] = useState({ date:"", startTime:"5:00 PM", endTime:"6:00 PM", fieldId:"", fieldName:"", notes:"",
    repeat:false, repeatDays:[], repeatUntil:"" });
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));

  const handleFieldChange = e => {
    const f = fields.find(x => x.id===e.target.value);
    setV(p => ({...p, fieldId:e.target.value, fieldName:f?.name||""}));
  };

  // Capacity-aware availability: games/blocks fill the whole field (hard);
  // practices share it up to the field's practiceCapacity (default 2).
  const win = (fieldId) => ({ fieldId, date: v.date, time: v.startTime, endTime: v.endTime });
  const hardFor  = (fieldId) => (!v.date || !v.startTime) ? []
    : findFieldConflicts(win(fieldId), games, [], blocked, 60);
  const pracsFor = (fieldId) => (!v.date || !v.startTime) ? []
    : overlappingPractices(win(fieldId), practices, 60);
  const conflictsFor = (fieldId) => {
    const h = hardFor(fieldId);
    if (h.length) return h;
    const sc = pracsFor(fieldId).find(p => p.fullField);
    return sc ? [`${normTime(sc.time) || sc.time} scrimmage: ${sc.teamName || "reserved"}`] : [];
  };
  const getStatus = (fieldId) => {
    if (!v.date) return null;
    const fullDay = blocked.some(b => b.fieldId === fieldId && b.date === v.date
      && !b.eventType && (b.type === "full" || !b.startTime));
    if (fullDay) return "blocked";
    if (hardFor(fieldId).length) return "busy";
    if (pracsFor(fieldId).some(p => p.fullField)) return "busy";   // scrimmage reserves the field
    const cap = fields.find(f => f.id === fieldId)?.practiceCapacity ?? 2;
    const n = pracsFor(fieldId).length;
    if (n >= cap) return "full";
    if (n > 0) return "share";
    return "open";
  };

  const selStatus = v.fieldId ? getStatus(v.fieldId) : null;
  const valid = v.date && v.startTime && v.endTime && v.fieldId && (selStatus === "open" || selStatus === "share")
    && (!v.repeat || (v.repeatDays.length && v.repeatUntil));

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      <div style={{ padding:"10px 14px", background:"#EEF2FF", border:"1px solid #C7D2FE",
        borderRadius:8, fontSize:13, color:"#4338CA" }}>
        Your request goes to the field scheduler for approval. You'll get an email once it's confirmed or if an alternative is suggested.
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10 }}>
        <FInput label="Date" type="date" value={v.date} onChange={set("date")} />
        <FInput label="Start Time" value={v.startTime} onChange={set("startTime")} placeholder="5:00 PM" />
        <FInput label="End Time"   value={v.endTime}   onChange={set("endTime")}   placeholder="6:00 PM" />
      </div>

      <div>
        <Label>PREFERRED FIELD</Label>
        <select value={v.fieldId} onChange={handleFieldChange} style={{
          width:"100%", padding:"10px 12px", border:`1px solid ${C.border}`,
          borderRadius:8, fontSize:14, marginTop:8, outline:"none",
          fontFamily:"var(--font-body)", background:C.white }}>
          <option value="">— Select a field —</option>
          {fields.map(f => {
            const s = getStatus(f.id);
            return (
              <option key={f.id} value={f.id} disabled={s === "blocked" || s === "busy" || s === "full"}>
                {f.name} · {f.location}{s==="blocked" ? " — Blocked" : s==="busy" ? " — Booked"
                  : s==="full" ? " — Full" : s==="share" ? ` — ${pracsFor(f.id).length}/${fields.find(x=>x.id===f.id)?.practiceCapacity ?? 2} used, room to share` : ""}
              </option>
            );
          })}
        </select>

        <div style={{ marginTop:14 }}>
          <label style={{ display:"flex", alignItems:"center", gap:8, fontSize:13.5, fontWeight:600,
            color:C.text, cursor:"pointer" }}>
            <input type="checkbox" checked={v.repeat} onChange={e => setV(p => ({ ...p,
              repeat: e.target.checked,
              repeatDays: e.target.checked && !p.repeatDays.length && p.date
                ? [new Date(p.date + "T12:00:00").getDay()] : p.repeatDays }))} />
            Repeats weekly (one request per date)
          </label>
          {v.repeat && (
            <div style={{ marginTop:10, display:"flex", flexDirection:"column", gap:10 }}>
              <div style={{ display:"flex", gap:6 }}>
                {["Su","Mo","Tu","We","Th","Fr","Sa"].map((d, i) => (
                  <button key={d} type="button" onClick={() => setV(p => ({ ...p,
                    repeatDays: p.repeatDays.includes(i)
                      ? p.repeatDays.filter(x => x !== i) : [...p.repeatDays, i] }))}
                    style={{ width:38, height:34, borderRadius:9, fontSize:12, fontWeight:700, cursor:"pointer",
                      border:`1.5px solid ${v.repeatDays.includes(i) ? C.red : C.border}`,
                      background: v.repeatDays.includes(i) ? C.red : C.white,
                      color: v.repeatDays.includes(i) ? C.white : C.sub }}>{d}</button>
                ))}
              </div>
              <FInput label="Repeat until" type="date" value={v.repeatUntil}
                onChange={e => setV(p => ({ ...p, repeatUntil: e.target.value }))} />
              <div style={{ fontSize:11.5, color:C.muted }}>
                Each date is reviewed separately — your scheduler can approve some dates and
                suggest alternatives for others.
              </div>
            </div>
          )}
        </div>

        {v.date && v.startTime && (() => {
          const open  = fields.filter(f => getStatus(f.id) === "open");
          const share = fields.filter(f => getStatus(f.id) === "share");
          return (
            <div style={{ marginTop:8, fontSize:12.5, fontWeight:600,
              color: (open.length || share.length) ? "#166534" : C.danger }}>
              {open.length > 0 && <>Open {v.startTime}–{v.endTime}: {open.slice(0,6).map(f => f.name).join(" · ")}{open.length > 6 ? ` · +${open.length-6} more` : ""}</>}
              {open.length === 0 && share.length > 0 && <>No empty fields, but half-field sharing is available: {share.slice(0,4).map(f => f.name).join(" · ")}</>}
              {open.length === 0 && share.length === 0 && "No fields are open at that time — try a different time or date."}
            </div>
          );
        })()}
        {selStatus === "share" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#FFF8E6",
            border:"1px solid #F5C97B", borderRadius:8, fontSize:12, color:"#92400E" }}>
            Half-field: you'd share with {pracsFor(v.fieldId).map(p => `${p.teamName || "another team"} (${normTime(p.time) || p.time})`).join(", ")}.
          </div>
        )}

        {selStatus === "busy" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#FEF2F2",
            border:"1px solid #FCA5A5", borderRadius:8, fontSize:12, color:C.danger }}>
            Already booked then: {conflictsFor(v.fieldId)[0]}. Pick an open field or change the time.
          </div>
        )}

        {selStatus === "blocked" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#FEF2F2",
            border:"1px solid #FCA5A5", borderRadius:8, fontSize:12, color:C.danger }}>
            This field is fully blocked on that day. Please select a different field or date.
          </div>
        )}
        {selStatus === "window" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#FEF2F2",
            border:"1px solid #FCA5A5", borderRadius:8, fontSize:12, color:C.danger }}>
            Your time overlaps a blocked window. The scheduler may suggest an alternative.
          </div>
        )}
        {selStatus === "game" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#FFFBEB",
            border:"1px solid #FCD34D", borderRadius:8, fontSize:12, color:"#92400E" }}>
            A game is scheduled on this field — the scheduler will verify availability.
          </div>
        )}
        {selStatus === "partial" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#F5F3FF",
            border:"1px solid #C4B5FD", borderRadius:8, fontSize:12, color:"#6D28D9" }}>
            One team already has this field — <strong>the other half is likely available.</strong> Your request will probably be approved quickly.
          </div>
        )}
        {selStatus === "open" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#F0FDF4",
            border:"1px solid #86EFAC", borderRadius:8, fontSize:12, color:C.success }}>
            Field looks open — your request will likely be approved quickly.
          </div>
        )}
      </div>

      <FInput label="Notes (optional)" value={v.notes} onChange={set("notes")}
        placeholder="e.g. Need cones set up, U8 scrimmage format" />

      <div style={{ display:"flex", gap:10, marginTop:4 }}>
        <Btn onClick={() => valid && onSave(v)} full disabled={!valid}>Submit Request</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
    </div>
  );
}

/* ─── REQUEST STATUS CARD (coach view) ───────────────────── */
function RequestStatusCard({ req: r, onCancel }) {
  const d = new Date(r.date+"T12:00:00");
  const statusColor = r.status==="approved" ? C.success : r.status==="denied" ? C.danger : C.warn;
  const statusLabel = r.status==="approved" ? "Approved" : r.status==="denied" ? "Denied" : "Pending";
  return (
    <div style={{ background:C.white, borderRadius:12, padding:"16px 20px",
      border:`1px solid ${C.border}`, borderLeft:`4px solid ${statusColor}`,
      boxShadow:"0 1px 4px rgba(0,0,0,0.04)" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
        <div>
          <div style={{ fontWeight:700, fontSize:15, color:C.text }}>
            {r.fieldName}
          </div>
          <div style={{ fontSize:13, color:C.muted, marginTop:3 }}>
            {d.toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})} · {fmtRange(r.startTime, r.endTime)}
          </div>
          {r.notes && <div style={{ fontSize:12, color:C.sub, marginTop:4, fontStyle:"italic" }}>"{r.notes}"</div>}
        </div>
        <span style={{ fontSize:12, padding:"4px 10px", borderRadius:12,
          background:`${statusColor}18`, color:statusColor, fontWeight:700, flexShrink:0 }}>
          {statusLabel}
        </span>
      </div>

      {r.schedulerNote && (
        <div style={{ marginTop:10, padding:"8px 12px", background:C.bg,
          borderRadius:8, fontSize:13, color:C.sub }}>
          <strong>Scheduler note:</strong> {r.schedulerNote}
        </div>
      )}

      {(r.altFieldName || r.altDate) && (
        <div style={{ marginTop:8, padding:"10px 12px", background:"#EEF2FF",
          border:"1px solid #C7D2FE", borderRadius:8, fontSize:13, color:"#4338CA" }}>
          <strong>Alternative suggested:</strong>&nbsp;
          {r.altFieldName || r.fieldName} · {r.altDate ? new Date(r.altDate+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric"}) : r.date} · {r.altStartTime}–{r.altEndTime}
        </div>
      )}

      {r.status === "pending" && onCancel && (
        <div style={{ marginTop:10 }}>
          <button onClick={onCancel} style={{ fontSize:12, color:C.danger, background:"none",
            border:"none", cursor:"pointer", padding:0 }}>Cancel request</button>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   REQUESTS ADMIN  (admin read-only overview)
═══════════════════════════════════════════════════════════ */
function RequestsAdmin({ requests }) {
  const [filter, setFilter] = useState("pending");
  const filtered = requests.filter(r => filter==="all" || r.status===filter)
    .sort((a,b) => (a.createdAt || "").localeCompare(b.createdAt || ""));

  return (
    <div>
      <PageHeader title="Field Requests" subtitle={`${requests.filter(r => r.status === "pending" && !staleReq(r)).length} pending approval${requests.filter(staleReq).length ? ` · ${requests.filter(staleReq).length} past-dated hidden` : ""}`} />
      <div style={{ display:"flex", gap:8, marginBottom:20 }}>
        {[["pending","Pending"],["approved","Approved"],["denied","Denied"],["all","All"]].map(([v,l]) => (
          <Chip key={v} active={filter===v} onClick={() => setFilter(v)}>{l}</Chip>
        ))}
      </div>
      {filtered.length === 0
        ? <EmptyState icon="ti-inbox" msg="No requests in this category." />
        : (
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            {filtered.map(r => (
              <div key={r.id} style={{ background:C.white, borderRadius:12, padding:"14px 18px",
                border:`1px solid ${C.border}` }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                  <div>
                    <div style={{ fontWeight:700, fontSize:14 }}>{r.teamName} → {r.fieldName}</div>
                    <div style={{ fontSize:13, color:C.muted, marginTop:2 }}>
                      {new Date(r.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})} · {fmtRange(r.startTime, r.endTime)} · {r.coachName}
                    </div>
                  </div>
                  <span style={{ fontSize:11, padding:"3px 10px", borderRadius:10, fontWeight:700,
                    background: r.status==="approved"?"#DCFCE7":r.status==="denied"?"#FEE2E2":"#FEF9C3",
                    color: r.status==="approved"?C.success:r.status==="denied"?C.danger:C.warn }}>
                    {r.status.toUpperCase()}
                  </span>
                </div>
                {r.schedulerNote && (
                  <div style={{ marginTop:8, fontSize:12, color:C.sub }}>{r.schedulerNote}</div>
                )}
              </div>
            ))}
          </div>
        )
      }
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   USERS MANAGER  (admin manages scheduler account)
═══════════════════════════════════════════════════════════ */
function UsersManager({ users, upUsers }) {
  const [modal,         setModal]         = useState(null);  // edit/add form
  const [deleteTarget,  setDeleteTarget]  = useState(null);  // user pending removal
  const [deleting,      setDeleting]      = useState(false);

  const nonAdmin = users.filter(u => u.role !== "admin");
  const [inviting, setInviting] = useState(null);
  const [invitePrompt, setInvitePrompt] = useState(null);   // user pending welcome email
  const inviteUser = async (u) => {
    if (!u.email) { reportSaveError(`${u.name} has no email on file — edit the user to add one.`); return; }
    setInviting(u.id);
    const r = await adminPins("list", { table:"users" });
    const pin = r ? Object.fromEntries(r.pins.map(x => [x.id, x.pin]))[u.id] : null;
    if (!pin) { reportSaveError(`${u.name} has no PIN set yet.`); setInviting(null); return; }
    const { subject, html } = buildUserInviteEmail(u, pin);
    const ok = await sendEmail({ to: u.email, subject, html });
    if (ok) {
      const stamp = new Date().toISOString();
      await upUsers(users.map(x => x.id === u.id ? { ...x, invitedAt: stamp } : x));
    }
    setInviting(null);
  };

  const ROLE_LABEL = { scheduler:"Field Scheduler", staff:"Staff", "fieldmanager":"Field Manager", referee:"Referee Assigner" };

  const handleSave = async (fromForm) => {
    const { pin, ...u } = fromForm;
    const isNewUser = !u.id;
    const id = u.id || uid();
    await upUsers(u.id
      ? users.map(x => x.id===id ? { ...x, ...u } : x)
      : [...users, { ...u, id }]);
    if (pin) await adminPins("set", { table:"users", id, pin });
    setModal(null);
    if (isNewUser && fromForm.email && pin) setInvitePrompt({ ...fromForm, id });
  };
  const [pinMap, setPinMap] = useState(null);
  const togglePins = async () => {
    if (pinMap) return setPinMap(null);
    const r = await adminPins("list", { table:"users" });
    if (r) setPinMap(Object.fromEntries(r.pins.map(x => [x.id, x.pin])));
  };

  const confirmDelete = async () => {
    setDeleting(true);
    await upUsers(users.filter(u => u.id !== deleteTarget.id));
    setDeleting(false);
    setDeleteTarget(null);
  };

  return (
    <div>
      <PageHeader title="Users & Access"
        subtitle="Manage scheduler and other staff logins"
        action={<Btn onClick={() => setModal({})}>＋ Add User</Btn>} />

      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))", gap:14 }}>
        {nonAdmin.map(u => (
          <div key={u.id} style={{ background:C.white, borderRadius:12, padding:"18px",
            border:`1px solid ${C.border}` }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
              <div>
                <div style={{ fontWeight:700, fontSize:15 }}>{u.name}</div>
                <div style={{ fontSize:12, color:C.muted, marginTop:3 }}>
                  {ROLE_LABEL[u.role] || u.role}
                </div>
                {u.email && <div style={{ fontSize:12, color:C.sub, marginTop:2 }}>{u.email}</div>}
              </div>
              <div style={{ display:"flex", gap:4 }}>
                <button onClick={() => inviteUser(u)} disabled={!!inviting}
                  title={u.invitedAt ? `Invited ${new Date(u.invitedAt).toLocaleDateString()} — click to re-send`
                    : u.email ? "Email this person their app link + PIN" : "No email on file"}
                  style={{ border:`1.5px solid ${u.invitedAt ? "#10B981" : C.border}`, background:C.white,
                    color: u.invitedAt ? "#10B981" : (u.email ? C.red : C.muted),
                    borderRadius:8, padding:"4px 10px", fontSize:11.5, fontWeight:700, cursor:"pointer" }}>
                  {inviting === u.id ? "…" : u.invitedAt ? "Invited ✓" : "Invite"}
                </button>
                <IconBtn onClick={() => setModal(u)} title="Edit" icon="ti-pencil" />
                <IconBtn onClick={() => setDeleteTarget(u)} title="Remove" icon="ti-trash" danger />
              </div>
            </div>
            <div style={{ marginTop:12, paddingTop:12, borderTop:`1px solid ${C.border}` }}>
              <span style={{ fontSize:12, color:C.muted, cursor:"pointer" }} onClick={togglePins}
                title={pinMap ? "Hide PINs" : "Show PINs (verified with the server)"}>
                PIN:&nbsp;<code style={{ background:C.bg, padding:"2px 7px", borderRadius:5,
                  fontFamily:"var(--font-mono)", fontSize:13, color:pinMap ? C.text : C.muted }}>
                  {pinMap ? (pinMap[u.id] || "—") : "•••• show"}</code>
              </span>
            </div>
          </div>
        ))}
        {nonAdmin.length === 0 && (
          <EmptyState icon="ti-key" msg="No staff users yet. Add a Field Scheduler to get started." />
        )}
      </div>

      {/* Edit / Add modal */}
      {modal !== null && (
        <Modal title={modal.id ? "Edit User" : "Add Staff User"} onClose={() => setModal(null)}>
          <UserForm initial={modal} onSave={handleSave} onClose={() => setModal(null)} />
        </Modal>
      )}

      {/* Delete confirmation modal */}
      {invitePrompt && (
        <ConfirmModal confirm={{
          title: "Send welcome email?",
          detail: `${invitePrompt.name} — email them their app link and PIN now?`,
          message: "You can also do this later with their Invite button.",
          confirmLabel: "Send welcome email",
          onConfirm: () => inviteUser(invitePrompt),
        }} onClose={() => setInvitePrompt(null)} />
      )}

      {deleteTarget && (
        <Modal title="Remove User" onClose={() => !deleting && setDeleteTarget(null)}>
          <div style={{ display:"flex", flexDirection:"column", gap:18 }}>
            <div style={{ padding:"14px 16px", background:C.bg, borderRadius:10,
              border:`1px solid ${C.border}` }}>
              <div style={{ fontWeight:700, fontSize:15, color:C.text }}>{deleteTarget.name}</div>
              <div style={{ fontSize:13, color:C.muted, marginTop:3 }}>
                {ROLE_LABEL[deleteTarget.role] || deleteTarget.role}
                {deleteTarget.email && <span> · {deleteTarget.email}</span>}
              </div>
            </div>
            <p style={{ fontSize:14, color:C.sub, lineHeight:1.6 }}>
              This will permanently remove their login access. Any practice requests or
              approved sessions they're associated with will remain untouched.
            </p>
            <div style={{ display:"flex", gap:10 }}>
              <button
                onClick={confirmDelete}
                disabled={deleting}
                style={{ flex:1, padding:"10px", background:C.danger, color:C.white,
                  border:"none", borderRadius:8, fontSize:14, fontWeight:700,
                  cursor:deleting ? "not-allowed" : "pointer", opacity:deleting ? 0.6 : 1,
                  fontFamily:"var(--font-body)" }}>
                {deleting ? "Removing…" : "Yes, remove user"}
              </button>
              <Btn onClick={() => setDeleteTarget(null)} outline disabled={deleting}>Cancel</Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function UserForm({ initial, onSave, onClose }) {
  const [v, setV] = useState({ name:"", role:"scheduler", email:"", pin:"", ...initial });
  useEffect(() => {
    if (!initial?.id) adminPins("suggest", { table:"users", len:6 })
      .then(r => r?.pin && setV(p => p.pin ? p : ({ ...p, pin: r.pin })));
  }, []);
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));
  const pinOk = initial?.id ? (!v.pin.trim() || v.pin.trim().length >= 4) : v.pin.trim().length >= 4;
  const valid = v.name.trim() && pinOk;
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
      <FInput label="Full Name" value={v.name} onChange={set("name")} placeholder="e.g. Jane Smith" />
      <div>
        <Label>ROLE</Label>
        <div style={{ display:"flex", gap:8, marginTop:8 }}>
          {[["scheduler","Field Scheduler"],["staff","Staff"],["fieldmanager","Field Manager"],["referee","Referee Assigner"]].map(([val,lbl]) => (
            <button key={val} onClick={() => setV(p=>({...p,role:val}))} style={{
              flex:1, padding:"9px", border:`1px solid ${v.role===val?C.red:C.border}`,
              background:v.role===val?C.red:C.white, color:v.role===val?C.white:C.sub,
              borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer"
            }}>{lbl}</button>
          ))}
        </div>
      </div>
      <FInput label="Email" value={v.email||""} onChange={set("email")} placeholder="e.g. scheduler@cardinalsoccer.com" type="email" />
      <div>
        <Label>{initial?.id ? "PIN (BLANK = KEEP CURRENT)" : "PIN"}</Label>
        <div style={{ display:"flex", gap:8, alignItems:"center", marginTop:8 }}>
          <input value={v.pin} onChange={set("pin")} placeholder={initial?.id ? "unchanged" : "e.g. 481902"} type="text" maxLength={8}
            style={{ ...inp, flex:1, fontFamily:"var(--font-mono)", fontSize:15, letterSpacing:2 }} />
          <button type="button" onClick={() => adminPins("suggest", { table:"users", len:6 }).then(r => r?.pin && setV(p => ({ ...p, pin: r.pin })))}
            style={{ padding:"9px 14px", border:`1.5px solid ${C.border}`, background:C.white, color:C.red,
              borderRadius:"var(--r-sm)", fontSize:13, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }}>
            Generate
          </button>
        </div>
      </div>
      <div style={{ display:"flex", gap:10, marginTop:4 }}>
        <Btn onClick={() => valid && onSave(v)} full disabled={!valid}>Save User</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════════
   FIELD MANAGER DASHBOARD
   Role: logs field lining, views today's schedule + field calendar.
   Cannot edit games, teams, users, or approve requests.
═══════════════════════════════════════════════════════════ */
function FieldManagerDashboard({ user, fields, blocked, games, practices, liningLogs,
                                  upLiningLogs, onLogout }) {
  const [tab, setTab] = useState("lining");

  const today = new Date().toISOString().split("T")[0];

  return (
    <div className="csc-shell" style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      {/* Sidebar */}
      <div className="csc-rail" style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.red,
              display:"flex", alignItems:"center", justifyContent:"center" }}>
              <Icon name="map-pin" size={18} color="#fff" />
            </div>
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:700, fontSize:15, lineHeight:1 }}>CARDINAL</div>
              <div style={{ color:C.red, fontSize:9.5, fontWeight:700, letterSpacing:2.2, marginTop:2 }}>SOCCER CLUB</div>
              <div style={{ color:"var(--ink-faint)", fontSize:10.5, fontWeight:700, letterSpacing:1, marginTop:3 }}>
                FIELD MANAGER
              </div>
            </div>
          </div>
        </div>

        <nav className="csc-nav" style={{ flex:1, padding:"14px 10px" }}>
          {[
            { id:"lining",   icon:"ti-layout-grid", label:"Field Lining" },
            { id:"today",    icon:"ti-calendar",    label:"Today's Schedule" },
            { id:"calendar", icon:"ti-map-pin",     label:"Field Calendar" },
          ].map(n => (
            <button key={n.id} onClick={() => setTab(n.id)} style={{
              width:"100%", display:"flex", alignItems:"center", gap:10, padding:"10px 12px",
              background:tab===n.id?C.red:"transparent", color:tab===n.id?C.white:"var(--ink-2)",
              border:"none", borderRadius:8, fontSize:14, fontWeight:500, cursor:"pointer",
              marginBottom:3, textAlign:"left", transition:"all 0.15s",
              boxShadow:tab===n.id?"0 2px 8px rgba(200,16,46,0.4)":"none"
            }}>
              <Icon name={n.icon.replace("ti-","")} size={16} />
              {n.label}
            </button>
          ))}
        </nav>

        <div style={{ padding:"14px 14px", borderTop:"1px solid var(--line)",
          borderBottom:"1px solid var(--line)" }}>
          <div style={{ fontSize:11, color:"var(--ink-faint)", letterSpacing:0.6, marginBottom:6 }}>SIGNED IN AS</div>
          <div style={{ color:"var(--ink)", fontWeight:600, fontSize:13 }}>{user.name}</div>
        </div>

        <div style={{ padding:"12px 10px" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:C.white, color:"var(--ink-2)",
            border:"none", borderRadius:8, fontSize:13, cursor:"pointer" }}>← Sign Out</button>
        </div>
      </div>

      {/* Main content */}
      <div className="csc-main" style={{ flex:1, overflow:"auto", padding:28 }}>
        {tab==="lining" && (
          <LiningTracker
            fields={fields} games={games} liningLogs={liningLogs}
            upLiningLogs={upLiningLogs} user={user} today={today} />
        )}
        {tab==="today" && (
          <TodaySchedule fields={fields} games={games} practices={practices} today={today} />
        )}
        {tab==="calendar" && (
          <FieldCalendarView fields={fields} blocked={blocked} games={games} practices={practices} readOnly />
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   REFEREE ASSIGNER DASHBOARD  (read-only games view)
═══════════════════════════════════════════════════════════ */
function chip(on) {
  return {
    padding:"5px 13px", borderRadius:20, fontSize:12, fontWeight:600, cursor:"pointer",
    fontFamily:"var(--font-body)",
    border:`1px solid ${on ? C.red : C.border}`,
    background: on ? C.red : C.white,
    color: on ? C.white : C.muted,
  };
}
function RefereeDashboard({ user, games, blocked, fields, teams, leagues, onLogout }) {
  return (
    <div className="csc-shell" style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      <style>{`@media print {
        .no-print { display:none !important; }
        .print-area { padding:0 !important; }
        body, .print-root { background:#fff !important; }
      }`}</style>

      {/* Sidebar */}
      <div className="no-print csc-rail" style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.red,
              display:"flex", alignItems:"center", justifyContent:"center" }}>
              <Icon name="whistle" size={18} color="#fff" />
            </div>
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:700, fontSize:15, lineHeight:1 }}>CARDINAL</div>
              <div style={{ color:C.red, fontSize:9.5, fontWeight:700, letterSpacing:2.2, marginTop:2 }}>SOCCER CLUB</div>
              <div style={{ color:"var(--ink-faint)", fontSize:10.5, fontWeight:700, letterSpacing:1, marginTop:3 }}>
                REFEREE ASSIGNER
              </div>
            </div>
          </div>
        </div>

        <div style={{ flex:1, padding:"18px 16px" }}>
          <div style={{ fontSize:13, color:"var(--ink-2)", lineHeight:1.7 }}>
            This is a live view of the game schedule. Any changes the league makes appear here automatically — no need to wait for an email.
          </div>
        </div>

        <div style={{ padding:"14px 14px", borderTop:"1px solid var(--line)",
          borderBottom:"1px solid var(--line)" }}>
          <div style={{ fontSize:11, color:"var(--ink-faint)", letterSpacing:0.6, marginBottom:6 }}>SIGNED IN AS</div>
          <div style={{ color:"var(--ink)", fontWeight:600, fontSize:13 }}>{user.name}</div>
        </div>

        <div style={{ padding:"12px 10px" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:C.white, color:"var(--ink-2)",
            border:"none", borderRadius:8, fontSize:13, cursor:"pointer" }}>← Sign Out</button>
        </div>
      </div>

      {/* Main content */}
      <div className="print-area" style={{ flex:1, overflow:"auto", padding:28 }}>
        <RefereeSchedule games={games} blocked={blocked} fields={fields} />
      </div>
    </div>
  );
}

/* Shared read-only game schedule. Used by the Referee dashboard AND
   shown to admins as a "Referee View" tab so they can preview/print
   exactly what the assigner sees. */
function RefereeSchedule({ games = [], blocked = [], fields = [] }) {
  const today = new Date().toISOString().split("T")[0];
  const [filterAG,    setFilterAG]    = useState("All");
  const [filterField, setFilterField] = useState("All");
  const [fromDate,    setFromDate]    = useState(today);
  const [search,      setSearch]      = useState("");

  // Games come from two places: app-generated games + imported "game" blocked rows.
  const importedGames = blocked.filter(b => b.eventType === "game").map(b => ({
    id: b.id,
    date: b.date,
    time: b.startTime,
    endTime: b.endTime,
    fieldId: b.fieldId,
    fieldName: b.fieldName || fields.find(f => f.id === b.fieldId)?.name || "",
    homeTeamName: b.reason?.split(/\s+vs\.?\s+/i)[0]?.trim() || b.reason || "",
    awayTeamName: b.reason?.split(/\s+vs\.?\s+/i)[1]?.trim() || "",
    ageGroup: b.reason?.match(/^(U\d+|G\d+|B\d+)/i)?.[1]?.toUpperCase() || "",
    _imported: true,
  }));

  const allGames = [
    ...games.map(g => ({ ...g, fieldName: g.fieldName || fields.find(f=>f.id===g.fieldId)?.name || "" })),
    ...importedGames,
  ];

  const ageGroups = [...new Set(allGames.map(g => g.ageGroup).filter(Boolean))].sort();

  const filtered = allGames
    .filter(g => g.date >= fromDate)
    .filter(g => filterAG    === "All" || g.ageGroup === filterAG)
    .filter(g => filterField === "All" || g.fieldId === filterField)
    .filter(g => !search ||
      `${g.homeTeamName} ${g.awayTeamName}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b) => a.date !== b.date
      ? a.date.localeCompare(b.date)
      : timeToMin(a.time) - timeToMin(b.time));

  // Group by date
  const groups = [];
  let cur = null;
  filtered.forEach(g => {
    if (!cur || cur.date !== g.date) { cur = { date:g.date, items:[] }; groups.push(cur); }
    cur.items.push(g);
  });

  const exportCSV = () => {
    const rows = [["Date","Time","Age","Home","Away","Field"]];
    filtered.forEach(g => rows.push([
      fmtDate(g.date), fmtTime(g.time), g.ageGroup,
      g.homeTeamName, g.awayTeamName, g.fieldName,
    ]));
    const csv = rows.map(r => r.map(c => `"${(c||"").replace(/"/g,'""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type:"text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `referee-schedule-${today}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:6 }}>
        <div>
          <h1 style={{ fontFamily:"var(--font-display)", fontSize:28, fontWeight:700, color:C.navy, margin:0 }}>
            GAME SCHEDULE
          </h1>
          <div style={{ color:C.sub, fontSize:14, marginTop:2 }}>
            {filtered.length} game{filtered.length!==1?"s":""} from {fmtDate(fromDate)} onward
          </div>
        </div>
        <div className="no-print" style={{ display:"flex", gap:8 }}>
          <Btn onClick={() => window.print()} outline>
            <span style={{ display:"inline-flex", alignItems:"center", gap:6 }}>
              <Icon name="printer" size={15} color={C.red} /> Print / PDF
            </span>
          </Btn>
          <Btn onClick={exportCSV} outline>Export CSV</Btn>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print" style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center",
        margin:"18px 0", padding:"12px 14px", background:C.white, borderRadius:12, border:`1px solid ${C.border}` }}>
        <span style={{ fontSize:12, fontWeight:700, color:C.muted }}>From:</span>
        <input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)}
          style={{ padding:"6px 10px", border:`1px solid ${C.border}`, borderRadius:8, fontSize:13,
            fontFamily:"var(--font-body)", outline:"none" }} />
        <div style={{ width:1, height:20, background:C.border, margin:"0 2px" }} />
        <button onClick={() => setFilterAG("All")} style={chip(filterAG==="All")}>All ages</button>
        {ageGroups.map(ag => (
          <button key={ag} onClick={() => setFilterAG(ag)} style={chip(filterAG===ag)}>{ag}</button>
        ))}
        <select value={filterField} onChange={e=>setFilterField(e.target.value)}
          style={{ marginLeft:4, padding:"6px 10px", border:`1px solid ${C.border}`, borderRadius:8,
            fontSize:13, fontFamily:"var(--font-body)", outline:"none", background:C.white }}>
          <option value="All">All fields</option>
          {fields.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <input placeholder="Search teams…" value={search} onChange={e=>setSearch(e.target.value)}
          style={{ marginLeft:"auto", padding:"6px 12px", border:`1px solid ${C.border}`, borderRadius:20,
            fontSize:13, outline:"none", width:170, fontFamily:"var(--font-body)" }} />
      </div>

      {/* Grouped game list */}
      {groups.length === 0 ? (
        <EmptyState icon="ti-calendar" msg="No games match your filters." />
      ) : (
        <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`, overflow:"hidden" }}>
          {groups.map(grp => (
            <div key={grp.date}>
              <div style={{ padding:"9px 18px", background:C.bg, borderTop:`1px solid ${C.border}`,
                borderBottom:`1px solid ${C.border}`, fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8 }}>
                {fmtDate(grp.date).toUpperCase()} · {grp.items.length} GAME{grp.items.length!==1?"S":""}
              </div>
              <table style={{ width:"100%", borderCollapse:"collapse" }}>
                <tbody>
                  {grp.items.map((g, i) => (
                    <tr key={g.id} style={{ borderBottom:`1px solid ${C.border}`,
                      background: i%2===0 ? C.white : "#FAFBFC" }}>
                      <td style={{ padding:"10px 14px 10px 18px", fontSize:13, fontWeight:600, color:C.text,
                        whiteSpace:"nowrap", width:150 }}>
                        {fmtTime(g.time)}{g.endTime ? `–${fmtTime(g.endTime)}` : ""}
                      </td>
                      <td style={{ padding:"10px 14px", width:60 }}>
                        {g.ageGroup && <span style={{ fontSize:11, padding:"2px 8px", borderRadius:10,
                          background:C.red, color:C.white, fontWeight:700 }}>{g.ageGroup}</span>}
                      </td>
                      <td style={{ padding:"10px 14px", fontSize:13, color:C.text }}>
                        <span style={{ fontWeight:600 }}>{g.homeTeamName}</span>
                        <span style={{ color:C.muted }}> vs </span>
                        <span style={{ color:C.sub }}>{g.awayTeamName}</span>
                      </td>
                      <td style={{ padding:"10px 18px 10px 14px", fontSize:13, color:C.muted,
                        textAlign:"right", whiteSpace:"nowrap" }}>{g.fieldName||"—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   CROSSBAR EXPORT  (map teams/fields → Crossbar, export CSV)
═══════════════════════════════════════════════════════════ */
function CrossbarExport({ teams, fields, games, practices, upTeams, upFields }) {
  const today = new Date().toISOString().split("T")[0];
  const [tab,       setTab]       = useState("export"); // export | mapping
  const [include,   setInclude]   = useState("games");  // games | practices | both
  const [fromDate,  setFromDate]  = useState(today);
  const [toDate,    setToDate]    = useState("");
  const [filterAG,  setFilterAG]  = useState("All");
  // local editable copies of mappings
  const [teamMap,   setTeamMap]   = useState(() => Object.fromEntries(teams.map(t => [t.id, t.crossbarCode||""])));
  const [fieldMap,  setFieldMap]  = useState(() =>
    Object.fromEntries(fields.map(f => [f.id, { facility:f.crossbarFacility||"", space:f.crossbarSpace||"" }])));
  const [savedMsg,  setSavedMsg]  = useState("");
  const [saving,    setSaving]    = useState(false);

  const ageGroups = [...new Set(teams.map(t => t.ageGroup).filter(Boolean))].sort();

  // Build the event list to export
  const events = [
    ...(include!=="practices" ? games.map(g => ({ ...g, _kind:"game" })) : []),
    ...(include!=="games" ? practices.map(p => ({ ...p, _kind:"practice" })) : []),
  ]
    .filter(e => e.date >= fromDate)
    .filter(e => !toDate || e.date <= toDate)
    .filter(e => filterAG==="All" || e.ageGroup===filterAG)
    .sort((a,b) => a.date!==b.date ? a.date.localeCompare(b.date) : timeToMin(a.time)-timeToMin(b.time));

  // Which teams/fields are referenced but unmapped?
  const teamById  = Object.fromEntries(teams.map(t => [t.id, t]));
  const fieldById = Object.fromEntries(fields.map(f => [f.id, f]));

  const usedTeamIds  = new Set();
  const usedFieldIds = new Set();
  events.forEach(e => {
    if (e.fieldId) usedFieldIds.add(e.fieldId);
    if (e._kind==="game") { if (e.homeTeamId) usedTeamIds.add(e.homeTeamId); }
    else if (e.teamId) usedTeamIds.add(e.teamId);
  });

  const unmappedTeams  = [...usedTeamIds].map(id => teamById[id]).filter(t => t && !(teamMap[t.id]||"").trim());
  const unmappedFields = [...usedFieldIds].map(id => fieldById[id])
    .filter(f => f && !((fieldMap[f.id]?.facility||"").trim()));

  const ready = events.length > 0 && unmappedTeams.length===0 && unmappedFields.length===0;

  const saveMappings = async () => {
    setSaving(true);
    const newTeams  = teams.map(t => ({ ...t, crossbarCode: teamMap[t.id]||"" }));
    const newFields = fields.map(f => ({ ...f,
      crossbarFacility: fieldMap[f.id]?.facility||"",
      crossbarSpace:    fieldMap[f.id]?.space||"" }));
    await upTeams(newTeams);
    await upFields(newFields);
    setSaving(false);
    setSavedMsg("Mappings saved.");
    setTimeout(() => setSavedMsg(""), 2500);
  };

  const exportCSV = () => {
    const rows = [["Facility Name","Space Name","Date","Start Time","End Time","Team","Opponent"]];
    events.forEach(e => {
      const f = fieldById[e.fieldId];
      const facility = fieldMap[e.fieldId]?.facility || "";
      const space    = fieldMap[e.fieldId]?.space || "";
      const dateFmt  = new Date(e.date+"T12:00:00").toLocaleDateString("en-US",
        { month:"2-digit", day:"2-digit", year:"numeric" });
      const start = fmtTime(e.time);
      const end   = e.endTime ? fmtTime(e.endTime)
        : fmtTime(minToTime(timeToMin(e.time) + (e._kind==="game" ? 90 : 60)));
      if (e._kind==="game") {
        rows.push([facility, space, dateFmt, start, end,
          teamMap[e.homeTeamId]||"", e.awayTeamName||""]);
      } else {
        rows.push([facility, space, dateFmt, start, end,
          teamMap[e.teamId]||"", ""]);
      }
    });
    const csv = rows.map(r => r.map(c => `"${(c||"").replace(/"/g,'""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type:"text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `crossbar-schedule-${today}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <PageHeader title="Crossbar Export"
        subtitle="Map your teams and fields to Crossbar, then export a bulk-upload CSV" />

      {/* Sub-tabs */}
      <div style={{ display:"flex", gap:8, marginBottom:20 }}>
        <button onClick={() => setTab("export")}  style={chip(tab==="export")}>Export</button>
        <button onClick={() => setTab("mapping")} style={chip(tab==="mapping")}>
          Mapping{(unmappedTeams.length+unmappedFields.length)>0 ? ` · ${unmappedTeams.length+unmappedFields.length} to do` : ""}
        </button>
      </div>

      {tab==="export" && (
        <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
          {/* Selection */}
          <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`, padding:"16px 18px" }}>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
              <span style={{ fontSize:12, fontWeight:700, color:C.muted }}>Include:</span>
              <button onClick={() => setInclude("games")}     style={chip(include==="games")}>Games only</button>
              <button onClick={() => setInclude("practices")} style={chip(include==="practices")}>Practices only</button>
              <button onClick={() => setInclude("both")}      style={chip(include==="both")}>Both</button>
            </div>
            <div style={{ display:"flex", gap:10, flexWrap:"wrap", alignItems:"center", marginTop:12 }}>
              <span style={{ fontSize:12, fontWeight:700, color:C.muted }}>From:</span>
              <input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)}
                style={inp} />
              <span style={{ fontSize:12, fontWeight:700, color:C.muted }}>To:</span>
              <input type="date" value={toDate} onChange={e=>setToDate(e.target.value)} style={inp} />
              <select value={filterAG} onChange={e=>setFilterAG(e.target.value)}
                style={{ ...inp, background:C.white }}>
                <option value="All">All ages</option>
                {ageGroups.map(ag => <option key={ag} value={ag}>{ag}</option>)}
              </select>
            </div>
          </div>

          {/* Status / readiness */}
          {!ready && (unmappedTeams.length>0 || unmappedFields.length>0) && (
            <div style={{ background:"#FFF8F0", border:"1px solid #FED7AA", borderRadius:12, padding:"16px 18px" }}>
              <div style={{ fontWeight:700, color:"#92400E", fontSize:14, marginBottom:8 }}>
                Mapping needed before export
              </div>
              <p style={{ fontSize:13, color:"#92400E", margin:"0 0 10px", lineHeight:1.6 }}>
                These items in your selection don't have a Crossbar code yet. Look up (or create) each one in
                Crossbar, then add its code on the Mapping tab.
              </p>
              {unmappedTeams.length>0 && (
                <div style={{ fontSize:13, color:"#7C2D12", marginBottom:6 }}>
                  <strong>Teams:</strong> {unmappedTeams.map(t => t.name).join(", ")}
                </div>
              )}
              {unmappedFields.length>0 && (
                <div style={{ fontSize:13, color:"#7C2D12" }}>
                  <strong>Fields:</strong> {unmappedFields.map(f => f.name).join(", ")}
                </div>
              )}
              <button onClick={() => setTab("mapping")} style={{ marginTop:12, padding:"7px 14px",
                background:"#92400E", color:"#fff", border:"none", borderRadius:8, fontSize:13,
                fontWeight:600, cursor:"pointer", fontFamily:"var(--font-body)" }}>
                Go to Mapping →
              </button>
            </div>
          )}

          {events.length===0 && (
            <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`, padding:"24px",
              textAlign:"center", color:C.muted, fontSize:14 }}>
              No events match your selection.
            </div>
          )}

          {ready && (
            <div style={{ background:"#F0FDF4", border:"1px solid #86EFAC", borderRadius:12,
              padding:"18px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
              <div>
                <div style={{ fontWeight:700, fontSize:16, color:"#166534" }}>
                  {events.length} event{events.length!==1?"s":""} ready to export
                </div>
                <div style={{ fontSize:13, color:"#166534", marginTop:2 }}>
                  All teams and fields are mapped. CSV matches Crossbar's bulk-upload format.
                </div>
              </div>
              <Btn onClick={exportCSV}>Download CSV</Btn>
            </div>
          )}
        </div>
      )}

      {tab==="mapping" && (
        <div style={{ display:"flex", flexDirection:"column", gap:18 }}>
          <div style={{ background:"#EEF2FF", border:"1px solid #C7D2FE", borderRadius:10,
            padding:"12px 16px", fontSize:13, color:"#3730A3", lineHeight:1.6 }}>
            Enter the matching <strong>Crossbar Team Code</strong> (from Program → Season → Teams) and
            <strong> Facility / Space name</strong> (exactly as entered under Site → Facilities in Crossbar).
            These save to the database and persist across seasons.
          </div>

          {/* Teams mapping */}
          <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`, overflow:"hidden" }}>
            <div style={{ padding:"10px 16px", background:C.bg, borderBottom:`1px solid ${C.border}`,
              fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8 }}>TEAMS → CROSSBAR TEAM CODE</div>
            <div style={{ maxHeight:300, overflow:"auto" }}>
              {teams.map(t => (
                <div key={t.id} style={{ display:"flex", alignItems:"center", gap:12, padding:"8px 16px",
                  borderBottom:`1px solid ${C.border}` }}>
                  <div style={{ flex:1, fontSize:13 }}>
                    <span style={{ fontWeight:600 }}>{t.name}</span>
                    <span style={{ color:C.muted, marginLeft:8, fontSize:12 }}>{t.ageGroup}</span>
                  </div>
                  <input value={teamMap[t.id]||""} placeholder="Crossbar code"
                    onChange={e => setTeamMap(m => ({ ...m, [t.id]:e.target.value }))}
                    style={{ ...inp, width:180,
                      borderColor: (teamMap[t.id]||"").trim() ? C.border : "#FCA5A5" }} />
                </div>
              ))}
            </div>
          </div>

          {/* Fields mapping */}
          <div style={{ background:C.white, borderRadius:12, border:`1px solid ${C.border}`, overflow:"hidden" }}>
            <div style={{ padding:"10px 16px", background:C.bg, borderBottom:`1px solid ${C.border}`,
              fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8 }}>FIELDS → CROSSBAR FACILITY / SPACE</div>
            {fields.map(f => (
              <div key={f.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"8px 16px",
                borderBottom:`1px solid ${C.border}` }}>
                <div style={{ flex:1, fontSize:13 }}>
                  <span style={{ fontWeight:600 }}>{f.name}</span>
                  <span style={{ color:C.muted, marginLeft:8, fontSize:12 }}>{f.location}</span>
                </div>
                <input value={fieldMap[f.id]?.facility||""} placeholder="Facility name"
                  onChange={e => setFieldMap(m => ({ ...m, [f.id]:{ ...m[f.id], facility:e.target.value } }))}
                  style={{ ...inp, width:150,
                    borderColor: (fieldMap[f.id]?.facility||"").trim() ? C.border : "#FCA5A5" }} />
                <input value={fieldMap[f.id]?.space||""} placeholder="Space (optional)"
                  onChange={e => setFieldMap(m => ({ ...m, [f.id]:{ ...m[f.id], space:e.target.value } }))}
                  style={{ ...inp, width:150 }} />
              </div>
            ))}
          </div>

          <div style={{ display:"flex", alignItems:"center", gap:14 }}>
            <Btn onClick={saveMappings} disabled={saving}>{saving ? "Saving…" : "Save Mappings"}</Btn>
            {savedMsg && <span style={{ fontSize:13, color:C.success, fontWeight:600 }}>{savedMsg}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

const inp = {
  padding:"7px 10px", border:`1.5px solid ${C.border}`, borderRadius:"var(--r-sm)", fontSize:13,
  fontFamily:"var(--font-body)", outline:"none", background:C.white,
};

/* ── Field Lining Tracker ──────────────────────────────── */
function LiningTracker({ fields, games, liningLogs, upLiningLogs, user, today }) {
  const [logging, setLogging] = useState(null); // fieldId being logged
  const FRESH_DAYS  = 7;
  const WARN_DAYS   = 14;

  /* Last log entry per field */
  const lastLined = (fieldId) => {
    const logs = liningLogs
      .filter(l => l.fieldId === fieldId)
      .sort((a,b) => b.linedAt.localeCompare(a.linedAt));
    return logs[0] ?? null;
  };

  /* Days since last lining (null if never) */
  const daysSince = (fieldId) => {
    const last = lastLined(fieldId);
    if (!last) return null;
    const ms = new Date(today) - new Date(last.linedAt);
    return Math.floor(ms / 86400000);
  };

  /* Next game date on a given field */
  const nextGame = (fieldId) => {
    const upcoming = games
      .filter(g => g.fieldId === fieldId && g.date >= today)
      .sort((a,b) => a.date.localeCompare(b.date));
    return upcoming[0] ?? null;
  };

  /* Status derived from days */
  const getStatus = (days) => {
    if (days === null) return { label:"Never lined", color:C.danger, pct:100 };
    if (days <= FRESH_DAYS)  return { label:"Fresh",     color:C.success, pct: Math.round((days/WARN_DAYS)*100) };
    if (days <= WARN_DAYS)   return { label:"Line soon",  color:"#D97706", pct: Math.round((days/WARN_DAYS)*100) };
    return                          { label:"Overdue",    color:C.danger,  pct: 100 };
  };

  const logLining = async (fieldId) => {
    setLogging(fieldId);
    const entry = { id:uid(), fieldId, linedAt:today, linedBy:user.name };
    await upLiningLogs([...liningLogs, entry]);
    setLogging(null);
  };

  /* Sort: overdue first, then line-soon, then fresh */
  const sortedFields = [...fields].sort((a,b) => {
    const da = daysSince(a.id) ?? 999;
    const db = daysSince(b.id) ?? 999;
    return db - da;
  });

  return (
    <div>
      <PageHeader
        title="Field Lining"
        subtitle={`${fields.length} fields · log lining to track freshness`}
      />

      {fields.length === 0 && (
        <EmptyState icon="map-pin" msg="No fields configured yet. Ask an admin to add fields." />
      )}

      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(320px,1fr))", gap:16 }}>
        {sortedFields.map(field => {
          const days   = daysSince(field.id);
          const status = getStatus(days);
          const last   = lastLined(field.id);
          const next   = nextGame(field.id);
          const isLogging = logging === field.id;

          return (
            <div key={field._gkey || field.id} style={{ background:C.white, borderRadius:12, overflow:"hidden",
              border:`1px solid ${C.border}`, boxShadow:"0 1px 4px rgba(0,0,0,0.05)" }}>
              {/* Colour-coded top bar */}
              <div style={{ height:4, background:status.color }} />

              <div style={{ padding:"16px 18px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:12 }}>
                  <div>
                    <div style={{ fontWeight:700, fontSize:15, color:C.text }}>{field.name}</div>
                    <div style={{ fontSize:12, color:C.muted, marginTop:2 }}>{field.location}</div>
                  </div>
                  <span style={{ fontSize:11, padding:"3px 10px", borderRadius:20, fontWeight:700,
                    background:`${status.color}18`, color:status.color, flexShrink:0, marginLeft:8 }}>
                    {status.label}
                  </span>
                </div>

                {/* Progress bar */}
                <div style={{ background:"#F0EEE8", borderRadius:4, height:6, marginBottom:10, overflow:"hidden" }}>
                  <div style={{ height:"100%", borderRadius:4, transition:"width 0.4s",
                    background:status.color, width:`${Math.min(status.pct,100)}%` }} />
                </div>

                {/* Last lined / days since */}
                <div style={{ fontSize:12, color:C.sub, marginBottom:8 }}>
                  {last
                    ? <>Last lined: <strong style={{ color:C.text }}>
                        {fmtDate(last.linedAt, { weekday:"long", month:"long", day:"numeric" })}
                      </strong>
                      {last.linedBy && <span style={{ color:C.muted }}> by {last.linedBy}</span>}
                      {days !== null && <span style={{ color:status.color, fontWeight:600 }}> · {days}d ago</span>}
                    </>
                    : <span style={{ color:C.danger }}>Never logged — no baseline recorded</span>
                  }
                </div>

                {/* Next game */}
                {next && (
                  <div style={{ fontSize:12, color:C.muted, marginBottom:12 }}>
                    Next game: <strong style={{ color:C.text }}>
                      {fmtDate(next.date, { weekday:"short", month:"short", day:"numeric" })}
                    </strong>
                    {next.time && <span> at {fmtTime(next.time)}</span>}
                    {(() => {
                      const daysToGame = Math.floor((new Date(next.date) - new Date(today)) / 86400000);
                      if (daysToGame >= 0 && daysToGame <= 3 && (days === null || days > FRESH_DAYS)) {
                        return <span style={{ color:C.danger, fontWeight:600 }}> — line before this!</span>;
                      }
                      return null;
                    })()}
                  </div>
                )}

                {/* Log lining button */}
                <button
                  onClick={() => logLining(field.id)}
                  disabled={isLogging}
                  style={{ width:"100%", padding:"9px", background:status.color, color:C.white,
                    border:"none", borderRadius:8, fontSize:13, fontWeight:700,
                    cursor:isLogging?"not-allowed":"pointer", opacity:isLogging?0.6:1,
                    fontFamily:"var(--font-body)", transition:"opacity 0.15s" }}>
                  {isLogging ? "Logging…" : "Log Lined Today"}
                </button>
              </div>

              {/* Recent history */}
              {liningLogs.filter(l => l.fieldId === field.id).length > 1 && (
                <div style={{ borderTop:`1px solid ${C.border}`, padding:"10px 18px" }}>
                  <div style={{ fontSize:10, fontWeight:700, color:C.muted, letterSpacing:0.6, marginBottom:6 }}>
                    RECENT HISTORY
                  </div>
                  {liningLogs
                    .filter(l => l.fieldId === field.id)
                    .sort((a,b) => b.linedAt.localeCompare(a.linedAt))
                    .slice(0,3)
                    .map(l => (
                      <div key={l.id} style={{ fontSize:12, color:C.sub, padding:"3px 0",
                        display:"flex", justifyContent:"space-between" }}>
                        <span>{fmtDate(l.linedAt, { weekday:"short", month:"short", day:"numeric" })}</span>
                        {l.linedBy && <span style={{ color:C.muted }}>{l.linedBy}</span>}
                      </div>
                    ))
                  }
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Today's Schedule (read-only) ─────────────────────────────────────────── */
function TodaySchedule({ fields, games, practices, today }) {
  const todayGames = games
    .filter(g => g.date === today)
    .sort(byTime);
  const todayPractices = practices
    .filter(p => p.date === today)
    .sort(byTime);

  const formatted = fmtDate(today, { weekday:"long", month:"long", day:"numeric", year:"numeric" });

  return (
    <div>
      <PageHeader title="Today's Schedule" subtitle={formatted} />

      {todayGames.length === 0 && todayPractices.length === 0 && (
        <EmptyState icon="calendar" msg="No games or practices scheduled today." />
      )}

      {todayGames.length > 0 && (
        <div style={{ marginBottom:24 }}>
          <div style={{ fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8, marginBottom:10 }}>
            GAMES · {todayGames.length}
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
            {todayGames.map(g => (
              <div key={g.id} style={{ background:C.white, borderRadius:10, padding:"14px 18px",
                border:`1px solid ${C.border}`, display:"flex", alignItems:"center", gap:14 }}>
                <div style={{ fontFamily:"var(--font-display)", fontSize:20, color:C.red,
                  fontWeight:700, minWidth:64, flexShrink:0 }}>{g.time||"—"}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontWeight:700, fontSize:14, color:C.text }}>
                    {g.homeTeamName} <span style={{ color:C.muted, fontWeight:400 }}>vs</span> {g.awayTeamName}
                  </div>
                  <div style={{ fontSize:12, color:C.muted, marginTop:2 }}>{g.fieldName}</div>
                </div>
                {g.ageGroup && (
                  <span style={{ fontSize:11, padding:"2px 8px", borderRadius:10,
                    background:C.red, color:C.white, fontWeight:700, flexShrink:0 }}>{g.ageGroup}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {todayPractices.length > 0 && (
        <div>
          <div style={{ fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8, marginBottom:10 }}>
            PRACTICES · {todayPractices.length}
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
            {todayPractices.map(p => (
              <div key={p.id} style={{ background:C.white, borderRadius:10, padding:"14px 18px",
                border:`1px solid ${C.border}`, display:"flex", alignItems:"center", gap:14 }}>
                <div style={{ fontFamily:"var(--font-display)", fontSize:20, color:"#185FA5",
                  fontWeight:700, minWidth:64, flexShrink:0 }}>{p.time||"—"}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontWeight:700, fontSize:14, color:C.text }}>{p.teamName}</div>
                  <div style={{ fontSize:12, color:C.muted, marginTop:2 }}>{p.fieldName}</div>
                </div>
                {p.ageGroup && (
                  <span style={{ fontSize:11, padding:"2px 8px", borderRadius:10,
                    background:"#185FA520", color:"#185FA5", fontWeight:700, flexShrink:0 }}>{p.ageGroup}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   STAFF DASHBOARD  (full access minus user management)
═══════════════════════════════════════════════════════════ */
function StaffDashboard(props) {
  const { onLogout, teams, fields, games, practices, leagues, requests,
          upTeams, upFields, upGames, upBlocked, upPractices, upLeagues,
          upRequests, user } = props;
  const [tab, setTab] = useState("teams");
  const [activeLeagueId, setActiveLeagueId] = useState(leagues[0]?.id || "");

  const effectiveId  = activeLeagueId || leagues[0]?.id || "";
  const activeLeague = leagues.find(l => l.id === effectiveId) || leagues[0] || null;

  const leagueTeams     = teams.filter(t => t.leagueId === effectiveId);
  const leagueGames     = games.filter(g => g.leagueId === effectiveId);
  const leaguePractices = practices.filter(p => p.leagueId === effectiveId);

  const staffUpTeams     = async v => upTeams([...teams.filter(t => t.leagueId !== effectiveId), ...v]);
  const staffUpGames     = async v => upGames([...games.filter(g => g.leagueId !== effectiveId), ...v]);
  const staffUpPractices = async v => upPractices([...practices.filter(p => p.leagueId !== effectiveId), ...v]);

  const staffProps = {
    ...props,
    teams:       leagueTeams,
    games:       leagueGames,
    practices:   leaguePractices,
    upTeams:     staffUpTeams,
    upGames:     staffUpGames,
    upPractices: staffUpPractices,
    activeLeagueId: effectiveId,
    activeLeague,
  };

  const NAV = [
    { id:"teams",     icon:"ti-users", label:"Teams" },
    { id:"fields",    icon:"ti-map-pin", label:"Fields" },
    { id:"schedule",  icon:"ti-calendar", label:"Schedule" },
    { id:"generator", icon:"ti-bolt", label:"Generator" },
    { id:"practices", icon:"ti-clipboard-list", label:"Practices" },
    { id:"requests",  icon:"ti-inbox", label:"Field Requests" },
    { id:"leagues",   icon:"ti-trophy", label:"Leagues" },
  ];

  const pendingReqs = requests.filter(r => r.status === "pending" && !staleReq(r));
  const stats = [
    { label:"Teams",   value:leagueTeams.length },
    { label:"Fields",  value:fields.length },
    { label:"Games",   value:leagueGames.length },
    { label:"Pending", value:pendingReqs.length, highlight: pendingReqs.length > 0 },
  ];

  return (
    <div className="csc-shell" style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      <div className="csc-rail" style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"18px 18px 14px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <Logo size={38} />
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:700, fontSize:15, lineHeight:1 }}>CARDINAL</div>
              <div style={{ color:C.red, fontSize:9.5, fontWeight:700, letterSpacing:2.2, marginTop:2 }}>SOCCER CLUB</div>
              <div style={{ color:"var(--ink-faint)", fontSize:11, fontWeight:600, letterSpacing:1 }}>
                {user.name.toUpperCase()}
              </div>
            </div>
          </div>
          <select value={effectiveId}
            onChange={e => { setActiveLeagueId(e.target.value); setTab("teams"); }}
            style={{ width:"100%", padding:"8px 10px", background:C.white,
              color:"var(--ink)", border:"1.5px solid var(--line)", borderRadius:8,
              fontSize:13, fontWeight:600, outline:"none", cursor:"pointer",
              fontFamily:"var(--font-body)" }}>
            {leagues.map(l => (
              <option key={l.id} value={l.id} style={{ background:C.white, color:"var(--ink)" }}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <nav className="csc-nav" style={{ flex:1, padding:"14px 10px" }}>
          {NAV.map(n => (
            <button key={n.id} onClick={() => setTab(n.id)} style={{
              width:"100%", display:"flex", alignItems:"center", gap:10, padding:"10px 12px",
              background: tab===n.id ? C.red : "transparent",
              color: tab===n.id ? C.white : "var(--ink-2)",
              border:"none", borderRadius:8, fontSize:14, fontWeight:500,
              cursor:"pointer", marginBottom:3, textAlign:"left",
              boxShadow: tab===n.id ? "0 2px 8px rgba(200,16,46,0.4)" : "none",
              transition:"all 0.15s",
            }}>
              <Icon name={n.icon.replace("ti-","")} size={16} />
              {n.label}
              {n.id==="requests" && pendingReqs.length > 0 && (
                <span style={{ marginLeft:"auto", background:C.gold, color:C.navy,
                  borderRadius:10, fontSize:11, fontWeight:700, padding:"2px 7px" }}>
                  {pendingReqs.length}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div style={{ padding:"14px", borderTop:"1px solid var(--line)",
          borderBottom:"1px solid var(--line)" }}>
          {stats.map(s => (
            <div key={s.label} style={{ display:"flex", justifyContent:"space-between",
              padding:"4px 0", fontSize:12 }}>
              <span style={{ color:"var(--ink-faint)" }}>{s.label}</span>
              <span style={{ color: s.highlight ? C.red : "var(--ink)", fontWeight:600 }}>{s.value}</span>
            </div>
          ))}
        </div>

        <div style={{ padding:"12px 10px" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:C.white, color:"var(--ink-2)",
            border:"none", borderRadius:8, fontSize:13, cursor:"pointer" }}>
            ← Sign Out
          </button>
        </div>
      </div>

      <div className="csc-main" style={{ flex:1, overflow:"auto", padding:28 }}>
        {tab==="teams"     && <TeamsManager    {...staffProps} />}
        {tab==="fields"    && <FieldsManager   {...staffProps} games={props.games} practices={props.practices} teams={props.teams} />}
        {tab==="schedule"  && <ScheduleViewer  {...staffProps} allGames={props.games} allPractices={props.practices} allTeams={props.teams} />}
        {tab==="generator" && <ScheduleGenerator {...staffProps} allGames={props.games} allPractices={props.practices} onDone={() => setTab("schedule")} />}
        {tab==="practices" && <PracticesAdmin  {...staffProps} />}
        {tab==="requests"  && <SchedulerRequests {...staffProps} allGames={props.games} allPractices={props.practices} />}
        {tab==="leagues"   && <LeaguesManager  {...props} />}
      </div>
    </div>
  );
}
/* ═══════════════════════════════════════════════════════════
   SCHEDULER DASHBOARD
═══════════════════════════════════════════════════════════ */
function SchedulerDashboard({ user, fields, blocked, games, practices, requests,
                               upBlocked, upPractices, upRequests, onLogout }) {
  const [tab, setTab] = useState("requests");
  const pending = requests.filter(r => r.status === "pending" && !staleReq(r));

  return (
    <div className="csc-shell" style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      <div className="csc-rail" style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.gold,
              display:"flex", alignItems:"center", justifyContent:"center" }}><Icon name="calendar-event" size={18} color={"#fff"} /></div>
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:700, fontSize:15, lineHeight:1 }}>CARDINAL</div>
              <div style={{ color:C.red, fontSize:9.5, fontWeight:700, letterSpacing:2.2, marginTop:2 }}>SOCCER CLUB</div>
              <div style={{ color:"var(--ink-faint)", fontSize:10.5, fontWeight:700, letterSpacing:1, marginTop:3 }}>
                FIELD SCHEDULER
              </div>
            </div>
          </div>
        </div>
        <nav className="csc-nav" style={{ flex:1, padding:"14px 10px" }}>
          {[
            { id:"requests", icon:"ti-inbox", label:"Requests", badge: pending.length },
            { id:"calendar", icon:"ti-map-pin", label:"Field Calendar" },
          ].map(n => (
            <button key={n.id} onClick={() => setTab(n.id)} style={{
              width:"100%", display:"flex", alignItems:"center", gap:10, padding:"10px 12px",
              background:tab===n.id?C.red:"transparent", color:tab===n.id?C.white:"var(--ink-2)",
              border:"none", borderRadius:8, fontSize:14, fontWeight:500, cursor:"pointer",
              marginBottom:3, textAlign:"left", transition:"all 0.15s",
              boxShadow:tab===n.id?"0 2px 8px rgba(200,16,46,0.4)":"none"
            }}>
              <Icon name={n.icon.replace("ti-","")} size={16} />
              {n.label}
              {n.badge > 0 && (
                <span style={{ marginLeft:"auto", background:C.gold, color:C.navy,
                  borderRadius:10, fontSize:11, fontWeight:700, padding:"2px 8px" }}>
                  {n.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div style={{ padding:"12px 10px", borderTop:"1px solid var(--line)" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:C.white, color:"var(--ink-2)",
            border:"none", borderRadius:8, fontSize:13, cursor:"pointer" }}>← Sign Out</button>
        </div>
      </div>

      <div className="csc-main" style={{ flex:1, overflow:"auto", padding:28 }}>
        {tab==="requests" && (
          <SchedulerRequests
            requests={requests} fields={fields} games={games} practices={practices}
            blocked={blocked} upRequests={upRequests} upPractices={upPractices} user={user} />
        )}
        {tab==="calendar" && (
          <FieldCalendarView fields={fields} blocked={blocked} games={games} practices={practices}
            upBlocked={upBlocked} isScheduler />
        )}
      </div>
    </div>
  );
}

/* ─── SCHEDULER REQUESTS PANEL ───────────────────────────── */
function SchedulerRequests({ requests, fields, games, practices, blocked = [], allGames = null, allPractices = null, upRequests, upPractices, user = null }) {
  const [filter,  setFilter]  = useState("pending");
  const [modal,   setModal]   = useState(null);

  const filtered = requests
    .filter(r => filter==="all" || r.status===filter)
    .sort((a,b) => (a.createdAt || "").localeCompare(b.createdAt || ""));

  const handleDecision = async ({ req, decision, note, altFieldId, altFieldName, altDate, altStart, altEnd, asScrimmage }) => {
    const isAlt = decision === "denied" &&
      (altFieldId || altDate !== req.date || altStart !== req.startTime || altEnd !== req.endTime);
    const updated = requests.map(r => r.id!==req.id ? r : {
      ...r,
      status:        decision,
      decidedBy:     user?.name || "",
      schedulerNote: note||"",
      altFieldId:    isAlt ? (altFieldId||"")   : "",
      altFieldName:  isAlt ? (altFieldName||"") : "",
      altDate:       isAlt ? (altDate||"")      : "",
      altStartTime:  isAlt ? (altStart||"")     : "",
      altEndTime:    isAlt ? (altEnd||"")       : "",
    });
    // If approving: re-check the slot FIRST (it may have been booked since the
    // coach submitted). Conflicts abort before anything is written, so the
    // request stays pending and nothing double-books.
    if (decision === "approved") {
      const reqWin = { fieldId: req.fieldId, date: req.date, time: req.startTime, endTime: req.endTime };
      const hard = findFieldConflicts(reqWin, allGames || games, [], blocked, 60);
      if (hard.length) {
        reportSaveError(`Can't approve — ${req.fieldName} already has ${hard[0]} on ${req.date}. Suggest an alternative time instead.`);
        return;
      }
      const cap = fields.find(f => f.id === req.fieldId)?.practiceCapacity ?? 2;
      const sharing = overlappingPractices(reqWin, allPractices || practices, 60);
      const resv = sharing.find(p => p.fullField);
      if (resv) {
        reportSaveError(`Can't approve — ${req.fieldName} is reserved for a scrimmage (${resv.teamName || "another team"}) on ${req.date}. Suggest an alternative time instead.`);
        return;
      }
      if (asScrimmage && sharing.length > 0) {
        reportSaveError(`Can't approve as a scrimmage — ${req.fieldName} already has ${sharing.length} practice${sharing.length > 1 ? "s" : ""} in that window (a scrimmage needs the whole field). Move them first or approve as a normal practice.`);
        return;
      }
      if (sharing.length >= cap) {
        reportSaveError(`Can't approve — ${req.fieldName} is at practice capacity (${sharing.length}/${cap}) on ${req.date}. Suggest an alternative time instead.`);
        return;
      }
    }
    await upRequests(updated);
    if (decision === "approved") {
      const practice = {
        id:        uid(),
        teamId:    req.teamId,    teamName:  req.teamName,
        coachName: req.coachName, fieldId:   req.fieldId,
        fieldName: req.fieldName, date:      req.date,
        time:      normTime(req.startTime), endTime:   normTime(req.endTime),
        fullField: !!asScrimmage, createdBy: user?.name || "",
        ageGroup:  req.ageGroup,
        notes:     req.notes||"", leagueId:  req.leagueId||"",
      };
      await upPractices([...practices, practice]);
    }

    // Email coach
    if (req.coachEmail) {
      await sendEmail({
        to: req.coachEmail,
        subject: decision==="approved"
          ? `Practice Confirmed — ${req.fieldName}`
          : isAlt
            ? `Alternative Suggested — ${req.teamName}`
            : `Practice Request Denied — ${req.fieldName}`,
        html: cscEmailBrand(
          decision==="approved" ? "Practice confirmed"
          : isAlt ? "Alternative time suggested" : "Practice request update",
          decision==="approved" ? `
          <p style="font-size:16px;color:#231F20;margin:0 0 12px"><strong>Your practice has been confirmed!</strong></p>
          <p><strong>Field:</strong> ${req.fieldName}</p>
          <p><strong>Date:</strong> ${new Date(req.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})}</p>
          <p><strong>Time:</strong> ${req.startTime} – ${req.endTime}</p>
          ${note ? `<p><strong>Note from scheduler:</strong> ${note}</p>` : ""}
        ` : isAlt ? `
          <p>Your original request for <strong>${req.fieldName}</strong> on ${req.date} at ${req.startTime} was not available.</p>
          <p><strong>Suggested alternative:</strong> ${altFieldName||req.fieldName} · ${altDate||req.date} · ${altStart}–${altEnd}</p>
          ${note ? `<p><strong>Note:</strong> ${note}</p>` : ""}
          <p>If the suggested time works, please submit a new request for it.</p>
        ` : `
          <p>Your request for <strong>${req.fieldName}</strong> on ${req.date} at ${req.startTime} was not approved.</p>
          ${note ? `<p><strong>Reason:</strong> ${note}</p>` : ""}
          <p><a href="${window.location.origin}" style="color:#D02350;font-weight:bold">Submit a new request &rarr;</a></p>
        `),
      });
    }
    setModal(null);
  };

  const stale = requests.filter(staleReq);
  const counts = { pending: requests.filter(r => r.status === "pending" && !staleReq(r)).length,
                   approved: requests.filter(r=>r.status==="approved").length,
                   denied: requests.filter(r=>r.status==="denied").length };

  return (
    <div>
      <PageHeader title="Field Requests"
        subtitle={`${counts.pending} pending · ${counts.approved} approved · ${counts.denied} denied`} />
      <div style={{ display:"flex", gap:8, marginBottom:20 }}>
        {[["pending","Pending"],["approved","Approved"],["denied","Denied"],["all","All"]].map(([v,l]) => (
          <Chip key={v} active={filter===v} onClick={() => setFilter(v)}>{l}</Chip>
        ))}
      </div>

      {filtered.length === 0
        ? <EmptyState icon="ti-inbox" msg={filter==="pending" ? "No pending requests — you're all caught up!" : "No requests in this category."} />
        : (
          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            {filtered.map(r => {
              const d = new Date(r.date+"T12:00:00");
              if (staleReq(r)) return null;
              const isPending = r.status === "pending";
              return (
                <div key={r.id} style={{ background:C.white, borderRadius:12, padding:"18px 20px",
                  border:`1px solid ${C.border}`,
                  borderLeft:`4px solid ${isPending?C.warn:r.status==="approved"?C.success:C.danger}` }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:16 }}>
                    <div style={{ flex:1 }}>
                      <div style={{ display:"flex", gap:10, alignItems:"center", flexWrap:"wrap" }}>
                        <span style={{ fontWeight:700, fontSize:15 }}>{r.teamName}</span>
                        {r.createdAt && <span style={{ fontSize:11, color:C.muted, marginLeft:8 }}>
                          received {new Date(r.createdAt).toLocaleString([], { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" })}</span>}
                        {r.status !== "pending" && r.decidedBy && <span style={{ fontSize:11, color:C.muted, marginLeft:8 }}>
                          · {r.status} by {r.decidedBy}</span>}
                        {r.status === "pending" && (() => {
                          const w = { fieldId: r.fieldId, date: r.date, time: r.startTime, endTime: r.endTime };
                          const hard = findFieldConflicts(w, allGames || games, [], blocked, 60);
                          if (hard.length) return (
                            <div style={{ fontSize:12, color:"#D02350", fontWeight:700, marginTop:3 }}>
                              ⚠ Conflict — {hard[0]}{hard.length > 1 ? ` (+${hard.length-1} more)` : ""}
                            </div>
                          );
                          const cap = fields.find(f => f.id === r.fieldId)?.practiceCapacity ?? 2;
                          const sh = overlappingPractices(w, allPractices || practices, 60);
                          const sc = sh.find(p => p.fullField);
                          if (sc) return (
                            <div style={{ fontSize:12, color:"#D02350", fontWeight:700, marginTop:3 }}>
                              ⚠ Field reserved — scrimmage: {sc.teamName || "another team"}
                            </div>
                          );
                          if (sh.length >= cap) return (
                            <div style={{ fontSize:12, color:"#D02350", fontWeight:700, marginTop:3 }}>
                              ⚠ Field at practice capacity ({sh.length}/{cap})
                            </div>
                          );
                          if (sh.length) return (
                            <div style={{ fontSize:11.5, color:"#92400E", fontWeight:700, marginTop:3 }}>
                              ◐ Would share with {sh[0].teamName || "another team"} — {sh.length}/{cap} used now, {sh.length + 1}/{cap} after approval
                            </div>
                          );
                          return (
                            <div style={{ fontSize:11.5, color:"#166534", fontWeight:600, marginTop:3 }}>
                              ✓ Slot open
                            </div>
                          );
                        })()}
                        {r.status === "pending" && (() => {
                          const { ws, we } = weekOf(r.date);
                          const wk = (allPractices || practices).filter(p =>
                            p.teamId === r.teamId && p.date >= ws && p.date <= we);
                          const sibs = requests.filter(q => q.id !== r.id && q.teamId === r.teamId
                            && q.status === "pending" && !staleReq(q) && q.date >= ws && q.date <= we).length;
                          if (!wk.length && !sibs) return (
                            <div style={{ fontSize:11, color:C.muted, marginTop:2 }}>
                              First practice that week for this team
                            </div>
                          );
                          const days = wk.map(p =>
                            new Date(p.date + "T12:00:00").toLocaleDateString("en-US", { weekday:"short" })).join(", ");
                          return (
                            <div style={{ fontSize:11, color:"#92400E", fontWeight:600, marginTop:2 }}>
                              Team already has {wk.length} practice{wk.length !== 1 ? "s" : ""} that week{days ? ` (${days})` : ""}{sibs ? ` · +${sibs} more pending that week` : ""}
                            </div>
                          );
                        })()}
                        <span style={{ fontSize:11, background:C.red, color:"#fff",
                          padding:"2px 7px", borderRadius:8 }}>{r.ageGroup}</span>
                        <span style={{ fontSize:12, color:C.muted }}>via {r.coachName}</span>
                      </div>
                      <div style={{ fontSize:13, color:C.sub, marginTop:6 }}>
                        {r.fieldName} · {d.toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})} · {fmtRange(r.startTime, r.endTime)}
                      </div>
                      {r.notes && <div style={{ fontSize:12, color:C.muted, marginTop:4, fontStyle:"italic" }}>"{r.notes}"</div>}
                      {r.schedulerNote && (
                        <div style={{ fontSize:12, color:C.sub, marginTop:6 }}>{r.schedulerNote}</div>
                      )}
                    </div>
                    <div style={{ display:"flex", flexDirection:"column", gap:6, flexShrink:0 }}>
                      {isPending && (
                        <Btn onClick={() => setModal(r)}>Review →</Btn>
                      )}
                      {!isPending && (
                        <span style={{ fontSize:11, padding:"4px 10px", borderRadius:10, fontWeight:700,
                          background:r.status==="approved"?"#DCFCE7":"#FEE2E2",
                          color:r.status==="approved"?C.success:C.danger }}>
                          {r.status.toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      }

      {modal && (
        <Modal title="Review Practice Request" onClose={() => setModal(null)}>
          <ReviewModal req={modal} fields={fields}
            games={allGames || games} practices={allPractices || practices} blocked={blocked}
            onDecide={handleDecision} onClose={() => setModal(null)} />
        </Modal>
      )}
    </div>
  );
}

function ReviewModal({ req, fields, games = [], practices = [], blocked = [], onDecide, onClose }) {
  // Verdict for the requested slot, computed once at open
  const reqWin  = { fieldId: req.fieldId, date: req.date, time: req.startTime, endTime: req.endTime };
  const reqHard = findFieldConflicts(reqWin, games, [], blocked, 60);
  const reqCap  = fields.find(f => f.id === req.fieldId)?.practiceCapacity ?? 2;
  const reqShare = overlappingPractices(reqWin, practices, 60);
  const reqScrim = reqShare.find(p => p.fullField);
  const reqBad  = reqHard.length > 0 || !!reqScrim || reqShare.length >= reqCap;
  // A request that can't be approved shouldn't default to Approve
  const [decision, setDecision] = useState(reqBad ? "denied" : "approved");
  const [asScrim,  setAsScrim]  = useState(false);
  const [note,     setNote]     = useState("");
  const [altField, setAltField] = useState("");
  const [altDate,  setAltDate]  = useState(req.date || "");
  const [altStart, setAltStart] = useState(req.startTime || "");
  const [altEnd,   setAltEnd]   = useState(req.endTime || "");

  const altFieldObj = fields.find(f => f.id === altField);
  const altStatus = (fid) => {
    const w = { fieldId: fid, date: altDate || req.date,
                time: altStart || req.startTime, endTime: altEnd || req.endTime };
    const hardC = findFieldConflicts(w, games, [], blocked, 60);
    if (hardC.some(c => c.startsWith("blocked"))) return { s:"blocked", txt:" — Blocked" };
    if (hardC.length) return { s:"busy", txt:" — Booked" };
    const capF = fields.find(f => f.id === fid)?.practiceCapacity ?? 2;
    const n = overlappingPractices(w, practices, 60).length;
    if (n >= capF) return { s:"full", txt:" — Full" };
    if (n > 0) return { s:"share", txt:` — ${n}/${capF} used, room to share` };
    return { s:"open", txt:" — Open" };
  };

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      {/* Request summary */}
      <div style={{ padding:"12px 14px", background:C.bg, borderRadius:10 }}>
        <div style={{ fontWeight:700, fontSize:14, marginBottom:6 }}>{req.teamName} · {req.ageGroup}</div>
        <div style={{ fontSize:13, color:C.sub }}>{req.fieldName}</div>
        <div style={{ fontSize:13, color:C.sub }}>
          {new Date(req.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})}
          &nbsp;· {req.startTime}–{req.endTime}
        </div>
        {req.notes && <div style={{ fontSize:12, color:C.muted, marginTop:4, fontStyle:"italic" }}>"{req.notes}"</div>}
      </div>

      {/* Decision */}
      <div>
        {(() => {
          const { ws, we } = weekOf(req.date);
          const wk = practices.filter(p => p.teamId === req.teamId && p.date >= ws && p.date <= we);
          if (!wk.length) return null;
          const days = wk.map(p =>
            new Date(p.date + "T12:00:00").toLocaleDateString("en-US", { weekday:"short" })).join(", ");
          return (
            <div style={{ padding:"8px 12px", background:C.bg, borderRadius:8, fontSize:12.5, color:C.text }}>
              <strong>{req.teamName}</strong> already has {wk.length} practice{wk.length !== 1 ? "s" : ""} the week of {ws} ({days}).
              Rec teams typically practice once a week; Travel twice.
            </div>
          );
        })()}
        {reqHard.length > 0 && (
          <div style={{ padding:"9px 12px", background:"#FEE2E2", border:"1px solid #FCA5A5",
            borderRadius:8, fontSize:12.5, fontWeight:700, color:C.danger }}>
            ⚠ Can't be approved — {reqHard[0]}{reqHard.length > 1 ? ` (+${reqHard.length-1} more)` : ""}
          </div>
        )}
        {reqHard.length === 0 && reqScrim && (
          <div style={{ padding:"9px 12px", background:"#FEE2E2", border:"1px solid #FCA5A5",
            borderRadius:8, fontSize:12.5, fontWeight:700, color:C.danger }}>
            ⚠ Field reserved — scrimmage: {reqScrim.teamName || "another team"}
          </div>
        )}
        {reqHard.length === 0 && !reqScrim && reqShare.length >= reqCap && (
          <div style={{ padding:"9px 12px", background:"#FEE2E2", border:"1px solid #FCA5A5",
            borderRadius:8, fontSize:12.5, fontWeight:700, color:C.danger }}>
            ⚠ Field at practice capacity ({reqShare.length}/{reqCap})
          </div>
        )}
        {reqHard.length === 0 && reqShare.length > 0 && reqShare.length < reqCap && (
          <div style={{ padding:"9px 12px", background:"#FFF8E6", border:"1px solid #F5C97B",
            borderRadius:8, fontSize:12.5, fontWeight:700, color:"#92400E" }}>
            ◐ {reqShare.length}/{reqCap} used now — approving shares with {reqShare[0].teamName || "another team"} and makes it {reqShare.length + 1}/{reqCap}
          </div>
        )}
        <Label>DECISION</Label>
        <div style={{ display:"flex", gap:8, marginTop:8 }}>
          {[["approved","Approve"],["denied","Deny"]].map(([v,l]) => (
            <button key={v} onClick={() => setDecision(v)} style={{
              flex:1, padding:"10px", border:`1px solid ${decision===v?(v==="approved"?C.success:C.danger):C.border}`,
              background:decision===v?(v==="approved"?"#DCFCE7":"#FEE2E2"):C.white,
              color:decision===v?(v==="approved"?C.success:C.danger):C.sub,
              borderRadius:8, fontSize:14, fontWeight:700, cursor:"pointer"
            }}>{l}</button>
          ))}
        </div>
      </div>

      <FInput label="Note to Coach (optional)" value={note}
        onChange={e => setNote(e.target.value)}
        placeholder={decision==="denied" ? "e.g. Field reserved for travel team that day" : "e.g. See you there! Cones will be set up."} />

      {/* Alternative suggestion (only when denying) */}
      {decision === "denied" && (
        <div style={{ padding:"12px 14px", background:"#EEF2FF", border:"1px solid #C7D2FE",
          borderRadius:10 }}>
          <div style={{ fontSize:12, fontWeight:700, color:"#4338CA", marginBottom:10 }}>
            SUGGEST AN ALTERNATIVE (OPTIONAL)
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            <div>
              <Label>ALTERNATIVE FIELD</Label>
              <select value={altField} onChange={e => setAltField(e.target.value)} style={{
                width:"100%", padding:"8px 10px", border:`1px solid ${C.border}`,
                borderRadius:8, fontSize:13, marginTop:6, outline:"none",
                fontFamily:"var(--font-body)", background:C.white }}>
                <option value="">— Same field, different time —</option>
                {fields.filter(f=>f.id!==req.fieldId).map(f => {
                  const st = altStatus(f.id);
                  return (
                    <option key={f.id} value={f.id}
                      disabled={st.s === "blocked" || st.s === "busy" || st.s === "full"}>
                      {f.name} · {f.location}{st.txt}
                    </option>
                  );
                })}
              </select>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8 }}>
              <FInput label="Alt Date" type="date" value={altDate} onChange={e=>setAltDate(e.target.value)} />
              <FInput label="Start" value={altStart} onChange={e=>setAltStart(e.target.value)} placeholder={req.startTime} />
              <FInput label="End"   value={altEnd}   onChange={e=>setAltEnd(e.target.value)}   placeholder={req.endTime} />
            </div>
          </div>
        </div>
      )}

      <div style={{ display:"flex", gap:10, marginTop:4 }}>
        {decision === "approved" && (
          <label style={{ display:"flex", alignItems:"center", gap:8, fontSize:13, fontWeight:600,
            color:C.text, cursor:"pointer", marginBottom:12 }}>
            <input type="checkbox" checked={asScrim} onChange={e => setAsScrim(e.target.checked)} />
            Scrimmage — reserve the whole field (no sharing)
          </label>
        )}
        <Btn onClick={() => onDecide({
          req, decision, note, asScrimmage: asScrim,
          altFieldId:   altField,
          altFieldName: altFieldObj?.name||"",
          altDate, altStart, altEnd
        })} full>Send Decision</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   SHARED PRIMITIVES
═══════════════════════════════════════════════════════════ */

/* ─── INLINE SVG ICONS ───────────────────────────────────────────────────── */
const ICONS = {
  "users":          <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></>,
  "map-pin":        <><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></>,
  "calendar":       <><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></>,
  "bolt":           <><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></>,
  "clipboard-list": <><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><line x1="9" y1="12" x2="9" y2="12.01"/><line x1="13" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="9" y2="16.01"/><line x1="13" y1="16" x2="15" y2="16"/></>,
  "inbox":          <><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></>,
  "trophy":         <><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/></>,
  "key":            <><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></>,
  "pencil":         <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></>,
  "trash":          <><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></>,
  "circle-check":   <><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></>,
  "alert-triangle": <><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></>,
  "calendar-event": <><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><rect x="8" y="14" width="2" height="3" rx="0.5"/></>,
  "layout-grid":    <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  "chevron-down":   <><polyline points="6 9 12 15 18 9"/></>,
  "chevron-up":     <><polyline points="18 15 12 9 6 15"/></>,
  "whistle":        <><circle cx="9" cy="14" r="6"/><path d="M14.5 11.5L21 8"/><path d="M14.5 13L21 11"/><path d="M9 8V5h4"/></>,
  "printer":        <><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></>,
  "upload":         <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></>,
};
function Icon({ name, size=16, color="currentColor" }) {
  const paths = ICONS[name] || ICONS["circle-check"];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke={color} strokeWidth={size <= 16 ? 2.5 : 2}
      strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true"
      style={{ display:"inline-block", verticalAlign:"middle", flexShrink:0 }}>
      {paths}
    </svg>
  );
}

/* Full weekday + month — how a volunteer actually says it */
function fmtDate(dateStr, opts) {
  const base = { weekday:"long", month:"long", day:"numeric" };
  return new Date(dateStr+"T12:00:00").toLocaleDateString("en-US", opts || base);
}

function PageHeader({ title, subtitle, action }) {
  return (
    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-end", marginBottom:24 }}>
      <div>
        <h2 style={{ fontFamily:"var(--font-display)", fontSize:30, fontWeight:700,
          color:"var(--ink)", margin:0, lineHeight:1 }}>{title}</h2>
        {subtitle && <div style={{ fontSize:13.5, color:"var(--ink-2)", marginTop:6 }}>{subtitle}</div>}
      </div>
      {action}
    </div>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex",
      alignItems:"center", justifyContent:"center", zIndex:1000 }}
      onClick={e => e.target===e.currentTarget && onClose()}>
      <div style={{ background:C.white, borderRadius:"var(--r-lg)", padding:28, width:460,
        maxWidth:"92vw", maxHeight:"88vh", overflow:"auto", border:"1.5px solid var(--line)",
        boxShadow:"0 24px 64px rgba(35,31,32,0.22)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:22 }}>
          <h3 style={{ fontFamily:"var(--font-display)", fontSize:21, fontWeight:600, color:"var(--ink)", margin:0 }}>
            {title}
          </h3>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:22,
            cursor:"pointer", color:C.muted, lineHeight:1 }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* Reusable confirmation dialog. Pass `confirm` (a {title, message, detail, onConfirm}
   object) and `setConfirm` to close it. onConfirm may be async; the button shows a
   working state until it resolves. */
function ConfirmModal({ confirm, onClose }) {
  const [working, setWorking] = useState(false);
  const lock = useRef(false);   // ref is the real lock — state alone can't stop two clicks landing before a re-render
  if (!confirm) return null;

  const run = async () => {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    try { await confirm.onConfirm(); }
    finally { lock.current = false; setWorking(false); onClose(); }
  };

  return (
    <Modal title={confirm.title || "Confirm"} onClose={() => !working && onClose()}>
      <div style={{ display:"flex", flexDirection:"column", gap:18 }}>
        {confirm.detail && (
          <div style={{ padding:"14px 16px", background:C.bg, borderRadius:10,
            border:`1px solid ${C.border}` }}>
            <div style={{ fontWeight:700, fontSize:15, color:C.text }}>{confirm.detail}</div>
            {confirm.sub && <div style={{ fontSize:13, color:C.muted, marginTop:3 }}>{confirm.sub}</div>}
          </div>
        )}
        <p style={{ fontSize:14, color:C.sub, lineHeight:1.6, margin:0 }}>
          {confirm.message}
        </p>
        <div style={{ display:"flex", gap:10 }}>
          <button onClick={run} disabled={working} style={{
            flex:1, padding:"10px", background:C.danger, color:C.white, border:"none",
            borderRadius:8, fontSize:14, fontWeight:700, fontFamily:"var(--font-body)",
            cursor:working ? "not-allowed" : "pointer", opacity:working ? 0.6 : 1 }}>
            {working ? "Working…" : (confirm.confirmLabel || "Yes, remove")}
          </button>
          {confirm.altLabel && (
            <button onClick={async () => { if (lock.current) return; lock.current = true; setWorking(true);
                try { await confirm.onAlt?.(); } finally { lock.current = false; setWorking(false); onClose(); } }}
              disabled={working} style={{
                flex:1, padding:"10px", background:C.white, color:C.danger,
                border:`1.5px solid ${C.danger}`, borderRadius:8, fontSize:14, fontWeight:700,
                fontFamily:"var(--font-body)", cursor:working ? "not-allowed" : "pointer",
                opacity:working ? 0.6 : 1 }}>
              {confirm.altLabel}
            </button>
          )}
          <Btn onClick={() => onClose()} outline disabled={working}>Cancel</Btn>
        </div>
      </div>
    </Modal>
  );
}

function FInput({ label, ...props }) {
  return (
    <div>
      {label && <Label>{label}</Label>}
      <input {...props} style={{ width:"100%", padding:"10px 12px", border:`1.5px solid ${C.border}`,
        borderRadius:"var(--r-sm)", fontSize:14, outline:"none", marginTop:label?8:0, background:C.white,
        transition:"border-color 0.15s", ...props.style }} />
    </div>
  );
}

function Label({ children, style }) {
  return <div style={{ fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8, ...style }}>{children}</div>;
}

function SectionLabel({ children, style }) {
  return <div style={{ fontSize:11, fontWeight:700, color:C.muted, letterSpacing:0.8, marginBottom:4, ...style }}>{children}</div>;
}

function Btn({ children, onClick, full, outline, disabled }) {
  // Double-click guard: async handlers (any onClick returning a promise) lock
  // this button until they settle. The ref is the real lock — state alone
  // can't stop two clicks landing before a re-render.
  const [busy, setBusy] = useState(false);
  const lock  = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const handle = (e) => {
    if (lock.current || disabled || !onClick) return;
    const r = onClick(e);
    if (r && typeof r.then === "function") {
      lock.current = true;
      setBusy(true);
      r.finally(() => {
        lock.current = false;
        if (alive.current) setBusy(false);
      });
    }
  };
  const off = disabled || busy;
  return (
    <button onClick={handle} disabled={off} style={{
      padding:"11px 22px", borderRadius:"var(--r-sm)", fontSize:14, fontWeight:600,
      fontFamily:"var(--font-display)", letterSpacing:0.3, cursor:off?"not-allowed":"pointer",
      width:full?"100%":"auto",
      background:outline?C.white:off?"#D6D3D5":C.red,
      color:outline?C.red:C.white,
      border:`1.5px solid ${outline?C.red:off?"#D6D3D5":C.red}`,
      boxShadow:(outline||off)?"none":"var(--sticker-red)",
      transition:"transform .12s, background .12s",
    }}>{children}</button>
  );
}

function IconBtn({ onClick, icon, danger, title }) {
  const name = icon.replace("ti-", "");
  const color = danger ? C.danger : C.muted;
  return (
    <button onClick={onClick} title={title} aria-label={title} style={{
      padding:"5px 7px", background:"none", border:"none", cursor:"pointer",
      borderRadius:6, transition:"background 0.1s", lineHeight:1,
      display:"inline-flex", alignItems:"center", color,
    }}>
      <Icon name={name} size={16} color={color} />
    </button>
  );
}

function Chip({ children, active, onClick, color }) {
  return (
    <button onClick={onClick} style={{ padding:"6px 14px", borderRadius:20, fontSize:13, fontWeight:600,
      cursor:"pointer", border:`1.5px solid ${active?(color||C.red):C.border}`,
      background:active?(color||C.red):C.white, color:active?C.white:C.sub,
      boxShadow:active?"var(--sticker-red)":"none", transition:"all 0.15s" }}>{children}</button>
  );
}

function EmptyState({ icon, msg }) {
  const name = icon.replace("ti-", "");
  return (
    <div style={{ textAlign:"center", padding:"56px 20px", background:C.white,
      borderRadius:"var(--r-md)", border:`1.5px dashed ${C.border}`, boxShadow:"var(--sticker-sm)" }}>
      <div style={{ display:"flex", justifyContent:"center", marginBottom:14 }}>
        <Icon name={name} size={44} color={C.muted} />
      </div>
      <div style={{ fontSize:15, color:C.muted, maxWidth:320, margin:"0 auto" }}>{msg}</div>
    </div>
  );
}
