import React, { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";

/* ─── SUPABASE CLIENT ────────────────────────────────────── */
// Set in .env:  VITE_SUPABASE_URL  and  VITE_SUPABASE_ANON_KEY
const SUPABASE_URL      = import.meta.env.VITE_SUPABASE_URL      ?? "";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const uid = () => Math.random().toString(36).slice(2, 9);

/* ─── EMAIL (Resend) ──────────────────────────────────────── */
const RESEND_KEY    = import.meta.env.VITE_RESEND_API_KEY ?? "";
const FROM_ADDRESS  = "schedule@cardinalsoccer.com";
const SCHED_EMAIL   = "Schedule@cardinalsoccerclub.org";

async function sendEmail({ to, subject, html }) {
  if (!RESEND_KEY) { console.warn("[CSC] No VITE_RESEND_API_KEY — email skipped"); return; }
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type":"application/json", "Authorization":`Bearer ${RESEND_KEY}` },
      body: JSON.stringify({ from: FROM_ADDRESS, to, subject, html }),
    });
  } catch(e) { console.error("[CSC] Email error:", e.message); }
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
  const oldIds   = new Set((oldArr ?? []).map(x => x.id));
  const newIds   = new Set((newArr ?? []).map(x => x.id));
  const toDelete = [...oldIds].filter(id => !newIds.has(id));
  if (toDelete.length) {
    const { error } = await sb.from(table).delete().in("id", toDelete);
    if (error) console.error(`[CSC] delete ${table}:`, error.message);
  }
  if (newArr.length) {
    const { error } = await sb.from(table).upsert(newArr.map(mapper.toRow), { onConflict: "id" });
    if (error) console.error(`[CSC] upsert ${table}:`, error.message);
  }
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

const C = {
  red:"#C8102E", redHover:"#A80D24", navy:"#0D1B2A",
  gold:"#E8B400", bg:"#F2F4F7", white:"#fff",
  border:"#DDE2EC", muted:"#8492A6", text:"#1B2533",
  sub:"#4A5568", success:"#10B981", warn:"#F59E0B", danger:"#EF4444",
};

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
      height:"100vh", background:C.navy, flexDirection:"column", gap:16 }}>
      <GFont />
      <Logo size={72} />
      <div style={{ color:C.white, fontFamily:"Oswald,sans-serif", fontSize:18, letterSpacing:2 }}>
        LOADING CARDINAL SC…
      </div>
    </div>
  );

  if (dbError) return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center",
      height:"100vh", background:C.navy, flexDirection:"column", gap:16, padding:32 }}>
      <GFont />
      <div style={{ display:"flex", justifyContent:"center" }}><Icon name="alert-triangle" size={48} color={C.warn} /></div>
      <div style={{ color:C.white, fontFamily:"Oswald,sans-serif", fontSize:20, letterSpacing:1, textAlign:"center" }}>
        DATABASE CONNECTION ERROR
      </div>
      <div style={{ color:"rgba(255,255,255,0.6)", fontSize:14, maxWidth:480, textAlign:"center", lineHeight:1.7 }}>
        {dbError}
      </div>
      <div style={{ color:C.gold, fontSize:12, marginTop:8 }}>
        See SUPABASE_SETUP.md for configuration instructions.
      </div>
    </div>
  );

  const common = { teams, fields, games, blocked, users, practices, leagues, requests, liningLogs,
                   upTeams, upFields, upGames, upBlocked, upUsers, upPractices, upLeagues, upRequests, upLiningLogs };

  if (!user) return <LoginScreen {...common} onLogin={setUser} />;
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
function LoginScreen({ users, teams, onLogin }) {
  const [pin,   setPin]   = useState("");
  const [error, setError] = useState("");

  const attempt = () => {
    const admin = users.find(u => u.role === "admin" && u.pin === pin);
    if (admin) { onLogin(admin); return; }
    const scheduler = users.find(u => u.role === "scheduler" && u.pin === pin);
    if (scheduler) { onLogin(scheduler); return; }
    const staff = users.find(u => u.role === "staff" && u.pin === pin);
    if (staff) { onLogin(staff); return; }
    const fieldmgr = users.find(u => u.role === "fieldmanager" && u.pin === pin);
    if (fieldmgr) { onLogin(fieldmgr); return; }
    const referee = users.find(u => u.role === "referee" && u.pin === pin);
    if (referee) { onLogin(referee); return; }
    const team = teams.find(t => t.pin === pin);
    if (team) {
      onLogin({ id:"coach-"+team.id, name:team.coachName||"Coach", role:"coach",
                teamId:team.id, teamName:team.name, ageGroup:team.ageGroup,
                coachEmail:team.coachEmail||"" });
      return;
    }
    setError("Invalid PIN. Please try again.");
    setPin("");
  };

  return (
    <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center",
      background:`radial-gradient(ellipse at 60% 40%, #1a2f4a 0%, ${C.navy} 70%)`, fontFamily:"DM Sans,sans-serif" }}>
      <GFont />
      {/* decorative bg circles */}
      <div style={{ position:"fixed", width:600, height:600, borderRadius:"50%",
        background:"rgba(200,16,46,0.06)", top:-200, right:-200, pointerEvents:"none" }} />
      <div style={{ position:"fixed", width:400, height:400, borderRadius:"50%",
        background:"rgba(200,16,46,0.04)", bottom:-100, left:-100, pointerEvents:"none" }} />

      <div style={{ background:C.white, borderRadius:20, padding:"48px 44px", width:400,
        boxShadow:"0 32px 80px rgba(0,0,0,0.45)", position:"relative" }}>
        {/* Header */}
        <div style={{ textAlign:"center", marginBottom:36 }}>
          <div style={{ margin:"0 auto 16px", display:"flex", justifyContent:"center" }}>
            <Logo size={96} />
          </div>
          <h1 style={{ fontFamily:"Oswald,sans-serif", fontSize:28, fontWeight:700,
            color:C.navy, margin:"0 0 6px", lineHeight:1 }}>CARDINAL SOCCER</h1>
          <p style={{ color:C.muted, fontSize:14, margin:0 }}>League Management System</p>
        </div>

        {/* PIN input */}
        <div style={{ marginBottom:14 }}>
          <label style={{ display:"block", fontSize:11, fontWeight:700, color:C.text,
            letterSpacing:1, marginBottom:10 }}>ENTER YOUR PIN</label>
          <input
            type="password" value={pin} autoFocus
            onChange={e => { setPin(e.target.value); setError(""); }}
            onKeyDown={e => e.key === "Enter" && attempt()}
            placeholder="••••"
            style={{ width:"100%", padding:"16px", fontSize:24, letterSpacing:10,
              border:`2px solid ${error ? C.danger : C.border}`, borderRadius:12,
              outline:"none", textAlign:"center", boxSizing:"border-box",
              transition:"border-color 0.15s", fontFamily:"monospace" }}
          />
          {error && (
            <div style={{ color:C.danger, fontSize:13, marginTop:8, textAlign:"center" }}>{error}</div>
          )}
        </div>

        <button onClick={attempt} style={{ width:"100%", padding:"15px", background:C.red,
          color:C.white, border:"none", borderRadius:12, fontSize:16, fontWeight:700,
          fontFamily:"Oswald,sans-serif", letterSpacing:2, cursor:"pointer",
          boxShadow:`0 4px 16px rgba(200,16,46,0.35)`, transition:"all 0.15s" }}>
          SIGN IN →
        </button>


      </div>
    </div>
  );
}
const pill = { background:"#E8ECF0", padding:"1px 6px", borderRadius:4, fontFamily:"monospace", fontSize:11 };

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
    <div style={{ display:"flex", height:"100vh", fontFamily:"DM Sans,sans-serif", background:C.bg }}>
      <GFont />
      {/* ─ Sidebar ─ */}
      <div style={{ width:220, background:C.navy, display:"flex", flexDirection:"column", flexShrink:0,
        boxShadow:"4px 0 20px rgba(0,0,0,0.2)" }}>
        <div style={{ padding:"18px 18px 14px", borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <Logo size={38} />
            <div>
              <div style={{ fontFamily:"Oswald,sans-serif", color:C.white, fontWeight:600, fontSize:14 }}>CARDINAL SC</div>
              <div style={{ color:C.gold, fontSize:11, fontWeight:600, letterSpacing:1 }}>ADMIN PANEL</div>
            </div>
          </div>
          {/* League switcher */}
          <select value={effectiveId}
            onChange={e => { setActiveLeagueId(e.target.value); setTab("teams"); }}
            style={{ width:"100%", padding:"8px 10px", background:"rgba(255,255,255,0.1)",
              color:C.white, border:"1px solid rgba(255,255,255,0.2)", borderRadius:8,
              fontSize:13, fontWeight:600, outline:"none", cursor:"pointer",
              fontFamily:"DM Sans,sans-serif" }}>
            {leagues.map(l => (
              <option key={l.id} value={l.id} style={{ background:C.navy, color:C.white }}>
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
              color: tab===n.id ? C.white : "rgba(255,255,255,0.55)",
              border:"none", borderRadius:8, fontSize:14, fontWeight:500,
              cursor:"pointer", marginBottom:3, textAlign:"left",
              boxShadow: tab===n.id ? "0 2px 8px rgba(200,16,46,0.4)" : "none",
              transition:"all 0.15s",
            }}><Icon name={n.icon.replace("ti-","")} size={16} />{n.label}</button>
          ))}
        </nav>

        {/* Stats */}
        <div style={{ padding:"14px 14px", borderTop:"1px solid rgba(255,255,255,0.07)", borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          {stats.map(s => (
            <div key={s.label} style={{ display:"flex", justifyContent:"space-between", padding:"4px 0", fontSize:12 }}>
              <span style={{ color:"rgba(255,255,255,0.4)" }}>{s.label}</span>
              <span style={{ color: s.highlight ? C.gold : C.white, fontWeight:600 }}>{s.value}</span>
            </div>
          ))}
        </div>

        <div style={{ padding:"12px 10px", display:"flex", flexDirection:"column", gap:6 }}>
          <button onClick={() => setPinModal(true)} style={{ width:"100%", padding:"9px",
            background:"rgba(232,180,0,0.15)", color:C.gold, border:"1px solid rgba(232,180,0,0.3)",
            borderRadius:8, fontSize:13, cursor:"pointer", fontWeight:600 }}>
            Change PIN
          </button>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px", background:"rgba(255,255,255,0.06)",
            color:"rgba(255,255,255,0.5)", border:"none", borderRadius:8, fontSize:13, cursor:"pointer" }}>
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
            borderRadius:20, fontSize:13, outline:"none", width:180, fontFamily:"DM Sans,sans-serif" }} />
      </div>

      {leagueAGs.map(ag => {
        const grp = filtered.filter(t => t.ageGroup===ag);
        if (!grp.length) return null;
        const fmt = fmtMap[ag] || ag;
        return (
          <div key={ag} style={{ marginBottom:28 }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
              <span style={{ background:C.red, color:C.white, fontFamily:"Oswald,sans-serif",
                fontWeight:600, fontSize:12, padding:"3px 10px", borderRadius:4, letterSpacing:1 }}>{ag}</span>
              <span style={{ fontSize:13, color:C.muted }}>
                {grp.length} team{grp.length!==1?"s":""} · {fmt} format
              </span>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))", gap:12 }}>
              {grp.map(team => (
                <div key={team.id} style={{ background:C.white, borderRadius:12, padding:"18px",
                  border:`1px solid ${C.border}`, boxShadow:"0 1px 4px rgba(0,0,0,0.05)" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
                    <div>
                      <div style={{ fontWeight:700, fontSize:15, color:C.text }}>{team.name}</div>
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
                        fontFamily:"monospace", fontSize:13, color:C.text }}>{team.pin}</code>
                    </span>
                    <span style={{ fontSize:11, background:"#EEF2FF", color:"#4F46E5",
                      padding:"2px 8px", borderRadius:12, fontWeight:600 }}>{fmt}</span>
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
      <FInput label="Coach PIN (4+ digits)" value={v.pin} onChange={set("pin")} placeholder="e.g. 1234" type="text" maxLength={8} />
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
          <div style={{ fontFamily:"Oswald,sans-serif", fontSize:18, color:C.success }}>PIN UPDATED!</div>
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
            fontFamily:"DM Sans,sans-serif", outline:"none" }} />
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
function ScheduleViewer({ games, practices = [], blocked = [], fields = [], teams = [],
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
      onConfirm: () =>
        isImp      ? upBlocked(blocked.filter(b=>b.id!==x.id))
        : isGame   ? upGames(games.filter(g=>g.id!==x.id))
        :            upPractices(practices.filter(p=>p.id!==x.id)),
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
    await upGames(g.id ? games.map(x => x.id===g.id ? game : x) : [...games, game]);
    setGameModal(null);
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
            <span style={{ fontFamily:"Oswald,sans-serif", fontSize:20, fontWeight:700,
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
          <span style={{ fontFamily:"Oswald,sans-serif", fontSize:20, fontWeight:700, color:C.navy }}>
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
                  fontFamily:"DM Sans,sans-serif", fontSize:13, fontWeight:600,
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
                borderRadius:20, fontSize:13, outline:"none", width:180, fontFamily:"DM Sans,sans-serif" }} />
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
                  borderRadius:8, fontSize:13, outline:"none", fontFamily:"DM Sans,sans-serif" }} />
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
            fontSize:15, fontWeight:700, fontFamily:"Oswald,sans-serif", letterSpacing:1,
            cursor:"pointer", boxShadow:"0 4px 12px rgba(13,27,42,0.3)" }}>
            PREVIEW SCHEDULE
          </button>
        </div>

        <div>
          {saved ? (
            <div style={{ background:"#DCFCE7", border:`1px solid ${C.success}`, borderRadius:12,
              padding:40, textAlign:"center" }}>
              <div style={{ display:"flex", justifyContent:"center", marginBottom:12 }}><Icon name="circle-check" size={40} color={C.success} /></div>
              <div style={{ fontFamily:"Oswald,sans-serif", fontSize:22, color:C.success }}>SCHEDULE SAVED!</div>
              <div style={{ color:C.sub, marginTop:8 }}>Redirecting to Schedule view…</div>
            </div>
          ) : !preview ? (
            <div style={{ background:C.white, borderRadius:12, border:`2px dashed ${C.border}`,
              padding:60, textAlign:"center" }}>
              <div style={{ display:"flex", justifyContent:"center", marginBottom:16 }}><Icon name="bolt" size={44} color={C.muted} /></div>
              <div style={{ fontFamily:"Oswald,sans-serif", fontSize:22, color:C.navy, marginBottom:8 }}>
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
                  <div style={{ fontFamily:"Oswald,sans-serif", fontSize:20, color:C.navy }}>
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
    <div style={{ display:"flex", height:"100vh", fontFamily:"DM Sans,sans-serif", background:C.bg }}>
      <GFont />
      <div style={{ width:220, background:C.navy, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"4px 0 20px rgba(0,0,0,0.2)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <Logo size={38} />
            <div>
              <div style={{ fontFamily:"Oswald,sans-serif", color:C.white, fontWeight:600, fontSize:13, lineHeight:1.3 }}>
                {team?.name||"My Team"}
              </div>
              <div style={{ color:C.gold, fontSize:11, fontWeight:600, letterSpacing:1 }}>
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
              background:tab===n.id?C.red:"transparent", color:tab===n.id?C.white:"rgba(255,255,255,0.55)",
              border:"none", borderRadius:8, fontSize:14, fontWeight:500, cursor:"pointer",
              marginBottom:3, textAlign:"left", transition:"all 0.15s",
              boxShadow:tab===n.id?"0 2px 8px rgba(200,16,46,0.4)":"none"
            }}><Icon name={n.icon.replace("ti-","")} size={16} />{n.label}</button>
          ))}
        </nav>
        <div style={{ padding:"14px", borderTop:"1px solid rgba(255,255,255,0.07)",
          borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          {[
            ["Upcoming games", upcoming.length],
            ["Practices",      upcomingP.length],
            ["Past games",     past.length],
          ].map(([l,v]) => (
            <div key={l} style={{ display:"flex", justifyContent:"space-between", padding:"3px 0", fontSize:12 }}>
              <span style={{ color:"rgba(255,255,255,0.4)" }}>{l}</span>
              <span style={{ color:C.white, fontWeight:600 }}>{v}</span>
            </div>
          ))}
        </div>
        <div style={{ padding:"12px 10px" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:"rgba(255,255,255,0.06)", color:"rgba(255,255,255,0.5)",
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
        <div style={{ fontFamily:"Oswald,sans-serif", fontSize:26, color:C.navy, lineHeight:1 }}>{d.getDate()}</div>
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
            fontSize:14, fontFamily:"DM Sans,sans-serif", outline:"none" }} />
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
            borderRadius:20, fontSize:13, outline:"none", width:180, fontFamily:"DM Sans,sans-serif" }} />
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
          <div style={{ fontFamily:"Oswald,sans-serif", fontSize:20, color:C.navy, marginBottom:8 }}>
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
        <div style={{ fontFamily:"Oswald,sans-serif", fontSize:26, color:C.navy, lineHeight:1 }}>{d.getDate()}</div>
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
          fontFamily:"DM Sans,sans-serif", background:C.white }}>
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
                    <div style={{ fontFamily:"Oswald,sans-serif", fontSize:20, color:C.white, fontWeight:700 }}>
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
                    <div style={{ fontFamily:"Oswald,sans-serif", fontSize:22, color:C.navy, fontWeight:700 }}>{v}</div>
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
          fontFamily:"DM Sans,sans-serif", background:C.white }}>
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
                  fontFamily:"monospace", fontSize:13 }}>{u.pin}</code>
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
                  fontFamily:"DM Sans,sans-serif" }}>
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
      <FInput label="PIN (4+ digits)" value={v.pin} onChange={set("pin")} placeholder="e.g. 9876" type="text" maxLength={8} />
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
    <div style={{ display:"flex", height:"100vh", fontFamily:"DM Sans,sans-serif", background:C.bg }}>
      <GFont />
      {/* Sidebar */}
      <div style={{ width:220, background:C.navy, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"4px 0 20px rgba(0,0,0,0.2)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.red,
              display:"flex", alignItems:"center", justifyContent:"center" }}>
              <Icon name="map-pin" size={18} color="#fff" />
            </div>
            <div>
              <div style={{ fontFamily:"Oswald,sans-serif", color:C.white, fontWeight:600, fontSize:13 }}>
                CARDINAL SC
              </div>
              <div style={{ color:C.gold, fontSize:11, fontWeight:600, letterSpacing:1 }}>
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
              background:tab===n.id?C.red:"transparent", color:tab===n.id?C.white:"rgba(255,255,255,0.55)",
              border:"none", borderRadius:8, fontSize:14, fontWeight:500, cursor:"pointer",
              marginBottom:3, textAlign:"left", transition:"all 0.15s",
              boxShadow:tab===n.id?"0 2px 8px rgba(200,16,46,0.4)":"none"
            }}>
              <Icon name={n.icon.replace("ti-","")} size={16} />
              {n.label}
            </button>
          ))}
        </nav>

        <div style={{ padding:"14px 14px", borderTop:"1px solid rgba(255,255,255,0.07)",
          borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", letterSpacing:0.6, marginBottom:6 }}>SIGNED IN AS</div>
          <div style={{ color:C.white, fontWeight:600, fontSize:13 }}>{user.name}</div>
        </div>

        <div style={{ padding:"12px 10px" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:"rgba(255,255,255,0.06)", color:"rgba(255,255,255,0.5)",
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
    fontFamily:"DM Sans,sans-serif",
    border:`1px solid ${on ? C.red : C.border}`,
    background: on ? C.red : C.white,
    color: on ? C.white : C.muted,
  };
}
function RefereeDashboard({ user, games, blocked, fields, teams, leagues, onLogout }) {
  return (
    <div style={{ display:"flex", height:"100vh", fontFamily:"DM Sans,sans-serif", background:C.bg }}>
      <GFont />
      <style>{`@media print {
        .no-print { display:none !important; }
        .print-area { padding:0 !important; }
        body, .print-root { background:#fff !important; }
      }`}</style>

      {/* Sidebar */}
      <div className="no-print" style={{ width:220, background:C.navy, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"4px 0 20px rgba(0,0,0,0.2)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.red,
              display:"flex", alignItems:"center", justifyContent:"center" }}>
              <Icon name="whistle" size={18} color="#fff" />
            </div>
            <div>
              <div style={{ fontFamily:"Oswald,sans-serif", color:C.white, fontWeight:600, fontSize:13 }}>
                CARDINAL SC
              </div>
              <div style={{ color:C.gold, fontSize:11, fontWeight:600, letterSpacing:1 }}>
                REFEREE ASSIGNER
              </div>
            </div>
          </div>
        </div>

        <div style={{ flex:1, padding:"18px 16px" }}>
          <div style={{ fontSize:13, color:"rgba(255,255,255,0.6)", lineHeight:1.7 }}>
            This is a live view of the game schedule. Any changes the league makes appear here automatically — no need to wait for an email.
          </div>
        </div>

        <div style={{ padding:"14px 14px", borderTop:"1px solid rgba(255,255,255,0.07)",
          borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", letterSpacing:0.6, marginBottom:6 }}>SIGNED IN AS</div>
          <div style={{ color:C.white, fontWeight:600, fontSize:13 }}>{user.name}</div>
        </div>

        <div style={{ padding:"12px 10px" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:"rgba(255,255,255,0.06)", color:"rgba(255,255,255,0.5)",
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
          <h1 style={{ fontFamily:"Oswald,sans-serif", fontSize:28, fontWeight:700, color:C.navy, margin:0 }}>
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
            fontFamily:"DM Sans,sans-serif", outline:"none" }} />
        <div style={{ width:1, height:20, background:C.border, margin:"0 2px" }} />
        <button onClick={() => setFilterAG("All")} style={chip(filterAG==="All")}>All ages</button>
        {ageGroups.map(ag => (
          <button key={ag} onClick={() => setFilterAG(ag)} style={chip(filterAG===ag)}>{ag}</button>
        ))}
        <select value={filterField} onChange={e=>setFilterField(e.target.value)}
          style={{ marginLeft:4, padding:"6px 10px", border:`1px solid ${C.border}`, borderRadius:8,
            fontSize:13, fontFamily:"DM Sans,sans-serif", outline:"none", background:C.white }}>
          <option value="All">All fields</option>
          {fields.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <input placeholder="Search teams…" value={search} onChange={e=>setSearch(e.target.value)}
          style={{ marginLeft:"auto", padding:"6px 12px", border:`1px solid ${C.border}`, borderRadius:20,
            fontSize:13, outline:"none", width:170, fontFamily:"DM Sans,sans-serif" }} />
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
                fontWeight:600, cursor:"pointer", fontFamily:"DM Sans,sans-serif" }}>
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
  padding:"6px 10px", border:`1px solid ${C.border}`, borderRadius:8, fontSize:13,
  fontFamily:"DM Sans,sans-serif", outline:"none",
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
                    fontFamily:"DM Sans,sans-serif", transition:"opacity 0.15s" }}>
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
                <div style={{ fontFamily:"Oswald,sans-serif", fontSize:20, color:C.red,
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
                <div style={{ fontFamily:"Oswald,sans-serif", fontSize:20, color:"#185FA5",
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
    <div style={{ display:"flex", height:"100vh", fontFamily:"DM Sans,sans-serif", background:C.bg }}>
      <GFont />
      <div style={{ width:220, background:C.navy, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"4px 0 20px rgba(0,0,0,0.2)" }}>
        <div style={{ padding:"18px 18px 14px", borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:"#4F46E5",
              display:"flex", alignItems:"center", justifyContent:"center", fontSize:18,
              flexShrink:0 }}>⭐</div>
            <div>
              <div style={{ fontFamily:"Oswald,sans-serif", color:C.white, fontWeight:600, fontSize:14 }}>
                CARDINAL SC
              </div>
              <div style={{ color:"#A5B4FC", fontSize:11, fontWeight:600, letterSpacing:1 }}>
                {user.name.toUpperCase()}
              </div>
            </div>
          </div>
          <select value={effectiveId}
            onChange={e => { setActiveLeagueId(e.target.value); setTab("teams"); }}
            style={{ width:"100%", padding:"8px 10px", background:"rgba(255,255,255,0.1)",
              color:C.white, border:"1px solid rgba(255,255,255,0.2)", borderRadius:8,
              fontSize:13, fontWeight:600, outline:"none", cursor:"pointer",
              fontFamily:"DM Sans,sans-serif" }}>
            {leagues.map(l => (
              <option key={l.id} value={l.id} style={{ background:C.navy, color:C.white }}>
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
              color: tab===n.id ? C.white : "rgba(255,255,255,0.55)",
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

        <div style={{ padding:"14px", borderTop:"1px solid rgba(255,255,255,0.07)",
          borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          {stats.map(s => (
            <div key={s.label} style={{ display:"flex", justifyContent:"space-between",
              padding:"4px 0", fontSize:12 }}>
              <span style={{ color:"rgba(255,255,255,0.4)" }}>{s.label}</span>
              <span style={{ color: s.highlight ? C.gold : C.white, fontWeight:600 }}>{s.value}</span>
            </div>
          ))}
        </div>

        <div style={{ padding:"12px 10px" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:"rgba(255,255,255,0.06)", color:"rgba(255,255,255,0.5)",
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
    <div style={{ display:"flex", height:"100vh", fontFamily:"DM Sans,sans-serif", background:C.bg }}>
      <GFont />
      <div style={{ width:220, background:C.navy, display:"flex", flexDirection:"column",
        flexShrink:0, boxShadow:"4px 0 20px rgba(0,0,0,0.2)" }}>
        <div style={{ padding:"22px 18px 18px", borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.gold,
              display:"flex", alignItems:"center", justifyContent:"center" }}><Icon name="calendar-event" size={18} color={"#fff"} /></div>
            <div>
              <div style={{ fontFamily:"Oswald,sans-serif", color:C.white, fontWeight:600, fontSize:13 }}>
                CARDINAL SC
              </div>
              <div style={{ color:C.gold, fontSize:11, fontWeight:600, letterSpacing:1 }}>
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
              background:tab===n.id?C.red:"transparent", color:tab===n.id?C.white:"rgba(255,255,255,0.55)",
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
        <div style={{ padding:"12px 10px", borderTop:"1px solid rgba(255,255,255,0.07)" }}>
          <button onClick={onLogout} style={{ width:"100%", padding:"9px",
            background:"rgba(255,255,255,0.06)", color:"rgba(255,255,255,0.5)",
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
                fontFamily:"DM Sans,sans-serif", background:C.white }}>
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

const CSC_LOGO = "data:image/png;base64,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";
function Logo({ size=40 }) {
  return <img src={CSC_LOGO} alt="Cardinal Soccer Club" width={size} height={size}
    style={{ objectFit:"contain", display:"block" }} />;
}

function GFont() {
  return <style>{`@import url('https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=DM+Sans:ital,wght@0,400;0,500;0,600;1,400&display=swap'); *{box-sizing:border-box;} button{font-family:'DM Sans',sans-serif;} input,select{font-family:'DM Sans',sans-serif;} .sched-del{opacity:0;transition:opacity 0.12s;} .sched-row:hover .sched-del{opacity:1;}`}</style>;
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
        <h2 style={{ fontFamily:"Oswald,sans-serif", fontSize:28, fontWeight:700,
          color:C.navy, margin:0, lineHeight:1.1 }}>{title.toUpperCase()}</h2>
        {subtitle && <div style={{ fontSize:13, color:C.muted, marginTop:5 }}>{subtitle}</div>}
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
      <div style={{ background:C.white, borderRadius:16, padding:28, width:460,
        maxWidth:"92vw", maxHeight:"88vh", overflow:"auto", boxShadow:"0 24px 64px rgba(0,0,0,0.3)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:22 }}>
          <h3 style={{ fontFamily:"Oswald,sans-serif", fontSize:20, fontWeight:700, color:C.navy, margin:0 }}>
            {title.toUpperCase()}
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
            borderRadius:8, fontSize:14, fontWeight:700, fontFamily:"DM Sans,sans-serif",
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
      <input {...props} style={{ width:"100%", padding:"10px 12px", border:`1px solid ${C.border}`,
        borderRadius:8, fontSize:14, outline:"none", marginTop:label?8:0,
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
      padding:"10px 22px", borderRadius:9, fontSize:14, fontWeight:700,
      fontFamily:"Oswald,sans-serif", letterSpacing:0.8, cursor:disabled?"not-allowed":"pointer",
      width:full?"100%":"auto",
      background:outline?C.white:disabled?"#ccc":C.red,
      color:outline?C.red:C.white,
      border:`2px solid ${disabled?"#ccc":C.red}`,
      opacity:disabled?0.7:1, transition:"all 0.15s",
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
      cursor:"pointer", border:`1px solid ${active?(color||C.red):C.border}`,
      background:active?(color||C.red):C.white, color:active?C.white:C.sub,
      transition:"all 0.15s" }}>{children}</button>
  );
}

function EmptyState({ icon, msg }) {
  const name = icon.replace("ti-", "");
  return (
    <div style={{ textAlign:"center", padding:"64px 20px", background:C.white,
      borderRadius:12, border:`2px dashed ${C.border}` }}>
      <div style={{ display:"flex", justifyContent:"center", marginBottom:14 }}>
        <Icon name={name} size={44} color={C.muted} />
      </div>
      <div style={{ fontSize:15, color:C.muted, maxWidth:320, margin:"0 auto" }}>{msg}</div>
    </div>
  );
}
