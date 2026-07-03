import React, { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";

/* ─── SUPABASE CLIENT ────────────────────────────────────── */
// Set in .env:  VITE_SUPABASE_URL  and  VITE_SUPABASE_ANON_KEY
const SUPABASE_URL      = import.meta.env.VITE_SUPABASE_URL      ?? "";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const uid = () => (crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 9) + Date.now().toString(36));
/* Auto-generate a unique numeric PIN (avoids collisions with existing ones). */
const genPin = (len = 4) => Array.from({ length: len }, () => Math.floor(Math.random() * 10)).join("");
const genUniquePin = (existing = [], len = 4) => {
  const taken = new Set(existing.filter(Boolean).map(String));
  let p, tries = 0;
  do { p = genPin(len); tries++; } while (taken.has(p) && tries < 100);
  return p;
};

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
      background:"#B0123F", color:"#fff", padding:"12px 18px", borderRadius:12,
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
  const add = (name, email, role) => {
    const e = String(email || "").trim();
    if (!e || seen.has(e.toLowerCase())) return;
    seen.add(e.toLowerCase());
    out.push({ name: name || "—", email: e, role });
  };
  const home = teams.find(t => t.id === game.homeTeamId);
  if (home) add(home.coachName, home.coachEmail, `Coach · ${home.name}`);
  const away = teams.find(t => t.id === game.awayTeamId);
  if (away) add(away.coachName, away.coachEmail, `Coach · ${away.name}`);
  users.filter(u => u.role === "referee").forEach(u => add(u.name, u.email, "Referee Assigner"));
  users.filter(u => u.role === "admin" || u.role === "scheduler")
       .forEach(u => add(u.name, u.email, "League"));
  return out;
}
function gameChanges(oldG, newG) {
  const ch = [];
  if (oldG.date !== newG.date)       ch.push({ field: "Date",  from: oldG.date || "—",      to: newG.date || "—" });
  if (oldG.time !== newG.time)       ch.push({ field: "Time",  from: oldG.time || "—",      to: newG.time || "—" });
  if (oldG.fieldId !== newG.fieldId) ch.push({ field: "Field", from: oldG.fieldName || "—", to: newG.fieldName || "—" });
  return ch;
}
function buildAlertEmail(kind, game, changes = []) {
  const vs    = `${game.homeTeamName || "TBD"} vs ${game.awayTeamName || "TBD"}`;
  const when  = `${game.date || "TBD"}${game.time ? ` at ${game.time}` : ""}`;
  const where = game.fieldName || "TBD";
  const head  = kind === "new" ? "New game scheduled"
              : kind === "cancel" ? "Game cancelled" : "Game schedule change";
  let body = `<p style="font-size:16px"><strong>${vs}</strong>${game.ageGroup ? ` &middot; ${game.ageGroup}` : ""}</p>`;
  if (kind === "cancel") {
    body += `<p>This game has been <strong>cancelled</strong>.</p><p>Was: ${when} &middot; ${where}</p>`;
  } else if (kind === "new") {
    body += `<p>A game has been added to the schedule:</p><p><strong>${when}</strong> &middot; ${where}</p>`;
  } else {
    body += `<p>The following changed:</p><ul>` +
      changes.map(c => `<li><strong>${c.field}:</strong> ${c.from} &rarr; ${c.to}</li>`).join("") +
      `</ul><p>Current details: <strong>${when}</strong> &middot; ${where}</p>`;
  }
  return {
    subject: `${head}: ${vs}${game.date ? ` (${game.date})` : ""}`,
    html: `<div style="font-family:sans-serif;color:#231F20">
      <h2 style="color:#D2184D;margin:0 0 12px">${head}</h2>${body}
      <p style="color:#999;font-size:12px;margin-top:20px">Cardinal Soccer Club &middot; automated scheduling notice</p></div>`,
  };
}

/* ─── ROW MAPPERS  (JS camelCase ↔ Postgres snake_case) ──── */
const mapLeague = {
  toRow:   l => ({ id:l.id, name:l.name, sport:l.sport, age_groups:l.ageGroups }),
  fromRow: r => ({ id:r.id, name:r.name, sport:r.sport, ageGroups:r.age_groups ?? [] }),
};
const mapUser = {
  toRow:   u => ({ id:u.id, name:u.name, role:u.role, pin:u.pin, email:u.email??null }),
  fromRow: r => ({ id:r.id, name:r.name, role:r.role, pin:r.pin, email:r.email??"" }),
};
const mapTeam = {
  toRow:   t => ({ id:t.id, name:t.name, age_group:t.ageGroup, coach_name:t.coachName, coach_email:t.coachEmail??null, pin:t.pin, league_id:t.leagueId, crossbar_code:t.crossbarCode??null }),
  fromRow: r => ({ id:r.id, name:r.name, ageGroup:r.age_group, coachName:r.coach_name, coachEmail:r.coach_email??"", pin:r.pin, leagueId:r.league_id, crossbarCode:r.crossbar_code??"" }),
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
    date:g.date, time:g.time,    age_group:g.ageGroup,
    status:g.status,             league_id:g.leagueId,
  }),
  fromRow: r => ({
    id:r.id,
    homeTeamId:r.home_team_id,   homeTeamName:r.home_team_name,
    awayTeamId:r.away_team_id,   awayTeamName:r.away_team_name,
    fieldId:r.field_id,          fieldName:r.field_name,
    date:r.date, time:r.time,    ageGroup:r.age_group,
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
    date:p.date,     time:p.time,              age_group:p.ageGroup,
    notes:p.notes??null, league_id:p.leagueId??null,
  }),
  fromRow: r => ({
    id:r.id,         teamId:r.team_id,         teamName:r.team_name,
    coachName:r.coach_name??"",
    fieldId:r.field_id,  fieldName:r.field_name,
    date:r.date,     time:r.time,              ageGroup:r.age_group,
    notes:r.notes??"",   leagueId:r.league_id??"",
  }),
};

/* ─── SYNC HELPER ─────────────────────────────────────────── */
// Diffs newArr vs oldArr → deletes removed rows, upserts new/changed rows.
async function syncTable(table, newArr, oldArr, mapper) {
  let ok = true;
  const oldIds   = new Set((oldArr ?? []).map(x => x.id));
  const newIds   = new Set((newArr ?? []).map(x => x.id));
  const toDelete = [...oldIds].filter(id => !newIds.has(id));
  if (toDelete.length) {
    const { error } = await sb.from(table).delete().in("id", toDelete);
    if (error) { ok = false; console.error(`[CSC] delete ${table}:`, error.message); }
  }
  if (newArr.length) {
    const { error } = await sb.from(table).upsert(newArr.map(mapper.toRow), { onConflict: "id" });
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
const CSC_WORDMARK = "data:image/png;base64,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PVxg8G6Jc89UduZeMQ+heDxu9ZxZbfXVmbjLRPbce2/Gjh3b57gBSZL45OOPOXDf/amsqsThcPQAlZkWaairiw033og33n47K4AxP/fTT/7DgfvvT0NDgwGGC6DCRVFE0zRaW1s5/oQTuOHmmxAEoe8upRJdw+dMOosnHn+cxsZG4vF4r2usJ8HfwoULueSySzn3/PNRFMVyDefTKTNnzGDH7bbH6XSWRcZEUURVVdpaW9lyq6149MknqKur61Wn5Jxb8owJ//gXf+90JqLbxbhP78axynDQof2p95h91OWMeeqavBV8s7EEkUiEbbbciuamJpxOp2WU9npNSZmSbTJNS5p45vnn2GXXXQubYxLA6HGFP9c9CtHtZNXvH072lusW1mAgSCjU1f15WYy2wR7QK/cVvGRT8rnAi3lnMsGLx+3GV1HR8z6Y8S4Lmpl33PV0fPglVRO3ZuSDF2Af2VjWPHxTMCRJYtHChTz26KO8+MKLLFywAJfLRWUSXJkHTl+BUupnuFwuPB4Pqqry888/M3XqVO6+80722ntvjjrmGMaNH9evQMZUNOFQiOOOOZYPP/iAIUOGoChKr/7xYr4DQeC/X37FxF12yavIUu9Fc1MTH330ER9/9BG//vwLTU1NRKNRQ3iTLgtZli03jXFApzSAJHdc1kC44gr1j8uy3H39uk6oK8R/PvmED99/n9tvu5VzzjuPw484oseBZ/7+7Tffctghh6BpGtU11VmZoL7KbbFzz7UGoijicrms+SqKwq8//8x3U6dyz113s/PEiZxw0omss+66BbFPucYrL72MzW64tEwXbzlGS0uLdYha4L4A+RcEgYaGBh55+GGampq494H7rX1fyvz6Ai7b29uwybIBwArcF4lEApvNRltbW0FMgCmbU7/9lnA4jMvlKosMmmveOGQIU6dO5aD99ufp559j2LBhJa2lmfThXn8CI26bxJyjrmTe8dcz9q0bkXxuYjMXICBjHz006wGbb3R1dRFNshyqqhalg3RT9kWRlpYW0tweBbiQBLuMXFNBYkkbWiSO6HakOW1ESbRiUFNdOukdY+k1oNfEApZJqA9MQK+u64j5FE/OjCPyp0unNnTMl22kqipejycveAn/OINZu5xD4MOvaTzlX4x9fYoBXtTygJfU7IT29nZuuH4KE3fcidtuuZVgIEBdXZ218UwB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";

/* ── Palette. Existing inline styles read these keys, so repointing the
   values reskins the whole app at once. navy is now "ink" (soft black),
   bg is the soft canvas, gold becomes a warm amber used only for accents. */
const C = {
  red:"#D2184D",  redHover:"#B0123F",  navy:"#231F20",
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
        --red:#D2184D; --red-deep:#B0123F; --red-soft:#FCE7EE; --red-glow:rgba(210,24,77,.28);
        --ink:#231F20; --ink-2:#5A5358; --ink-faint:#938C90;
        --canvas:#F4F6F9; --surface:#fff; --line:#ECEEF3;

        /* age/league tag colors (Tags mode) */
        --t-rec:#D2184D; --t-travel:#0EA5A0; --t-city:#7C5CFC;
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
      if (data?.ok && data.user) { onLogin(data.user); return; }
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
        background:"radial-gradient(60vmax 40vmax at 92% -8%, rgba(210,24,77,.06), transparent 70%)" }} />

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
function timeToMin(t) {
  if (!t) return -1;
  // Take only the first time token if a range was passed (e.g. "6:00 PM - 7:00 PM")
  const first = String(t).split(/[-–—]/)[0].trim().toUpperCase();
  // Accept "H:MM", "HH:MM", "H", "HH" with optional AM/PM
  const m = first.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/);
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
function practiceOverlapsBlock(practiceTime, block) {
  if (block.type === "full" || !block.startTime) return true;
  const ps = timeToMin(practiceTime), pe = ps + 60;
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
  if (dayB.some(b => b.type === "full" || !b.startTime))
    return { state:"blocked", label:"Blocked", color:STATUS_COLORS.blocked, peak:0, cap, windows:[] };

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
        return s >= 0 ? { s, e: e >= 0 ? e : s + 60 } : null;
      }),
    ...practices
      .filter(p => p.fieldId === fieldId && p.date === date && p.time)
      .map(p => {
        const s = timeToMin(p.time);
        const e = p.endTime ? timeToMin(p.endTime) : s + 60;
        return s >= 0 ? { s, e: e >= 0 ? e : s + 60 } : null;
      }),
  ].filter(Boolean);

  const count = dayB.filter(b => b.eventType === "practice").length
    + practices.filter(p => p.fieldId === fieldId && p.date === date).length;

  if (count === 0)
    return { state:"open", label:"Open", color:STATUS_COLORS.open, peak:0, cap, windows:[] };

  // Peak concurrent occupancy across all windows
  const peak = windows.length
    ? Math.max(...windows.map(w => windows.filter(o => o.s < w.e && o.e > w.s).length))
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
          { data: uData },
          { data: tData },
          { data: fData },
          { data: gData },
          { data: bData },
          { data: pData },
          { data: rData },
          { data: liData },
        ] = await Promise.all([
          sb.from("leagues").select("*"),
          sb.from("users").select("*"),
          sb.from("teams").select("*"),
          sb.from("fields").select("*"),
          sb.from("games").select("*"),
          sb.from("blocked").select("*"),
          sb.from("practices").select("*"),
          sb.from("field_requests").select("*"),
          sb.from("field_lining").select("*"),
        ]);

        if (lErr) { setDbError(`Supabase error: ${lErr.message}`); setReady(true); return; }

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
      users:          { map: mapUser,     set: setUsers     },
      teams:          { map: mapTeam,     set: setTeams     },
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
        const { data, error } = await sb.from(name).select("*");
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
        LOADING CARDINAL SC…
      </div>
    </div>
  );

  if (dbError) return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center",
      height:"100vh", background:"var(--canvas)", flexDirection:"column", gap:16, padding:32 }}>
      <CSCTheme />
      <div style={{ display:"flex", justifyContent:"center" }}><Icon name="alert-triangle" size={48} color={C.warn} /></div>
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

  const pendingReqs = requests.filter(r => r.status === "pending");
  const stats = [
    { label:"Teams",     value:leagueTeams.length },
    { label:"Fields",    value:fields.length },
    { label:"Games",     value:leagueGames.length },
    { label:"Pending",   value:pendingReqs.length, highlight: pendingReqs.length > 0 },
  ];

  return (
    <div style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      {/* ─ Sidebar ─ */}
      <div style={{ width:228, background:C.white, display:"flex", flexDirection:"column", flexShrink:0,
        boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"18px 18px 14px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <Logo size={38} />
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:600, fontSize:14 }}>CARDINAL SC</div>
              <div style={{ color:C.red, fontSize:11, fontWeight:700, letterSpacing:1 }}>ADMIN PANEL</div>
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

        <nav style={{ flex:1, padding:"14px 10px" }}>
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
      <div style={{ flex:1, overflow:"auto", padding:28 }}>
        {tab==="teams"     && <TeamsManager    {...adminProps} />}
        {tab==="fields"    && <FieldsManager   {...adminProps} />}
        {tab==="schedule"  && <ScheduleViewer  {...adminProps} />}
        {tab==="refview"   && <RefereeSchedule games={leagueGames} blocked={blocked} fields={fields} />}
        {tab==="crossbar"  && <CrossbarExport teams={teams} fields={fields} games={games} practices={practices} upTeams={props.upTeams} upFields={props.upFields} />}
        {tab==="generator" && <ScheduleGenerator {...adminProps} onDone={() => setTab("schedule")} />}
        {tab==="practices" && <PracticesAdmin  {...adminProps} />}
        {tab==="requests"  && <RequestsAdmin   {...adminProps} />}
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

  const handleSave = async (team) => {
    await upTeams(team.id
      ? teams.map(t => t.id===team.id ? team : t)
      : [...teams, { ...team, id:uid(), leagueId:activeLeagueId }]);
    setModal(null);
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
        action={<Btn onClick={() => setModal({})}>＋ Add Team</Btn>} />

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
                      <IconBtn onClick={() => setModal(team)} title="Edit" icon="ti-pencil" />
                      <IconBtn onClick={() => handleDelete(team)} title="Delete" icon="ti-trash" danger />
                    </div>
                  </div>
                  <div style={{ marginTop:12, paddingTop:12, borderTop:`1px solid ${C.border}`,
                    display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                    <span style={{ fontSize:12, color:C.muted }}>
                      PIN:&nbsp;<code style={{ background:C.bg, padding:"2px 7px", borderRadius:5,
                        fontFamily:"var(--font-mono)", fontSize:13, color:C.text }}>{team.pin}</code>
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
          <TeamForm initial={modal} ageGroups={leagueAGs} existingPins={teams.map(t => t.pin)} onSave={handleSave} onClose={() => setModal(null)} />
        </Modal>
      )}

      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

function TeamForm({ initial, ageGroups, existingPins = [], onSave, onClose }) {
  const [v, setV] = useState(() => {
    const base = { name:"", ageGroup:ageGroups[0]||"U6", coachName:"", coachEmail:"", pin:"", ...initial };
    if (!base.pin) base.pin = genUniquePin(existingPins);
    return base;
  });
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));
  const valid = v.name.trim() && v.coachName.trim() && v.pin.trim().length >= 4;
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
        <Label>COACH PIN (4+ DIGITS)</Label>
        <div style={{ display:"flex", gap:8, alignItems:"center", marginTop:8 }}>
          <input value={v.pin} onChange={set("pin")} placeholder="e.g. 1234" type="text" maxLength={8}
            style={{ ...inp, flex:1, fontFamily:"var(--font-mono)", fontSize:15, letterSpacing:2 }} />
          <button type="button" onClick={() => setV(p => ({ ...p, pin: genUniquePin(existingPins) }))}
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
    const admin = users.find(u => u.id === user.id);
    if (!admin) { setErr("Admin user not found."); return; }
    if (admin.pin !== current) { setErr("Current PIN is incorrect."); return; }
    if (newPin.length < 4) { setErr("New PIN must be at least 4 digits."); return; }
    if (newPin !== confirm) { setErr("New PINs don't match."); return; }
    await upUsers(users.map(u => u.id === user.id ? { ...u, pin: newPin } : u));
    setSuccess(true);
    setTimeout(onClose, 1500);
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
function FieldsManager({ fields, blocked, games, practices = [], upFields, upBlocked, activeLeague }) {
  const [modal,     setModal]    = useState(null);
  const [blockFor,  setBlockFor] = useState(null);
  const [blockV,    setBlockV]   = useState({ date:"", type:"full", startTime:"", endTime:"", reason:"" });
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
      onConfirm: () => upFields(fields.filter(f => f.id!==field.id)),
    });
  };
  const handleBlock = async () => {
    if (!blockV.date) return;
    if (blockV.type==="window" && (!blockV.startTime || !blockV.endTime)) return;
    const entry = { id:uid(), fieldId:blockFor, ...blockV };
    await upBlocked([...blocked, entry]);
    setBlockFor(null);
    setBlockV({ date:"", type:"full", startTime:"", endTime:"", reason:"" });
  };
  const unblock = async (id) => await upBlocked(blocked.filter(b => b.id !== id));
  const setB = k => e => setBlockV(p => ({...p, [k]:e.target.value}));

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
    if (s.state === "blocked")      detail = "All day";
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
        {fields.map(field => {
          const cap       = field.practiceCapacity ?? 2;
          const slot      = getSlotStatus(field);
          const isOpen    = expanded === field.id;
          // tint background lightly to match status
          const tint = `${slot.color}0D`;

          return (
            <div key={field.id} style={{ background:C.white, borderRadius:11,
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
                      .sort((a,b) => (a.time||"").localeCompare(b.time||""));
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
function NotifyModal({ kind, game, changes = [], recipients = [], onClose }) {
  const [sending, setSending] = useState(false);
  const [sent, setSent]       = useState(false);
  const [fail, setFail]       = useState(false);
  const { subject, html }     = buildAlertEmail(kind, game, changes);
  const vs    = `${game.homeTeamName || "TBD"} vs ${game.awayTeamName || "TBD"}`;
  const title = kind === "new" ? "Notify about new game"
              : kind === "cancel" ? "Notify about cancellation" : "Notify about this change";

  const send = async () => {
    setSending(true); setFail(false);
    const ok = await sendEmail({ to: recipients.map(r => r.email), subject, html });
    setSending(false);
    if (ok) { setSent(true); setTimeout(onClose, 1000); }
    else setFail(true);
  };

  return (
    <Modal title={title} onClose={onClose}>
      <div style={{ fontSize:15, fontWeight:600, color:C.text, marginBottom:4 }}>{vs}</div>
      <div style={{ fontSize:13, color:C.sub, marginBottom:14 }}>
        {game.date || "TBD"}{game.time ? ` · ${game.time}` : ""} · {game.fieldName || "TBD"}
      </div>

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

      <Label>WILL NOTIFY {recipients.length} {recipients.length === 1 ? "PERSON" : "PEOPLE"}</Label>
      <div style={{ marginTop:8, marginBottom:18, maxHeight:200, overflowY:"auto",
        border:`1.5px solid ${C.border}`, borderRadius:"var(--r-sm)" }}>
        {recipients.map((r, i) => (
          <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
            padding:"9px 12px", borderBottom:i<recipients.length-1?`1px solid ${C.border}`:"none" }}>
            <div>
              <div style={{ fontSize:13.5, fontWeight:600, color:C.text }}>{r.name}</div>
              <div style={{ fontSize:11.5, color:C.muted }}>{r.email}</div>
            </div>
            <span className="csc-tag" style={{ fontSize:10.5 }}>{r.role}</span>
          </div>
        ))}
      </div>

      {fail && <div style={{ color:C.red, fontSize:13, marginBottom:10 }}>
        The email didn't go through. You can retry, or skip and contact people directly.</div>}
      <div style={{ display:"flex", gap:10 }}>
        <Btn onClick={send} full disabled={sending || sent || recipients.length === 0}>
          {sent ? "Sent ✓" : sending ? "Sending…" : fail ? "Retry send" : `Send notification`}
        </Btn>
        <Btn onClick={onClose} outline disabled={sending}>Skip</Btn>
      </div>
    </Modal>
  );
}

function ScheduleViewer({ games, practices = [], blocked = [], fields = [], teams = [], users = [],
                          upGames, upPractices, upBlocked, activeLeagueId, activeLeague }) {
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

  // ── Normalise all sources into one array ─────────────────
  const importedBlocked = blocked.filter(b => b.eventType === "game" || b.eventType === "practice");

  const allEvents = [
    ...games.map(g => ({ ...g, _type:"game", _source:"app" })),
    ...practices.map(p => ({ ...p, _type:"practice", _source:"app", status:"confirmed" })),
    ...importedBlocked.map(b => ({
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
    const s = computeFieldStatus({ fieldId, date, cap, blocked, games, practices });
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
        return upPractices(practices.filter(p=>p.id!==x.id));
      },
    });
  };

  // Manually add a single game (for Travel/City teams whose games aren't generated)
  const saveGame = async (g) => {
    const game = {
      ...g,
      id: g.id || uid(),
      leagueId: activeLeagueId,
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
    const evts = eventsOnDate(date).sort((a,b)=>(a.time||"").localeCompare(b.time||""));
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
                              : x.teamName||x.reason}
                          </span>
                          {x.ageGroup && (
                            <span style={{ fontSize:10, padding:"1px 6px", borderRadius:8,
                              background:isGame?C.red:"#DCFCE7",
                              color:isGame?C.white:C.success, fontWeight:700 }}>{x.ageGroup}</span>
                          )}
                          {isImp && <span style={{ fontSize:10, padding:"1px 6px", borderRadius:8,
                            background:"#EDE9FE", color:"#6D28D9", fontWeight:600 }}>IMPORTED</span>}
                        </div>
                        <div style={{ fontSize:12, color:C.muted, marginTop:3 }}>
                          {x.time?fmtTime(x.time):"—"}{x.endTime?`–${fmtTime(x.endTime)}`:""} · {x.fieldName||"—"}
                        </div>
                      </div>
                      <button onClick={() => removeEvent(x)}
                        style={{ background:"none", border:"none", cursor:"pointer",
                          color:C.muted, fontSize:14, marginLeft:8, flexShrink:0 }}>✕</button>
                    </div>
                  );
                })
            }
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
                    .sort((a,b) => (a.time||"").localeCompare(b.time||""));
                  return (
                    <div key={f.id} style={{ padding:"10px 0", borderBottom:`1px solid ${C.border}` }}>
                      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                        <div>
                          <div style={{ fontSize:13, fontWeight:600, color:C.text }}>{f.name}</div>
                          <div style={{ fontSize:11, color:C.muted }}>{f.location}</div>
                        </div>
                        <span style={{ fontSize:12, padding:"3px 10px", borderRadius:10, fontWeight:700,
                          background:`${st.color}18`, color:st.color, flexShrink:0, marginLeft:8 }}>
                          {st.label}
                        </span>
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
                                  ? `${x.homeTeamName||x.reason}${x.awayTeamName ? ` vs ${x.awayTeamName}` : ""}`
                                  : x.teamName||x.reason}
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
    .sort((a,b) => a.date!==b.date ? a.date.localeCompare(b.date) : (a.time||"").localeCompare(b.time||""));

  // ── Render ────────────────────────────────────────────────
  return (
    <div>
      <PageHeader
        title="Schedule"
        subtitle={`${games.length} game${games.length!==1?"s":""} · ${practices.length} practice${practices.length!==1?"s":""} · ${importedBlocked.length} imported`}
        action={
          <div style={{ display:"flex", gap:8 }}>
            <Btn onClick={() => setGameModal({})}>＋ Add Game</Btn>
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
                                  </td>
                                  <td style={{ padding:"10px 14px", fontSize:13, color:C.muted }}>{x.fieldName||"—"}</td>
                                  <td style={{ padding:"10px 14px", width:40, textAlign:"right" }}>
                                    <span className="sched-del">
                                      <IconBtn onClick={() => removeEvent(x)}
                                        title="Remove" icon="ti-trash" danger />
                                    </span>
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
            activeLeague={activeLeague} onSave={saveGame} onClose={() => setGameModal(null)} />
        </Modal>
      )}

      {notify && <NotifyModal {...notify} onClose={() => setNotify(null)} />}
    </div>
  );
}

/* Manual single-game entry — used for Travel/City teams whose games
   aren't generated, but still need to occupy field time. */
function GameForm({ initial, teams, fields, activeLeague, onSave, onClose }) {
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

  const valid = v.date && v.time && v.homeTeamName && v.awayTeamName && v.fieldId;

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
function ScheduleGenerator({ teams, fields, games, upGames, onDone, activeLeague, activeLeagueId }) {
  const leagueAGs = activeLeague?.ageGroups || AGE_GROUPS;
  const fmtMap    = getFormatMap(activeLeague);

  const [ageGroup,      setAgeGroup]      = useState(leagueAGs[0] || "U6");
  const [startDate,     setStartDate]     = useState("");
  const [endDate,       setEndDate]       = useState("");
  const [gamesPerTeam,  setGamesPerTeam]  = useState(8);
  const [days,          setDays]          = useState([6]);
  const [slots,      setSlots]      = useState(["9:00 AM","10:30 AM","12:00 PM"]);
  const [newSlot,    setNewSlot]    = useState("");
  const [preview,    setPreview]    = useState(null);
  const [err,        setErr]        = useState("");
  const [saved,      setSaved]      = useState(false);

  const groupTeams = teams.filter(t => t.ageGroup === ageGroup);
  const format     = fmtMap[ageGroup] || ageGroup;

  const generate = () => {
    setErr(""); setSaved(false);
    if (!startDate || !endDate)   { setErr("Select a start and end date."); return; }
    if (new Date(endDate) < new Date(startDate)) { setErr("End date must be after start date."); return; }
    if (groupTeams.length < 2)    { setErr(`Need at least 2 ${ageGroup} teams to generate a schedule.`); return; }
    if (!days.length)             { setErr("Select at least one game day."); return; }
    if (!slots.length)            { setErr("Add at least one time slot."); return; }

    const isFutsal     = activeLeague?.sport === "futsal";
    const compatFields = isFutsal
      ? fields.filter(f => f.types?.includes("gym") || f.isGym)
      : fields.filter(f => f.types.includes(format));
    if (!compatFields.length) {
      setErr(isFutsal
        ? `No gyms configured. Add gym venues in the Fields tab first.`
        : `No fields support ${format} for ${ageGroup}. Add compatible fields first.`);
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

    const dates = gameDates(startDate, endDate, days);
    if (!dates.length) { setErr("No valid game dates in selected range for chosen day(s)."); return; }
    if (dates.length < gamesPerTeam) {
      setErr(`Only ${dates.length} game dates available but ${gamesPerTeam} games/team needed. Add more dates or reduce games per team.`);
    }

    const newGames = [];
    for (let dIdx = 0; dIdx < Math.min(dates.length, allRounds.length); dIdx++) {
      allRounds[dIdx].forEach(([home, away], gi) => {
        newGames.push({
          id:           uid(),
          homeTeamId:   home.id,   homeTeamName: home.name,
          awayTeamId:   away.id,   awayTeamName: away.name,
          fieldId:      compatFields[gi % compatFields.length].id,
          fieldName:    compatFields[gi % compatFields.length].name,
          date:         dates[dIdx],
          time:         slots[gi % slots.length],
          ageGroup,     status:"scheduled",
          leagueId:     activeLeagueId,
        });
      });
    }
    setPreview(newGames);
  };

  const confirm = async () => {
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
                  <Btn onClick={() => setPreview(null)} outline>← Revise</Btn>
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
    <div style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      <div style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <Logo size={38} />
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:600, fontSize:13, lineHeight:1.3 }}>
                {team?.name||"My Team"}
              </div>
              <div style={{ color:C.red, fontSize:11, fontWeight:700, letterSpacing:1 }}>
                {team?.ageGroup} · COACH
              </div>
            </div>
          </div>
        </div>
        <nav style={{ flex:1, padding:"14px 10px" }}>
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

      <div style={{ flex:1, overflow:"auto", padding:28 }}>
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
                        {upcoming.map(g => <GameCard key={g.id} game={g} teamId={user.teamId} />)}
                      </div>
                    </div>
                  )}
                  {past.length > 0 && (
                    <div>
                      <SectionLabel style={{ marginBottom:12 }}>PAST GAMES</SectionLabel>
                      <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:10, opacity:0.6 }}>
                        {past.map(g => <GameCard key={g.id} game={g} teamId={user.teamId} past />)}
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

function GameCard({ game, teamId, past }) {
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
  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const dayGames     = games.filter(g => g.date===date);
  const dayPractices = practices.filter(p => p.date===date);
  const dayBlocked   = blocked.filter(b => b.date===date);

  return (
    <div>
      <PageHeader title="Field Calendar" subtitle="Daily field availability at a glance" />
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
        {fields.map(field => {
          const cap        = field.practiceCapacity ?? 2;
          const fBlocks    = dayBlocked.filter(b => b.fieldId===field.id);
          const isFullDay  = fBlocks.some(b => b.type==="full" || !b.startTime);
          const gameBlocks = fBlocks.filter(b => (b.eventType==="game"||b.eventType==="unavailable") && b.type==="window");
          const pracBlocks = fBlocks.filter(b => b.eventType==="practice" && b.type==="window");
          const fWindows   = fBlocks.filter(b => !b.eventType && b.type==="window" && b.startTime);
          const fGames     = dayGames.filter(g => g.fieldId===field.id);
          const fPractices = dayPractices.filter(p => p.fieldId===field.id);
          const pracSlotsUsed = pracBlocks.length + fPractices.length;
          const hasGame    = fGames.length > 0 || gameBlocks.length > 0;

          let borderCol, statusLabel;
          if (isFullDay)                { borderCol=C.danger;    statusLabel="Blocked all day"; }
          else if (hasGame)             { borderCol=C.warn;      statusLabel="Game scheduled"; }
          else if (fWindows.length)     { borderCol=C.warn;      statusLabel=`${fWindows.length} time block${fWindows.length>1?"s":""}`; }
          else if (pracSlotsUsed >= cap && cap > 0) { borderCol=C.warn; statusLabel=`Full (${pracSlotsUsed}/${cap} slots)`; }
          else if (pracSlotsUsed > 0)   { borderCol="#8B5CF6";   statusLabel=`${pracSlotsUsed}/${cap} slots used`; }
          else                          { borderCol=C.success;   statusLabel="Open"; }

          return (
            <div key={field.id} style={{ background:C.white, borderRadius:12, overflow:"hidden",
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
    .sort((a,b) => a.date!==b.date ? a.date.localeCompare(b.date) : a.time.localeCompare(b.time));

  const del = (p) => {
    setConfirm({
      title: "Remove Practice",
      detail: `${p.teamName||"Practice"}`,
      sub: `${fmtDate(p.date)}${p.time?` · ${fmtTime(p.time)}`:""}`,
      message: "This removes the practice from the schedule. This can't be undone.",
      confirmLabel: "Yes, remove practice",
      onConfirm: () => upPractices(practices.filter(x => x.id!==p.id)),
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
    .sort((a,b) => b.id.localeCompare(a.id));

  const upcoming = practices.filter(p => new Date(p.date+"T23:59:59") >= new Date());
  const past     = practices.filter(p => new Date(p.date+"T23:59:59") <  new Date());

  const pending  = myRequests.filter(r => r.status === "pending");
  const decided  = myRequests.filter(r => r.status !== "pending");

  const handleSubmit = async (req) => {
    const full = {
      ...req, id: uid(),
      teamId:     user.teamId,
      teamName:   team?.name||"My Team",
      ageGroup:   team?.ageGroup||"",
      coachName:  team?.coachName||user.name,
      coachEmail: user.coachEmail||team?.coachEmail||"",
      leagueId:   team?.leagueId||"",
      status:     "pending",
    };
    await upRequests([...requests, full]);

    // Email field scheduler
    await sendEmail({
      to: SCHED_EMAIL,
      subject: `New Practice Request — ${full.teamName}`,
      html: `
        <h2>New Field Practice Request</h2>
        <p><strong>Team:</strong> ${full.teamName} (${full.ageGroup})</p>
        <p><strong>Coach:</strong> ${full.coachName}</p>
        <p><strong>Requested Field:</strong> ${full.fieldName}</p>
        <p><strong>Date:</strong> ${new Date(full.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric"})}</p>
        <p><strong>Time:</strong> ${fmtTime(full.startTime)} – ${fmtTime(full.endTime)}</p>
        ${full.notes ? `<p><strong>Notes:</strong> ${full.notes}</p>` : ""}
        <p><a href="${window.location.origin}">Log in to review →</a></p>
      `,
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
    setConfirm({
      title: "Delete Practice",
      detail: p.fieldName || "Practice",
      sub: `${fmtDate(p.date)}${p.time?` · ${fmtTime(p.time)}`:""}`,
      message: "This removes the confirmed practice. This can't be undone.",
      confirmLabel: "Yes, delete practice",
      onConfirm: () => upPractices(allPractices.filter(x => x.id !== p.id)),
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
              <PracticeCard key={p.id} practice={p} onDelete={() => delPractice(p)} />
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
            fields={fields} blocked={blocked} games={games} requests={requests}
            teamId={user.teamId} onSave={handleSubmit} onClose={() => setModal(null)} />
        </Modal>
      )}

      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

function PracticeCard({ practice: p, onEdit, onDelete, past }) {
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
          {fmtTime(p.time)} · 1 hr · {p.fieldName}
        </div>
        {p.notes && (
          <div style={{ fontSize:12, color:C.sub, marginTop:4, fontStyle:"italic" }}>"{p.notes}"</div>
        )}
      </div>
      {!past && (
        <div style={{ display:"flex", gap:6, flexShrink:0 }}>
          <IconBtn onClick={onEdit} title="Edit" icon="ti-pencil" />
          <IconBtn onClick={onDelete} title="Delete" icon="ti-trash" danger />
        </div>
      )}
    </div>
  );
}

function PracticeForm({ initial, fields, blocked, games, allPractices, teamId, onSave, onClose }) {
  const [v, setV] = useState({
    date:"", time:"5:00 PM", fieldId:"", fieldName:"", duration:60, notes:"", ...initial
  });
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));

  const getFieldBlockStatus = (fieldId) => {
    if (!v.date) return { blocked:false, windows:[] };
    const dayBlocks = blocked.filter(b => b.fieldId===fieldId && b.date===v.date);
    const fullDay   = dayBlocks.some(b => b.type==="full" || !b.startTime);
    if (fullDay) return { blocked:true, windows:[] };
    const overlapping = v.time
      ? dayBlocks.filter(b => b.type==="window" && practiceOverlapsBlock(v.time, b))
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

  const valid = v.date && v.time && v.fieldId;

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
        <FInput label="Date" type="date" value={v.date} onChange={set("date")} />
        <FInput label="Start Time" type="text" value={v.time}
          onChange={set("time")} placeholder="e.g. 5:00 PM" />
      </div>

      <div style={{ padding:"10px 14px", background:"#F0FDF4", border:"1px solid #86EFAC",
        borderRadius:8, fontSize:13, color:"#166534", display:"flex", alignItems:"center", gap:8 }}>
        <strong>Duration: 1 hour</strong> &nbsp;(fixed for all rec practices)
      </div>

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

      <div style={{ display:"flex", gap:10, marginTop:4 }}>
        <Btn onClick={() => valid && onSave(v)} full disabled={!valid}>Save Practice</Btn>
        <Btn onClick={onClose} outline>Cancel</Btn>
      </div>
      {!valid && <div style={{ fontSize:12, color:C.muted, textAlign:"center" }}>Select a date, time, and field to continue</div>}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   LEAGUES MANAGER
═══════════════════════════════════════════════════════════ */
function LeaguesManager({ leagues, upLeagues, teams, games, practices }) {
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
      onConfirm: () => upLeagues(leagues.filter(l => l.id!==lg.id)),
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
function FieldRequestForm({ fields, blocked, games, requests, teamId, onSave, onClose }) {
  const [v, setV] = useState({ date:"", startTime:"5:00 PM", endTime:"6:00 PM", fieldId:"", fieldName:"", notes:"" });
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));

  const handleFieldChange = e => {
    const f = fields.find(x => x.id===e.target.value);
    setV(p => ({...p, fieldId:e.target.value, fieldName:f?.name||""}));
  };

  const getStatus = (fieldId) => {
    if (!v.date) return null;
    const field = fields.find(f => f.id===fieldId);
    const cap = field?.practiceCapacity ?? 2;
    const dayBlocks = blocked.filter(b => b.fieldId===fieldId && b.date===v.date);
    if (dayBlocks.some(b => b.type==="full" || !b.startTime)) return "blocked";
    const overlapping = v.startTime
      ? dayBlocks.filter(b => b.type==="window" && practiceOverlapsBlock(v.startTime, b))
      : [];
    const gameOverlap = overlapping.filter(b => b.eventType==="game" || b.eventType==="unavailable" || !b.eventType);
    if (gameOverlap.length) return "window";
    const pracOverlap = overlapping.filter(b => b.eventType==="practice");
    const gamesBusy = games.filter(x => x.fieldId===fieldId && x.date===v.date);
    if (gamesBusy.length) return "game";
    const pracUsed = pracOverlap.length + requests.filter(r => r.fieldId===fieldId && r.date===v.date && r.status!=="denied").length;
    if (pracUsed === 0) return "open";
    if (pracUsed < cap) return "partial";
    return "busy";
  };

  const selStatus = v.fieldId ? getStatus(v.fieldId) : null;
  const valid = v.date && v.startTime && v.endTime && v.fieldId;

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
              <option key={f.id} value={f.id}>
                {f.name} · {f.location}{s==="blocked"?" — Blocked":s==="window"?" — Time block":s==="busy"?" — Other bookings":""}
              </option>
            );
          })}
        </select>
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
        {selStatus === "busy" && (
          <div style={{ marginTop:8, padding:"8px 12px", background:"#FEF2F2",
            border:"1px solid #FCA5A5", borderRadius:8, fontSize:12, color:C.danger }}>
            Both practice slots are taken for this time — the scheduler may suggest an alternative.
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
    .sort((a,b) => b.id.localeCompare(a.id));

  return (
    <div>
      <PageHeader title="Field Requests" subtitle={`${requests.filter(r=>r.status==="pending").length} pending approval`} />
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

  const ROLE_LABEL = { scheduler:"Field Scheduler", staff:"Staff", "fieldmanager":"Field Manager", referee:"Referee Assigner" };

  const handleSave = async (u) => {
    await upUsers(u.id
      ? users.map(x => x.id===u.id ? u : x)
      : [...users, { ...u, id:uid() }]);
    setModal(null);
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
                <IconBtn onClick={() => setModal(u)} title="Edit" icon="ti-pencil" />
                <IconBtn onClick={() => setDeleteTarget(u)} title="Remove" icon="ti-trash" danger />
              </div>
            </div>
            <div style={{ marginTop:12, paddingTop:12, borderTop:`1px solid ${C.border}` }}>
              <span style={{ fontSize:12, color:C.muted }}>
                PIN:&nbsp;<code style={{ background:C.bg, padding:"2px 7px", borderRadius:5,
                  fontFamily:"var(--font-mono)", fontSize:13 }}>{u.pin}</code>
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
          <UserForm initial={modal} existingPins={users.map(u => u.pin)} onSave={handleSave} onClose={() => setModal(null)} />
        </Modal>
      )}

      {/* Delete confirmation modal */}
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

function UserForm({ initial, existingPins = [], onSave, onClose }) {
  const [v, setV] = useState(() => {
    const base = { name:"", role:"scheduler", email:"", pin:"", ...initial };
    if (!base.pin) base.pin = genUniquePin(existingPins, 6);
    return base;
  });
  const set = k => e => setV(p => ({...p, [k]:e.target.value}));
  const valid = v.name.trim() && v.pin.trim().length >= 4;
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
        <Label>PIN (6 DIGITS)</Label>
        <div style={{ display:"flex", gap:8, alignItems:"center", marginTop:8 }}>
          <input value={v.pin} onChange={set("pin")} placeholder="e.g. 481902" type="text" maxLength={8}
            style={{ ...inp, flex:1, fontFamily:"var(--font-mono)", fontSize:15, letterSpacing:2 }} />
          <button type="button" onClick={() => setV(p => ({ ...p, pin: genUniquePin(existingPins, 6) }))}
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
    <div style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      {/* Sidebar */}
      <div style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.red,
              display:"flex", alignItems:"center", justifyContent:"center" }}>
              <Icon name="map-pin" size={18} color="#fff" />
            </div>
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:600, fontSize:13 }}>
                CARDINAL SC
              </div>
              <div style={{ color:C.red, fontSize:11, fontWeight:700, letterSpacing:1 }}>
                FIELD MANAGER
              </div>
            </div>
          </div>
        </div>

        <nav style={{ flex:1, padding:"14px 10px" }}>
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
      <div style={{ flex:1, overflow:"auto", padding:28 }}>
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
    <div style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      <style>{`@media print {
        .no-print { display:none !important; }
        .print-area { padding:0 !important; }
        body, .print-root { background:#fff !important; }
      }`}</style>

      {/* Sidebar */}
      <div className="no-print" style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.red,
              display:"flex", alignItems:"center", justifyContent:"center" }}>
              <Icon name="whistle" size={18} color="#fff" />
            </div>
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:600, fontSize:13 }}>
                CARDINAL SC
              </div>
              <div style={{ color:C.red, fontSize:11, fontWeight:700, letterSpacing:1 }}>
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
      const end   = e.endTime ? fmtTime(e.endTime) : fmtTime(minToTime(timeToMin(e.time)+60));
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
            <div key={field.id} style={{ background:C.white, borderRadius:12, overflow:"hidden",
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
    .sort((a,b) => (a.time||"").localeCompare(b.time||""));
  const todayPractices = practices
    .filter(p => p.date === today)
    .sort((a,b) => (a.time||"").localeCompare(b.time||""));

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

  const pendingReqs = requests.filter(r => r.status === "pending");
  const stats = [
    { label:"Teams",   value:leagueTeams.length },
    { label:"Fields",  value:fields.length },
    { label:"Games",   value:leagueGames.length },
    { label:"Pending", value:pendingReqs.length, highlight: pendingReqs.length > 0 },
  ];

  return (
    <div style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      <div style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"18px 18px 14px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:"#4F46E5",
              display:"flex", alignItems:"center", justifyContent:"center", fontSize:18,
              flexShrink:0 }}>⭐</div>
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:600, fontSize:14 }}>
                CARDINAL SC
              </div>
              <div style={{ color:"#A5B4FC", fontSize:11, fontWeight:600, letterSpacing:1 }}>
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

        <nav style={{ flex:1, padding:"14px 10px" }}>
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
              <i className={`ti ${n.icon}`} style={{ fontSize:16 }} aria-hidden="true" />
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

      <div style={{ flex:1, overflow:"auto", padding:28 }}>
        {tab==="teams"     && <TeamsManager    {...staffProps} />}
        {tab==="fields"    && <FieldsManager   {...staffProps} />}
        {tab==="schedule"  && <ScheduleViewer  {...staffProps} />}
        {tab==="generator" && <ScheduleGenerator {...staffProps} onDone={() => setTab("schedule")} />}
        {tab==="practices" && <PracticesAdmin  {...staffProps} />}
        {tab==="requests"  && <RequestsAdmin   {...staffProps} />}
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
  const pending = requests.filter(r => r.status === "pending");

  return (
    <div style={{ display:"flex", height:"100vh", fontFamily:"var(--font-body)", background:C.bg }}>
      <CSCTheme />
      <div style={{ width:228, background:C.white, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"6px 0 24px rgba(35,31,32,0.06)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid var(--line)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.gold,
              display:"flex", alignItems:"center", justifyContent:"center" }}><Icon name="calendar-event" size={18} color={"#fff"} /></div>
            <div>
              <div style={{ fontFamily:"var(--font-display)", color:"var(--ink)", fontWeight:600, fontSize:13 }}>
                CARDINAL SC
              </div>
              <div style={{ color:C.red, fontSize:11, fontWeight:700, letterSpacing:1 }}>
                FIELD SCHEDULER
              </div>
            </div>
          </div>
        </div>
        <nav style={{ flex:1, padding:"14px 10px" }}>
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
              <i className={`ti ${n.icon}`} style={{ fontSize:16 }} aria-hidden="true" />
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

      <div style={{ flex:1, overflow:"auto", padding:28 }}>
        {tab==="requests" && (
          <SchedulerRequests
            requests={requests} fields={fields} games={games} practices={practices}
            upRequests={upRequests} upPractices={upPractices} />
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
function SchedulerRequests({ requests, fields, games, practices, upRequests, upPractices }) {
  const [filter,  setFilter]  = useState("pending");
  const [modal,   setModal]   = useState(null);

  const filtered = requests
    .filter(r => filter==="all" || r.status===filter)
    .sort((a,b) => b.id.localeCompare(a.id));

  const handleDecision = async ({ req, decision, note, altFieldId, altFieldName, altDate, altStart, altEnd }) => {
    const updated = requests.map(r => r.id!==req.id ? r : {
      ...r,
      status:        decision,
      schedulerNote: note||"",
      altFieldId:    altFieldId||"",
      altFieldName:  altFieldName||"",
      altDate:       altDate||"",
      altStartTime:  altStart||"",
      altEndTime:    altEnd||"",
    });
    await upRequests(updated);

    // If approved: create a practice entry
    if (decision === "approved") {
      const practice = {
        id:        uid(),
        teamId:    req.teamId,    teamName:  req.teamName,
        coachName: req.coachName, fieldId:   req.fieldId,
        fieldName: req.fieldName, date:      req.date,
        time:      req.startTime, ageGroup:  req.ageGroup,
        notes:     req.notes||"", leagueId:  req.leagueId||"",
      };
      await upPractices([...practices, practice]);
    }

    // Email coach
    if (req.coachEmail) {
      const isAlt = decision==="denied" && (altFieldId||altDate);
      await sendEmail({
        to: req.coachEmail,
        subject: decision==="approved"
          ? `Practice Confirmed — ${req.fieldName}`
          : isAlt
            ? `Alternative Suggested — ${req.teamName}`
            : `Practice Request Denied — ${req.fieldName}`,
        html: decision==="approved" ? `
          <h2>Your practice has been confirmed!</h2>
          <p><strong>Field:</strong> ${req.fieldName}</p>
          <p><strong>Date:</strong> ${new Date(req.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})}</p>
          <p><strong>Time:</strong> ${req.startTime} – ${req.endTime}</p>
          ${note ? `<p><strong>Note from scheduler:</strong> ${note}</p>` : ""}
        ` : isAlt ? `
          <h2>An alternative time has been suggested</h2>
          <p>Your original request for <strong>${req.fieldName}</strong> on ${req.date} at ${req.startTime} was not available.</p>
          <p><strong>Suggested alternative:</strong> ${altFieldName||req.fieldName} · ${altDate||req.date} · ${altStart}–${altEnd}</p>
          ${note ? `<p><strong>Note:</strong> ${note}</p>` : ""}
          <p>Please log in to accept or submit a new request.</p>
        ` : `
          <h2>Practice request denied</h2>
          <p>Your request for <strong>${req.fieldName}</strong> on ${req.date} at ${req.startTime} was not approved.</p>
          ${note ? `<p><strong>Reason:</strong> ${note}</p>` : ""}
          <p><a href="${window.location.origin}">Submit a new request →</a></p>
        `,
      });
    }
    setModal(null);
  };

  const counts = { pending: requests.filter(r=>r.status==="pending").length,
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
              const isPending = r.status === "pending";
              return (
                <div key={r.id} style={{ background:C.white, borderRadius:12, padding:"18px 20px",
                  border:`1px solid ${C.border}`,
                  borderLeft:`4px solid ${isPending?C.warn:r.status==="approved"?C.success:C.danger}` }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:16 }}>
                    <div style={{ flex:1 }}>
                      <div style={{ display:"flex", gap:10, alignItems:"center", flexWrap:"wrap" }}>
                        <span style={{ fontWeight:700, fontSize:15 }}>{r.teamName}</span>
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
          <ReviewModal req={modal} fields={fields} onDecide={handleDecision} onClose={() => setModal(null)} />
        </Modal>
      )}
    </div>
  );
}

function ReviewModal({ req, fields, onDecide, onClose }) {
  const [decision, setDecision] = useState("approved");
  const [note,     setNote]     = useState("");
  const [altField, setAltField] = useState("");
  const [altDate,  setAltDate]  = useState("");
  const [altStart, setAltStart] = useState("");
  const [altEnd,   setAltEnd]   = useState("");

  const altFieldObj = fields.find(f => f.id === altField);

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
                {fields.filter(f=>f.id!==req.fieldId).map(f => (
                  <option key={f.id} value={f.id}>{f.name} · {f.location}</option>
                ))}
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
        <Btn onClick={() => onDecide({
          req, decision, note,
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
  const paths = ICONS[name] || ICONS["check"];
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
  if (!confirm) return null;

  const run = async () => {
    setWorking(true);
    try { await confirm.onConfirm(); }
    finally { setWorking(false); onClose(); }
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
  return (
    <button onClick={onClick} disabled={disabled} style={{
      padding:"11px 22px", borderRadius:"var(--r-sm)", fontSize:14, fontWeight:600,
      fontFamily:"var(--font-display)", letterSpacing:0.3, cursor:disabled?"not-allowed":"pointer",
      width:full?"100%":"auto",
      background:outline?C.white:disabled?"#D6D3D5":C.red,
      color:outline?C.red:C.white,
      border:`1.5px solid ${outline?C.red:disabled?"#D6D3D5":C.red}`,
      boxShadow:(outline||disabled)?"none":"var(--sticker-red)",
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
