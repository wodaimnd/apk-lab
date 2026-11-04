// @local/apk-lab — 浏览器半：左侧栏入口（sidebar.panellist）+ 中央 APK 工作台（main）。
// 契约：window.__ModuleLoader__.load({ id: '<包名>', factory(require) {...} })。
// 不 require 任何 @deepseek-ai/dsh-client-* 包；React 来自 browser module table；
// 样式只用 --dsw-alias-* 主题 token。扫描与写入都走 Host 的 /api/apk-lab，
// 写入被 Host 的 fs.contains 限定在工作区内，前端不做权限判断。

window.__ModuleLoader__.load({
  id: '@local/apk-lab',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'apk'
    const ENDPOINT = '/api/apk-lab'
    const MONO = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace'
    const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

    const TEXTS = {
      en: {
        nav: 'APK lab',
        title: 'APK reverse-engineering lab',
        subtitle: 'Find APKs in the workspace, generate the first mt call for the selected one, and append the analysis record to apk-lab-notes.md.',
        root: 'Root',
        scan: 'Scan',
        scanning: 'Scanning…',
        count: 'files',
        empty: 'No .apk / .xapk / .apks under the workspace.',
        truncated: 'Scan truncated at 300 files.',
        selectHint: 'Select an APK to build the open call.',
        callTitle: 'Open call (mt_apk_workspace_open)',
        stagesTitle: 'Then, in this order',
        copy: 'Copy',
        copied: 'Copied',
        note: 'Append to apk-lab-notes.md',
        noteSaved: 'Record appended to apk-lab-notes.md',
        chars: 'chars',
        needApk: 'Select an APK first.',
        footnote: 'The scan reads the workspace; the note write is confined to the workspace root.',
        stages: [
          '1 workspace_open   temporary=false',
          '2 read_signature + search getPackageInfo / signatures / MessageDigest',
          '3 search           target=overview | smali | so',
          '4 dex_read_class_outline   limit is required',
          '5 dex_xref         count the callers: several independent checks must all change',
          '6 session_create   -> editSessionId',
          '7 read_text        -> targetVersion (required)',
          '8 write_target     -> read the same locator back',
          '9 session_check    runBuildChecks=true -> failedCount=0',
          '10 build           sign=true, then reopen the output with temporary=true',
        ].join('\n'),
      },
      zh: {
        nav: 'APK 靶场',
        title: 'APK 逆向工作台',
        subtitle: '在工作区内找 APK，为选中的文件生成第一条 mt 调用，并把分析记录追加到 apk-lab-notes.md。',
        root: '根目录',
        scan: '扫描',
        scanning: '扫描中…',
        count: '个文件',
        empty: '工作区内没有 .apk / .xapk / .apks。',
        truncated: '扫描已截断（最多 300 个）。',
        selectHint: '先选中一个 APK，再生成开箱调用。',
        callTitle: '开箱调用（mt_apk_workspace_open）',
        stagesTitle: '之后的顺序',
        copy: '复制',
        copied: '已复制',
        note: '追加到 apk-lab-notes.md',
        noteSaved: '记录已追加到 apk-lab-notes.md',
        chars: '字符',
        needApk: '先选中一个 APK。',
        footnote: '扫描只读工作区；记录写入限定在工作区根目录内。',
        stages: [
          '1 workspace_open   temporary=false',
          '2 read_signature + 搜 getPackageInfo / signatures / MessageDigest',
          '3 search           target=overview | smali | so',
          '4 dex_read_class_outline   limit 必填',
          '5 dex_xref         先数调用方：多处独立判定必须全改',
          '6 session_create   → editSessionId',
          '7 read_text        → targetVersion（必填）',
          '8 write_target     → 回读同一 locator',
          '9 session_check    runBuildChecks=true → failedCount=0',
          '10 build           sign=true，再以 temporary=true 打开成品回读',
        ].join('\n'),
      },
    }

    const STYLE_TAG = [
      '.apl-row { transition: background-color 120ms ease, color 120ms ease; }',
      '.apl-row:hover { background: var(--dsw-alias-bg-layer-2); }',
      '.apl-row:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }',
      '.apl-btn:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }',
      '.apl-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }',
    ].join('\n')

    const buttonStyle = (disabled) => ({
      flex: 'none',
      appearance: 'none',
      border: '1px solid var(--dsw-alias-border-l1)',
      borderRadius: 8,
      padding: '5px 11px',
      fontFamily: 'inherit',
      fontSize: 12.5,
      lineHeight: 1.45,
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.55 : 1,
      background: 'transparent',
      color: 'var(--dsw-alias-label-secondary)',
    })

    const style = {
      page: {
        boxSizing: 'border-box',
        height: '100%',
        minHeight: 0,
        overflowY: 'auto',
        padding: '28px 32px 40px',
        background: 'var(--dsw-alias-bg-base)',
        color: 'var(--dsw-alias-label-primary)',
        fontFamily: SANS,
      },
      column: { maxWidth: 860, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 },
      header: { display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 2 },
      title: { margin: 0, fontSize: 19, fontWeight: 600, lineHeight: 1.35, letterSpacing: '-0.01em' },
      subtitle: { margin: 0, maxWidth: 700, fontSize: 13, lineHeight: 1.6, color: 'var(--dsw-alias-label-secondary)' },
      rootRow: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 2, minWidth: 0 },
      rootLabel: { flex: 'none', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
      rootPath: {
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        fontFamily: MONO,
        fontSize: 12,
        color: 'var(--dsw-alias-label-secondary)',
      },
      card: {
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-1)',
        borderRadius: 12,
        padding: '13px 16px 15px',
        display: 'flex',
        flexDirection: 'column',
        gap: 9,
      },
      cardHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
      cardTitle: { fontSize: 13, fontWeight: 600, lineHeight: 1.4, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      meta: { flex: 'none', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
      list: { display: 'flex', flexDirection: 'column', gap: 1, maxHeight: 240, overflowY: 'auto' },
      entry: (selected) => ({
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        appearance: 'none',
        border: '1px solid ' + (selected ? 'var(--dsw-alias-border-l2)' : 'transparent'),
        background: selected ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
        borderRadius: 6,
        padding: '5px 8px',
        cursor: 'pointer',
        textAlign: 'left',
        fontFamily: MONO,
        fontSize: 12.5,
        color: selected ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
      }),
      muted: { fontSize: 12, lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
      pre: {
        margin: 0,
        padding: '10px 12px',
        borderRadius: 8,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-2)',
        fontFamily: MONO,
        fontSize: 12,
        lineHeight: 1.65,
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        color: 'var(--dsw-alias-label-primary)',
      },
      status: (tone) => ({
        fontSize: 12,
        lineHeight: 1.5,
        minHeight: 18,
        color:
          tone === 'error'
            ? 'var(--dsw-alias-state-error-primary)'
            : tone === 'ok'
              ? 'var(--dsw-alias-state-success-primary)'
              : 'var(--dsw-alias-label-secondary)',
        overflowWrap: 'anywhere',
      }),
      footnote: { marginTop: 2, fontSize: 12, lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
    }

    // ---- 语言：读 locale 服务的当前快照；服务缺席时退回内置表 ----
    const EMPTY_SNAPSHOT = { active: 'en', locales: [], revision: 0 }
    const localeRef = { service: null }

    const pickDict = (active) => TEXTS[active] || TEXTS[String(active).split('-')[0]] || TEXTS.en

    const subscribeLocale = (onChange) => {
      const service = localeRef.service
      return service ? service.subscribe(onChange) : () => {}
    }

    const readLocale = () => {
      const service = localeRef.service
      return service ? service.getSnapshot() : EMPTY_SNAPSHOT
    }

    function useText() {
      const stableSubscribe = React.useCallback(subscribeLocale, [])
      const snapshot = React.useSyncExternalStore(stableSubscribe, readLocale, readLocale)
      const dict = pickDict(snapshot.active)
      const t = React.useCallback((key) => dict[key] || TEXTS.en[key] || key, [dict])
      return { t, active: snapshot.active }
    }

    const navLabel = () => {
      const service = localeRef.service
      return pickDict(service ? service.getLocale().active : 'en').nav
    }

    const request = async (payload) => {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      let body = null
      try {
        body = await response.json()
      } catch (error) {
        body = null
      }
      if (!response.ok || !body || body.ok !== true) {
        throw new Error(body && body.error ? String(body.error) : 'HTTP ' + String(response.status))
      }
      return body
    }

    const formatSize = (bytes) => {
      if (typeof bytes !== 'number' || bytes < 0) return ''
      if (bytes < 1024) return bytes + ' B'
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
      return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
    }

    const openCall = (path) =>
      JSON.stringify({ server: 'mt', tool: 'mt_apk_workspace_open', args: { path: path, temporary: false } })

    const stamp = () => {
      const now = new Date()
      const pad = (value) => String(value).padStart(2, '0')
      return (
        now.getFullYear() +
        '-' +
        pad(now.getMonth() + 1) +
        '-' +
        pad(now.getDate()) +
        ' ' +
        pad(now.getHours()) +
        ':' +
        pad(now.getMinutes())
      )
    }

    // ---- 组件 ----
    function PanelIcon(props) {
      const size = props && props.size ? props.size : 20
      const active = !!(props && props.active)
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: size,
          height: size,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          focusable: false,
          style: { display: 'block' },
        },
        h('path', { key: 'box', d: 'M12 3.2 20.4 7.6v8.8L12 20.8 3.6 16.4V7.6Z' }),
        h('path', { key: 'seams', d: 'M3.8 7.8 12 12l8.2-4.2M12 12v8.6' }),
        h('circle', { key: 'dot', cx: 12, cy: 12, r: 1.5, fill: 'currentColor', stroke: 'none', opacity: active ? 1 : 0.7 }),
      )
    }

    function CopyButton(props) {
      const [done, setDone] = React.useState(false)
      const timer = React.useRef(0)

      React.useEffect(
        () => () => {
          if (timer.current) clearTimeout(timer.current)
        },
        [],
      )

      const onCopy = React.useCallback(() => {
        const clipboard = typeof navigator === 'undefined' ? null : navigator.clipboard
        if (!clipboard || typeof clipboard.writeText !== 'function') return
        clipboard.writeText(props.text).then(
          () => {
            setDone(true)
            if (timer.current) clearTimeout(timer.current)
            timer.current = setTimeout(() => setDone(false), 1400)
          },
          () => {},
        )
      }, [props.text])

      return h(
        'button',
        {
          type: 'button',
          className: 'apl-btn',
          style: Object.assign(buttonStyle(props.disabled), {
            color: done ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-label-secondary)',
          }),
          disabled: props.disabled,
          onClick: onCopy,
          title: props.label,
          'aria-label': props.label,
        },
        done ? props.copied : props.label,
      )
    }

    function PanelPage() {
      const { t } = useText()

      const [root, setRoot] = React.useState('')
      const [apks, setApks] = React.useState([])
      const [truncated, setTruncated] = React.useState(false)
      const [selected, setSelected] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [status, setStatus] = React.useState(null)
      const [scanned, setScanned] = React.useState(false)

      const describe = (error) => String((error && error.message) || error)

      const scan = async () => {
        setBusy(true)
        try {
          const info = await request({ op: 'info' })
          setRoot(info.root || '')
          const result = await request({ op: 'scan' })
          setApks(result.apks || [])
          setTruncated(!!result.truncated)
          setScanned(true)
          setStatus(null)
          setSelected((current) => {
            if (!current) return null
            return (result.apks || []).some((item) => item.path === current) ? current : null
          })
        } catch (error) {
          setStatus({ tone: 'error', text: describe(error) })
        } finally {
          setBusy(false)
        }
      }

      React.useEffect(() => {
        void scan()
      }, [])

      const appendNote = async () => {
        if (!selected) {
          setStatus({ tone: 'error', text: t('needApk') })
          return
        }
        setBusy(true)
        try {
          const record = '## ' + stamp() + ' — ' + selected + '\n- next: workspace_open temporary=false\n- call: ' + openCall(selected)
          const result = await request({ op: 'note', content: record })
          setStatus({ tone: 'ok', text: t('noteSaved') + ' · ' + String(result.size) + ' ' + t('chars') })
        } catch (error) {
          setStatus({ tone: 'error', text: describe(error) })
        } finally {
          setBusy(false)
        }
      }

      const statusText = status && status.text ? status.text : ''
      const statusTone = status && status.tone ? status.tone : 'idle'

      return h(
        'div',
        { style: style.page },
        h('style', { key: 'css' }, STYLE_TAG),
        h(
          'div',
          { style: style.column, key: 'column' },
          h(
            'div',
            { style: style.header, key: 'header' },
            h('h1', { style: style.title }, t('title')),
            h('p', { style: style.subtitle }, t('subtitle')),
            root
              ? h(
                  'div',
                  { style: style.rootRow },
                  h('span', { style: style.rootLabel }, t('root')),
                  h('code', { style: style.rootPath, title: root }, root),
                )
              : null,
          ),
          h(
            'section',
            { style: style.card, key: 'list' },
            h(
              'div',
              { style: style.cardHead },
              h('div', { style: style.cardTitle }, scanned ? apks.length + ' ' + t('count') : t('selectHint')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'apl-btn',
                  style: buttonStyle(busy),
                  disabled: busy,
                  onClick: () => void scan(),
                },
                busy ? t('scanning') : t('scan'),
              ),
            ),
            apks.length === 0
              ? h('div', { style: style.muted }, scanned ? t('empty') : t('selectHint'))
              : h(
                  'div',
                  { style: style.list },
                  ...apks.map((apk) =>
                    h(
                      'button',
                      {
                        key: apk.path,
                        type: 'button',
                        className: 'apl-row',
                        style: style.entry(apk.path === selected),
                        onClick: () => setSelected(apk.path),
                      },
                      h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, apk.path),
                      h('span', { style: style.meta }, formatSize(apk.size)),
                    ),
                  ),
                ),
            truncated ? h('div', { style: style.muted }, t('truncated')) : null,
          ),
          h(
            'section',
            { style: style.card, key: 'call' },
            h(
              'div',
              { style: style.cardHead },
              h('div', { style: style.cardTitle }, t('callTitle')),
              h(CopyButton, {
                text: selected ? openCall(selected) : '',
                label: t('copy'),
                copied: t('copied'),
                disabled: !selected,
              }),
            ),
            h('pre', { style: style.pre }, selected ? openCall(selected) : t('selectHint')),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' } },
              h('div', { style: style.status(statusTone) }, statusText),
              h(
                'button',
                {
                  type: 'button',
                  className: 'apl-btn',
                  style: buttonStyle(busy || !selected),
                  disabled: busy || !selected,
                  onClick: () => void appendNote(),
                },
                t('note'),
              ),
            ),
          ),
          h(
            'section',
            { style: style.card, key: 'stages' },
            h(
              'div',
              { style: style.cardHead },
              h('div', { style: style.cardTitle }, t('stagesTitle')),
              h(CopyButton, { text: t('stages'), label: t('copy'), copied: t('copied') }),
            ),
            h('pre', { style: style.pre }, t('stages')),
          ),
          h('p', { style: style.footnote, key: 'note' }, t('footnote')),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        localeRef.service = ctx.get('locale') || null

        ctx.effect(() =>
          ctx.slots.inject('sidebar.panellist', () =>
            ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 30, label: navLabel }, PanelIcon),
          ),
        )

        ctx.effect(() =>
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, PanelPage)),
        )
      },
    }
  },
})
