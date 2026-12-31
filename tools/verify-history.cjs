// Offline verification of the December 2026 case. Windows, Node.js 24+, no dependencies.
// Run in PowerShell with node --no-warnings .\tools\verify-history.cjs
// Reads local Codex history, session records and native logs. No fetch, network access, project reads or writes.
// Does not print code, full dates of individual events, hashes, IDs, paths or prompt text.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function flatten(x) {
  if (typeof x === 'string') return x;
  if (!x || typeof x !== 'object') return '';
  return Object.values(x).map(flatten).join('\n');
}
function contains(text, line) {
  return text.includes(line) || text.includes(JSON.stringify(line).slice(1,-1));
}
function* records(dir) {
  for (const e of fs.readdirSync(dir,{withFileTypes:true})) {
    const p = path.join(dir,e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) yield* records(p);
    else if (e.isFile() && /^rollout-.*\.jsonl$/i.test(e.name)) yield p;
  }
}
const start = Date.parse('2026-12-14T00:00:00Z');
const stop = Date.parse('2026-12-31T00:00:00Z');
const startDay = Date.parse('2026-12-27T00:00:00Z');
const endDay = startDay + 86400000;
const read = /get-content|readalllines|readalltext/i;
const write = /set-content|writeall|add-content|writefile|apply_patch|out-file|git clone|write_text|copy-item|move-item/i;
const declaration = /^(public|private|protected|internal|static|const|class|def|export|function|var|let|void|async)\s/;
const sourceName = /[\w.-]{2,}\.(?:cs|cpp|js|java|ts|go|tsx|jsx|php|py|dart|rs)\b/ig;
const action = /replace|old|before|indexof|pattern|find|match|target|needle|original/i;
function inspect(f, totals) {
  let turn = 0, provider = false;
  const rows = [], calls = new Map();
  for (const s of fs.readFileSync(f,'utf8').split(/\r?\n/)) {
    if (!s) continue;
    const b = JSON.parse(s), p = b.payload;
    const ts = Date.parse(b.timestamp);
    if (!p || !Number.isFinite(ts) || ts >= stop) continue;
    if (b.type === 'session_meta') provider = p.model_provider === 'openai';
    if (b.type === 'event_msg' && p.type === 'task_started') turn++;
    const r = {p, turn, ts, type:b.type, txt:flatten(p)};
    if (b.type === 'response_item' && p.type === 'custom_tool_call') calls.set(p.call_id, r);
    rows.push(r);
  }
  if (!provider) return;
  totals.openaiSessionRecords++;
  if (rows.some(x => /codex_turn_diff_event|session_start_diff|between_turn_diff|\/wham\/analytics-events\/events/.test(x.txt))) totals.recordsWithDiffMarkers++;
  const unique = new Set();
  for (const [i,a] of rows.entries()) {
    if (a.ts < startDay || a.ts >= endDay || !a.turn || a.type !== 'response_item' || a.p.type !== 'custom_tool_call_output') continue;
    const origin = calls.get(a.p.call_id);
    if (!origin || origin.ts > a.ts || origin.turn !== a.turn) continue;
    const cmd = flatten(origin.p.input);
    if (!read.test(cmd) || write.test(cmd)) continue;
    // A shared basename cannot establish a full file path or ownership.
    const names = (cmd.match(sourceName)||[]).map(x=>x.toLowerCase());
    if (!names.length) continue;
    const lines = flatten(a.p.output).split(/\r?\n/).map(x=>x.trim());
    const possible = lines.filter(l=>l.length>=50 && l.length<280 && declaration.test(l)
      && (l.match(/\b[a-zA-Z_]\w{8,}/g)||[]).length>=2 && !contains(cmd,l));
    if (!possible.length) continue;
    const before = rows.slice(0,i);
    const lastTokens = before.findLast(x=>x.p.type==='token_count' && x.p.info?.total_token_usage)?.p.info.total_token_usage.input_tokens;
    for (const l of possible) {
      if (unique.has(l)) continue;
      // Allow only the duplicate local tool event directly before the serialized output.
      if (before.some((x,k)=>contains(x.txt,l) && !(k===i-1 && x.type==='event_msg' && x.p.type!=='user_message'))) continue;
      if (rows.some(x=>(x.p.role==='user'||x.p.type==='user_message') && contains(x.txt,l))) continue;
      const j = rows.findIndex((x,k)=> k>i && x.turn===a.turn && x.type==='response_item'
        && x.p.type==='custom_tool_call' && x.ts>a.ts && x.p.call_id!==a.p.call_id
        && typeof x.p.input==='string' && x.p.input.includes(l));
      if (j < 0) continue;
      const later=rows[j], input=later.p.input;
      if (!input.split(/\r?\n/).some(z=>z.includes(l)&&action.test(z))) continue;
      const shared = names.filter(n=>input.toLowerCase().includes(n));
      if (!shared.length) continue;
      if (before.some(x=>x.type==='response_item' && x.p.type==='custom_tool_call' &&
        shared.some(n=>x.txt.toLowerCase().includes(n)) && write.test(x.txt))) continue;
      if (!Number.isFinite(lastTokens) || !rows.slice(i+1,j).some(x=>
        x.p.type==='token_count' && x.p.info?.total_token_usage?.input_tokens>lastTokens)) continue;
      if (!rows.slice(j+1).some(x=>x.p.type==='custom_tool_call_output'&&x.p.call_id===later.p.call_id)) continue;
      unique.add(l);
    }
  }
  totals.distinctMatchedLinesAcrossSessions+=unique.size;
}
function openDatabase(home,pattern) {
  const {DatabaseSync}=require('node:sqlite');
  const names=fs.readdirSync(home,{withFileTypes:true}).filter(e=>e.isFile() && pattern.test(e.name));
  if (names.length!==1) throw Error();
  const db=new DatabaseSync(path.join(home,names[0].name),{readOnly:true});
  db.exec('PRAGMA query_only=ON; PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF;');
  return db;
}
function countHistory(home) {
  const db=openDatabase(home,/^state_\d+\.sqlite$/);
  try {
    return db.prepare(
      'SELECT count(*) AS threads, count(git_sha) AS threadsWithGitCommit, '+
      'count(DISTINCT CASE WHEN git_sha IS NOT NULL THEN cwd END) AS gitWorkingDirectories, '+
      'count(CASE WHEN model_provider=? AND tokens_used>0 THEN 1 END) AS openaiWithUsage '+
      'FROM threads WHERE created_at >= ? AND created_at < ?'
    ).get('openai',start/1000,stop/1000);
  } finally { db.close(); }
}
function countRequests(home) {
  const db=openDatabase(home,/^logs_\d+\.sqlite$/);
  // Count log records only. A retry may produce an additional log record.
  const counts={codexPost200:0,codexPost400:0,codexOther:0,whamRoute:0,diffMarker:0};
  try {
    const q=db.prepare('SELECT target,feedback_log_body FROM logs WHERE ts>=? AND ts<?');
    for (const row of q.iterate(start/1000,stop/1000)) {
      const b=row.feedback_log_body;
      if (typeof b!=='string') continue;
      if (/\/wham\/analytics-events\/events/i.test(b)) counts.whamRoute++;
      if (/codex_turn_diff_event|session_start_diff|between_turn_diff/i.test(b)) counts.diffMarker++;
      if (row.target!=='codex_http_client::client' ||
          !/https:\/\/chatgpt\.com\/backend-api\/codex\/analytics-events\/events\b/i.test(b)) continue;
      const status=b.match(/\bstatus(?:_code)?[\s"=:\\]+([1-5]\d\d)\b/i)?.[1];
      if (/\bPOST\b/i.test(b) && status==='200') counts.codexPost200++;
      else if (/\bPOST\b/i.test(b) && status==='400') counts.codexPost400++;
      else counts.codexOther++;
    }
  } finally { db.close(); }
  return counts;
}

try {
  if (process.platform !== 'win32') throw Error();
  const home=path.resolve(process.env.CODEX_HOME || path.join(process.env.USERPROFILE,'.codex'));
  if (!/^[A-Za-z]:\\/.test(home)) throw Error();
  const dir=path.join(home,'sessions');
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error();
  const totals={threads:countHistory(home),native:countRequests(home),openaiSessionRecords:0, recordsWithDiffMarkers:0, distinctMatchedLinesAcrossSessions:0};
  for (const f of records(dir)) {
    // Skip the investigation and any later conversations.
    const day=path.basename(f).match(/^rollout-(\d{4}-\d\d-\d\d)/)?.[1];
    if (!day || day<'2026-12-14' || day>'2026-12-30') continue;
    inspect(f,totals);
  }
  console.log(JSON.stringify(totals,null,2));

} catch {
  console.error('Check incomplete. Required local session records or runtime features are unavailable.');
  process.exitCode=1;
}
