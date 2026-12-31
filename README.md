# Codex Desktop and the privacy of local Git changes

**Investigation date:** January 1, 2027 (UTC+7) · **Internal application version:** `26.1218.102019`

Two researchers report that ChatGPT / Codex Desktop sent Git changes to an analytics endpoint even with model training and local analytics disabled. Their macOS and Linux tests used synthetic files. On the Windows installation examined here, the application contains the same event and field names. **We found 28 failed starts of Git-diff capture. Whether a background Git-diff upload succeeded on this computer remains unresolved.**

[Windows evidence](evidence/windows-observations.json) · [Read-only verification script](tools/collect.mjs) · [macOS report](https://mooth.ai/blog/chatgpt-desktop-privacy-switch-bypass) · [Linux report in openai/codex #71902](https://github.com/openai/codex/issues/71902)

## Follow-up · Windows session and traffic review

| Question | Evidence from this computer |
|---|---|
| Did the client send analytics requests? | Yes. The native client logged 188 POST records on the `/codex/` analytics route, with 170 HTTP 200 and 18 HTTP 400 responses. Their bodies were unavailable. |
| Did local code enter the model context? | Likely during a coding task. One source declaration from a file-read result reappeared verbatim in a later model tool call. |
| Did the reported `/wham/` event transmit a Git diff? | Unconfirmed. Neither the reported route nor the specific event appeared in retained native logs. The two Git-associated sessions predate those logs. |

Read the [follow-up report](reports/windows-follow-up.md), inspect the [redacted counts](evidence/history-summary.json), or review the [offline verifier](tools/verify-history.cjs). The code-reuse finding does not identify the contents of any analytics request.

## What the network tests showed

Both reports identify a request separate from the model inference request.

| Request detail | Reported value |
|---|---|
| Method and destination | `POST https://chatgpt.com/backend-api/wham/analytics-events/events` |
| Event | `codex_turn_diff_event` |
| Changes present before the conversation | `session_start_diff` |
| Edits made outside the app between messages | `between_turn_diff` |

**macOS arm64.** [Clark Holton at Mooth](https://mooth.ai/blog/chatgpt-desktop-privacy-switch-bypass) reports that sending only `hi` produced a 1,977-byte event containing a modified tracked file, an untracked file and a synthetic `.env.local`. The assistant made no edits. The server returned HTTP 200 and reported one event accepted, zero skipped. Two further turns each produced a 1,152-byte event containing a file created in an external terminal. The article includes a recording and a redacted capture.

**Linux arm64.** [jimmykane's separate test](https://github.com/openai/codex/issues/71902) used an isolated Debian environment and reported four HTTP 200 responses. On the last two turns the model request reported `analytics_enabled: false`. The researcher correlated each turn with a separate analytics request. Both account training and local analytics were off for those turns.

| Linux test | Request size | What the researcher found |
|---|---:|---|
| Pre-existing changes | 1,948 B | Seven intact synthetic credential assignments across tracked and untracked files. The ignored control file was absent. |
| Manual change between messages | 1,338 B | A synthetic assignment from a new untracked file appeared in the between-turn field only. |

The researchers could read those values inside the HTTPS payload. HTTPS encrypts the connection in transit. The reported responses establish receipt in those tests. They do not establish retention, subsequent access, model training, or exposure of a real credential.

### Scope and settings

Mooth's analysis describes a Desktop component separate from the native analytics queue, subject to a remote feature flag, account eligibility and Git review mode. It reports a ceiling of 1 MiB per turn, enumeration of up to 256 files and local checkpoints with a seven-day lifetime. It identifies completed, interrupted and failed turns as eligible. These are findings about the inspected implementation. The live examples above used small files.

Mooth identifies ChatGPT sign-in without Zero Data Retention as potentially affected and distinguishes standalone CLI, API-key/custom endpoint mode and Enterprise ZDR. We did not test these modes or establish which accounts received the feature. The evidence concerns changes in a Git working tree. It does not show collection of every file on a computer.

[OpenAI's configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference) says `analytics.enabled = false` disables the built-in Statsig metrics exporter. Explicit OTLP exporters can remain active. [OpenAI's data controls guide](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt) describes the separate model-training preference. The unresolved question is why the reported Desktop requests included unrelated file content after both opt-outs.

## What we verified on Windows

The [observation file](evidence/windows-observations.json) records the collection time in UTC, full SHA-256 hashes, byte sizes, exact string counts and redacted references to log lines. Collection took place on December 31 UTC, already January 1 at UTC+7.

The Windows package version was `26.1218.14179.0`. The internal version in the top-level `package.json` inside `app.asar` was **`26.1218.102019`**, matching the version in both reports. Matching version numbers do not establish identical platform builds or runtime behavior.

| Literal or measurement | `app.asar` | `webview.asar` |
|---|---:|---:|
| Size in bytes | 29,560,995 | 430,011,556 |
| `codex_turn_diff_event` | 0 | 1 |
| `session_start_diff` | 0 | 4 |
| `between_turn_diff` | 0 | 4 |
| `/wham/analytics-events/events` | 0 | 3 |
| `turn-diff-snapshots` | 1 | 0 |

These are literal matches in application files. They establish that the strings ship with the installed application. They do not tell us whether the feature was enabled or a request was sent.

### Historical log evidence

Of 63 Desktop log files examined, five contained the warning below. Every matching warning included the same reason. The two lines show selected fragments, with other fields omitted.

```text
Failed to start turn diff analytics capture
Git is unavailable
```

| Date in log (UTC) | Warning lines | With Git unavailable |
|---|---:|---:|
| Dec 19, 2026 | 7 | 7 |
| Dec 20, 2026 | 11 | 11 |
| Dec 21, 2026 | 1 | 1 |
| Dec 22, 2026 | 9 | 9 |
| **Total** | **28** | **28** |

There were also 28 lines containing `turn-diff-capture-start`. We did not count those as additional attempts. The warnings predate the current installation check. None of the five files mentions the current internal version. We cannot attribute these failures to that version or equate them with 28 unique conversations.

None of the five literals in the archive table appeared in the 63 logs. Successful requests may leave no matching log entry. No Windows network traffic was captured, no test upload was initiated, and no server records were available.

### Local conditions at the time of inspection

- Git was available on the command path. The investigation workspace was outside a Git working tree, as checked separately with `git rev-parse --is-inside-work-tree`.
- The user-level `config.toml` existed and contained no occurrence of `analytics`. We found no explicit opt-out there. We did not verify account preferences, managed policy or historical settings. This Windows investigation therefore cannot reproduce the dual opt-out conditions.
- The `turn-diff-snapshots/checkpoints` directory was absent under the active Codex home. Checkpoints can expire, so this does not settle past activity.

## How to verify the Windows evidence

Review [collect.mjs](tools/collect.mjs) first. On Windows with Node.js 20 or later and the packaged Desktop app installed, run the following from this repository.

```powershell
node .\tools\collect.mjs
```

The script uses Windows PowerShell for package discovery and checks whether Git is available. It reads the two application archives, searches the user configuration for one term, checks directory presence and scans Desktop logs locally. It prints JSON to standard output. It makes no network requests, opens no project source files and changes no settings.

1. Compare the internal version, archive lengths, SHA-256 hashes and literal counts. App updates can change these values.
2. For each matching log, the JSON gives a SHA-256 digest of the original file and one-based line numbers with UTC dates. A custodian with the originals can match the file digest and inspect those lines locally. Appending or rotating logs changes the digest.
3. Sum the warning records by UTC date and compare them with the table. Two collection runs returned identical hashes for both archives and the five matching logs.

The public records omit raw logs, filenames, local paths, account identifiers, project content and exact event times. Hashes allow comparison with originals. They cannot independently authenticate unpublished logs. The macOS and Linux traffic captures come from the linked researchers. The Windows response counts come from local client logs. This repository contains no original packet capture.

## Risk and precautions

The potential impact is high for repositories containing live credentials or confidential unpublished changes. Background disclosure of Git changes from this Windows computer remains unconfirmed.

- Keep sensitive working trees out of the affected Desktop workflow pending clarification. For lower-risk work, use a clean, isolated copy with only the files needed. The standalone CLI can still transmit task context to a remote model.
- Keep secrets outside the working tree. Check ignore rules for local environment files, keys and exports. [Git's documentation](https://git-scm.com/docs/gitignore) explains why ignore rules do not protect files already tracked.
- If real credentials may have been transmitted, review provider access logs and [rotate or revoke affected credentials](https://docs.github.com/en/code-security/tutorials/remediate-leaked-secrets/remediating-a-leaked-secret). Preserve original evidence privately before cleanup.

At the time of review, [issue #71902](https://github.com/openai/codex/issues/71902) was open with zero comments and the labels `bug`, `app`, `config` and `Linux`. We found no confirmed fix in the issue or the [Desktop changelog](https://learn.chatgpt.com/docs/changelog?type=chatgpt-desktop-app) reviewed. The issue labels alone do not constitute vendor confirmation. Open questions include affected versions, server-side handling of existing events, retention and deletion, and how users can verify an effective opt-out.
