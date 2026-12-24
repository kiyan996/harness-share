// Build a real Harness composer draft. This module never calls prompt, submit,
// sendSession, or any project-routing API: the user decides what to ask and when.
window.__ModuleLoader__.load({
  id: 'dsh-harness-share',
  factory(require) {
    const React = require('react')
    const h = React.createElement

   return {
     inject: ['remote', 'uiWorkspace', 'sessions', 'slots'],
     apply(ctx) {
        const desktopClient = window.__harnessShareDesktop === true
          || window.location?.protocol === 'dsh-app:'
          || /Electron\//i.test(window.navigator?.userAgent || '')
          || Boolean(window.process?.versions?.electron)
        if (!desktopClient) return
        // A duplicated tab also duplicates sessionStorage. Generate one identifier
        // per renderer and share it between draft hydration and attachment actions.
        const clientId = window.crypto?.randomUUID?.() || `client-${Date.now()}-${Math.random()}`
       let persisted = {}
       try { persisted = JSON.parse(window.localStorage?.getItem('dsh.harness-share.files.v1') || '{}') } catch {}
        const sharedBySession = new Map(Object.entries(persisted))
        const FILE_ACTION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
        const persistSharedFiles = () => {
          try { window.localStorage?.setItem('dsh.harness-share.files.v1', JSON.stringify(Object.fromEntries(sharedBySession))) } catch {}
        }
        const pruneSharedFiles = () => {
          const now = Date.now()
          for (const [sessionId, value] of sharedBySession) {
            const sequences = new Map()
            const files = (Array.isArray(value) ? value : []).filter((file) => file && typeof file === 'object').map((file) => {
              const previous = sequences.get(file.name) || 0
              const sequence = Number.isInteger(file.sequence) && file.sequence > 0 ? file.sequence : previous + 1
              sequences.set(file.name, Math.max(previous, sequence))
              return {
                ...file,
                sequence,
                storedAt: Number.isFinite(file.storedAt) ? file.storedAt : now,
              }
            }).filter((file) => now - file.storedAt <= FILE_ACTION_RETENTION_MS)
            if (files.length) sharedBySession.set(sessionId, files)
            else sharedBySession.delete(sessionId)
          }
          persistSharedFiles()
        }
        pruneSharedFiles()
       const storeListeners = new Set()
        const notifyStore = () => { for (const listener of storeListeners) listener() }
        const subscribeStore = (listener) => { storeListeners.add(listener); return () => storeListeners.delete(listener) }
       const setSharedFiles = (sessionId, files) => {
         sharedBySession.set(sessionId, files)
          pruneSharedFiles()
         notifyStore()
        }
         const emptyFiles = []
         const actionKey = (file) => file.attachmentId || `${file.requestId}:${file.index}`

        function ShareAttachmentActions(props) {
          const [status, setStatus] = React.useState({ key: '', text: '' })
          const closeButtons = React.useRef(new Map())
          const files = React.useSyncExternalStore(
            subscribeStore,
            () => sharedBySession.get(props.sessionId) || emptyFiles,
            () => emptyFiles,
          )
          if (files.length === 0) return null
          const run = async (file, action) => {
            const key = actionKey(file)
            setStatus({ key, text: action === 'open' ? '正在打开…' : '正在 Finder 中显示…' })
            try {
              const response = await fetch('/api/harness-share/file-action', {
               method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ sessionId: file.sessionId, requestId: file.requestId, index: file.index, action, clientId }),
             })
              if (!response.ok) throw new Error(`HTTP ${response.status}`)
              setStatus((current) => current.key === key ? { key: '', text: '' } : current)
            } catch (error) {
              setStatus({ key, text: `操作失败：${error.message}` })
            }
          }
          const dismiss = (file) => {
            const key = actionKey(file)
            const current = sharedBySession.get(props.sessionId) || []
            const fileIndex = current.findIndex((item) => actionKey(item) === key)
            const remaining = current.filter((item) => actionKey(item) !== key)
            const focusTarget = remaining[Math.min(Math.max(fileIndex, 0), remaining.length - 1)]
            if (focusTarget) closeButtons.current.get(actionKey(focusTarget))?.focus()
            else {
              // Use the declared SessionInputResolver contract inside a retained
              // session scope. A stale session must not block card dismissal.
              void Promise.resolve(ctx.sessions?.using?.(props.sessionId, { source: 'gateway' }, (reference) => {
                ctx.get('conversation')?.input?.for?.(reference.binding.ctx)?.focus?.()
              })).catch(() => {})
            }
            setSharedFiles(props.sessionId, remaining)
            setStatus((currentStatus) => currentStatus.key === key ? { key: '', text: '' } : currentStatus)
          }
          return h('div', {
            'data-harness-share-actions': true,
            style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', padding: '4px 10px', fontSize: '12px' },
          },
            h('span', { style: { opacity: 0.65 } }, '分享附件'),
            files.map((file, fileIndex) => {
              const sequence = Number.isInteger(file.sequence) && file.sequence > 0 ? file.sequence : fileIndex + 1
              const hasSameName = files.some((other, otherIndex) => otherIndex !== fileIndex && other.name === file.name)
              const displayName = sequence > 1 || hasSameName ? `${file.name}（${sequence}）` : file.name
              return h('span', {
                key: actionKey(file),
                style: { display: 'inline-flex', alignItems: 'flex-start', gap: '4px', border: '1px solid rgba(127,127,127,.25)', borderRadius: '6px', padding: '2px 5px' },
              },
                h('button', {
                  type: 'button', title: `打开 ${displayName}`, 'aria-label': `打开 ${displayName}`, onClick: () => run(file, 'open'),
                  style: { border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', padding: '2px 4px', maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                }, file.name),
                sequence > 1 || hasSameName ? h('span', {
                  'aria-hidden': true,
                  style: { flex: '0 0 auto', whiteSpace: 'nowrap', opacity: 0.75 },
                }, `（${sequence}）`) : null,
                h('button', {
                  type: 'button', title: `在 Finder 中显示 ${displayName}`, 'aria-label': `在 Finder 中显示 ${displayName}`, onClick: () => run(file, 'reveal'),
                  style: { border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', padding: '2px 4px', opacity: 0.7 },
                }, 'Finder'),
                h('button', {
                  type: 'button', title: '关闭分享快捷卡（不删除输入框附件）', 'aria-label': `关闭分享快捷卡 ${displayName}，不删除输入框附件`, onClick: () => dismiss(file),
                  ref: (node) => {
                    if (node) closeButtons.current.set(actionKey(file), node)
                    else closeButtons.current.delete(actionKey(file))
                  },
                  onFocus: (event) => { event.currentTarget.style.outline = '2px solid currentColor'; event.currentTarget.style.outlineOffset = '1px' },
                  onBlur: (event) => { event.currentTarget.style.outline = '' },
                  style: { border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', width: '24px', height: '24px', flex: '0 0 24px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, marginTop: '-4px', marginRight: '-4px', fontSize: '15px', lineHeight: '16px', opacity: 0.7 },
                }, '×'),
              )
            }),
            status.text && files.some((file) => actionKey(file) === status.key)
              ? h('span', { role: 'status', style: { opacity: 0.65 } }, status.text) : null,
          )
        }

        // The hero/new-session composer does not render conversation.composer.dock;
        // input.dock is present in both hero and resident composer variants.
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'harness-share-file-actions', order: 20,
        }, ShareAttachmentActions))

        ctx.effect(() => {
          const active = new Set()
          const hydrated = new Set()
          const rememberHydrated = (requestId) => {
            if (!requestId) return
            hydrated.add(requestId)
            if (hydrated.size > 100) hydrated.delete(hydrated.values().next().value)
          }
         const timers = new Set()
          const heartbeats = new Set()
         const reconcileController = new AbortController()
          let disposed = false

          const delay = (ms) => new Promise((resolve) => {
            const timer = setTimeout(() => { timers.delete(timer); resolve() }, ms)
            timers.add(timer)
          })

          const readDraft = async (sessionId, waitMs = 0, signal) => {
            const query = new URLSearchParams({ clientId })
            if (sessionId) query.set('sessionId', sessionId)
            if (waitMs) query.set('wait', String(waitMs))
            const response = await fetch(`/api/harness-share/pending?${query}`, { cache: 'no-store', signal })
            if (!response.ok) throw new Error(`读取分享草稿失败：HTTP ${response.status}`)
            return response.json()
          }

          const claim = async (sessionId) => {
            const response = await fetch('/api/harness-share/claim', {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionId, clientId }),
            })
            if (response.status === 409) return false
            if (!response.ok) throw new Error(`认领分享草稿失败：HTTP ${response.status}`)
            return true
          }

          const release = async (sessionId) => {
            try {
              await fetch('/api/harness-share/release', {
                method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ sessionId, clientId }),
              })
            } catch {}
          }

          const completeOnHost = async (sessionId, requestId) => {
            const response = await fetch('/api/harness-share/complete', {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionId, requestId, clientId }),
            })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
          }

          const hydrate = async (sessionId, requestId = '', attempt = 0) => {
            if (!sessionId || active.has(sessionId) || disposed) return
            if (requestId && hydrated.has(requestId)) {
              try { await completeOnHost(sessionId, requestId) } catch (error) { console.error('[harness-share] 确认分享草稿失败', error) }
              return
            }
            active.add(sessionId)
            let currentRequestId = requestId
            let claimHeartbeat
            let claimLost = false
            const assertClaimed = () => {
              if (disposed) throw new Error('分享客户端已卸载，停止当前草稿建立')
              if (claimLost) throw new Error('分享认领已转移，停止当前草稿建立')
            }
           try {
              if (!await claim(sessionId)) return
              claimHeartbeat = setInterval(() => {
                if (disposed || claimLost) return
                void claim(sessionId).then((claimed) => { if (!claimed) claimLost = true }).catch((error) => {
                  console.warn('[harness-share] 分享认领续期失败', error)
                })
              }, 20000)
              heartbeats.add(claimHeartbeat)
              const result = await readDraft(sessionId)
              assertClaimed()
              const draft = result.draft
             if (!draft) {
                if (attempt < 30 && !disposed) {
                  active.delete(sessionId)
                  await delay(100)
                  return hydrate(sessionId, currentRequestId, attempt + 1)
               }
                await release(sessionId)
                return
              }
              currentRequestId = draft.requestId || currentRequestId
              if (currentRequestId && hydrated.has(currentRequestId)) {
                await completeOnHost(sessionId, currentRequestId)
                return
              }
              // Only the claiming desktop renderer can read this pending draft.
              // Completed history is never rehydrated by a later Client.
              const conversation = ctx.get('conversation')
              if (!conversation || typeof conversation.createDrafts !== 'function') {
                throw new Error('当前 Harness 未提供 ConversationController.createDrafts')
              }
              const files = []
              for (let index = 0; index < draft.files.length; index += 1) {
                assertClaimed()
                const meta = draft.files[index]
                const response = await fetch(`/api/harness-share/file?sessionId=${encodeURIComponent(sessionId)}&requestId=${encodeURIComponent(currentRequestId)}&index=${index}&clientId=${encodeURIComponent(clientId)}`, { cache: 'no-store' })
                assertClaimed()
                if (!response.ok) throw new Error(`读取附件 ${meta.name} 失败：HTTP ${response.status}`)
                const bytes = await response.arrayBuffer()
                files.push(new File([bytes], meta.name, { type: meta.mimeType || 'application/octet-stream' }))
              }
              // Hold the Session binding until every attachment is visible.
              await ctx.sessions.using(sessionId, { source: 'gateway' }, async (reference) => {
                const binding = await reference.ready
                assertClaimed()
                const drafts = conversation.createDrafts(sessionId, files, false)
                try {
                  const input = conversation.input?.for?.(binding.ctx)
                  if (!input) throw new Error('当前 Harness 未提供 SessionInputResolver.for')
                  const attachmentIds = drafts.map((item) => item.id)
                  if (input.addAttachments(attachmentIds) === false) {
                    throw new Error('当前输入框不可接收附件，分享仍保留为待处理草稿')
                  }
                  if (draft.text) input.setDraft(draft.text)
                } catch (error) {
                  conversation.releaseDraftAttachments(drafts)
                  throw error
                }
                const previous = sharedBySession.get(sessionId) || []
               setSharedFiles(sessionId, previous.concat(drafts.map((item, index) => ({
                  requestId: draft.requestId, sessionId, index, name: files[index].name, attachmentId: item.id, storedAt: Date.now(),
               }))))
                rememberHydrated(currentRequestId)
                ctx.uiWorkspace.openSession(sessionId)
              })
              assertClaimed()
              await completeOnHost(sessionId, currentRequestId)
            } catch (error) {
              if (!currentRequestId || !hydrated.has(currentRequestId)) await release(sessionId)
              console.error('[harness-share] 建立分享草稿失败', error)
            } finally {
              if (claimHeartbeat) {
                clearInterval(claimHeartbeat)
                heartbeats.delete(claimHeartbeat)
              }
              active.delete(sessionId)
            }
          }

          const reconcileLoop = async () => {
            while (!disposed) {
              try {
                const result = await readDraft(undefined, 15000, reconcileController.signal)
                for (const draft of result.drafts || []) void hydrate(draft.sessionId, draft.requestId)
              } catch (error) {
                if (disposed || error.name === 'AbortError') break
                console.error('[harness-share] 恢复分享草稿失败', error)
                await delay(1000)
              }
            }
          }

          const offAdded = ctx.remote.$on('api-session/added', (summary) => {
            const sessionId = typeof summary === 'string' ? summary : summary?.sessionId ?? summary?.id
            if (sessionId) void hydrate(sessionId)
          })
          void reconcileLoop()

          return () => {
            disposed = true
            reconcileController.abort()
            offAdded()
            for (const heartbeat of heartbeats) clearInterval(heartbeat)
            heartbeats.clear()
            for (const timer of timers) clearTimeout(timer)
            timers.clear()
            active.clear()
            hydrated.clear()
          }
        }, 'harness-share: prepare unsent composer draft')
      },
    }
  },
})
