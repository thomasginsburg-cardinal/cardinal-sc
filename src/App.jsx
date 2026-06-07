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
  toRow:   t => ({ id:t.id, name:t.name, age_group:t.ageGroup, coach_name:t.coachName, coach_email:t.coachEmail??null, pin:t.pin, league_id:t.leagueId }),
  fromRow: r => ({ id:r.id, name:r.name, ageGroup:r.age_group, coachName:r.coach_name, coachEmail:r.coach_email??"", pin:r.pin, leagueId:r.league_id }),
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
  toRow:   f => ({ id:f.id, name:f.name, location:f.location, address:f.address??null, types:f.types??[], is_gym:f.isGym??false, practice_capacity:f.practiceCapacity??2 }),
  fromRow: r => ({ id:r.id, name:r.name, location:r.location, address:r.address??"", types:r.types??[], isGym:r.is_gym??false, practiceCapacity:r.practice_capacity??2 }),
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
  outdoor: { U4:"3v3", U6:"4v4", U8:"7v7", U10:"7v7", U12:"9v9", U14:"11v11", U16:"11v11", U18:"11v11" },
  futsal:  { U4:"3v3", U6:"3v3", U8:"4v4", U10:"5v5", U12:"5v5", U14:"5v5",  U16:"5v5",  U18:"5v5"  },
};
const getFormatMap = lg => SPORT_FORMATS[lg?.sport] || SPORT_FORMATS.outdoor;
const SEED_LEAGUE_ID = "outdoor-rec-001";
const ALL_AGE_GROUPS = ["U4","U6","U8","U10","U12","U14","U16","U18"];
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
      { id:SEED_LEAGUE_ID, name:"Outdoor Rec", sport:"outdoor", ageGroups:["U6","U8","U10"] },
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
      <div style={{ fontSize:48 }}>⚽</div>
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
          <div style={{ width:72, height:72, borderRadius:"50%", background:C.red,
            display:"flex", alignItems:"center", justifyContent:"center",
            margin:"0 auto 16px", fontSize:32, boxShadow:`0 8px 24px rgba(200,16,46,0.4)` }}>⚽</div>
          <div style={{ fontFamily:"Oswald,sans-serif", fontSize:11, fontWeight:700,
            letterSpacing:4, color:C.gold, marginBottom:6 }}>MENTOR, OHIO</div>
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
  const { onLogout, teams, fields, games, practices, leagues, requests,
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
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.red,
              display:"flex", alignItems:"center", justifyContent:"center", fontSize:18,
              flexShrink:0 }}>⚽</div>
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
        {tab==="refview"   && <RefereeSchedule games={games} blocked={blocked} fields={fields} />}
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
function ScheduleViewer({ games, practices = [], blocked = [], fields = [], upGames, upPractices, upBlocked }) {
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
    </div>
  );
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
            <div style={{ width:38, height:38, borderRadius:"50%", background:C.red,
              display:"flex", alignItems:"center", justifyContent:"center", fontSize:18 }}>⚽</div>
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
function RefereeSchedule({ games, blocked, fields }) {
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
