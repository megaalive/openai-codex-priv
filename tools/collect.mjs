// Windows, Node.js 20+. Run with node collect.mjs. Writes only JSON to stdout.
// Never send raw logs, paths, account data, or config contents to a remote service.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

if (process.platform !== 'win32') throw Error('Requires Windows with the OpenAI.Codex Appx package');
const lookup = [
  '$ErrorActionPreference="Stop"',
  '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)',
  '$p=Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1',
  'if (!$p) { throw "No OpenAI.Codex package" }',
  '[pscustomobject]@{ root=$p.InstallLocation; family=$p.PackageFamilyName; version=[string]$p.Version; git=[bool](Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue) } | ConvertTo-Json -Compress'
].join('; ');
const pkg = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', lookup], {encoding:'utf8'}));
const resources = join(pkg.root, 'app', 'resources');
const logs = join(process.env.LOCALAPPDATA, 'Packages', pkg.family, 'LocalCache', 'Local', 'Codex', 'Logs');
const home = process.env.CODEX_HOME || join(process.env.USERPROFILE, '.codex');
const config = join(home, 'config.toml');
const sha256 = b => createHash('sha256').update(b).digest('hex');
const markers = ['codex_turn_diff_event', 'session_start_diff', 'between_turn_diff',
  'turn-diff-snapshots', '/wham/analytics-events/events'];
const occurrences = (b, s) => {
  let count = 0, pos = 0;
  while ((pos = b.indexOf(s, pos)) !== -1) { count++; pos += s.length; }
  return count;
};
function versionFromAsar(b) {
  // Read only the version from the Electron archive's top-level package.json.
  const header = JSON.parse(b.toString('utf8', 16, 16 + b.readUInt32LE(12)));
  const entry = header.files['package.json'];
  const start = 8 + b.readUInt32LE(4) + Number(entry.offset);
  const v = JSON.parse(b.toString('utf8', start, start + entry.size)).version;
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw Error('Unexpected internal version');
  return v;
}
const archives = ['app.asar','webview.asar'].map(name => {
  const bytes = readFileSync(join(resources, name));
  return {name, bytes:bytes.length, sha256:sha256(bytes),
    internal_version:name === 'app.asar' ? versionFromAsar(bytes) : undefined,
    literal_counts:Object.fromEntries(markers.map(m => [m, occurrences(bytes,m)]))};
});
function* logFiles(dir) {
  for (const f of readdirSync(dir, {withFileTypes:true})) {
    const path = join(dir, f.name);
    if (f.isDirectory()) yield* logFiles(path);
    else if (f.isFile() && /\.log$/i.test(f.name)) yield path;
  }
}
const warning = 'Failed to start turn diff analytics capture';
const reason = 'Git is unavailable';
const records = [];
let scanned = 0, failures = 0, unavailable = 0, rpcLines = 0;
const logCounts = Object.fromEntries(markers.map(m => [m,0]));
for (const file of logFiles(logs)) {
  const bytes = readFileSync(file);
  scanned++;
  for (const m of markers) logCounts[m] += occurrences(bytes,m);
  const text = bytes.toString('utf8');
  const matches = [];
  for (const [i,line] of text.split('\n').entries()) {
    if (line.includes('turn-diff-capture-start')) rpcLines++;
    if (!line.includes(warning)) continue;
    failures++;
    if (line.includes(reason)) unavailable++;
    matches.push({line:i+1, utc_date:line.match(/^\d{4}-\d\d-\d\d(?=T)/)?.[0] ?? null,
      git_unavailable:line.includes(reason)});
  }
  if (matches.length) {
    const sameVersion = text.includes(archives[0].internal_version);
    records.push({file_sha256:sha256(bytes), mentions_current_internal_version:sameVersion, matches});
  }
}
records.sort((a,b) => a.file_sha256.localeCompare(b.file_sha256));
const results = {
  collected_utc:new Date().toISOString(), windows_package_version:pkg.version, archives,
  local_checks:{
    git_exe_on_path:pkg.git, config_exists:existsSync(config),
    config_contains_analytics_literal:existsSync(config) ? /analytics/i.test(readFileSync(config,'utf8')) : null,
    checkpoint_directory_present:existsSync(join(home,'turn-diff-snapshots','checkpoints'))
  },
  desktop_logs:{files_scanned:scanned, literal_counts:logCounts, warning, reason,
    warning_lines:failures, warning_lines_with_reason:unavailable,
    lines_with_turn_diff_capture_start:rpcLines, files_with_warnings:records}
};
// One row per warning. No free-form log content or local identifiers are printed.
console.log(JSON.stringify(results, null, 2));
