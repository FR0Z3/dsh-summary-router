import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import * as router from '../index.js'

const install = process.env.DSH_INSTALL_DIR
const useInstalled = Boolean(install) && (process.versions.electron !== undefined || !install.includes('.asar'))

const require = useInstalled ? createRequire(`${install}/package.json`) : undefined

/** Load one DSH package from the installed release, the way the Host resolves it. */
const load = name => import(pathToFileURL(require.resolve(`@deepseek-ai/${name}`)))

/**
 * The smallest honest host: a real `cordis` context from the installed
 * release, a real `llm` service dispatching the real `llm/stream` waterfall,
 * a real Session, and stubs only for the services the router reads.
 *
 * Unlike `installed-host.test.mjs` this does not drive the compaction backend,
 * so it runs on every release whose session package moved
 * (0.2.3-alpha.3 onwards), where `Session.create` no longer exists.
 *
 * The running Host routes a plugin's bare `@deepseek-ai/*` imports to its own
 * copies (app-boot's resolution interception). This process has no such
 * interception, so the persistence test points the plugin's record loader at
 * the installed copies too: anything else compares two builds of the same
 * class and cannot pass.
 */

/** Build one real Session through whichever construction path this release has. */
async function newSession(ctx) {
  const sessionPkg = await load('dsh-session')
  const id = sessionPkg.SessionId(`dsh-summary-router-${Math.random().toString(16).slice(2, 8)}`)
  if (typeof sessionPkg.Session?.create === 'function') {
    return sessionPkg.Session.create(id)
  }
  // 0.2.3-alpha.3 turned `Session` into an interface and moved the class to
  // `dsh-session-store`, which consumes writable session data.
  const storePkg = await load('dsh-session-store')
  const dataPkg = await load('dsh-session-data')
  class MemorySessionData extends dataPkg.SessionDataService {}
  const service = new MemorySessionData(ctx)
  const header = sessionPkg.buildSessionHeader(id, { cwd: '/tmp/probe' })
  const log = sessionPkg.checkSessionLog(id, header, [], undefined, 'snapshot')
  return storePkg.Session.fromData(new dataPkg.ArraySessionData(log, service), {})
}

async function mount(options = {}) {
  const {
    session,
    requireSession = false,
    pressureRoutes = [{ provider: 'cheap', model: 'small' }],
  } = options
  const { Context, Service } = await load('cordis')

  class OfflineLlm extends Service {
    constructor(owner) {
      super(owner, 'llm')
      this.calls = []
    }
    async resolveModelInfo(provider, model) {
      return { context: { contextWindow: 200000 }, defaultMaxTokens: 65536, provider, id: model, name: model }
    }
    async resolveCallConfig(config) { return config }
    /** Dispatch exactly like the shipped runtime, so `llm/stream` listeners run. */
    stream(request) {
      return this.ctx.waterfall(this, 'llm/stream', request, () => this.reply(request))
    }
    reply(request) {
      this.calls.push({ provider: request.provider, model: request.model, purpose: request.purpose })
      return (async function* () {
        yield { type: 'text-delta', index: 0, text: 'checkpoint written elsewhere' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    }
  }

  const ctx = new Context()
  const llm = new OfflineLlm(ctx)
  ctx.provide('sessions', {
    get: id => (session !== undefined && id === session.id ? session : undefined),
    flush: async () => {},
  })
  ctx.provide('agents', { get: () => undefined })
  const commands = []
  ctx.provide('commands', {
    register: definition => {
      commands.push(definition)
      return () => {}
    },
  })
  const fiber = ctx.plugin({ apply: router.apply, Config: router.Config, inject: router.inject }, {
    requireSession,
    switchSessionFirst: false,
    switchRoutes: [],
    pressureRoutes,
    workspaces: [],
  })
  await fiber
  return { ctx, llm, fiber, commands }
}

/** Consume one rerouted compaction call through the waterfall. */
async function summarize(runtime, sessionId) {
  const request = {
    purpose: 'compaction',
    provider: 'expensive',
    model: 'big',
    messages: [],
    ...(sessionId === undefined ? {} : { sessionId }),
  }
  const chunks = []
  const stream = runtime.ctx.waterfall(runtime.llm, 'llm/stream', request, () => runtime.llm.reply(request))
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

test('installed DSH: a compaction summary is rerouted through llm/stream', { skip: !useInstalled }, async () => {
  const runtime = await mount()
  try {
    const chunks = await summarize(runtime)
    assert.deepEqual(runtime.llm.calls, [
      { provider: 'cheap', model: 'small', purpose: 'compaction' },
    ], 'only the configured route is dispatched')
    assert.equal(chunks.at(-1)?.type, 'finish')
    assert.equal(chunks.at(-1)?.reason?.kind, 'stop', 'the replacement stream is forwarded verbatim')
  } finally {
    await runtime.fiber.dispose()
  }
})

test('installed DSH: the plugin-record writer resolves on this release', { skip: !useInstalled }, async () => {
  // 0.2.3-alpha.3 moved `appendPluginRecord` out of `@deepseek-ai/dsh-session`.
  // Whichever layout this installation has, the router must find the writer.
  const write = await router.resolveAppendPluginRecord()
  assert.equal(typeof write, 'function', 'no plugin-record writer in this installation')
})

test('installed DSH: a pin reaches the log and reroutes a later summary', { skip: !useInstalled }, async () => {
  // See the header note: the Host's copies stand in for the resolution
  // interception this test process does not have.
  router.setRecordModuleLoader(specifier => import(pathToFileURL(require.resolve(specifier))))
  try {
    const { Context } = await load('cordis')
    const session = await newSession(new Context())

    const pinned = await mount({ session, requireSession: true, pressureRoutes: [] })
    try {
      const command = pinned.commands.find(definition => definition.name === 'compact-model')
      assert.ok(command, 'the command is registered')
      const result = await command.handler({
        commandId: 'test-command',
        agent: { session },
        rawInput: 'pinned/model',
        attachments: [],
        signal: new AbortController().signal,
      })
      assert.equal(result.kind, 'success')
      assert.ok(!result.text.includes('Not persisted'), result.text)

      // The record itself, read back from the real log through the real writer.
      const record = [...session.snapshotEvents()]
        .reverse()
        .find(event => event.type === 'plugin:dsh-summary-router/selected')
      assert.ok(record, 'the pin was written to the session log')
      assert.deepEqual(record.data, {
        switchRoutes: [{ provider: 'pinned', model: 'model' }],
        pressureRoutes: [{ provider: 'pinned', model: 'model' }],
        sessionFirst: false,
      })
    } finally {
      await pinned.fiber.dispose()
    }

    // A fresh plugin instance holds no state for this session, so it has to
    // read the log — which is what a resumed host does.
    const resumed = await mount({ session, requireSession: true, pressureRoutes: [] })
    try {
      await summarize(resumed, session.id)
      assert.deepEqual(resumed.llm.calls, [
        { provider: 'pinned', model: 'model', purpose: 'compaction' },
      ], 'the recorded pin survived a fresh instance')
    } finally {
      await resumed.fiber.dispose()
    }
  } finally {
    router.setRecordModuleLoader(undefined)
  }
})
