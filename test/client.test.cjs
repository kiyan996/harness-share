'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')

test('客户端同一会话可连续接收两次 ZIP 草稿且绝不自动提交', async (t) => {
  const errorLogs = []
  t.mock.method(console, 'error', (...args) => { errorLogs.push(args) })
  let definition
  const sessionValues = new Map()
  global.window = {
    __harnessShareDesktop: true,
    crypto: { randomUUID: () => 'test-client' },
    localStorage: { getItem: (key) => sessionValues.get(key) || null, setItem: (key, value) => sessionValues.set(key, value) },
    __ModuleLoader__: { load(value) { definition = value } },
  }
  require('../client.js')
  assert.equal(definition.id, require('../package.json').name)
  const React = {
    createElement: (...args) => args,
    useState: (value) => [value, () => {}],
    useRef: (value) => ({ current: value }),
    useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
  }
  const plugin = definition.factory((id) => { assert.equal(id, 'react'); return React })
  assert.deepEqual(plugin.inject, ['remote', 'uiWorkspace', 'sessions', 'slots'])

  let addedHandler
  let cleanup
  const opened = []
  const created = []
  const attached = []
  const drafts = []
 const completed = []
  const completionAttempts = []
  const claimed = []
  const fileActions = []
  const focused = []
  const reconcileWaiters = []
  let secondCompleteFailures = 3
 let slotName = ''
  let attachmentComponent
  let submitCalled = false
  let releasedAttachments = 0
  let failNextUsing = false
  let draft = {
    sessionId: 'session-share', requestId: 'request-share', title: '📎 chat.zip', text: '', sourceApp: '微信',
    files: [{ name: 'chat.zip', mimeType: 'application/zip', size: 14 }],
  }
  const emitReconcile = async () => {
    for (let attempt = 0; attempt < 50 && reconcileWaiters.length === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(reconcileWaiters.length > 0, true, 'reconcile loop must be waiting')
    reconcileWaiters.shift()(new Response(JSON.stringify({ drafts: [draft] })))
  }
  global.fetch = async (input, init = {}) => {
    const url = new URL(String(input), 'http://local')
    if (url.pathname === '/api/harness-share/pending') {
      const sessionId = url.searchParams.get('sessionId')
      if (!sessionId && Number(url.searchParams.get('wait')) > 0) {
        return new Promise((resolve, reject) => {
          reconcileWaiters.push(resolve)
          init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        })
      }
      return new Response(JSON.stringify(sessionId ? { draft: sessionId === draft.sessionId ? draft : null } : { drafts: [] }))
    }
    if (url.pathname === '/api/harness-share/claim') {
      const body = JSON.parse(init.body)
      claimed.push(body)
      return new Response(JSON.stringify({ ok: true }))
    }
   if (url.pathname === '/api/harness-share/release') {
     return new Response(JSON.stringify({ ok: true }))
   }
    if (url.pathname === '/api/harness-share/file-action') {
      fileActions.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ ok: true }))
    }
    if (url.pathname === '/api/harness-share/file') {
      assert.equal(url.searchParams.get('sessionId'), draft.sessionId)
      assert.equal(url.searchParams.get('requestId'), draft.requestId)
      assert.equal(url.searchParams.get('index'), '0')
      assert.equal(url.searchParams.get('clientId'), 'test-client')
      const bytes = draft.requestId === 'request-share-2' ? 'ZIP-DRAFT-BYTES-2' : 'ZIP-DRAFT-BYTES'
      return new Response(Buffer.from(bytes), { headers: { 'content-type': 'application/zip' } })
    }
    if (url.pathname === '/api/harness-share/complete') {
      assert.equal(init.method, 'POST')
      const body = JSON.parse(init.body)
      assert.equal(body.clientId, 'test-client')
      completionAttempts.push(body)
      if (body.requestId === 'request-share-2' && secondCompleteFailures > 0) {
        secondCompleteFailures -= 1
        return new Response(JSON.stringify({ error: 'temporary completion failure' }), { status: 500 })
      }
      completed.push(body)
      return new Response(JSON.stringify({ ok: true }))
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  const conversation = {
    createDrafts(sessionId, files, uploadImages) {
      created.push({ sessionId, files, uploadImages })
      return [{ id: `draft-attachment-${created.length}` }]
    },
    releaseDraftAttachments() { releasedAttachments += 1 },
    input: {
      for(actx) {
        assert.equal(actx.sessionId, draft.sessionId)
        return {
          focus() { focused.push('composer') },
          setDraft(text) { drafts.push(text) },
          addAttachments(ids) { attached.push(ids) },
          submit() { submitCalled = true },
        }
      },
    },
  }
  const ctx = {
    remote: { $on(name, handler) { if (name === 'api-session/added') addedHandler = handler; return () => {} } },
    get(name) {
      if (name !== 'conversation') return undefined
      return conversation
    },
    uiWorkspace: { openSession(id) { opened.push(id) } },
    slots: {
      inject(name, operation) { assert.equal(name, 'conversation.input.dock'); return operation() },
      register(options, component) { slotName = options.name; attachmentComponent = component; assert.equal(typeof component, 'function'); return () => {} },
    },
    sessions: {
      async using(sessionId, options, operation) {
        assert.equal(sessionId, draft.sessionId)
        assert.deepEqual(options, { source: 'gateway' })
        if (failNextUsing) {
          failNextUsing = false
          throw new Error('stale session')
        }
        const binding = { ctx: { sessionId } }
        const reference = { sessionId, binding, ready: Promise.resolve(binding), release() {} }
        await reference.ready
        try { return await operation(reference) } finally { reference.release() }
      },
    },
    effect(fn) { cleanup = fn(); return cleanup },
  }
 plugin.apply(ctx)
 assert.equal(typeof addedHandler, 'function')
  addedHandler({ sessionId: 'session-share' })
  addedHandler({ sessionId: 'session-share' })
  for (let attempt = 0; attempt < 50 && opened.length === 0; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
 assert.equal(created.length, 1)
  assert.equal(claimed.length, 1)
 assert.equal(created[0].sessionId, 'session-share')
  assert.equal(created[0].uploadImages, false)
  assert.equal(created[0].files.length, 1)
  assert.equal(created[0].files[0].name, 'chat.zip')
  assert.equal(created[0].files[0].type, 'application/zip')
  assert.equal(Buffer.from(await created[0].files[0].arrayBuffer()).toString(), 'ZIP-DRAFT-BYTES')
  assert.deepEqual(attached, [['draft-attachment-1']])
  assert.deepEqual(opened, ['session-share'])
  assert.deepEqual(completed.map((body) => body.requestId), ['request-share'])
  assert.equal(slotName, 'conversation.input.dock')
 assert.equal(drafts.length, 0)
 assert.equal(submitCalled, false)
  assert.equal(typeof attachmentComponent, 'function')
  draft = {
    ...draft,
    requestId: 'request-share-2', title: '📎 chat.zip',
    files: [{ name: 'chat.zip', mimeType: 'application/zip', size: 16 }],
  }
  addedHandler({ sessionId: 'session-share' })
  for (let attempt = 0; attempt < 50 && created.length < 2; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal(created.length, 2, '同一会话的第二个 requestId 不得被第一次的完成状态去重')
  assert.equal(claimed.length, 2)
  assert.equal(created[1].files[0].name, 'chat.zip')
  assert.equal(Buffer.from(await created[1].files[0].arrayBuffer()).toString(), 'ZIP-DRAFT-BYTES-2')
  assert.deepEqual(attached, [['draft-attachment-1'], ['draft-attachment-2']])
  assert.deepEqual(opened, ['session-share', 'session-share'])
  for (let attempt = 0; attempt < 50 && completionAttempts.filter((body) => body.requestId === 'request-share-2').length < 1; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.deepEqual(completed.map((body) => body.requestId), ['request-share'])
  addedHandler({ sessionId: 'session-share' })
  for (let attempt = 0; attempt < 50 && completionAttempts.filter((body) => body.requestId === 'request-share-2').length < 2; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.deepEqual(completed.map((body) => body.requestId), ['request-share'])
  assert.equal(claimed.length, 3)
  for (let attempt = 0; attempt < 50 && errorLogs.filter((args) => String(args[0]).includes('建立分享草稿失败')).length < 2; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  await emitReconcile()
  for (let attempt = 0; attempt < 50 && completionAttempts.filter((body) => body.requestId === 'request-share-2').length < 3; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal(completionAttempts.filter((body) => body.requestId === 'request-share-2').length, 3, '带 requestId 的入口必须实际执行第三次完成尝试')
  assert.equal(secondCompleteFailures, 0)
  assert.equal(errorLogs.some((args) => String(args[0]).includes('确认分享草稿失败')), true, '连续失败必须走可记录的失败分支')
  assert.deepEqual(completed.map((body) => body.requestId), ['request-share'])
  await emitReconcile()
  for (let attempt = 0; attempt < 50 && completed.length < 2; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal(created.length, 2, '重试完成确认不得重复建立或挂接附件')
  assert.equal(claimed.length, 3)
  assert.deepEqual(attached, [['draft-attachment-1'], ['draft-attachment-2']])
  assert.deepEqual(opened, ['session-share', 'session-share'])
  assert.deepEqual(completed.map((body) => body.requestId), ['request-share', 'request-share-2'])
  assert.equal(submitCalled, false)
  const actionTree = attachmentComponent({ sessionId: 'session-share' })
  const firstActionRow = actionTree[3][0]
  const secondActionRow = actionTree[3][1]
  assert.equal(firstActionRow[2][2], 'chat.zip')
  assert.equal(firstActionRow[3][2], '（1）')
  assert.equal(secondActionRow[3][2], '（2）')
  assert.equal(firstActionRow[2][1].title, '打开 chat.zip（1）')
  assert.equal(secondActionRow[4][1].title, '在 Finder 中显示 chat.zip（2）')
  assert.equal(firstActionRow[5][1]['aria-label'], '关闭分享快捷卡 chat.zip（1），不删除输入框附件')
  assert.equal(firstActionRow[5][1].style.width, '24px')
  assert.equal(firstActionRow[5][1].style.height, '24px')
  firstActionRow[5][1].ref({ focus() { focused.push('close-1') } })
  secondActionRow[5][1].ref({ focus() { focused.push('close-2') } })
  await firstActionRow[2][1].onClick()
  await secondActionRow[4][1].onClick()
  assert.deepEqual(fileActions.map(({ sessionId, requestId, index, action, clientId }) => ({ sessionId, requestId, index, action, clientId })), [
    { sessionId: 'session-share', requestId: 'request-share', index: 0, action: 'open', clientId: 'test-client' },
    { sessionId: 'session-share', requestId: 'request-share-2', index: 0, action: 'reveal', clientId: 'test-client' },
  ])
  firstActionRow[5][1].onClick()
  assert.equal(focused.at(-1), 'close-2', '关闭前序卡后焦点移到下一张卡')
  const afterFirstDismiss = attachmentComponent({ sessionId: 'session-share' })
  assert.equal(afterFirstDismiss[3].length, 1)
  assert.equal(afterFirstDismiss[3][0][3][2], '（2）', '关闭第一张后第二张仍保留原序号')
  assert.equal(attached.length, 2)
  assert.equal(releasedAttachments, 0)
  draft = {
    ...draft,
    requestId: 'request-share-3', title: '📎 chat.zip',
    files: [{ name: 'chat.zip', mimeType: 'application/zip', size: 16 }],
  }
  addedHandler({ sessionId: 'session-share' })
  for (let attempt = 0; attempt < 50 && created.length < 3; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal(created.length, 3)
  for (let attempt = 0; attempt < 50 && !completed.some((body) => body.requestId === 'request-share-3'); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal(completed.some((body) => body.requestId === 'request-share-3'), true)
  const afterThirdShare = attachmentComponent({ sessionId: 'session-share' })
  assert.deepEqual(afterThirdShare[3].map((row) => row[3][2]), ['（2）', '（3）'])
  assert.equal(afterThirdShare[3][0][3][1].style.whiteSpace, 'nowrap', '序号独立于可省略的长文件名')
  afterThirdShare[3][0][5][1].ref({ focus() { focused.push('close-2') } })
  afterThirdShare[3][1][5][1].ref({ focus() { focused.push('close-3') } })
  afterThirdShare[3][0][5][1].onClick()
  assert.equal(focused.at(-1), 'close-3')
  const afterSecondDismiss = attachmentComponent({ sessionId: 'session-share' })
  assert.equal(afterSecondDismiss[3].length, 1)
  assert.equal(afterSecondDismiss[3][0][3][2], '（3）')
  afterSecondDismiss[3][0][5][1].onClick()
  for (let attempt = 0; attempt < 20 && focused.at(-1) !== 'composer'; attempt += 1) await Promise.resolve()
  assert.equal(focused.at(-1), 'composer', '全部关闭后焦点回到 Composer')
  assert.equal(attachmentComponent({ sessionId: 'session-share' }), null)
  assert.equal(attached.length, 3)
  assert.equal(releasedAttachments, 0, '关闭快捷卡不得释放 Composer 原生附件')
  assert.equal(submitCalled, false)
  draft = {
    ...draft,
    requestId: 'request-share-4', title: '📎 chat.zip',
    files: [{ name: 'chat.zip', mimeType: 'application/zip', size: 16 }],
  }
  addedHandler({ sessionId: 'session-share' })
  for (let attempt = 0; attempt < 50 && !completed.some((body) => body.requestId === 'request-share-4'); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  const staleTree = attachmentComponent({ sessionId: 'session-share' })
  failNextUsing = true
  assert.doesNotThrow(() => staleTree[3][0][5][1].onClick(), '失效会话的焦点恢复不得阻断快捷卡关闭')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(failNextUsing, false)
  assert.equal(attachmentComponent({ sessionId: 'session-share' }), null)
  assert.equal(attached.length, 4)
  assert.equal(releasedAttachments, 0)
  assert.equal(submitCalled, false)
 cleanup()
  delete global.fetch
 delete global.window
})

test('普通或远程浏览器不注册分享动作也不读取草稿', () => {
  let definition
  global.window = {
    location: { protocol: 'https:' },
    navigator: { userAgent: 'Mozilla/5.0' },
    __ModuleLoader__: { load(value) { definition = value } },
  }
  delete require.cache[require.resolve('../client.js')]
  require('../client.js')
  const React = { createElement: () => null }
  const plugin = definition.factory(() => React)
  assert.equal(plugin.apply({}), undefined)
  delete global.window
})
