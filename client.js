/**
 * Browser half of the summary router: the settings page and the optional
 * BetterSidebar tab. Both render the same panel, so a profile without the third
 * party sidebar still gets a full editor under Settings → Summary router.
 *
 * The bundle is a browser artifact: it registers itself through the module
 * loader and has no `export` statements of its own.
 */
window.__ModuleLoader__.load({
  id: 'dsh-summary-router',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-summary-router'
    const NAMESPACES = [`include:${NS}`, NS]

    /** Strings duplicated verbatim into `locale/<lang>.json`; check-locale keeps them in step. */
    const zh = {
      "intro": "压缩摘要请求会单独路由到你选的模型。会话 > 工作区 > 全局，逐级覆盖。",
      "enabled": "启用摘要路由",
      "enabledHint": "关闭后所有压缩都恢复使用会话自己的模型。",
      "pressureTitle": "省钱链（自动压缩、上下文溢出、手动 /compact）",
      "pressureHint": "按顺序尝试；失败的路线会被跳过，成功的摘要交给主对话模型。",
      "pressureEmpty": "还没有路线；这条链为空时不改路由。",
      "switchTitle": "兜底链（换模型时的那次压缩）",
      "switchHint": "换模型时 DSH 先用会话原模型写摘要，失败后才用这里配置的路线。",
      "switchEmpty": "还没有兜底路线；原模型失败时换模型仍会被拒绝。",
      "sessionFirst": "先尝试会话自己的模型",
      "sessionFirstHint": "关掉后换模型时直接使用兜底路线，不再碰原模型。",
      "addRoute": "添加路线",
      "removeRoute": "移除",
      "chainPressure": "省钱链",
      "chainSwitch": "兜底链",
      "provider": "服务商",
      "model": "模型",
      "effort": "推理等级",
      "effortPlaceholder": "留空用该模型默认",
      "workspaceTitle": "工作区覆盖",
      "workspaceHint": "路径按前缀匹配；最具体的工作区胜出。留空路线表示继承全局链。",
      "workspaceAdd": "添加工作区",
      "workspacePath": "工作区路径",
      "workspacePathMissing": "这个工作区还没有路径，暂时不会匹配任何会话。",
      "workspaceEnabled": "启用",
      "workspaceEmpty": "还没有工作区覆盖。",
      "workspaceInherit": "继承全局链",
      "workspaceInheritHint": "这个工作区沿用全局的两条链。",
      "workspaceOwnHint": "这个工作区使用下面的链，覆盖全局。",
      "workspaceRemove": "移除这个工作区",
      "advancedTitle": "高级",
      "safetyMargin": "窗口安全余量（token）",
      "safetyMarginHint": "前缀 + 输出上限 + 余量超过路线窗口时跳过该路线。",
      "timeout": "单次尝试超时（毫秒）",
      "timeoutHint": "上游迟迟不返回时，超时即换下一条路线。",
      "backoff": "全失败后的冷却（毫秒）",
      "backoffHint": "冷却期内同一会话直接失败，避免每个 step 反复重试；改动配置立即解除。",
      "announce": "在会话里提示改路由",
      "announceHint": "摘要改由别的模型写时，在会话里留一行提示（这一行会进入模型上下文）。",
      "inline": "在压缩标记下显示摘要模型",
      "inlineHint": "每次压缩（自动或手动）在会话流里多一行「摘要由 …」；这一行只写日志，不进模型上下文。",
      "purposes": "匹配的辅助调用类别",
      "purposesHint": "逗号分隔；摘要调用固定是 compaction。",
      "commandTitle": "会话内命令",
      "commandHint": "/compact-model 查看当前路线；/compact-model provider/model [等级] 只在当前会话固定一条路线；/compact-model off 清除该固定；/compact-model disable 让本会话完全不接管。",
      "sidebarTitle": "摘要路由",
      "sidebarHint": "查看和修改压缩摘要使用哪些模型。",
      "modelsLoading": "正在读取模型目录…",
      "modelsUnavailable": "实时模型目录不可用，可直接输入服务商和模型。",
      "modelsFailed": "模型目录读取失败",
      "modelsFailedFor": "读取失败：{providers}",
      "modelsEmpty": "模型目录里没有可用模型，可直接输入。",
      "modelsCount": "{count} 个模型可用",
      "modelsReload": "重新读取",
      "modelNotInCatalog": "不在目录中",
      "effortDefault": "使用模型默认等级",
      "saving": "正在保存…",
      "configLoading": "正在读取配置…",
      "saveFailed": "保存失败",
      "notWritable": "当前配置不可写。",
      "summaryBy": "摘要由",
      "triggerAuto": "自动",
      "triggerManual": "手动",
      "rerouted": "经摘要路由改道"
    }
    const en = {
      "intro": "Compaction summary requests are routed to the models you choose. Session, then workspace, then global: the closest scope wins.",
      "enabled": "Enable compaction routing",
      "enabledHint": "When off, every compaction uses the session's own model again.",
      "pressureTitle": "Cheap chain (automatic pressure, overflow, manual /compact)",
      "pressureHint": "Routes are tried in order; a failed one is skipped and the summary goes to the chat model.",
      "pressureEmpty": "No route yet; an empty chain leaves routing untouched.",
      "switchTitle": "Fallback chain (the compaction a model switch runs)",
      "switchHint": "On a switch DSH first summarizes with the session's own model, then falls back to these routes.",
      "switchEmpty": "No fallback route yet; a failing switch is still refused.",
      "sessionFirst": "Try the session's own model first",
      "sessionFirstHint": "Off routes a switch straight to the fallback chain.",
      "addRoute": "Add route",
      "removeRoute": "Remove",
      "chainPressure": "Cheap chain",
      "chainSwitch": "Fallback chain",
      "provider": "Provider",
      "model": "Model",
      "effort": "Reasoning effort",
      "effortPlaceholder": "Empty uses the model default",
      "workspaceTitle": "Workspace overrides",
      "workspaceHint": "Paths match by prefix; the most specific workspace wins. An empty route list inherits the global chain.",
      "workspaceAdd": "Add workspace",
      "workspacePath": "Workspace path",
      "workspacePathMissing": "This workspace has no path yet, so it matches no session.",
      "workspaceEnabled": "Enabled",
      "workspaceEmpty": "No workspace override yet.",
      "workspaceInherit": "Inherit the global chain",
      "workspaceInheritHint": "This workspace uses the global chains.",
      "workspaceOwnHint": "This workspace uses the chains below instead.",
      "workspaceRemove": "Remove this workspace",
      "advancedTitle": "Advanced",
      "safetyMargin": "Window safety margin (tokens)",
      "safetyMarginHint": "A route is skipped when prefix + output cap + margin exceed its window.",
      "timeout": "Attempt timeout (ms)",
      "timeoutHint": "When the upstream stays silent this long, the next route is tried.",
      "backoff": "Cool-down after total failure (ms)",
      "backoffHint": "Within the cool-down the same session fails fast; changing the rules clears it.",
      "announce": "Announce rerouted summaries",
      "announceHint": "Post one notice line when another model writes the summary. The line enters the model context.",
      "inline": "Show the summary model under each compaction",
      "inlineHint": "Adds one 'Summary by …' line per compaction; it is log-only and never enters the model request.",
      "purposes": "Auxiliary call purposes",
      "purposesHint": "Comma separated; the summarizer's purpose is compaction.",
      "commandTitle": "Session command",
      "commandHint": "/compact-model shows the routes; /compact-model provider/model [effort] pins one route for this session; /compact-model off clears that pin; /compact-model disable stops routing for this session.",
      "sidebarTitle": "Summary router",
      "sidebarHint": "See and change the models compaction summaries use.",
      "modelsLoading": "Reading the model catalog…",
      "modelsUnavailable": "The live model catalog is unavailable; enter the provider and model directly.",
      "modelsFailed": "Could not read the model catalog",
      "modelsFailedFor": "Lookup failed: {providers}",
      "modelsEmpty": "The catalog lists no usable model; enter it directly.",
      "modelsCount": "{count} models available",
      "modelsReload": "Reload",
      "modelNotInCatalog": "not in catalog",
      "effortDefault": "Model default effort",
      "saving": "Saving…",
      "configLoading": "Reading configuration…",
      "saveFailed": "Save failed",
      "notWritable": "This configuration is not writable.",
      "summaryBy": "Summary by",
      "triggerAuto": "auto",
      "triggerManual": "manual",
      "rerouted": "routed by the router"
    }

    const styles = {
      panel: { display: 'flex', flexDirection: 'column', gap: '18px', padding: '4px 0' },
      section: { display: 'flex', flexDirection: 'column', gap: '10px' },
      title: { fontWeight: 600, fontSize: '13px', margin: 0 },
      hint: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', lineHeight: 1.5 },
      row: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr)', gap: '10px', alignItems: 'center' },
      route: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) 120px 32px', gap: '8px', alignItems: 'center' },
      field: {
        width: '100%', boxSizing: 'border-box', padding: '6px 8px', borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l1)', background: 'var(--dsw-alias-bg-base)',
        color: 'var(--dsw-alias-label-primary)', fontSize: '12px',
      },
      button: {
        padding: '5px 10px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)',
        fontSize: '12px', cursor: 'pointer',
      },
      iconButton: {
        padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l1)',
        background: 'transparent', color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', cursor: 'pointer',
      },
      list: { display: 'flex', flexDirection: 'column', gap: '8px' },
      card: {
        display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px 12px',
        border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '8px',
      },
      pathRow: { display: 'flex', gap: '8px', alignItems: 'center' },
      switchRow: { display: 'flex', gap: '8px', alignItems: 'center' },
      note: {
        padding: '2px 0 2px 30px', fontSize: '12px', lineHeight: 1.5,
        color: 'var(--dsw-alias-label-secondary)',
      },
      notice: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px' },
      saved: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' },
    }
    styles.select = { ...styles.field, cursor: 'pointer' }
    styles.routeHead = {
      ...styles.route,
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: '11px',
      lineHeight: 1.2,
    }
    styles.statusRow = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }
    styles.status = { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' }
    styles.pageTitle = { margin: 0, fontSize: '15px', fontWeight: 600 }
    // Keep a failure visible while a long workspace list scrolls.
    styles.alert = {
      position: 'sticky', top: 0, zIndex: 2, padding: '6px 0',
      background: 'var(--dsw-alias-bg-base)',
    }

    function getOptional(ctx, key) {
      try { return ctx.get(key) } catch { return undefined }
    }

    /** Stable identities so an absent form cannot spin `useSyncExternalStore`. */
    const EMPTY_SNAPSHOT = { status: 'unavailable', writable: false }
    const NO_SUBSCRIBE = () => () => {}

    function useStore(store) {
      const subscribe = React.useCallback(listener => (store ? store.subscribe(listener) : NO_SUBSCRIBE()), [store])
      const snapshot = React.useCallback(() => (store ? store.getSnapshot() : EMPTY_SNAPSHOT), [store])
      return React.useSyncExternalStore(subscribe, snapshot)
    }

    /** Read the live config form, preferring the older `ready` namespace. */
    function useConfig(ctx, pageForm) {
      const forms = getOptional(ctx, 'configForms')
      const first = forms?.get?.(NAMESPACES[0])
      const second = forms?.get?.(NAMESPACES[1])
      const firstSnapshot = useStore(first)
      const secondSnapshot = useStore(second)
      const useFirst = firstSnapshot.status === 'ready'
        || (firstSnapshot.status === 'loading' && secondSnapshot.status !== 'ready')
      const store = useFirst ? first : second
      // A page that owns the form (`plugins.bundle.config`) supplies its own
      // read/write fence; using it keeps both halves on one revision queue.
      const snapshot = pageForm?.state ?? (useFirst ? firstSnapshot : secondSnapshot)
      return {
        target: pageForm ?? store,
        snapshot,
        value: snapshot.value ?? {},
        writable: snapshot.writable === true,
      }
    }

    /** The live model catalog, read through the Host Remote the page already holds. */
    const EMPTY_CATALOG = { status: 'loading', groups: [], failures: [] }

    /**
     * The catalog calls this client exposes, preferred namespace first.
     *
     * 0.3.0 moved the catalog out of the `session` namespace into `models`
     * (upgrade guide `models-remote`), so both layouts are probed and read
     * through `ctx.get`: the panel still registers on a client that serves
     * neither and falls back to the text fields.
     */
    function catalogCalls(ctx) {
      const calls = []
      for (const candidate of [getOptional(ctx, 'remote.models'), getOptional(ctx, 'remote')?.models]) {
        const models = candidate?.models ?? candidate
        if (typeof models?.catalog === 'function') calls.push(() => models.catalog())
      }
      for (const key of ['remote.session', 'remote']) {
        const candidate = getOptional(ctx, key)
        const session = candidate?.session ?? candidate
        if (typeof session?.modelCatalog === 'function') calls.push(() => session.modelCatalog())
      }
      return calls
    }

    /**
     * Read one Remote answer as a catalog.
     *
     * The shipped Remote envelopes carry `{ ok, value }`, but a namespace can
     * also answer with the payload itself, so both shapes are accepted instead
     * of declaring a healthy route broken.
     */
    function catalogOf(result) {
      if (result === null || typeof result !== 'object') return { reason: 'the Remote answered with no payload' }
      if (result.ok === true) {
        const value = result.value
        if (value === null || typeof value !== 'object') return { reason: 'the answer carried no catalog value' }
        return { value }
      }
      if (result.ok === false) {
        return { reason: result.error?.message ?? result.error?.code ?? 'the Remote refused the read' }
      }
      return Array.isArray(result.groups) ? { value: result } : { reason: 'the answer was not a model catalog' }
    }

    async function loadCatalog(ctx) {
      const calls = catalogCalls(ctx)
      if (calls.length === 0) {
        return { unavailable: true, groups: [], failures: [] }
      }
      // A namespace can exist and still fail — a 0.3 host whose `models` route
      // errors while the legacy `session` route works. Every candidate is tried
      // before the panel reports that the catalog could not be read.
      let reason
      for (const call of calls) {
        try {
          const catalog = catalogOf(await call())
          if (catalog.value === undefined) {
            reason = catalog.reason
            continue
          }
          const { groups = [], failures = [], default: defaultSelection } = catalog.value
          return { groups, failures, defaultSelection }
        } catch (error) {
          reason = String(error?.message ?? error)
        }
      }
      return { failed: true, reason, groups: [], failures: [] }
    }

    /**
     * Load the catalog once per mount; the explicit reload button covers a
     * provider added later.
     *
     * The Remote namespaces are read through `ctx.get` rather than declared as
     * an injection, so the panel still registers on a client that lacks them.
     * That costs one retry: a namespace that lands after the mount would
     * otherwise leave the pickers in text mode until the panel is reopened.
     */
    function useCatalog(ctx) {
      const [catalog, setCatalog] = React.useState(EMPTY_CATALOG)
      const version = React.useRef(0)
      const retried = React.useRef(false)
      const reload = React.useCallback(async () => {
        const current = ++version.current
        setCatalog(value => ({ ...value, status: 'loading' }))
        const result = await loadCatalog(ctx)
        if (current === version.current) setCatalog({ status: 'ready', ...result })
      }, [ctx])
      React.useEffect(() => {
        void reload()
        return () => { version.current += 1 }
      }, [reload])
      React.useEffect(() => {
        if (retried.current || catalog.status !== 'ready' || catalog.unavailable !== true) return undefined
        retried.current = true
        const timer = setTimeout(() => { void reload() }, 1500)
        return () => { clearTimeout(timer) }
      }, [catalog, reload])
      return [catalog, reload]
    }

    function providerOf(catalog, provider) {
      if (catalog.status !== 'ready') return undefined
      return (catalog.groups ?? []).find(group => group.id === provider)
    }

    function countModels(catalog) {
      return (catalog.groups ?? []).reduce(
        (total, group) => total + (Array.isArray(group.models) ? group.models.length : 0), 0,
      )
    }

    /** The next route to offer: the deployment default when listed, else the first model. */
    function defaultRouteOf(catalog) {
      const preferred = catalog.defaultSelection
      if (preferred !== undefined) {
        const group = (catalog.groups ?? []).find(candidate => candidate.id === preferred.provider)
        if (group?.models?.some(model => model.id === preferred.model) === true) {
          return { provider: preferred.provider, model: preferred.model }
        }
      }
      for (const group of catalog.groups ?? []) {
        const model = group.models?.[0]
        if (model !== undefined) return { provider: group.id, model: model.id }
      }
      return undefined
    }

    /** A dropdown over the catalog, styled with the same tokens as the text fields. */
    function Picker({ label, title, value, disabled, onChange, children }) {
      return h('select', {
        style: styles.select,
        value,
        disabled,
        title,
        'aria-label': label,
        onChange: event => onChange(event.target.value),
      }, children)
    }

    function ProviderPicker({ t, ariaLabel, value, catalog, disabled, onChange }) {
      const groups = Array.isArray(catalog.groups) ? catalog.groups : []
      const known = value === '' || groups.some(group => group.id === value)
      return h(Picker, {
        label: ariaLabel ?? t('provider'), title: t('provider'), value, disabled, onChange,
      },
        h('option', { value: '', disabled: true }, t('provider')),
        known ? null : h('option', { value }, `${value} (${t('modelNotInCatalog')})`),
        ...groups.map(group => h('option', {
          key: group.id, value: group.id, title: group.id,
        }, group.name === undefined || group.name === '' || group.name === group.id
          ? group.id
          : group.name)),
      )
    }

    function ModelPicker({ t, ariaLabel, value, models, disabled, onChange }) {
      const known = models.some(model => model.id === value)
      return h(Picker, {
        label: ariaLabel ?? t('model'), title: t('model'), value, disabled, onChange,
      },
        h('option', { value: '', disabled: true }, t('model')),
        value !== '' && !known ? h('option', { value }, `${value} (${t('modelNotInCatalog')})`) : null,
        ...models.map(model => h('option', {
          key: model.id, value: model.id, title: model.id,
        }, model.name === undefined || model.name === '' ? model.id : model.name)),
      )
    }

    function EffortPicker({ t, ariaLabel, value, efforts, disabled, onChange }) {
      const known = value === '' || efforts.some(effort => effort.id === value)
      return h(Picker, {
        label: ariaLabel ?? t('effort'), title: t('effort'), value, disabled, onChange,
      },
        h('option', { value: '' }, t('effortDefault')),
        value !== '' && !known ? h('option', { value }, `${value} (${t('modelNotInCatalog')})`) : null,
        ...efforts.map(effort => h('option', {
          key: effort.id, value: effort.id, title: effort.description,
        }, effort.name === undefined || effort.name === '' ? effort.id : effort.name)),
      )
    }

    function CatalogStatus({ t, catalog, onReload }) {
      const count = countModels(catalog)
      let text
      let alert = false
      if (catalog.status === 'loading') text = t('modelsLoading')
      else if (catalog.failed === true) {
        text = `${t('modelsFailed')}${catalog.reason === undefined ? '' : `: ${catalog.reason}`}`
        alert = true
      } else if (catalog.unavailable === true) text = t('modelsUnavailable')
      else if (count === 0) text = t('modelsEmpty')
      else text = t('modelsCount').replace('{count}', String(count))
      const failures = (catalog.failures ?? []).map(failure => failure.name ?? failure.id).filter(Boolean)
      return h('div', { style: styles.statusRow },
        h('span', { style: alert ? styles.notice : styles.status, role: alert ? 'alert' : undefined }, text),
        failures.length === 0 ? null : h('span', { style: styles.status },
          t('modelsFailedFor').replace('{providers}', failures.join(', '))),
        catalog.status === 'loading' ? null : h('button', {
          style: styles.button, type: 'button', onClick: () => { void onReload() },
        }, t('modelsReload')),
      )
    }

    /** A text field that commits on blur, so no keystroke writes the profile. */
    function Field({ value, placeholder, ariaLabel, disabled, onCommit, style }) {
      const [draft, setDraft] = React.useState(String(value ?? ''))
      React.useEffect(() => { setDraft(String(value ?? '')) }, [value])
      return h('input', {
        style: style ?? styles.field,
        value: draft,
        disabled,
        placeholder,
        'aria-label': ariaLabel,
        onChange: event => setDraft(event.target.value),
        onBlur: () => { if (draft !== String(value ?? '')) onCommit(draft) },
      })
    }

    /**
     * Stable identity for a configured row.
     *
     * A queued edit must follow its row when an earlier queued removal shifts
     * the array. Object identity covers our own arrays; a Host response can
     * replace every object, so the id tag is carried across an edit and a
     * content match re-tags a row the Host re-decoded while it waited.
     *
     * The map lives at module scope, so an id keeps meaning across renders. Two
     * byte-identical routes are the one case the content match cannot separate:
     * a queued edit lands on the earlier one. That is harmless for a toggle or a
     * removal, and a rename of one of them is a no-op on the other.
     */
    let nextRowId = 0
    const rowIds = new WeakMap()

    function rowIdOf(row) {
      if (row === null || typeof row !== 'object') return undefined
      let id = rowIds.get(row)
      if (id === undefined) {
        id = ++nextRowId
        rowIds.set(row, id)
      }
      return id
    }

    function findRow(list, captured, id) {
      if (id !== undefined) {
        const byId = list.findIndex(item => rowIds.get(item) === id)
        if (byId !== -1) return byId
      }
      const exact = list.indexOf(captured)
      if (exact !== -1) {
        if (id !== undefined) rowIds.set(list[exact], id)
        return exact
      }
      let key
      try { key = JSON.stringify(captured) } catch { return -1 }
      for (let at = 0; at < list.length; at += 1) {
        let candidate
        try { candidate = JSON.stringify(list[at]) } catch { continue }
        if (candidate !== key) continue
        if (id !== undefined) rowIds.set(list[at], id)
        return at
      }
      return -1
    }

    function withoutEffort(route) {
      const { reasoningEffort: _effort, ...rest } = route
      return rest
    }

    function Route({ t, route, index, disabled, catalog, scope, onChange, onRemove }) {
      const provider = route.provider ?? ''
      const model = route.model ?? ''
      const group = providerOf(catalog, provider)
      const modelInfo = group?.models?.find(entry => entry.id === model)
      const models = Array.isArray(group?.models) ? group.models : []
      const pickProvider = catalog.status === 'ready' && (catalog.groups?.length ?? 0) > 0
      const pickModel = pickProvider && models.length > 0
      const pickEffort = pickModel && modelInfo !== undefined
      const efforts = Array.isArray(modelInfo?.reasoning?.efforts) ? modelInfo.reasoning.efforts : []

      // A provider change invalidates the model and its effort, so the first
      // catalog model of the new provider is selected in the same write.
      const setProvider = next => {
        const nextGroup = providerOf(catalog, next)
        const first = nextGroup?.models?.[0]?.id ?? ''
        onChange(current => ({ ...withoutEffort(current), provider: next, model: first }))
      }
      const setModel = next => onChange(current => ({ ...withoutEffort(current), model: next }))
      const setEffort = next => onChange(current => (next === ''
        ? withoutEffort(current)
        : { ...current, reasoningEffort: next }))

      return h('div', { style: styles.route },
        pickProvider
          ? h(ProviderPicker, {
            t, value: provider, catalog, disabled, onChange: setProvider,
            ariaLabel: `${t('provider')} ${scope} ${index + 1}`,
          })
          : h(Field, {
            value: provider,
            placeholder: t('provider'),
            ariaLabel: `${t('provider')} ${scope} ${index + 1}`,
            disabled,
            onCommit: next => onChange(current => ({ ...current, provider: next })),
          }),
        pickModel
          ? h(ModelPicker, {
            t, value: model, models, disabled, onChange: setModel,
            ariaLabel: `${t('model')} ${scope} ${index + 1}`,
          })
          : h(Field, {
            value: model,
            placeholder: t('model'),
            ariaLabel: `${t('model')} ${scope} ${index + 1}`,
            disabled,
            onCommit: next => onChange(current => ({ ...current, model: next })),
          }),
        pickEffort
          ? h(EffortPicker, {
            t, value: route.reasoningEffort ?? '', efforts, disabled, onChange: setEffort,
            ariaLabel: `${t('effort')} ${scope} ${index + 1}`,
          })
          : h(Field, {
            value: route.reasoningEffort ?? '',
            placeholder: t('effortPlaceholder'),
            ariaLabel: `${t('effort')} ${scope} ${index + 1}`,
            disabled,
            onCommit: setEffort,
          }),
        h('button', {
          style: styles.iconButton,
          type: 'button',
          disabled,
          title: t('removeRoute'),
          'aria-label': `${t('removeRoute')} ${scope} ${index + 1}`,
          onClick: onRemove,
        }, '✕'),
      )
    }

    function RouteList({ t, routes, disabled, catalog, defaultRoute, scope, onChange }) {
      const list = Array.isArray(routes) ? routes : []
      return h('div', { style: styles.list },
        list.length === 0 ? null : h('div', { style: styles.routeHead, 'aria-hidden': true },
          h('span', null, t('provider')),
          h('span', null, t('model')),
          h('span', null, t('effort')),
          h('span', null, ''),
        ),
        list.map((route, index) => {
          const rowId = rowIdOf(route)
          return h(Route, {
            key: index,
            t,
            route,
            index,
            disabled,
            catalog,
            scope,
            // A queued removal of an earlier row shifts every later index
            // before this edit is sent, so resolve the row by its stable id.
            onChange: update => onChange(current => {
              const rows = Array.isArray(current) ? current : []
              const at = findRow(rows, route, rowId)
              if (at === -1) return rows
              const updated = update(rows[at])
              if (updated !== null && typeof updated === 'object') rowIds.set(updated, rowId)
              return rows.map((item, position) => (position === at ? updated : item))
            }),
            onRemove: () => onChange(current => {
              const rows = Array.isArray(current) ? current : []
              const at = findRow(rows, route, rowId)
              return at === -1 ? rows : rows.filter((_, position) => position !== at)
            }),
          })
        }),
        h('div', null, h('button', {
          style: styles.button,
          type: 'button',
          disabled,
          onClick: () => onChange(current => [
            ...(Array.isArray(current) ? current : []),
            { ...(defaultRoute ?? { provider: '', model: '' }) },
          ]),
        }, t('addRoute'))),
      )
    }

    /**
     * The host Switch, reproduced from its own geometry and theme tokens.
     *
     * A client plugin may not import another Harness package, so the control is
     * drawn locally: 36×20 pill, 16px thumb translated 16px when on, the same
     * backgrounds, and the host's focus ring. Keep it in step with the host.
     */
    function Switch({ checked, disabled, label, onChange }) {
      const [focusVisible, setFocusVisible] = React.useState(false)
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked ? 'true' : 'false',
        'aria-label': label,
        disabled,
        onClick: () => onChange(!checked),
        onFocus: event => {
          try { setFocusVisible(event.currentTarget.matches(':focus-visible')) } catch { setFocusVisible(true) }
        },
        onBlur: () => setFocusVisible(false),
        style: {
          boxSizing: 'border-box',
          position: 'relative',
          flex: '0 0 auto',
          width: '36px',
          height: '20px',
          padding: '2px',
          border: 0,
          borderRadius: '999px',
          background: checked ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l3)',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.5 : 1,
          ...(focusVisible
            ? {
              outline: 'var(--dsw-focus-ring-width) solid '
                + 'var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary))',
              outlineOffset: '2px',
            }
            : {}),
        },
      }, h('span', {
        'aria-hidden': true,
        style: {
          display: 'block',
          width: '16px',
          height: '16px',
          borderRadius: '50%',
          background: checked
            ? 'var(--dsw-alias-label-primary-foreground)'
            : 'var(--dsw-alias-switch-thumb)',
          transform: checked ? 'translate(16px)' : 'none',
          transition: 'transform .12s ease',
        },
      }))
    }

    function Toggle({ label, ariaLabel, hint, checked, onChange, disabled }) {
      return h('div', { style: styles.section },
        h('div', { style: styles.switchRow },
          // The switch carries the accessible name (with its row scope); the
          // visible caption is hidden from AT so it is not announced twice.
          h(Switch, { checked, disabled, label: ariaLabel ?? label, onChange }),
          h('span', { style: styles.title, 'aria-hidden': true }, label),
        ),
        hint === undefined ? null : h('div', { style: styles.hint }, hint),
      )
    }

    function NumberField({ t, label, hint, value, onCommit, disabled }) {
      const [draft, setDraft] = React.useState(String(value ?? ''))
      React.useEffect(() => { setDraft(String(value ?? '')) }, [value])
      return h('div', { style: styles.section },
        h('div', { style: styles.row },
          h('span', { style: styles.title }, label),
          h('input', {
            style: styles.field,
            inputMode: 'numeric',
            value: draft,
            disabled,
            'aria-label': label,
            onChange: event => setDraft(event.target.value),
            onBlur: () => {
              // A field the user emptied means "no change", not zero: writing
              // 0 would be refused by fields such as the attempt timeout.
              if (draft.trim() === '') { setDraft(String(value ?? '')); return }
              const parsed = Math.trunc(Number(draft))
              if (!Number.isSafeInteger(parsed) || parsed < 0) { setDraft(String(value ?? '')); return }
              if (parsed !== value) onCommit(parsed)
            },
          }),
        ),
        hint === undefined ? null : h('div', { style: styles.hint }, hint),
      )
    }

    function TextField({ t, label, hint, value, onCommit, disabled }) {
      const [draft, setDraft] = React.useState(String(value ?? ''))
      React.useEffect(() => { setDraft(String(value ?? '')) }, [value])
      return h('div', { style: styles.section },
        h('div', { style: styles.row },
          h('span', { style: styles.title }, label),
          h('input', {
            style: styles.field,
            value: draft,
            disabled,
            'aria-label': label,
            onChange: event => setDraft(event.target.value),
            onBlur: () => { if (draft !== String(value ?? '')) onCommit(draft) },
          }),
        ),
        hint === undefined ? null : h('div', { style: styles.hint }, hint),
      )
    }

    function WorkspaceEntry({ t, entry, index, disabled, catalog, defaultRoute, onChange, onRemove }) {
      // `null` on both lists means "inherit the global chains"; an array (even
      // an empty one) means this workspace decides for itself.
      const inherit = entry.switchRoutes === null || entry.switchRoutes === undefined
      const enabled = entry.enabled !== false
      return h('div', { style: styles.card },
        h('div', { style: styles.pathRow },
          h(Field, {
            value: entry.path ?? '',
            placeholder: t('workspacePath'),
            ariaLabel: `${t('workspacePath')} ${index + 1}`,
            disabled,
            style: { ...styles.field, flex: 1 },
            onCommit: path => onChange(current => ({ ...current, path })),
          }),
          h('button', {
            style: styles.iconButton,
            type: 'button',
            disabled,
            title: t('workspaceRemove'),
            'aria-label': `${t('workspaceRemove')} ${index + 1}`,
            onClick: onRemove,
          }, '✕'),
        ),
        (entry.path ?? '').trim() === ''
          ? h('div', { style: styles.hint }, t('workspacePathMissing'))
          : null,
        h(Toggle, {
          label: t('workspaceEnabled'),
          ariaLabel: `${t('workspaceEnabled')} ${index + 1}`,
          checked: enabled,
          disabled,
          onChange: value => onChange(current => ({ ...current, enabled: value })),
        }),
        h(Toggle, {
          label: t('workspaceInherit'),
          ariaLabel: `${t('workspaceInherit')} ${index + 1}`,
          hint: inherit ? t('workspaceInheritHint') : t('workspaceOwnHint'),
          checked: inherit,
          disabled,
          onChange: value => onChange(current => ({
            ...current,
            switchRoutes: value ? null : (Array.isArray(current.switchRoutes) ? current.switchRoutes : []),
            pressureRoutes: value ? null : (Array.isArray(current.pressureRoutes) ? current.pressureRoutes : []),
          })),
        }),
        inherit ? null : h('div', { style: styles.list },
          h('span', { style: styles.title }, t('pressureTitle')),
          h(RouteList, {
            t, disabled, catalog, defaultRoute, routes: entry.pressureRoutes, scope: t('chainPressure'),
            onChange: update => onChange(current => ({
              ...current,
              pressureRoutes: update(Array.isArray(current.pressureRoutes) ? current.pressureRoutes : []),
            })),
          }),
          h('span', { style: styles.title }, t('switchTitle')),
          h(RouteList, {
            t, disabled, catalog, defaultRoute, routes: entry.switchRoutes, scope: t('chainSwitch'),
            onChange: update => onChange(current => ({
              ...current,
              switchRoutes: update(Array.isArray(current.switchRoutes) ? current.switchRoutes : []),
            })),
          }),
        ),
      )
    }

    function Panel({ t, ctx, compact, form }) {
      const config = useConfig(ctx, form)
      const [catalog, reloadCatalog] = useCatalog(ctx)
      const [notice, setNotice] = React.useState('')
      const [queued, setQueued] = React.useState(0)
      const queue = React.useRef([])
      const draining = React.useRef(false)
      const alive = React.useRef(true)
      const value = config.value ?? {}
      const writable = config.writable
      const defaultRoute = React.useMemo(() => defaultRouteOf(catalog), [catalog])

      React.useEffect(() => () => { alive.current = false }, [])

      const labelOfPath = field => {
        switch (field) {
          case 'enabled': return t('enabled')
          case 'pressureRoutes': return t('pressureTitle')
          case 'switchRoutes': return t('switchTitle')
          case 'switchSessionFirst': return t('sessionFirst')
          case 'workspaces': return t('workspaceTitle')
          case 'safetyMarginTokens': return t('safetyMargin')
          case 'attemptTimeoutMs': return t('timeout')
          case 'failureBackoffMs': return t('backoff')
          case 'purposes': return t('purposes')
          case 'announceReroute': return t('announce')
          case 'inlineModel': return t('inline')
          default: return String(field)
        }
      }

      /** The freshest section value: the shared form after a settled write, else this render. */
      const valuesNow = () => {
        if (form !== undefined) return form.state?.value ?? value
        try {
          const snapshot = config.target?.getSnapshot?.()
          if (snapshot?.value !== undefined) return snapshot.value
        } catch { /* fall back to this render's accepted value */ }
        return value
      }

      const drain = async () => {
        if (draining.current) return
        draining.current = true
        // Only fields this queue has already written; a live read supplies the
        // rest, so an external edit to another field is never overwritten.
        let shadow
        let failed = false
        try {
          while (queue.current.length > 0) {
            const op = queue.current.shift()
            if (alive.current) setQueued(queue.current.length)
            let accepted = false
            // Everything one op needs sits inside this fence: a thrown updater
            // or a failing live read must still settle the op, or a queued write
            // would hang forever with no notice.
            try {
              const live = valuesNow()
              const base = shadow === undefined ? live : { ...live, ...shadow }
              const target = form ?? config.target
              const nextValue = typeof op.next === 'function' ? op.next(base[op.path[0]]) : op.next
              accepted = await target.mutate([{ op: 'set', path: op.path, value: nextValue }])
              if (accepted) {
                shadow = { ...(shadow ?? {}), [op.path[0]]: nextValue }
              } else {
                if (alive.current) setNotice(`${t('saveFailed')} · ${labelOfPath(op.path[0])}`)
                failed = true
                shadow = undefined
              }
            } catch (error) {
              if (alive.current) {
                setNotice(`${t('saveFailed')} · ${labelOfPath(op.path[0])}: ${error?.message ?? error}`)
              }
              failed = true
              shadow = undefined
            } finally {
              op.resolve(accepted)
            }
          }
        } finally {
          draining.current = false
          if (alive.current) {
            setQueued(0)
            if (!failed) setNotice('')
          }
        }
      }

      /**
       * Queue one write. `next` is either a value or an updater over the field's
       * current value; the updater runs when the write reaches the wire, so a
       * blur followed by a click on another control cannot overwrite the first
       * edit with data read before it landed. Edits are never disabled while a
       * write is in flight; only the form's own queue orders them.
       */
      const set = (path, next) => {
        if (!writable) { setNotice(t('notWritable')); return Promise.resolve(false) }
        return new Promise(resolve => {
          queue.current.push({ path, next, resolve })
          setQueued(queue.current.length)
          void drain()
        })
      }

      const disabled = !writable
      const workspaces = Array.isArray(value.workspaces) ? value.workspaces : []
      const pressureRoutes = Array.isArray(value.pressureRoutes) ? value.pressureRoutes : []
      const switchRoutes = Array.isArray(value.switchRoutes) ? value.switchRoutes : []
      const setWorkspace = (target, rowId, update) => set(['workspaces'], list => {
        const current = Array.isArray(list) ? list : []
        const at = findRow(current, target, rowId)
        if (at === -1) return current
        const updated = update(current[at])
        if (updated !== null && typeof updated === 'object') rowIds.set(updated, rowId)
        return current.map((entry, position) => (position === at ? updated : entry))
      })

      if (config.snapshot.status === 'loading') {
        return h('div', { style: styles.panel },
          h('div', { style: styles.hint }, t('configLoading')))
      }

      return h('div', { style: styles.panel, 'aria-busy': queued > 0 },
        compact ? null : h('h2', { style: styles.pageTitle }, t('sidebarTitle')),
        !writable && notice.length === 0
          ? h('div', { style: styles.notice, role: 'alert' }, t('notWritable'))
          : null,
        notice.length === 0 ? null : h('div', { style: styles.alert }, h('span', { style: styles.notice, role: 'alert' }, notice)),
        queued > 0 ? h('span', { style: styles.saved, role: 'status' }, t('saving')) : null,
        h('div', { style: styles.hint }, t('intro')),
        h(CatalogStatus, { t, catalog, onReload: reloadCatalog }),
        h(Toggle, {
          label: t('enabled'), hint: t('enabledHint'),
          checked: value.enabled !== false, disabled,
          onChange: checked => set(['enabled'], checked),
        }),
        h('div', { style: styles.section },
          h('h3', { style: styles.title }, t('pressureTitle')),
          h('div', { style: styles.hint }, t('pressureHint')),
          pressureRoutes.length === 0 ? h('div', { style: styles.hint }, t('pressureEmpty')) : null,
          h(RouteList, {
            t, disabled, catalog, defaultRoute, routes: pressureRoutes, scope: t('chainPressure'),
            onChange: next => set(['pressureRoutes'], next),
          }),
        ),
        h('div', { style: styles.section },
          h('h3', { style: styles.title }, t('switchTitle')),
          h('div', { style: styles.hint }, t('switchHint')),
          switchRoutes.length === 0 ? h('div', { style: styles.hint }, t('switchEmpty')) : null,
          h(Toggle, {
            label: t('sessionFirst'), hint: t('sessionFirstHint'),
            checked: value.switchSessionFirst !== false, disabled,
            onChange: checked => set(['switchSessionFirst'], checked),
          }),
          h(RouteList, {
            t, disabled, catalog, defaultRoute, routes: switchRoutes, scope: t('chainSwitch'),
            onChange: next => set(['switchRoutes'], next),
          }),
        ),
        compact ? null : h('div', { style: styles.section },
          h('h3', { style: styles.title }, t('workspaceTitle')),
          h('div', { style: styles.hint }, t('workspaceHint')),
          workspaces.length === 0 ? h('div', { style: styles.hint }, t('workspaceEmpty')) : null,
          workspaces.map((entry, index) => {
            const rowId = rowIdOf(entry)
            return h(WorkspaceEntry, {
              key: index,
              t, entry, index, disabled, catalog, defaultRoute,
              onChange: update => setWorkspace(entry, rowId, update),
              onRemove: () => set(['workspaces'], list => {
                const current = Array.isArray(list) ? list : []
                const at = findRow(current, entry, rowId)
                return at === -1 ? current : current.filter((_, position) => position !== at)
              }),
            })
          }),
          h('button', {
            style: styles.button, type: 'button', disabled,
            onClick: () => set(['workspaces'], list => [...(Array.isArray(list) ? list : []), {
              path: '', enabled: true, switchRoutes: null, pressureRoutes: null,
            }]),
          }, t('workspaceAdd')),
        ),
        compact ? null : h('div', { style: styles.section },
          h('h3', { style: styles.title }, t('advancedTitle')),
          h(NumberField, {
            t, disabled, label: t('safetyMargin'), hint: t('safetyMarginHint'),
            value: value.safetyMarginTokens,
            onCommit: next => set(['safetyMarginTokens'], next),
          }),
          h(NumberField, {
            t, disabled, label: t('timeout'), hint: t('timeoutHint'),
            value: value.attemptTimeoutMs,
            onCommit: next => set(['attemptTimeoutMs'], next),
          }),
          h(NumberField, {
            t, disabled, label: t('backoff'), hint: t('backoffHint'),
            value: value.failureBackoffMs,
            onCommit: next => set(['failureBackoffMs'], next),
          }),
          h(TextField, {
            t, disabled, label: t('purposes'), hint: t('purposesHint'),
            value: Array.isArray(value.purposes) ? value.purposes.join(', ') : '',
            onCommit: next => set(['purposes'], next.split(',').map(item => item.trim()).filter(Boolean)),
          }),
          h(Toggle, {
            label: t('announce'), hint: t('announceHint'),
            checked: value.announceReroute === true, disabled,
            onChange: checked => set(['announceReroute'], checked),
          }),
          h(Toggle, {
            label: t('inline'), hint: t('inlineHint'),
            checked: value.inlineModel !== false, disabled,
            onChange: checked => set(['inlineModel'], checked),
          }),
        ),
        compact ? null : h('div', { style: styles.section },
          h('h3', { style: styles.title }, t('commandTitle')),
          h('div', { style: styles.hint }, t('commandHint')),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), `${NS}: dictionaries`)
        const t = ctx.locale.bind(NS)

        // Its own page in Settings, next to the other feature sections.
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: NS,
          order: 200,
          label: () => t('sidebarTitle'),
          locale: NS,
        }, () => h(Panel, { t, ctx })))

        // The Plugins page shows the same panel on the bundle's own config tab.
        // It owns a read/write fence and passes it as `form`; a host that passes
        // none is served by the shared config form, which `useConfig` picks.
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: NS,
          locale: NS,
        }, props => h(Panel, { t, ctx, form: props?.form })))

        // BetterSidebar is third-party and optional: register only when present.
        ctx.inject(['betterSidebar'], side => {
          side.effect(() => side.betterSidebar.registerTab({
            id: `${NS}:panel`,
            title: () => t('sidebarTitle'),
            description: () => t('sidebarHint'),
            order: 90,
            single: true,
            component: ({ ctx: panelCtx }) => h(Panel, {
              t, ctx: panelCtx ?? ctx, compact: true,
            }),
          }), `${NS}: sidebar tab`)
        })

        // --- Compaction summary attribution -------------------------------------
        // The host records which model wrote each compaction in a log-only plugin
        // record (never part of the model request). One conversation Definition
        // claims exactly that record type — the built-in `compaction` Definition
        // owns `compaction/*`, so claiming those would replace its marker row — and
        // one keyed node renderer draws a single line beside that marker.
        const COMPACTED_RECORD = 'plugin:dsh-summary-router/compacted'

        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node',
          key: 'compaction-route',
          locale: NS,
        }, ({ node }) => {
          const data = node?.data ?? {}
          if (typeof data.provider !== 'string' || typeof data.model !== 'string') return null
          const mode = data.manual === true ? t('triggerManual') : t('triggerAuto')
          const routed = data.routed === true ? ` · ${t('rerouted')}` : ''
          return h('div', { style: styles.note },
            `${t('summaryBy')} ${data.provider}/${data.model} · ${mode}${routed}`)
        }))

        ctx.inject(['uiConversation'], conversation => {
          const events = conversation.uiConversation?.events
          if (events === undefined || typeof events.register !== 'function') return
          try {
            conversation.effect(() => events.register({
              kind: 'compaction-route',
              target: 'chat',
              match: event => (event?.type === COMPACTED_RECORD
                ? { id: String(event.seq), role: 'start' }
                : null),
              start: () => ({}),
              update: context => context.state,
              buildViewNode: context => {
                const event = context.start?.event ?? context.matches?.[0]?.event
                const data = event?.data
                if (event === undefined || typeof data?.provider !== 'string'
                  || typeof data?.model !== 'string') return null
                const location = context.start?.location
                  ?? context.matches?.[0]?.location
                  ?? { kind: 'unresolved' }
                return {
                  key: context.key,
                  kind: 'compaction-route',
                  id: context.id,
                  target: 'chat',
                  anchorSeq: event.seq,
                  location,
                  visibility: 'visible',
                  data: {
                    provider: data.provider,
                    model: data.model,
                    manual: data.manual === true,
                    routed: data.routed === true,
                  },
                }
              },
            }), `${NS}: compaction route rows`)
          } catch (error) {
            // A harness that does not expose this seat keeps the rest working.
            ctx.logger?.warn?.(`${NS}: compaction route rows unavailable (${error?.message ?? error})`)
          }
        })
      },
    }
  },
})
