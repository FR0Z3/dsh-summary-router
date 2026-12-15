# Changelog

## Unreleased

- Run on every DSH release from `0.2.2-rc.5` through `0.3.x`, including `0.3.0-rc.2`. `0.2.3-alpha.3` moved `appendPluginRecord` from `@deepseek-ai/dsh-session` to `@deepseek-ai/dsh-session-store`; the old lazy import yielded `undefined` and the swallowed `TypeError` left every `/compact-model` pin unpersisted on a 0.3 host. The writer is now resolved from both packages, newest layout first.
- Read the model catalog from the `models` Remote namespace (`remote.models.catalog()`), falling back to `remote.session.modelCatalog()` on a 0.2 host. The settings page had been falling back to text fields on 0.3.
- Read the pending session route through `sessionProjections.getProjections`, falling back to the deprecated `snapshot` on a 0.2 host.
- Claim `engines.dsh >= 0.2.2-rc.5 < 0.4.0-0` and the matching session packages; releases below `0.2.2-rc.5` are no longer supported.
- Read the model catalog through every candidate namespace, not just the first one that exposes a method: models may exist and still fail (or answer empty) on a host whose legacy session route works, and both the { ok, value } envelope and a bare catalog body are accepted. Add three client tests for that order.
- Add `/compact-model disable`, the real per-session opt-out. `/compact-model off` only clears the session override, so the workspace and global chains still applied, which reads as "off did nothing" when a chain is configured for the workspace. `off` now names the route the next summary will actually use and points at `disable`; `disable` records a `suppressed` flag that makes every chain scope yield for that session, and it survives a resume.

## 0.5.0

- Leave a request another component already committed to a route alone. When a summary call carries `Symbol.for('dsh.llm/stream.explicit-route')` — the surcharge guard sets it on the summary call of its own compaction transaction — the listener now passes it through instead of rerouting it through the chain. Before this, the guard's isolated fold could run on our chain route while `compaction/summary` recorded the model the guard had configured, so the transcript named a model that never ran. A request without the mark keeps the previous precedence rule.

## 0.4.1

- Retry the catalog once when the \emote\ service only appears after the panel mounts, and keep the service out of \inject\ so the panel still registers on a client without it. Previously a late service left the pickers in text mode until the panel was reopened.
- Settle every queued write. A thrown updater or a failing live read used to leave that op's promise unresolved with no notice; each op now resolves in a \inally\ and the queue continues.
- Stop the visible caption under each switch from being announced twice: the switch carries the accessible name, the caption is hidden from assistive tech.
- Correct a comment that claimed the Plugins page passes no form, and document the row-identity limit for two byte-identical routes.

## 0.4.0

- Fix the plugin icon: `icon.svg` ended with an invalid `</</svg>` tag, so Plugin Manager could not decode it and kept its default artwork. The icon is redrawn on the 36×36 grid in the blue gradient family the shipped icons use, with a solid chosen route and a lighter fallback branch.
- Redraw every toggle as the Host's own switch: the same 36×20 pill, 16px thumb and 16px travel, unchecked/checked backgrounds, disabled opacity and focus ring, all expressed with the host theme tokens. A client plugin may not import a Harness Client package such as `dsh-client-ui-primitives`, so the control stays local while matching the host exactly.
- Replace the provider, model and reasoning-effort text fields with dropdowns over the live model catalog (`remote.session.modelCatalog`). Changing the provider selects its first model, the effort list belongs to the chosen model, and a saved route that is no longer listed stays visible as "not in catalog". When the catalog as a whole is unavailable (or the provider is unknown) those fields fall back to text input, so routing stays configurable.
- Fix the intermittent "save failed" notice when adding or editing routes: a write no longer pins the revision this render read, so the shared form controller can fence it against the latest queued revision. Writes are queued and their array/list updates run against the value current when they reach the wire, with each row re-resolved by a stable identity; a blur followed by a click on another control (or a removal followed by an edit) keeps both edits without disabling the panel. When the catalog is ready, a new route starts from the deployment default (or the first listed model).
- Add the model catalog states (loading, unavailable, failed, empty, count, reload) to both locale dictionaries.

## 0.3.1

- Fix a regression from 0.3.0: `/compact-model` and `/compact-model off` still called the record helper with its old three-argument shape, so every pin reported "not persisted" and the route it wrote was unreadable on resume. Both call sites now pass the record type, and a host test asserts the written record.
- Put command warnings on their own lines. A command row only becomes expandable when its text contains a line break, so a long single-line notice was clipped with no way to read it.

## 0.3.0

- Show which model wrote each compaction: the host records provider, model, automatic/manual and whether the router rerouted the summary in a log-only `plugin:` record, and a client conversation Definition renders one line under the existing compaction marker. The line never enters a model request.
- Add the `inlineModel` switch (default on); nothing is recorded when it is off, and a client without the conversation node seat simply shows no line.
- Keep the built-in marker intact: the Definition claims only this plugin's record type, never `compaction/*`.

## 0.2.1

- `/compact-model` now validates a chosen reasoning effort against the route (`resolveCallConfig`) and warns when the current history no longer fits the pinned route's window, instead of leaving both failures to the first compaction attempt.
- Reject more than one effort token as a usage error, accept `off`/`status` case-insensitively, and forward the command's abort signal to the route pre-check.
- Document that per-session overrides have no UI: the settings page cannot see the current session, so a single session's route is set only by the command.
- Correct the READMEs: the panel is under Settings → Summary router (not Plugins), note the DSH/Node requirements, link the field reference, sharpen the `switchSessionFirst` guidance, and untangle the route-record limit from the session override.
- Drop an unused locale string and correct the client header comment about where the panel lives.

## 0.2.0

- Rename the package to dsh-summary-router: the settings namespace, Loader row id, plugin-record type and settings titles follow. The plugin routes *summary* writes, not compaction policy, and the old name collided with that reading.
- Document installation steps, state explicitly that the plugin does not decide when compaction happens, and fix a duplicated bullet in the English README.

## 0.1.2

- Coexist with a backend that already chose a summary model (the surcharge guard's per-rule route, a preset-level setting): when the request's provider matches the chain's first route, that model runs first with its own reasoning effort and the chain backs it up; when the provider differs, the chain stays in charge. Each attempt keeps its own effort.
- Cover it on the real runtime: a configured summarization route on the shipped backend is preserved, and a cross-provider one is overridden.

## 0.1.1

- Fix the chain aborting when a summary call throws before it returns a stream (missing adapter, credential failure, a middleware throwing). Dispatch now happens inside the attempt's guard, so such a throw is one failed route instead of the end of the chain — and the attempt's idle timer no longer leaks and holds the process.
- Add `tests/installed-host.test.mjs`: against a real DSH installation it drives the shipped model-switch compaction with a provider that answers 429 and 500, asserts the fallback writes the summary and the switch is allowed, and pins the same failure blocking the switch when the router is absent.

## 0.1.0

- Add per-scope compaction routing through the `llm/stream` waterfall: `purpose: 'compaction'` calls are served by the selected route chain.
- Add the cheap chain for automatic pressure, context overflow and manual `/compact`, and the fallback chain for the compaction a model switch runs.
- Resolve routes per session (session log record, `/compact-model`), per workspace (path prefix), then globally.
- Skip a route whose context window cannot hold the replayed prefix, using the token meter and the adapter's declared window.
- Buffer each attempt so a failed route never leaks partial output, give every attempt its own idle timeout, and fail the session fast for a cool-down after a total failure.
- Write the route that actually ran back onto its request, so `compaction/summary` names the real model.
- Add the settings page (global chains, workspace list, advanced knobs), the bundle config tab, and an optional BetterSidebar tab.
- Serve a manual `/compact` from the pressure chain even while a model switch is pending, by reading its `compaction/start` transaction marker.
- Price tool schemas into the window check by their JSON density instead of a per-tool constant, and keep the estimate conservative for one-shot system text.
- Re-arm the cool-down when any routing input changes, including a route's output cap and the attempt timeout.
- Report the usage a failed attempt already burned, and say so when a session route could not be persisted instead of silently keeping it in memory.
- Declare `@deepseek-ai/dsh-session` as a peer so a linked install resolves the plugin-record writer.
- Add `announceReroute`: after a compaction whose summary ran on another model, post one attributed `notice` message, so a routed summary is visible in the transcript instead of only in host logs. It is opt-in because the line enters the model context.
- Make `/compact-model` a full self-check: enabled state, matched workspace, both chains with their source scope, the active trigger, and the committed/pending routes.
