import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  apply,
  resolveAppendPluginRecord,
  setAnnounceFactory,
  setRecordModuleLoader,
  setRecordWriter,
} from '../index.js'

/** Build a stub host exposing exactly the seams `apply` registers on. */
function harness(config, services = {}) {
  const sessions = new Map()
  const logs = []
  const warnings = []
  const hooks = new Map()
  const commands = []
  const calls = []
  const injected = []
  const meter = {
    estimateMessage: message => message.tokens ?? 0,
    measure: () => ({ totalTokens: services.pressureTokens ?? 0 }),
  }
  const llm = {
    stream(options) {
      calls.push(options)
      if (services.streamAsync !== undefined) return services.streamAsync(options)
      const script = services.stream?.(options, calls) ?? [{ type: 'finish', reason: { kind: 'stop' } }]
      return {
        async * [Symbol.asyncIterator]() {
          for (const chunk of script) {
            if (chunk instanceof Error) throw chunk
            yield chunk
          }
        },
      }
    },
    async resolveModelInfo(provider, model) {
      return services.modelInfo?.(provider, model) ?? { context: { contextWindow: 1_000_000 } }
    },
    async resolveCallConfig(config) {
      return services.resolveCallConfig === undefined ? config : services.resolveCallConfig(config)
    },
  }
  const ctx = {
    llm,
    sessions: { get: id => sessions.get(id) },
    agents: { get: () => ({ inject: message => injected.push(message) }) },
    get: key => {
      if (key === 'tokenMeter') return meter
      if (key === 'sessionProjections') return services.projections
      return undefined
    },
    on(name, handler) {
      const list = hooks.get(name) ?? []
      list.push(handler)
      hooks.set(name, list)
    },
    inject(_deps, callback) {
      callback({
        commands: { register: definition => { commands.push(definition); return () => {} } },
        effect: run => run(),
        logger: ctx.logger,
      })
    },
    logger: { info: line => logs.push(line), warn: line => warnings.push(line) },
  }
  apply(ctx, config)
  const emit = (name, ...args) => {
    for (const handler of hooks.get(name) ?? []) handler(...args)
  }
  return { ctx, sessions, logs, warnings, commands, calls, injected, emit, hooks }
}

/** Consume one routed stream into a list of chunks. */
async function collect(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

const finish = kind => ({ type: 'finish', reason: { kind } })
const delta = text => ({ type: 'text-delta', text })
const rateLimit = () => ({
  type: 'finish',
  reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: '429 rate limit reached' } },
})

/** A session whose committed route, pending selection and plugin records the test controls. */
function sessionOf({ id = 's1', cwd = 'E:\\Misc\\Proj', header = ['a', 'old'], pending, records = [] } = {}) {
  const events = [{
    type: 'request/header',
    seq: 10,
    data: { header: { config: { provider: header[0], model: header[1] } } },
  }]
  if (pending !== undefined) events.push({ type: 'model/selection', seq: 11, data: pending })
  for (const record of records) {
    events.push({ type: 'plugin:dsh-summary-router/selected', seq: events.length + 10, data: record })
  }
  return {
    id,
    header: { cwd },
    snapshotEvents: () => events,
    requestHeader: () => ({ config: { provider: header[0], model: header[1] } }),
  }
}

/** Drive one summary call through the registered waterfall. */
async function summarize(fx, options = {}) {
  const hook = (fx.hooks.get('llm/stream') ?? [])[0]
  assert.ok(hook, 'the stream listener is registered')
  const defaultCalled = { value: false }
  const next = () => {
    defaultCalled.value = true
    return (async function* () { yield finish('stop') })()
  }
  const stream = hook({
    purpose: 'compaction',
    sessionId: 's1',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }], tokens: 1000 }],
    maxTokens: 65536,
    ...options,
  }, next)
  const chunks = await collect(stream)
  return { chunks, defaultCalled }
}

test('a pressure compaction is served by the cheap chain and names the real route', async () => {
  const fx = harness({ pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  fx.sessions.set('s1', sessionOf())
  const result = await summarize(fx)
  assert.equal(result.defaultCalled.value, false)
  assert.equal(fx.calls.length, 1)
  assert.equal(fx.calls[0].provider, 'cheap')
  assert.equal(fx.calls[0].model, 'small')
  assert.equal(fx.calls[0].purpose, 'compaction')
  assert.equal(fx.calls[0].sessionId, 's1')
  assert.deepEqual(result.chunks.map(chunk => chunk.type), ['finish'])
})

test('a switch attempts the session route first and falls back on failure', async () => {
  const fx = harness(
    { switchRoutes: [{ provider: 'safe', model: 'big' }], switchSessionFirst: true },
    {
      stream: options => (options.provider === 'a'
        ? [delta('partial'), rateLimit()]
        : [delta('sum'), finish('stop')]),
    },
  )
  fx.sessions.set('s1', sessionOf({ pending: { provider: 'b', model: 'new' } }))
  const result = await summarize(fx)
  assert.deepEqual(fx.calls.map(call => `${call.provider}/${call.model}`), ['a/old', 'safe/big'])
  // The partial output of the failed attempt is never forwarded.
  assert.deepEqual(result.chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text), ['sum'])
  assert.equal(fx.warnings.length, 1)
})

test('the pending route is read through getProjections on a 0.3 host', async () => {
  const reads = []
  const fx = harness(
    { switchRoutes: [{ provider: 'safe', model: 'big' }], switchSessionFirst: true },
    {
      // 0.2.3-alpha.4 deprecated `snapshot` without changing the value it
      // returns; a 0.3 host must be read through the new name.
      projections: {
        getProjections: (session, keys) => {
          reads.push(keys)
          return { values: { modelSelection: { next: { provider: 'b', model: 'new' } } } }
        },
        snapshot: () => { throw new Error('the deprecated read must not run') },
      },
      stream: options => (options.provider === 'a' ? [rateLimit()] : [finish('stop')]),
    },
  )
  // The log carries no pending selection, so only the projection can turn this
  // summary into the model-switch one.
  fx.sessions.set('s1', sessionOf())
  await summarize(fx)
  assert.deepEqual(fx.calls.map(call => `${call.provider}/${call.model}`), ['a/old', 'safe/big'])
  assert.deepEqual(reads, [['modelSelection']])
})

test('a 0.2 host without getProjections still reads the snapshot', async () => {
  const reads = []
  const fx = harness(
    { switchRoutes: [{ provider: 'safe', model: 'big' }], switchSessionFirst: true },
    {
      projections: {
        snapshot: (session, keys) => {
          reads.push(keys)
          return { values: { modelSelection: { next: { provider: 'b', model: 'new' } } } }
        },
      },
      stream: options => (options.provider === 'a' ? [rateLimit()] : [finish('stop')]),
    },
  )
  fx.sessions.set('s1', sessionOf())
  await summarize(fx)
  assert.deepEqual(fx.calls.map(call => `${call.provider}/${call.model}`), ['a/old', 'safe/big'])
  assert.deepEqual(reads, [['modelSelection']])
})

test('an unreadable projection falls back to the session log', async () => {
  const fx = harness(
    { switchRoutes: [{ provider: 'safe', model: 'big' }], switchSessionFirst: true },
    {
      projections: { getProjections: () => { throw new Error('no projection provider') } },
      stream: options => (options.provider === 'a' ? [rateLimit()] : [finish('stop')]),
    },
  )
  fx.sessions.set('s1', sessionOf({ pending: { provider: 'b', model: 'new' } }))
  await summarize(fx)
  assert.deepEqual(fx.calls.map(call => `${call.provider}/${call.model}`), ['a/old', 'safe/big'])
})

test('a route whose window cannot hold the prefix is skipped, not attempted', async () => {
  const fx = harness(
    {
      pressureRoutes: [
        { provider: 'cheap', model: 'small' },
        { provider: 'roomy', model: 'big' },
      ],
    },
    {
      modelInfo: (_provider, model) => ({
        context: { contextWindow: model === 'small' ? 20000 : 1000000 },
      }),
    },
  )
  fx.sessions.set('s1', sessionOf())
  const result = await summarize(fx, {
    messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }], tokens: 140000 }],
  })
  assert.deepEqual(fx.calls.map(call => call.model), ['big'])
  assert.equal(result.chunks.at(-1).type, 'finish')
})

test('an exhausted chain fails the call and cools down until the rules change', async () => {
  const fx = harness(
    { pressureRoutes: [{ provider: 'cheap', model: 'small' }], failureBackoffMs: 120000 },
    { stream: () => [rateLimit()] },
  )
  fx.sessions.set('s1', sessionOf())
  await assert.rejects(summarize(fx), /no summary route could serve this pressure compaction/)
  assert.equal(fx.calls.length, 1)
  // The same rules fail fast without spending another model call.
  await assert.rejects(summarize(fx), /every summary route failed recently/)
  assert.equal(fx.calls.length, 1)
})

test('pinning a new route through the command re-arms the cool-down immediately', async () => {
  const fx = harness(
    { pressureRoutes: [{ provider: 'cheap', model: 'small' }], failureBackoffMs: 120000 },
    {
      stream: options => (options.provider === 'pinned'
        ? [delta('sum'), finish('stop')]
        : [rateLimit()]),
    },
  )
  const session = sessionOf()
  fx.sessions.set('s1', session)
  await assert.rejects(summarize(fx), /no summary route could serve/)
  const command = fx.commands.find(definition => definition.name === 'compact-model')
  assert.ok(command)
  const pinned = await command.handler({ agent: { session }, rawInput: 'pinned/model', signal: undefined })
  assert.equal(pinned.kind, 'success')
  const result = await summarize(fx)
  assert.equal(fx.calls.at(-1).provider, 'pinned')
  assert.deepEqual(result.chunks.at(-1), finish('stop'))
})

test('an unknown session is left to the native path', async () => {
  const fx = harness({ pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  const result = await summarize(fx)
  assert.equal(result.defaultCalled.value, true)
  assert.equal(fx.calls.length, 0)
})

test('other auxiliary purposes and unscoped calls are left alone', async () => {
  const fx = harness(
    { purposes: ['compaction'], requireSession: true, pressureRoutes: [{ provider: 'cheap', model: 'small' }] },
    { stream: () => [delta('sum'), finish('stop')] },
  )
  fx.sessions.set('s1', sessionOf())
  const title = await summarize(fx, { purpose: 'session-title' })
  assert.equal(title.defaultCalled.value, true)
  const unscoped = await summarize(fx, { sessionId: undefined })
  assert.equal(unscoped.defaultCalled.value, true)
  assert.equal(fx.calls.length, 0)
})

test('a same-provider explicit summary choice runs first, then the chain', async () => {
  const fx = harness(
    { pressureRoutes: [{ provider: 'codex-plus', model: 'sol', reasoningEffort: 'low' }] },
    {
      stream: options => (options.model === 'luna'
        ? [rateLimit()]
        : [delta('sum'), finish('stop')]),
    },
  )
  fx.sessions.set('s1', sessionOf({ header: ['tianxun-1', 'flash'] }))
  const result = await summarize(fx, {
    provider: 'codex-plus',
    model: 'luna',
    reasoningEffort: 'high',
  })
  assert.deepEqual(fx.calls.map(call => `${call.provider}/${call.model}`), ['codex-plus/luna', 'codex-plus/sol'])
  // Each attempt keeps its own effort: the caller's first, the chain's own after.
  assert.equal(fx.calls[0].reasoningEffort, 'high')
  assert.equal(fx.calls[1].reasoningEffort, 'low')
  assert.deepEqual(result.chunks.at(-1), finish('stop'))
})

test('a different-provider explicit choice is overridden by our chain', async () => {
  const fx = harness({ pressureRoutes: [{ provider: 'router-cheap', model: 'r1' }] })
  fx.sessions.set('s1', sessionOf({ header: ['tianxun-1', 'flash'] }))
  await summarize(fx, { provider: 'guard-cheap', model: 'g1' })
  assert.deepEqual(fx.calls.map(call => call.provider), ['router-cheap'])
  // The override is deliberate, but it must not be silent: the only other trace
  // is a compaction/summary naming a model nobody configured in this plugin.
  assert.match(fx.logs.join('\n'),
    /the caller's summary model guard-cheap\/g1 was overridden by the configured chain \(router-cheap\/r1, global\) — different provider/)
})

test('a same-provider caller choice is kept without an override note', async () => {
  const fx = harness({ pressureRoutes: [{ provider: 'router-cheap', model: 'r1' }] })
  fx.sessions.set('s1', sessionOf({ header: ['tianxun-1', 'flash'] }))
  await summarize(fx, { provider: 'router-cheap', model: 'caller-model' })
  assert.equal(fx.calls[0].model, 'caller-model', 'same provider keeps the caller first')
  assert.doesNotMatch(fx.logs.join('\n'), /was overridden by the configured chain/)
})

test('a summary another component already committed to a route is left alone', async () => {
  // The surcharge guard marks the summary call of its own compaction
  // transaction. Rerouting that request would replace a route the caller
  // already committed to, and the checkpoint would name a model that never ran.
  // The key is read from another repository with no shared module, so its
  // string is the contract: `dsh.llm/stream.explicit-route`.
  const explicit = Symbol.for('dsh.llm/stream.explicit-route')
  assert.equal(explicit.description, 'dsh.llm/stream.explicit-route')
  const fx = harness({ pressureRoutes: [{ provider: 'router-cheap', model: 'r1' }] })
  fx.sessions.set('s1', sessionOf({ header: ['tianxun-1', 'flash'] }))
  const result = await summarize(fx, {
    provider: 'guard-cheap',
    model: 'g1',
    [Symbol.for('dsh.llm/stream.explicit-route')]: true,
  })
  assert.equal(result.defaultCalled.value, true)
  assert.equal(fx.calls.length, 0)
})

test('a route that throws before returning a stream still falls through', async () => {
  const fx = harness(
    { pressureRoutes: [{ provider: 'x', model: 'one' }, { provider: 'y', model: 'two' }] },
    {
      stream: options => {
        if (options.provider === 'x') throw Object.assign(new Error('429 rate limit reached'), { code: 'RATE_LIMIT' })
        return [delta('sum'), finish('stop')]
      },
    },
  )
  fx.sessions.set('s1', sessionOf())
  const result = await summarize(fx)
  assert.deepEqual(fx.calls.map(call => call.provider), ['x', 'y'])
  assert.deepEqual(result.chunks.at(-1), finish('stop'))
})

test('a cancelled summary rejects as cancelled instead of as an empty summary', async () => {
  const fx = harness(
    { pressureRoutes: [{ provider: 'cheap', model: 'small' }] },
    { stream: () => [{ type: 'finish', reason: { kind: 'aborted' } }] },
  )
  fx.sessions.set('s1', sessionOf())
  const controller = new AbortController()
  controller.abort(new Error('user cancelled'))
  await assert.rejects(
    summarize(fx, { signal: controller.signal }),
    error => /cancel/.test(String(error?.message ?? error)),
  )
})

test('a silent route is abandoned after its idle timeout', async () => {
  const fx = harness(
    { pressureRoutes: [{ provider: 'slow', model: 'one' }, { provider: 'fast', model: 'two' }], attemptTimeoutMs: 300 },
    {
      streamAsync: options => (options.provider === 'slow'
        ? (async function* () { yield delta('x'); await new Promise(resolve => setTimeout(resolve, 800)); yield finish('stop') })()
        : (async function* () { yield finish('stop') })()),
    },
  )
  fx.sessions.set('s1', sessionOf())
  const started = Date.now()
  const result = await summarize(fx)
  assert.deepEqual(fx.calls.map(call => call.provider), ['slow', 'fast'])
  assert.equal(result.chunks.at(-1).type, 'finish')
  assert.ok(Date.now() - started < 800, 'the slow route is abandoned before it would have answered')
})

test('a frozen caller-owned request is routed without mutation errors', async () => {
  const fx = harness({ pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  fx.sessions.set('s1', sessionOf())
  const hook = (fx.hooks.get('llm/stream') ?? [])[0]
  const frozen = Object.freeze({
    purpose: 'compaction',
    sessionId: 's1',
    messages: Object.freeze([{ role: 'user', content: [] }]),
    maxTokens: 65536,
  })
  const chunks = await collect(hook(frozen, () => (async function* () {})()))
  assert.equal(chunks.at(-1).type, 'finish')
  assert.equal(fx.calls[0].provider, 'cheap')
})

test('a manual compaction keeps the pressure chain even when a switch is pending', async () => {
  const fx = harness({
    switchRoutes: [{ provider: 'safe', model: 'big' }],
    pressureRoutes: [{ provider: 'cheap', model: 'small' }],
  })
  const session = sessionOf({ pending: { provider: 'b', model: 'new' } })
  fx.sessions.set('s1', session)
  fx.emit('session/event', session, { type: 'compaction/start', data: { compactionId: 'c1', sourceCommandId: 'cmd1' } })
  await summarize(fx)
  assert.equal(fx.calls[0].provider, 'cheap', 'the manual transaction belongs to the pressure chain')

  fx.emit('session/event', session, { type: 'compaction/end', data: { compactionId: 'c1' } })
  await summarize(fx)
  assert.equal(fx.calls.at(-1).provider, 'a', 'the switch chain is back once the manual transaction ends')
})

test('a large tool schema counts against the route window', async () => {
  const fx = harness(
    {
      pressureRoutes: [{ provider: 'cheap', model: 'small', maxTokens: 8192 }],
    },
    { modelInfo: () => ({ context: { contextWindow: 25000 } }) },
  )
  fx.sessions.set('s1', sessionOf())
  await assert.rejects(
    summarize(fx, {
      messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }], tokens: 5000 }],
      tools: [{ name: 'huge', description: 'x'.repeat(40000), parameters: { type: 'object' } }],
    }),
    /no summary route could serve/,
  )
  assert.equal(fx.calls.length, 0, 'the route is skipped before a provider call')
})

test('unscoped calls are routed only when requireSession is off', async () => {
  const fx = harness({ requireSession: false, pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  await summarize(fx, { sessionId: undefined })
  assert.equal(fx.calls.length, 1)
  assert.equal(fx.calls[0].provider, 'cheap')

  const strict = harness({ requireSession: true, pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  const skipped = await summarize(strict, { sessionId: undefined })
  assert.equal(skipped.defaultCalled.value, true)
  assert.equal(strict.calls.length, 0)
})

test('the session command refuses a route that cannot be resolved', async () => {
  const fx = harness(
    { pressureRoutes: [] },
    {
      modelInfo: (provider) => {
        if (provider === 'nope') throw new Error('NO_ADAPTER: provider "nope" is not registered')
        return { context: { contextWindow: 1000000 } }
      },
    },
  )
  const session = sessionOf()
  fx.sessions.set('s1', session)
  const command = fx.commands.find(definition => definition.name === 'compact-model')
  const result = await command.handler({ agent: { session }, rawInput: 'nope/model' })
  assert.equal(result.kind, 'error')
  assert.match(result.text, /not usable/)
})

test('the reroute notice is posted only after a successful compaction closes', async () => {
  setAnnounceFactory(text => ({
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'dsh-summary-router', form: 'notice', summary: text },
  }))
  const fx = harness({ announceReroute: true, pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  const session = sessionOf()
  fx.sessions.set('s1', session)
  await summarize(fx)
  assert.equal(fx.injected.length, 0, 'nothing is posted while the transaction is still open')

  fx.emit('session/event', session, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(fx.injected.length, 1)
  assert.match(fx.injected[0].content[0].text, /cheap\/small/)
  assert.equal(fx.injected[0].source.form, 'notice')

  // The pending notice is consumed once, not replayed by the next transaction.
  fx.emit('session/event', session, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(fx.injected.length, 1)
})

test('a failed compaction posts no notice, and the switch is silent by default', async () => {
  setAnnounceFactory(text => ({ role: 'user', content: [{ type: 'text', text }] }))
  const failed = harness(
    { announceReroute: true, pressureRoutes: [{ provider: 'cheap', model: 'small' }], failureBackoffMs: 0 },
    { stream: () => [rateLimit()] },
  )
  const failedSession = sessionOf()
  failed.sessions.set('s1', failedSession)
  await assert.rejects(summarize(failed))
  failed.emit('session/event', failedSession, { type: 'compaction/end', data: { error: 'boom' } })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(failed.injected.length, 0)

  const quiet = harness({ pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  const quietSession = sessionOf()
  quiet.sessions.set('s1', quietSession)
  await summarize(quiet)
  quiet.emit('session/event', quietSession, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(quiet.injected.length, 0, 'announceReroute defaults off')
})

test('the command rejects an effort the route cannot serve', async () => {
  const fx = harness(
    { pressureRoutes: [] },
    {
      resolveCallConfig: config => {
        if (config.reasoningEffort === 'bogus') throw new Error('does not support reasoning effort "bogus"')
        return config
      },
    },
  )
  const session = sessionOf()
  fx.sessions.set('s1', session)
  const command = fx.commands.find(definition => definition.name === 'compact-model')
  const result = await command.handler({ agent: { session }, rawInput: 'p/m bogus' })
  assert.equal(result.kind, 'error')
  assert.match(result.text, /effort is not usable/)
})

test('the command warns when the pinned route cannot hold the current history', async () => {
  const fx = harness(
    { pressureRoutes: [] },
    { modelInfo: () => ({ context: { contextWindow: 1000 }, defaultMaxTokens: 100 }), pressureTokens: 900 },
  )
  const session = sessionOf()
  fx.sessions.set('s1', session)
  const command = fx.commands.find(definition => definition.name === 'compact-model')
  const result = await command.handler({ agent: { session }, rawInput: 'small/model' })
  assert.equal(result.kind, 'success')
  assert.match(result.text, /will be skipped/)
})

test('the command rejects extra tokens and accepts a case-insensitive off', async () => {
  const fx = harness({ pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  const session = sessionOf()
  fx.sessions.set('s1', session)
  const command = fx.commands.find(definition => definition.name === 'compact-model')
  const extra = await command.handler({ agent: { session }, rawInput: 'p/m low extra' })
  assert.equal(extra.kind, 'error')
  assert.match(extra.text, /at most one reasoning effort/)

  await command.handler({ agent: { session }, rawInput: 'pinned/model' })
  const cleared = await command.handler({ agent: { session }, rawInput: 'OFF' })
  assert.equal(cleared.kind, 'success')
  await summarize(fx)
  assert.equal(fx.calls.at(-1).provider, 'cheap', 'the session falls back to the configured chain')
})

test('off says routing is still on, and disable stops it altogether', async () => {
  const records = []
  setRecordWriter((session, type, data) => records.push({ type, data }))
  const fx = harness({ pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  const session = sessionOf()
  fx.sessions.set('s1', session)
  const command = fx.commands.find(definition => definition.name === 'compact-model')

  // Start from a pin, so `off` has something to actually clear: without this the
  // reply would read the same even if `off` did nothing at all.
  await command.handler({ agent: { session }, rawInput: 'pinned/model' })
  const cleared = await command.handler({ agent: { session }, rawInput: 'off' })
  assert.equal(cleared.kind, 'success')
  // A user who reads "off" as "stop routing" must be told what is still on:
  // the reply leads with that and points at the real opt-out.
  assert.match(cleared.text, /routing is still on/)
  assert.match(cleared.text, /next summary: cheap\/small \(global, pressure\)/)
  assert.match(cleared.text, /\/compact-model disable/)
  assert.deepEqual(records.at(-1).data, { cleared: true })

  await summarize(fx)
  assert.equal(fx.calls.at(-1).provider, 'cheap', 'off still uses the configured chain')

  // `disable` is the real opt-out: the request keeps whatever route its backend
  // chose, and the decision survives a resume through the recorded flag.
  const suppressed = await command.handler({ agent: { session }, rawInput: 'DISABLE' })
  assert.equal(suppressed.kind, 'success')
  assert.match(suppressed.text, /Routing is now disabled for this session/)
  assert.deepEqual(records.at(-1).data, { suppressed: true })
  const before = fx.calls.length
  const result = await summarize(fx)
  assert.equal(result.defaultCalled.value, true, 'the caller keeps its own route')
  assert.equal(fx.calls.length, before)

  // Status has to explain the state, or an empty-looking chain sends the user
  // to configure one that will keep doing nothing.
  const status = await command.handler({ agent: { session }, rawInput: 'status' })
  assert.equal(status.kind, 'success')
  assert.match(status.text, /session: opted out of routing/)
  assert.match(status.text, /\(not rerouted\)/)

  // `off` is also the way back from `disable`, and the reply has to show the
  // chain taking over again — the case the pin-based start above cannot reach.
  const restored = await command.handler({ agent: { session }, rawInput: 'off' })
  assert.equal(restored.kind, 'success')
  assert.match(restored.text, /next summary: cheap\/small \(global, pressure\)/)
  assert.doesNotMatch(restored.text, /no chain applies/)
  const after = await command.handler({ agent: { session }, rawInput: 'status' })
  assert.doesNotMatch(after.text, /opted out of routing/)
  setRecordWriter(undefined)
})

test('the session command pins a route and clears it again', async () => {
  const records = []
  setRecordWriter((session, type, data) => records.push({ type, data }))
  const fx = harness({ pressureRoutes: [{ provider: 'cheap', model: 'small' }] })
  const session = sessionOf()
  fx.sessions.set('s1', session)
  const command = fx.commands.find(definition => definition.name === 'compact-model')
  assert.ok(command)
  const pinned = await command.handler({ agent: { session }, rawInput: 'pinned/model low', signal: undefined })
  assert.equal(pinned.kind, 'success')
  assert.match(pinned.text, /pinned\/model/)
  await summarize(fx)
  assert.equal(fx.calls.at(-1).provider, 'pinned')
  assert.equal(fx.calls.at(-1).reasoningEffort, 'low')

  const cleared = await command.handler({ agent: { session }, rawInput: 'off' })
  assert.equal(cleared.kind, 'success')
  const status = await command.handler({ agent: { session }, rawInput: '' })
  assert.equal(status.kind, 'success')
  assert.match(status.text, /pressure/)
})

test('the record writer comes from the store package on a 0.3 module split', async () => {
  // The seam above defaults to the real lazy import; a writer left over
  // from an earlier test would answer before the probe does.
  setRecordWriter(undefined)
  const records = []
  const storeWriter = (session, type, data) => records.push({ source: 'store', type, data })
  const libraryWriter = (session, type, data) => records.push({ source: 'library', type, data })
  // 0.3 still resolves the library; it simply no longer exports the writer.
  setRecordModuleLoader(specifier => (specifier === '@deepseek-ai/dsh-session-store'
    ? { appendPluginRecord: storeWriter }
    : { appendPluginRecord: libraryWriter, Session: class {} }))
  try {
    assert.equal(await resolveAppendPluginRecord(), storeWriter, 'the newest layout wins')
    const fx = harness({ pressureRoutes: [] })
    const session = sessionOf()
    fx.sessions.set('s1', session)
    const command = fx.commands.find(definition => definition.name === 'compact-model')
    const pinned = await command.handler({ agent: { session }, rawInput: 'cheap/small', signal: undefined })
    assert.equal(pinned.kind, 'success')
    assert.ok(!pinned.text.includes('Not persisted'), pinned.text)
    assert.deepEqual(records.map(record => record.source), ['store'])
    assert.equal(records[0].type, 'plugin:dsh-summary-router/selected')
  } finally {
    setRecordModuleLoader(undefined)
  }
})

test('the record writer falls back to the session package on a 0.2 host', async () => {
  // The seam above defaults to the real lazy import; a writer left over
  // from an earlier test would answer before the probe does.
  setRecordWriter(undefined)
  const records = []
  const libraryWriter = (session, type, data) => records.push({ type, data })
  setRecordModuleLoader(specifier => {
    // 0.2.x has no store package at all.
    if (specifier === '@deepseek-ai/dsh-session-store') {
      throw Object.assign(new Error('Cannot find package'), { code: 'ERR_MODULE_NOT_FOUND' })
    }
    return { appendPluginRecord: libraryWriter }
  })
  try {
    assert.equal(await resolveAppendPluginRecord(), libraryWriter)
    const fx = harness({ pressureRoutes: [] })
    const session = sessionOf()
    fx.sessions.set('s1', session)
    const command = fx.commands.find(definition => definition.name === 'compact-model')
    const pinned = await command.handler({ agent: { session }, rawInput: 'cheap/small', signal: undefined })
    assert.equal(pinned.kind, 'success')
    assert.ok(!pinned.text.includes('Not persisted'), pinned.text)
    assert.deepEqual(records[0].data, {
      switchRoutes: [{ provider: 'cheap', model: 'small' }],
      pressureRoutes: [{ provider: 'cheap', model: 'small' }],
      sessionFirst: false,
    })
  } finally {
    setRecordModuleLoader(undefined)
  }
})

test('a release that exports no record writer degrades to an unpersisted pin', async () => {
  // The seam above defaults to the real lazy import; a writer left over
  // from an earlier test would answer before the probe does.
  setRecordWriter(undefined)
  setRecordModuleLoader(() => {
    throw Object.assign(new Error('Cannot find package'), { code: 'ERR_MODULE_NOT_FOUND' })
  })
  try {
    const fx = harness({ pressureRoutes: [] })
    const session = sessionOf()
    fx.sessions.set('s1', session)
    const command = fx.commands.find(definition => definition.name === 'compact-model')
    const pinned = await command.handler({ agent: { session }, rawInput: 'cheap/small', signal: undefined })
    assert.equal(pinned.kind, 'success', 'the pin still applies to this session')
    assert.match(pinned.text, /Not persisted/)
    assert.ok(fx.warnings.some(line => /no plugin-record writer/.test(line)), fx.warnings.join('\n'))
  } finally {
    setRecordModuleLoader(undefined)
  }
})

test('a cleared session record stops rerouting after resume', async () => {
  const pin = {
    switchRoutes: [{ provider: 'pinned', model: 'model' }],
    pressureRoutes: [{ provider: 'pinned', model: 'model' }],
    sessionFirst: false,
  }
  const pinned = harness({ pressureRoutes: [] })
  pinned.sessions.set('s1', sessionOf({ records: [pin] }))
  const routed = await summarize(pinned)
  assert.equal(routed.defaultCalled.value, false)
  assert.equal(pinned.calls[0].provider, 'pinned')

  // A resumed plugin instance reads the log again: the later `cleared` record
  // must win, not the pin it was written to overrule.
  const cleared = harness({ pressureRoutes: [] })
  cleared.sessions.set('s1', sessionOf({ records: [pin, { cleared: true }] }))
  const fallback = await summarize(cleared)
  assert.equal(fallback.defaultCalled.value, true, 'the default DSH route is used again')
  assert.equal(cleared.calls.length, 0)
})

test('a finished compaction records the model that wrote its summary', async () => {
  const records = []
  setRecordWriter((session, type, data) => records.push({ type, data }))
  const fx = harness(
    { pressureRoutes: [{ provider: 'cheap', model: 'small' }] },
    { stream: () => [delta('sum'), finish('stop')] },
  )
  const session = sessionOf()
  fx.sessions.set('s1', session)
  await summarize(fx, { provider: 'orig', model: 'main' })
  // The engine writes the summary facts, then closes the transaction.
  fx.emit('session/event', session, { type: 'compaction/start', data: { compactionId: 'c1' } })
  fx.emit('session/event', session, {
    type: 'compaction/summary',
    data: { compactionId: 'c1', provider: 'cheap', model: 'small' },
  })
  fx.emit('session/event', session, { type: 'compaction/end', data: { compactionId: 'c1' } })
  await new Promise(resolve => setImmediate(resolve))
  setRecordWriter(undefined)
  assert.equal(records.length, 1)
  assert.equal(records[0].type, 'plugin:dsh-summary-router/compacted')
  assert.deepEqual(records[0].data.provider, 'cheap')
  assert.deepEqual(records[0].data.model, 'small')
  assert.equal(records[0].data.manual, false)
  assert.equal(records[0].data.routed, true, 'this summary was rerouted by the chain')
})

test('inline attribution can be turned off, and a manual transaction says so', async () => {
  const records = []
  setRecordWriter((session, type, data) => records.push({ type, data }))
  const fx = harness({ inlineModel: false, pressureRoutes: [] })
  const session = sessionOf()
  fx.sessions.set('s1', session)
  fx.emit('session/event', session, { type: 'compaction/start', data: { compactionId: 'c2', sourceCommandId: 'cmd-1' } })
  fx.emit('session/event', session, {
    type: 'compaction/summary',
    data: { compactionId: 'c2', provider: 'sane', model: 'big' },
  })
  fx.emit('session/event', session, { type: 'compaction/end', data: { compactionId: 'c2', sourceCommandId: 'cmd-1' } })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(records.length, 0, 'inlineModel=false writes nothing')

  const on = harness({ pressureRoutes: [] })
  const second = sessionOf()
  on.sessions.set('s1', second)
  on.emit('session/event', second, { type: 'compaction/start', data: { compactionId: 'c3', sourceCommandId: 'cmd-1' } })
  on.emit('session/event', second, {
    type: 'compaction/summary',
    data: { compactionId: 'c3', provider: 'sane', model: 'big' },
  })
  on.emit('session/event', second, { type: 'compaction/end', data: { compactionId: 'c3', sourceCommandId: 'cmd-1' } })
  await new Promise(resolve => setImmediate(resolve))
  setRecordWriter(undefined)
  assert.equal(records.length, 1)
  assert.equal(records[0].data.manual, true)
  assert.equal(records[0].data.routed, undefined)
})