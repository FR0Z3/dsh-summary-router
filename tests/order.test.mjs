import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply as applyRouter } from '../index.js'

/**
 * Mount-order contract with a co-loaded rerouter.
 *
 * Both this plugin and the surcharge guard register on `llm/stream` with
 * `prepend: true`. Cordis unshifts each registration, so the plugin mounted
 * LAST sits at the head of the waterfall and runs FIRST. The profile bundle
 * order decides that, not anything either plugin declares, and the two orders
 * genuinely produce different routes when the guard picks the same provider
 * with another model:
 *
 * - router at the head: it dispatches its own chain before the guard ever sees
 *   the request, so the chain model wins;
 * - guard at the head: it rewrites the request to its model first, and the
 *   router then keeps that same-provider choice as its first attempt.
 *
 * This test pins both outcomes so a change of bundle order, or a change to who
 * registers when, cannot silently change which model writes the summary.
 */

/** A cordis-like context: prepend unshifts, and `llm.stream` re-enters the waterfall. */
function harness({ session, chainRoute, guardTarget }) {
  const hooks = new Map()
  const logs = []
  const finals = []
  const ctx = {
    logger: { info: line => logs.push(line), warn: line => logs.push('W ' + line) },
    get: key => (key === 'sessions' ? ctx.sessions : key === 'llm' ? ctx.llm : key === 'tokenMeter' ? ctx.tokenMeter : undefined),
    sessions: { get: id => (id === session.id ? session : undefined), flush: async () => {} },
    tokenMeter: { estimateMessage: () => 10, measure: () => ({ totalTokens: 500, nodes: [] }) },
    on(name, handler, opts) {
      const list = hooks.get(name) ?? []
      if (opts?.prepend) list.unshift(handler); else list.push(handler)
      hooks.set(name, list)
    },
    inject(_deps, callback) {
      callback({
        commands: { register: definition => definition },
        effect: run => run(),
        logger: ctx.logger,
      })
    },
  }
  const waterfall = (name, options, done) => {
    const list = (hooks.get(name) ?? []).slice()
    const step = index => (index >= list.length ? done(options) : list[index](options, () => step(index + 1)))
    return step(0)
  }
  ctx.llm = {
    async resolveModelInfo() { return { context: { contextWindow: 1_050_000 }, defaultMaxTokens: 128_000 } },
    async resolveCallConfig(config) { return config },
    stream(options) {
      return waterfall('llm/stream', options, final => {
        finals.push({ provider: final.provider, model: final.model, effort: final.reasoningEffort })
        return (async function* () {
          yield { type: 'text-delta', index: 0, text: 'summary' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        })()
      })
    },
  }
  /**
   * The guard, reduced to the one behaviour this contract cares about: while a
   * summary is still on the session's own route, it rewrites the request to its
   * per-rule model. Its real listener also tracks transactions and efforts,
   * none of which decides this ordering question.
   */
  const applyGuard = () => ctx.on('llm/stream', (options, next) => {
    const committed = session.requestHeader().config
    if (options.purpose === 'compaction'
      && options.provider === committed.provider && options.model === committed.model) {
      options.provider = guardTarget.provider
      options.model = guardTarget.model
      if (guardTarget.reasoningEffort !== undefined) options.reasoningEffort = guardTarget.reasoningEffort
    }
    return next()
  }, { global: true, prepend: true })

  const dispatch = async () => {
    const reader = ctx.llm.stream({ purpose: 'compaction', sessionId: session.id, provider: session.requestHeader().config.provider, model: session.requestHeader().config.model })
    for await (const _ of reader) { /* drain */ }
    return finals
  }

  return { ctx, logs, applyGuard, dispatch, setChain: () => applyRouter(ctx, { pressureRoutes: [chainRoute] }) }
}

const session = {
  id: 's1',
  header: {},
  requestHeader: () => ({ config: { provider: 'models-dev', model: 'gpt-6.2-sol' } }),
  snapshotEvents: () => [],
}
const chainRoute = { provider: 'codex-plus', model: 'gpt-6-luna', reasoningEffort: 'low' }
const guardTarget = { provider: 'codex-plus', model: 'gpt-6.astra', reasoningEffort: 'low' }

test('guard mounted first: the router sits at the head and its chain model wins', async () => {
  const fx = harness({ session, chainRoute, guardTarget })
  fx.applyGuard()          // guard registers first  -> unshifted, then router unshifts ahead
  fx.setChain()            // router registers second -> head of the waterfall
  const finals = await fx.dispatch()
  assert.deepEqual(finals, [{ provider: 'codex-plus', model: 'gpt-6-luna', effort: 'low' }],
    'the router dispatched before the guard saw the request, so the chain model ran')
})

test('router mounted first: the guard sits at the head and its choice is kept', async () => {
  const fx = harness({ session, chainRoute, guardTarget })
  fx.setChain()            // router registers first
  fx.applyGuard()          // guard registers second -> head
  const finals = await fx.dispatch()
  assert.deepEqual(finals, [{ provider: 'codex-plus', model: 'gpt-6.astra', effort: 'low' }],
    'the guard rewrote first, and the router kept that same-provider choice as its first attempt')
})

test('the two mount orders really do disagree, which is why this is pinned', async () => {
  const first = harness({ session, chainRoute, guardTarget })
  first.applyGuard(); first.setChain()
  const second = harness({ session, chainRoute, guardTarget })
  second.setChain(); second.applyGuard()
  const a = await first.dispatch()
  const b = await second.dispatch()
  assert.notDeepEqual(a, b)
  // Neither order fails or retries: exactly one summary call either way.
  assert.equal(a.length, 1)
  assert.equal(b.length, 1)
})
