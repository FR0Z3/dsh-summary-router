import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const React = require('react')
const { act, create } = require('react-test-renderer')

const NS = 'dsh-summary-router'

// The bundle registers itself through the module loader, and an ES module is
// evaluated once: capture its factory here and reuse it for every test.
let factory
globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory: load }) {
      assert.equal(id, NS)
      factory = load
    },
  },
}
await import('../client.js')

/** Render the registered settings panel and return the renderer. */
async function mountClient(value = {}, options = {}) {
  const {
    writable = true,
    catalog,
    remote,
    models,
    answer = async () => true,
  } = options
  const writes = []
  const listeners = new Set()
  let snapshot = { status: 'ready', writable, revision: 7, value }
  const store = {
    getSnapshot: () => snapshot,
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    mutate: async (ops, revision) => {
      writes.push({ ops, revision })
      const accepted = await answer(ops, revision)
      if (!accepted) return false
      // Mimic the Host: an accepted write replaces the section and bumps the
      // revision, so the next edit is built from the value it just saved.
      const next = structuredClone(snapshot)
      for (const op of ops) {
        if (op.op === 'set' && op.path.length === 1) next.value[op.path[0]] = op.value
      }
      next.revision += 1
      snapshot = next
      for (const listener of listeners) listener()
      return true
    },
  }
  const registrations = []
  const definitions = []
  const mod = factory(name => {
    // The bundle is deliberately limited to the platform's React baseline; a
    // Harness Client package import would fail the client purity check.
    assert.equal(name, 'react')
    return React
  })
  const ctx = {
    effect: run => run(),
    locale: {
      register() {},
      bind: () => key => key,
    },
    slots: {
      inject(name, run) {
        assert.ok(['settings.section', 'plugins.bundle.config', 'conversation.chat.node'].includes(name))
        run()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    get: key => {
      if (key === 'configForms') {
        return { get: id => (id === `include:${NS}` || id === NS ? store : undefined) }
      }
      if (key === 'remote.models') {
        // The 0.3 namespace; a test may serve it, bare or wrapped.
        return models === undefined ? undefined : models()
      }
      if (key === 'remote.session' || key === 'remote') {
        // `remote` lets a test serve the service late; the default answers from
        // `catalog` as soon as the panel mounts.
        if (remote !== undefined) return remote()
        if (catalog === undefined) return undefined
        return { modelCatalog: async () => ({ ok: true, value: catalog }) }
      }
      return undefined
    },
    // BetterSidebar is third-party and absent; uiConversation is always there.
    inject(deps, callback) {
      if (!deps.includes('uiConversation')) return
      callback({
        effect: run => run(),
        uiConversation: { events: { register: definition => { definitions.push(definition); return () => {} } } },
      })
    },
  }
  mod.apply(ctx)
  const section = registrations.find(entry => entry.options.name === 'settings.section')
  assert.ok(section, 'a settings section is registered')
  assert.equal(section.options.id, NS)
  const bundle = registrations.find(entry => entry.options.name === 'plugins.bundle.config')
  assert.ok(bundle, 'the bundle config tab is registered')
  assert.equal(bundle.options.key, NS)

  let root
  await act(async () => {
    root = create(React.createElement(section.component, { view: 'page' }))
    // The catalog effect resolves on a microtask after its first render.
    await Promise.resolve()
    await Promise.resolve()
  })
  return { root, writes, registrations, definitions }
}

const textOf = root => JSON.stringify(root.toJSON())

test('the panel renders both chains', async () => {
  const { root } = await mountClient({
    enabled: true,
    pressureRoutes: [{ provider: 'cheap', model: 'small' }],
    switchRoutes: [{ provider: 'safe', model: 'big' }],
    switchSessionFirst: true,
    workspaces: [],
    safetyMarginTokens: 8192,
    attemptTimeoutMs: 120000,
    failureBackoffMs: 60000,
    purposes: ['compaction'],
  })
  const text = textOf(root)
  assert.ok(text.includes('cheap'), 'the pressure route is rendered')
  assert.ok(text.includes('big'), 'the fallback route is rendered')
  assert.equal(root.root.findAllByType('h2').length, 1, 'the panel has a page heading')
  assert.ok(root.root.findAllByType('h3').length >= 3, 'its chains and advanced block are headings')
  const switches = root.root.findAll(node => node.props && node.props.role === 'switch')
  assert.ok(switches.length >= 2, 'toggles are rendered as switches')
})

const CATALOG = {
  groups: [
    {
      id: 'openai',
      name: 'OpenAI',
      models: [
        {
          id: 'gpt-6',
          name: 'GPT-6',
          reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
        },
        { id: 'gpt-6-mini', name: 'GPT-6 mini' },
      ],
    },
    {
      id: 'anthropic',
      name: 'Anthropic',
      models: [{ id: 'claude-9', name: 'Claude 9' }],
    },
  ],
  failures: [],
}

test('the panel adds a route without pinning a stale revision', async () => {
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [],
    switchRoutes: [],
    workspaces: [],
  })
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  assert.ok(add.length >= 1, 'the add button is rendered')
  await act(async () => { add[0].props.onClick() })
  assert.equal(writes.length, 1)
  const op = writes[0].ops[0]
  assert.deepEqual(op.path, ['pressureRoutes'])
  assert.deepEqual(op.value, [{ provider: '', model: '' }])
  assert.equal(writes[0].revision, undefined, 'the form picks the latest queued revision')
})

test('a new route starts from the first model the catalog offers', async () => {
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [],
    switchRoutes: [],
    workspaces: [],
  }, { catalog: CATALOG })
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'openai', model: 'gpt-6' }])
})

test('a new route prefers the deployment default model', async () => {
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [],
    switchRoutes: [],
    workspaces: [],
  }, { catalog: { ...CATALOG, default: { provider: 'anthropic', model: 'claude-9' } } })
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'anthropic', model: 'claude-9' }])
})

test('the provider picker offers the catalog and selects that provider first model', async () => {
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [{ provider: 'openai', model: 'gpt-6' }],
    switchRoutes: [],
    workspaces: [],
  }, { catalog: CATALOG })
  const provider = root.root.find(node => node.type === 'select' && node.props['aria-label'] === 'provider chainPressure 1')
  assert.equal(provider.props.value, 'openai')
  const values = provider.findAllByType('option').map(option => option.props.value)
  assert.deepEqual(values, ['', 'openai', 'anthropic'])
  await act(async () => { provider.props.onChange({ target: { value: 'anthropic' } }) })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'anthropic', model: 'claude-9' }])
})

test('the model picker is bound to the chosen provider and drops a stale effort', async () => {
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [{ provider: 'openai', model: 'gpt-6', reasoningEffort: 'low' }],
    switchRoutes: [],
    workspaces: [],
  }, { catalog: CATALOG })
  const model = root.root.find(node => node.type === 'select' && node.props['aria-label'] === 'model chainPressure 1')
  assert.equal(model.props.value, 'gpt-6')
  assert.deepEqual(model.findAllByType('option').map(option => option.props.value), ['', 'gpt-6', 'gpt-6-mini'])
  await act(async () => { model.props.onChange({ target: { value: 'gpt-6-mini' } }) })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'openai', model: 'gpt-6-mini' }])
})

test('the effort picker offers the model efforts and writes the chosen level', async () => {
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [{ provider: 'openai', model: 'gpt-6' }],
    switchRoutes: [],
    workspaces: [],
  }, { catalog: CATALOG })
  const effort = root.root.find(node => node.type === 'select' && node.props['aria-label'] === 'effort chainPressure 1')
  assert.deepEqual(effort.findAllByType('option').map(option => option.props.value), ['', 'low', 'high'])
  await act(async () => { effort.props.onChange({ target: { value: 'high' } }) })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'openai', model: 'gpt-6', reasoningEffort: 'high' }])
})

test('a host refusal surfaces as a save failure notice', async () => {
  const { root } = await mountClient({
    enabled: true,
    pressureRoutes: [],
    switchRoutes: [],
  }, { answer: async () => false })
  const switches = root.root.findAll(node => node.props && node.props.role === 'switch')
  await act(async () => { switches[0].props.onClick() })
  const text = textOf(root)
  assert.ok(text.includes('saveFailed'), 'the panel says the write was refused')
  assert.ok(text.includes('enabled'), 'the notice names the section that failed')
})

test('an edit during an in-flight write is queued and applied to the latest list', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  let blocked = true
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [{ provider: 'openai', model: 'gpt-6' }],
    switchRoutes: [],
  }, {
    catalog: CATALOG,
    answer: async () => {
      if (blocked) { blocked = false; await gate }
      return true
    },
  })
  const model = root.root.find(node => node.type === 'select'
    && node.props['aria-label'] === 'model chainPressure 1')
  await act(async () => { model.props.onChange({ target: { value: 'gpt-6-mini' } }) })
  const add = root.root.findAll(node => node.type === 'button'
    && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.equal(writes.length, 1, 'the first write is still on the wire')
  release()
  await act(async () => {})
  assert.equal(writes.length, 2, 'the queued edit is sent after the first settles')
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'openai', model: 'gpt-6-mini' }])
  assert.deepEqual(writes[1].ops[0].value, [
    { provider: 'openai', model: 'gpt-6-mini' },
    { provider: 'openai', model: 'gpt-6' },
  ], 'the add is applied to the list the first edit produced')
})

test('a blur commit followed by a switch click keeps both edits', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  let blocked = true
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [],
    switchRoutes: [],
    workspaces: [{ path: '', enabled: true, switchRoutes: null, pressureRoutes: null }],
  }, { answer: async () => { if (blocked) { blocked = false; await gate } return true } })
  const path = root.root.find(node => node.type === 'input'
    && node.props['aria-label'] === 'workspacePath 1')
  await act(async () => { path.props.onChange({ target: { value: '/tmp/project' } }) })
  const blurred = root.root.find(node => node.type === 'input'
    && node.props['aria-label'] === 'workspacePath 1')
  await act(async () => { blurred.props.onBlur() })
  assert.equal(writes.length, 1, 'the blur write is on the wire')
  const enabled = root.root.findAll(node => node.props && node.props.role === 'switch')
    .find(node => node.props['aria-label'] === 'workspaceEnabled 1')
  await act(async () => { enabled.props.onClick() })
  assert.equal(writes.length, 1, 'the switch click is queued rather than dropped')
  release()
  await act(async () => {})
  assert.equal(writes.length, 2)
  const workspace = writes[1].ops[0].value[0]
  assert.equal(workspace.path, '/tmp/project', 'the toggle is applied to the saved path')
  assert.equal(workspace.enabled, false, 'the switch click is not lost behind the blur write')
})

test('a queued removal does not shift a later edit onto the wrong route', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  let blocked = true
  const routes = [
    { provider: 'openai', model: 'gpt-6' },
    { provider: 'anthropic', model: 'claude-9' },
    { provider: 'openai', model: 'gpt-6-mini' },
  ]
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: routes,
    switchRoutes: [],
    workspaces: [],
  }, {
    catalog: CATALOG,
    answer: async () => { if (blocked) { blocked = false; await gate } return true },
  })
  const remove = root.root.find(node => node.type === 'button'
    && node.props['aria-label'] === 'removeRoute chainPressure 1')
  await act(async () => { remove.props.onClick() })
  const model = root.root.find(node => node.type === 'select'
    && node.props['aria-label'] === 'model chainPressure 3')
  await act(async () => { model.props.onChange({ target: { value: 'gpt-6' } }) })
  assert.equal(writes.length, 1, 'the removal is still on the wire')
  release()
  await act(async () => {})
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[0].ops[0].value, [
    { provider: 'anthropic', model: 'claude-9' },
    { provider: 'openai', model: 'gpt-6-mini' },
  ])
  assert.deepEqual(writes[1].ops[0].value, [
    { provider: 'anthropic', model: 'claude-9' },
    { provider: 'openai', model: 'gpt-6' },
  ], 'the edit follows its route after the earlier removal')
})

test('a blank number field commits nothing', async () => {
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [],
    switchRoutes: [],
    attemptTimeoutMs: 120000,
  })
  const timeout = root.root.find(node => node.type === 'input'
    && node.props['aria-label'] === 'timeout')
  await act(async () => { timeout.props.onChange({ target: { value: '' } }) })
  const blank = root.root.find(node => node.type === 'input'
    && node.props['aria-label'] === 'timeout')
  await act(async () => { blank.props.onBlur() })
  assert.equal(writes.length, 0, 'an empty field is not a request to write zero')
})

test('a route list labels its provider, model and effort columns', async () => {
  const { root } = await mountClient({
    enabled: true,
    pressureRoutes: [{ provider: 'openai', model: 'gpt-6' }],
    switchRoutes: [],
  })
  const text = textOf(root)
  assert.ok(text.includes('provider'), 'the provider column is labeled')
  assert.ok(text.includes('model'), 'the model column is labeled')
  assert.ok(text.includes('effort'), 'the effort column is labeled')
})

test('the switch uses the host geometry and theme tokens', async () => {
  const { root } = await mountClient({
    enabled: true,
    pressureRoutes: [],
    switchRoutes: [],
  })
  const toggle = root.root.findAll(node => node.props && node.props.role === 'switch')[0]
  assert.equal(toggle.props.style.width, '36px')
  assert.equal(toggle.props.style.height, '20px')
  assert.equal(toggle.props.style.borderRadius, '999px')
  assert.equal(toggle.props.style.padding, '2px')
  assert.equal(toggle.props.style.background, 'var(--dsw-alias-brand-primary)')
  const thumb = toggle.findAllByType('span').find(node => node.props['aria-hidden'] === true)
  assert.equal(thumb.props.style.width, '16px')
  assert.equal(thumb.props.style.transform, 'translate(16px)')
  assert.equal(thumb.props.style.transition, 'transform .12s ease')
})

test('a toggle writes its own flat path', async () => {
  const { root, writes } = await mountClient({ enabled: true, pressureRoutes: [], switchRoutes: [] })
  const switches = root.root.findAll(node => node.props && node.props.role === 'switch')
  await act(async () => { switches[0].props.onClick() })
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].ops[0], { op: 'set', path: ['enabled'], value: false })
})

test('a workspace row labels both switches instead of showing bare glyphs', async () => {
  const { root, writes } = await mountClient({
    enabled: true,
    pressureRoutes: [],
    switchRoutes: [],
    workspaces: [{ path: 'E:\\Misc\\Proj', enabled: true, switchRoutes: [], pressureRoutes: [] }],
  })
  const switches = root.root.findAll(node => node.props && node.props.role === 'switch')
  const labels = switches.map(node => node.props['aria-label'])
  assert.ok(labels.includes('workspaceEnabled 1'), 'the enable switch is labeled with its card')
  assert.ok(labels.includes('workspaceInherit 1'), 'the inherit switch is labeled with its card')
  assert.ok(labels.includes('enabled') && labels.includes('sessionFirst'), 'the global switches keep their labels')

  // Turning inheritance on clears this workspace's own chains.
  const inheritSwitch = switches.find(node => node.props['aria-label'] === 'workspaceInherit 1')
  await act(async () => { inheritSwitch.props.onClick() })
  assert.equal(writes.length, 1)
  const workspace = writes[0].ops[0].value[0]
  assert.equal(workspace.switchRoutes, null)
  assert.equal(workspace.pressureRoutes, null)
})

test('a disabled form refuses to write', async () => {
  const { root, writes } = await mountClient(
    { enabled: true, pressureRoutes: [], switchRoutes: [] },
    { writable: false },
  )
  const switches = root.root.findAll(node => node.props && node.props.role === 'switch')
  await act(async () => { switches[0].props.onClick() })
  assert.equal(writes.length, 0)
  assert.ok(textOf(root).includes('notWritable'), 'a read-only panel explains why it is disabled')
})

test('the compaction-route definition claims only its own record', async () => {
  const { definitions } = await mountClient({})
  const definition = definitions.find(entry => entry.kind === 'compaction-route')
  assert.ok(definition, 'the conversation definition is registered')
  assert.equal(definition.target, 'chat')
  // The built-in compaction Definition owns compaction/*; claiming it would
  // replace its marker row, so this one must ignore those events.
  assert.equal(definition.match({ type: 'compaction/summary', seq: 1, data: {} }), null)
  const event = {
    type: 'plugin:dsh-summary-router/compacted',
    seq: 42,
    data: { provider: 'codex-plus', model: 'gpt-6-luna', manual: false, routed: true },
  }
  assert.deepEqual(definition.match(event), { id: '42', role: 'start' })
  const node = definition.buildViewNode({
    key: 'k', id: '42', state: {}, matches: [{ event }], start: { event, location: { kind: 'unresolved' } },
  })
  assert.equal(node.kind, 'compaction-route')
  assert.equal(node.target, 'chat')
  assert.equal(node.anchorSeq, 42)
  assert.deepEqual(node.data, { provider: 'codex-plus', model: 'gpt-6-luna', manual: false, routed: true })
})

test('the compaction-route row names the model and the trigger', async () => {
  const { registrations } = await mountClient({})
  const row = registrations.find(entry => entry.options.key === 'compaction-route')
  assert.ok(row, 'the row renderer is registered')
  let rendered
  await act(async () => {
    rendered = create(React.createElement(row.component, {
      node: { data: { provider: 'codex-plus', model: 'gpt-6-luna', manual: true, routed: false } },
    }))
  })
  const text = JSON.stringify(rendered.toJSON())
  assert.ok(text.includes('codex-plus/gpt-6-luna'))
  assert.ok(text.includes('triggerManual'), 'a manual compaction says so')
  assert.ok(!text.includes('rerouted'), 'an untouched route carries no reroute tag')
})
test('the reload button recovers a catalog the remote served late', async () => {
  let available = false
  const { root } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  }, {
    remote: () => (available ? { modelCatalog: async () => ({ ok: true, value: CATALOG }) } : undefined),
  })
  // Without a catalog the route fields are text inputs, not pickers.
  assert.equal(root.root.findAllByType('select').length, 0, 'no picker before the service exists')
  assert.ok(textOf(root).includes('modelsUnavailable'))
  available = true
  const reload = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('modelsReload'))
  assert.equal(reload.length, 1, 'the status row offers a reload')
  await act(async () => {
    reload[0].props.onClick()
    // The reload awaits its Remote round-trip, so settle on a macrotask.
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.ok(!textOf(root).includes('modelsUnavailable'))
  assert.ok(textOf(root).includes('modelsCount'), 'the status row reports the catalog size')
  // A route added now is built from the catalog, so it renders as pickers.
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.ok(root.root.findAllByType('select').length >= 2, 'the added route uses the pickers')
})

test('an unavailable catalog retries once when the remote appears', async () => {
  let available = false
  const { root } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  }, {
    remote: () => (available ? { modelCatalog: async () => ({ ok: true, value: CATALOG }) } : undefined),
  })
  assert.ok(textOf(root).includes('modelsUnavailable'), 'the first mount sees no service')
  available = true
  // The retry is deliberate and bounded: one delayed attempt per mount.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1700)) })
  assert.ok(!textOf(root).includes('modelsUnavailable'), 'the retry picks the service up')
  assert.ok(textOf(root).includes('modelsCount'))
})

test('the catalog is read through the models Remote', async () => {
  const { root, writes } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  }, {
    // 0.3.0 moved the catalog out of the session namespace; the Host serves the
    // namespace bare on `ctx.get('remote.models')`.
    models: () => ({ catalog: async () => ({ ok: true, value: CATALOG }) }),
  })
  assert.ok(!textOf(root).includes('modelsUnavailable'), 'the models namespace served the catalog')
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'openai', model: 'gpt-6' }])
  assert.ok(root.root.findAllByType('select').length >= 2, 'the added route uses the pickers')
})

test('the models Remote wins over the legacy session catalog', async () => {
  const legacy = {
    groups: [{ id: 'legacy', name: 'Legacy', models: [{ id: 'old', name: 'Old' }] }],
    failures: [],
  }
  const { root, writes } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  }, {
    // Some adapters hand the namespace back under its own name.
    models: () => ({ models: { catalog: async () => ({ ok: true, value: CATALOG }) } }),
    catalog: legacy,
  })
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'openai', model: 'gpt-6' }])
  const provider = root.root.find(node => node.type === 'select'
    && node.props['aria-label'] === 'provider chainPressure 1')
  assert.deepEqual(provider.findAllByType('option').map(option => option.props.value), ['', 'openai', 'anthropic'])
})

test('a thrown write settles its edit and the queue keeps going', async () => {
  const failures = []
  const { root, writes } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  }, {
    answer: async () => {
      failures.push(writes.length)
      if (failures.length === 1) throw new Error('boom')
      return true
    },
  })
  const switches = root.root.findAll(node => node.props && node.props.role === 'switch')
  await act(async () => {
    switches[0].props.onClick()
    switches[0].props.onClick()
    await Promise.resolve()
    await Promise.resolve()
  })
  assert.equal(writes.length, 2, 'the second edit still reached the form')
  // The first edit threw; its notice names the field and keeps the reason.
  assert.equal(failures.length, 2, 'both edits settled')
  const text = textOf(root)
  assert.ok(text.includes('saveFailed'))
  assert.ok(text.includes('boom'))
})

test('the visible caption is hidden from assistive tech so the switch is read once', async () => {
  const { root } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  })
  const captions = root.root.findAll(node => node.type === 'span' && node.props['aria-hidden'] === true)
  assert.ok(captions.length >= 2, 'each toggle caption is marked aria-hidden')
  const switches = root.root.findAll(node => node.props && node.props.role === 'switch')
  assert.ok(switches.every(node => typeof node.props['aria-label'] === 'string'))
})
test('a failing models namespace falls back to the legacy session catalog', async () => {
  const legacy = {
    groups: [{ id: 'legacy', name: 'Legacy', models: [{ id: 'old', name: 'Old' }] }],
    failures: [],
  }
  const { root, writes } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  }, {
    // The 0.3 namespace exists but its route errors; the 0.2 one still works.
    models: () => ({ catalog: async () => { throw new Error('models route down') } }),
    catalog: legacy,
  })
  assert.ok(!textOf(root).includes('modelsUnavailable'), 'the legacy route served the catalog')
  assert.ok(!textOf(root).includes('modelsFailed'), 'a healthy fallback is not reported as a failure')
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'legacy', model: 'old' }])
})

test('a bare catalog body is accepted as well as the ok envelope', async () => {
  const { root, writes } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  }, {
    // Some adapters answer with the payload itself instead of { ok, value }.
    models: () => ({ catalog: async () => CATALOG }),
  })
  assert.ok(!textOf(root).includes('modelsFailed'), 'the bare payload is a catalog, not a failure')
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'openai', model: 'gpt-6' }])
})

test('an empty answer from the preferred namespace still tries the legacy one', async () => {
  const legacy = {
    groups: [{ id: 'legacy', name: 'Legacy', models: [{ id: 'old', name: 'Old' }] }],
    failures: [],
  }
  const { root, writes } = await mountClient({
    enabled: true, pressureRoutes: [], switchRoutes: [], workspaces: [],
  }, {
    models: () => ({ catalog: async () => ({ ok: true }) }),
    catalog: legacy,
  })
  const add = root.root.findAll(node => node.type === 'button' && node.children.join('').includes('addRoute'))
  await act(async () => { add[0].props.onClick() })
  assert.deepEqual(writes[0].ops[0].value, [{ provider: 'legacy', model: 'old' }])
})