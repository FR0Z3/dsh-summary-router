[中文](README.md)

# dsh-summary-router

Choose the model that writes DeepSeek Harness compaction summaries: the compaction a model switch runs, automatic pressure compaction, context-overflow recovery, and the manual `/compact` command. Session, workspace, and global scopes, with fallback chains.

## Why

DSH writes compaction summaries with the session's routed model. At a model switch that is exactly the problem:

- the switch is priced against the **new** model's window, but the summary request still goes to the **old** model;
- when the old route returns 429 or nothing within the upstream's 30s first-token limit, compaction fails and the switch is refused (`MODEL_SWITCH_COMPACTION_FAILED`); the pending selection stays queued, so every step retries and fails again;
- DSH's own `summarizationProvider`/`summarizationModel` fields solve this, but no shipped preset sets them and no settings page exposes them.

## How it works

1. It hooks `llm/stream`, the waterfall every model call passes through, and takes only calls with `purpose === 'compaction'` that carry a `sessionId`.
2. It reads the session log: a committed request route that differs from the pending model selection means a **switch** compaction. A manual `/compact` opens its own transaction marker (`compaction/start` with a command id) and always uses the automatic chain, so selecting a new model without sending a message cannot misclassify it.
3. Routes are tried in order. Each one is checked against its own context window (messages + tool schemas + output cap + safety margin) and skipped when it cannot hold the request; each attempt has its own idle timeout.
4. The first successful summary is handed back unchanged. Failed routes only log a warning with the usage they already burned.
5. When every route fails, the call fails loudly (the message appears inside DSH's own compaction failure) and the session fails fast for the configured cool-down, so repeated steps do not spend money again; any configuration change re-arms it immediately.
6. Each finished compaction also writes a log-only record (provider / model / automatic or manual / whether the router rerouted it), so the transcript can show one "Summary by …" line under the compaction marker. That record never enters a model request.

## What it does not do

It does not decide **when** compaction happens, change any threshold, or act as a billing guard. Those belong to a compaction-policy plugin (for example surcharge-guard); this one only decides which provider and model write the summary, and what to try when they fail.

## Install

Install `github:FR0Z3/dsh-summary-router` from the DSH plugins page (or point a `link:` spec at a local checkout while developing), enable it, then refresh the page once so the client bundle loads.

Requires DSH `0.2.2-rc.5` through `0.3.x` and Node `22.19`+ (verified on DSH `0.2.2-rc.5` and `0.3.0-rc.2`; DSH itself requires Node `24.22.3`+ from `0.3.0`). The panel lives under **Settings → Summary router**; the plugin detail page's config tab shows the same panel.

## Usage

Under **Settings → Summary router** (the plugin detail page's config tab shows the same panel):

| Goal | Action |
|---|---|
| Cheap model for automatic compaction | add a route to the "cheap chain", choosing the provider, model and supported reasoning effort from the live model catalog |
| Stop model switches from being blocked | add a reliable route to the "fallback chain"; "try the session's own model first" is on by default and costs one extra call only when the old route is occasionally flaky — turn it off when the old route itself is unreliable |
| Per-workspace routing | add a workspace path with its own routes; an empty list inherits the global chain |
| Per-session routing | run `/compact-model provider/model [effort]` in the session |
| Clear the session pin | `/compact-model off`; the workspace and global chains still apply afterwards |
| See when routing fires | turn on "Announce rerouted summaries"; each summary written by another model leaves one line in the session |
| See which model wrote a compaction | "Show the summary model under each compaction" is on by default: every automatic and manual compaction adds one line under its marker — "Summary by provider/model · auto/manual", tagged when the router rerouted it |
| Opt one session out completely | `/compact-model disable` keeps every summary on the route its backend chose |

An empty chain means the trigger is not rerouted at all, exactly as if the plugin were absent.

Provider, model and reasoning effort are chosen from dropdowns over the model catalog. When the catalog as a whole cannot be read, those fields fall back to text input; when one provider fails to enumerate, or a saved route is no longer listed, the affected field keeps its value and is marked "not in catalog" instead of being cleared by a refresh.

Advanced holds the window safety margin, the per-attempt timeout, the cool-down after a total failure, and the auxiliary purposes to match; field reference is in [docs/DETAIL.md](docs/DETAIL.md).

> **Per-session overrides have no UI**: DSH's settings page is profile-scoped and cannot tell which session it is editing, so the page owns only the global and workspace layers. A single session's route is set **only through the command below** (it is written to that session's log and survives resume).

### Session command

- `/compact-model` self-checks: `enabled`, the matched `workspace`, both chains with their source and order, the `active` trigger this call would use, plus `session route` (committed) and `pending route` (pending switch).
- `/compact-model provider/model [effort]` pins one route for this session (both chains, and it skips the "own model first" step). It is written to the session log as a `plugin:` record, so it survives resume.
  - It pre-checks before pinning: the route must resolve (`resolveModelInfo`), a chosen effort must be servable on that model (`resolveCallConfig`), and if the current history no longer fits the route's window it says so ("will be skipped").
  - More than one effort token is a usage error instead of being silently ignored.
- `/compact-model off` clears the session override and returns to the global/workspace chains (case-insensitive). The reply names the route the next summary will actually use, so "override cleared but a chain still applies" is visible at a glance; use `disable` to stop routing altogether.
- `/compact-model disable` opts this session out of compaction routing entirely: every summary keeps the route its backend chose, as if the plugin were not installed. The choice is written to the session log and survives a resume.
- If the log write fails, the success reply says "not persisted" instead of pretending.

### BetterSidebar

When `dsh-better-sidebar` is installed the plugin registers a "Summary router" tab (start page card, bottom `+` menu, and the native right pane). Without it the plugin simply shows up in DSH settings.

## Coexistence with surcharge-guard

Both plugins can stay enabled. The rule is decided by the route on the summary request itself:

- **Request route ≠ the session's committed route** → an upstream layer (the guard's per-rule summary model, a preset-level summary setting) already chose a model.
  - **Same provider as the chain's first route**: its model runs first with its own reasoning effort, and our chain backs it up; later attempts keep their own efforts.
  - **Different provider**: our chain stays in charge. Cross-provider agreement cannot be assumed, and an unblocked model switch is what this plugin exists for.
- **Request route = the session's committed route** → no upstream choice; the chains apply normally.
- **An explicit-route mark on the request** → the caller has already committed this call to a route inside its own compaction transaction (`Symbol.for('dsh.llm/stream.explicit-route')`; the guard's isolated fold sets it). This plugin passes it through and stays out of the way, because rerouting it would make the checkpoint name a model that never ran.

`switchSessionFirst: true` makes the switch chain start at the session's own route, so an unmarked external summary request aimed at a guard target on another provider falls into the "different provider" case above and is overridden; a fold the guard starts carries the explicit-route mark and keeps its own model. In the other direction, the attempts this plugin dispatches carry its `dsh-summary-router.routed` mark, which the guard honours, so a chain attempt is never rewritten a second time.

## Limits

- **Not a billing cap**: every attempt in a fallback chain is a real provider call. Longer chains cost more in the worst case.
- A route's `maxTokens` only affects that call and the window arithmetic; DSH's `compaction/summary` record keeps the backend's own cap, and the plugin logs the cap it actually sent.
- A summary call replays the whole conversation prefix, so the chosen model must hold prefix + output cap + safety margin. Small cheaper models only work while the history is small; a route that cannot hold the request is skipped and the numbers are logged.
- The plugin cannot fix an upstream gateway's own first-token limit; it switches to a route that does work.
- After a successful reroute the plugin writes the actual route back onto that request, so `compaction/summary` names the model that really wrote the summary.
- The line posted by "Announce rerouted summaries" enters the model context and is billed like any other line; it is off by default.
- The "Summary by …" line is log-only and never enters the model request. It relies on the client conversation node extension; where that seat is missing the line is silently absent, and compactions from before this update are not backfilled.
- Subagent sessions carry their own `sessionId` and are routed too; restrict them per workspace if that is unwanted.
- Only tagged auxiliary calls are intercepted. A third-party compaction backend that builds its own call without the `compaction` purpose needs its purpose added to "Auxiliary call purposes".

## Development

```sh
pnpm install
pnpm check
```

Real-runtime check, using an installed DSH to drive the shipped model-switch compaction:

```sh
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test tests/installed-host.test.mjs
```

## License

[MIT](LICENSE)
