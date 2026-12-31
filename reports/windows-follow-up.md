# Follow-up on Windows traffic and source-code reuse

**We found evidence of local code reuse during a coding task. We could not confirm a background Git-diff upload from this computer.** The strongest evidence for those two questions comes from different records.

[Aggregate evidence](../evidence/history-summary.json) · [Offline verifier](../tools/verify-history.cjs) · [Original investigation](../README.md)

## Which requests succeeded?

The native HTTP client logged 188 POST records for the Codex analytics route. Every recorded status in that group was either 200 or 400.

| Path on `chatgpt.com` | HTTP 200 | HTTP 400 | Matching records |
|---|---:|---:|---:|
| `/backend-api/codex/analytics-events/events` | 170 | 18 | 188 |
| `/backend-api/wham/analytics-events/events` | — | — | 0 |

The [macOS report](https://mooth.ai/blog/chatgpt-desktop-privacy-switch-bypass) and [Linux reproduction](https://github.com/openai/codex/issues/71902) identify the second path. No retained native log entry in the review window contained that path, the event name `codex_turn_diff_event`, or either field name `session_start_diff` or `between_turn_diff`.

A 200 status documents a successful HTTP response on the first route. The logs did not yield the request bodies. We cannot tell what each request contained, how many events it carried, or whether any records represent retries. A native client log can also miss requests made by the Desktop interface. The path difference alone cannot settle the contents of either route.

The original scan of 63 Desktop text logs and this review of the native client's SQLite logs cover different sources. The [28 warnings](../README.md#historical-log-evidence) describe failures to start capture. There is no basis for pairing them with the 18 HTTP 400 responses.

## What did the model appear to receive?

One sequence on December 27 UTC supports the inference that a local code fragment entered the model context during a normal task.

| Step | Evidence retained in the local session record |
|---|---|
| 1. File read | A tool call used a file-reading command. Its output included a source declaration at least 50 characters long. The declaration was absent from the read command. |
| 2. Earlier material | The comparison found no earlier occurrence in the session apart from the adjacent local tool event. It found no occurrence in recorded user messages. |
| 3. Model activity | The provider was recorded as OpenAI. The cumulative input-token counter increased before the second call. |
| 4. Reuse | A distinct model tool call in the same turn contained the full trimmed line verbatim, in an editing context. Both commands mentioned the same source filename. A result followed the second call. |

The token counter supports the sequence but cannot identify individual tokens. The shared filename does not establish a unique path, authorship or confidentiality. No request body or server receipt links this line to an upload. The two sessions with Git commit metadata were earlier, separate sessions.

**A discarded match matters.** An initial search found a line longer than 80 characters in a read result and a later command. The full session record showed that a tool call had already used it before the read. We excluded that candidate. The single remaining match is the result of the specific checks below. It is neither a count of all code processed nor a measure of the number of affected files.

## What evidence is missing?

| Coverage check | Result |
|---|---|
| Historical threads reviewed | 13 with OpenAI listed as provider and recorded token use |
| Threads with Git commit metadata | 2, in one working directory on December 16 UTC |
| Detailed session records available | 2 of 13, neither from the Git-associated threads |
| First retained native client log day | December 21 UTC, five days after those Git sessions |

The retained Git-session summaries indicate that Git status commands ran and reported untracked entries. Those summaries cannot establish file contents or transmission. The review found no corresponding event receipt in the available Desktop logs or checked application cache records. Cache checks were limited to readable files and literal matches. Missing or expired records leave the earlier sessions unresolved.

## Repeat the check privately

On the original Windows installation, review the [script](../tools/verify-history.cjs), then run it from the repository root with Node.js 24 or later.

```powershell
node --no-warnings .\tools\verify-history.cjs
```

The script reads the local Codex state and log databases in read-only mode and compares session text in memory. It makes no network calls, opens no project files and prints only aggregate JSON. It needs the corresponding local records. Running it on another installation cannot validate this computer's history. Keep raw records private.

- **Time window.** The repeatable check uses December 14–30, 2026 UTC, inclusive. This excludes investigation activity. The source-line check targets December 27. All counts describe the retained records at review time.
- **Traffic.** The script counts native HTTP client records for the exact Codex URL and searches log text for the reported WHAM path and event markers. It does not deduplicate requests.
- **Reuse.** The script checks selected source extensions and read commands, declaration shape, length, exact text reuse, call ordering and token counts. It rejects earlier matches and recognized prior writes to the shared filename. It allows an immediately preceding local event because the same tool output may be recorded twice. Command patterns can miss other ways of reading or writing files.
- **Comparison.** Compare the output with `aggregateChecks` in the [summary](../evidence/history-summary.json). The separate coverage and evidence-limit fields summarize the wider manual review. Log rotation, deletion and app schema changes can change the results.

The public evidence contains no code fragments from the reviewed sessions, source fingerprints, raw logs, private filenames, directory paths, prompts, credentials, account identifiers, request identifiers or per-event timestamps. This limits independent reconstruction. Confirming a hidden upload would require a record linking a particular outbound event to its contents and delivery.
