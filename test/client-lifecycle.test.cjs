'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')

function setupClient(t, fetchImpl, conversation, clientId = 'test-client', storedClientId = '') {
  let definition
  let addedHandler
  let dispose
 const sessionValues = new Map()
  if (storedClientId) sessionValues.set('dsh.harness-share.client-id.v1', storedClientId)
  const opened = []
  global.window = {
    __harnessShareDesktop: true,
    crypto: { randomUUID: () => clientId },
    sessionStorage: { getItem: (key) => sessionValues.get(key) || null, setItem: (key, value) => sessionValues.set(key, value) },
    __ModuleLoader__: { load(value) { definition = value } },
  }
  global.fetch = fetchImpl
  delete require.cache[require.resolve('../client.js')]
  require('../client.js')
  const React = {
    createElement: (...args) => args,
    useState: (value) => [value, () => {}],
    useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
  }
  const plugin = definition.factory(() => React)
  const ctx = {
    remote: { $on(name, handler) { if (name === 'api-session/added') addedHandler = handler; return () => {} } },
    get(name) { return name === 'conversation' ? conversation : undefined },
    uiWorkspace: { openSession(id) { opened.push(id) } },
    slots: {
      inject(name, operation) { return operation() },
      register() { return () => {} },
    },
    sessions: { async using(sessionId, options, operation) {
      const binding = { ctx: { sessionId } }
      const reference = { sessionId, binding, ready: Promise.resolve(binding), release() {} }
      await reference.ready
      try { return await operation(reference) } finally { reference.release() }
    } },
    effect(fn) { dispose = fn(); return dispose },
  }
  plugin.apply(ctx)
  const cleanup = () => { if (dispose) { dispose(); dispose = undefined } }
  t.after(() => { cleanup(); delete global.fetch; delete global.window })
  return { emit: (summary) => addedHandler(summary), opened, cleanup }
}

test('输入框拒绝附件时释放草稿并保留 pending，绝不 complete', async (t) => {
  const draft = {
    sessionId: 'blocked-session', requestId: 'blocked-request', title: '附件', text: '不得丢失',
    files: [{ name: 'chat.zip', mimeType: 'application/zip', size: 14 }],
  }
  const completed = []
  const releasedClaims = []
  const releasedDrafts = []
  const setTexts = []
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input), 'http://local')
    if (url.pathname === '/api/harness-share/pending') {
      const sessionId = url.searchParams.get('sessionId')
      if (!sessionId && Number(url.searchParams.get('wait')) > 0) {
        return new Promise((resolve, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
      }
      return new Response(JSON.stringify(sessionId ? { draft } : { drafts: [] }))
    }
    if (url.pathname === '/api/harness-share/claim') return new Response(JSON.stringify({ ok: true }))
    if (url.pathname === '/api/harness-share/file') return new Response(Buffer.from('ZIP-DRAFT-BYTES'))
    if (url.pathname === '/api/harness-share/release') {
      releasedClaims.push(JSON.parse(init.body).sessionId)
      return new Response(JSON.stringify({ ok: true }))
    }
    if (url.pathname === '/api/harness-share/complete') { completed.push(JSON.parse(init.body).sessionId); return new Response(JSON.stringify({ ok: true })) }
    throw new Error(`unexpected fetch ${url}`)
  }
  const conversation = {
    createDrafts() { return [{ id: 'blocked-draft' }] },
    releaseDraftAttachments(drafts) { releasedDrafts.push(drafts.map((item) => item.id)) },
    input: { for() { return {
      addAttachments() { return false },
      setDraft(text) { setTexts.push(text) },
    } } },
  }
  const client = setupClient(t, fetchImpl, conversation)
  client.emit({ sessionId: draft.sessionId })
  for (let attempt = 0; attempt < 50 && releasedDrafts.length === 0; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(releasedDrafts, [['blocked-draft']])
  assert.deepEqual(releasedClaims, [draft.sessionId])
  assert.deepEqual(completed, [])
  assert.deepEqual(client.opened, [])
  assert.deepEqual(setTexts, [])
})

test('输入作用域解析失败时释放草稿并保留 pending', async (t) => {
  const draft = {
    sessionId: 'resolver-failure-session', requestId: 'resolver-failure-request', title: '附件', text: '',
    files: [{ name: 'resolver.zip', mimeType: 'application/zip', size: 14 }],
  }
  const completed = []
  const releasedClaims = []
  const releasedDrafts = []
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input), 'http://local')
    if (url.pathname === '/api/harness-share/pending') {
      const sessionId = url.searchParams.get('sessionId')
      if (!sessionId && Number(url.searchParams.get('wait')) > 0) {
        return new Promise((resolve, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
      }
      return new Response(JSON.stringify(sessionId ? { draft } : { drafts: [] }))
    }
    if (url.pathname === '/api/harness-share/claim') return new Response(JSON.stringify({ ok: true }))
    if (url.pathname === '/api/harness-share/file') return new Response(Buffer.from('ZIP-DRAFT-BYTES'))
    if (url.pathname === '/api/harness-share/release') {
      releasedClaims.push(JSON.parse(init.body).sessionId)
      return new Response(JSON.stringify({ ok: true }))
    }
    if (url.pathname === '/api/harness-share/complete') { completed.push(JSON.parse(init.body).sessionId); return new Response(JSON.stringify({ ok: true })) }
    throw new Error(`unexpected fetch ${url}`)
  }
  const conversation = {
    createDrafts() { return [{ id: 'resolver-failure-draft' }] },
    releaseDraftAttachments(drafts) { releasedDrafts.push(drafts.map((item) => item.id)) },
    input: { for() { throw new Error('retained session scope unavailable') } },
  }
  const client = setupClient(t, fetchImpl, conversation)
  client.emit({ sessionId: draft.sessionId })
  for (let attempt = 0; attempt < 50 && (releasedDrafts.length === 0 || releasedClaims.length === 0); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.deepEqual(releasedDrafts, [['resolver-failure-draft']])
  assert.deepEqual(releasedClaims, [draft.sessionId])
  assert.deepEqual(completed, [])
  assert.deepEqual(client.opened, [])
})

test('大附件读取超过六十秒时仍周期续租同一 clientId', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] })
  const claims = []
  let fileStarted = false
  const draft = {
    sessionId: 'slow-session', requestId: 'slow-request', title: '大附件', text: '',
    files: [{ name: 'large.zip', mimeType: 'application/zip', size: 1024 }],
  }
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input), 'http://local')
    if (url.pathname === '/api/harness-share/pending') {
      const sessionId = url.searchParams.get('sessionId')
      if (!sessionId && Number(url.searchParams.get('wait')) > 0) {
        return new Promise((resolve, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
      }
      return new Response(JSON.stringify(sessionId ? { draft } : { drafts: [] }))
    }
    if (url.pathname === '/api/harness-share/claim') {
      claims.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ ok: true }))
    }
    if (url.pathname === '/api/harness-share/file') { fileStarted = true; return new Promise(() => {}) }
    throw new Error(`unexpected fetch ${url}`)
  }
  const conversation = { createDrafts() { return [] }, input: { for() { return {} } } }
  const client = setupClient(t, fetchImpl, conversation)
  client.emit({ sessionId: draft.sessionId })
  for (let attempt = 0; attempt < 30 && !fileStarted; attempt += 1) await Promise.resolve()
  assert.equal(fileStarted, true)
  assert.equal(claims.length, 1)
  t.mock.timers.tick(61000)
  for (let attempt = 0; attempt < 10; attempt += 1) await Promise.resolve()
  assert.ok(claims.length >= 4, '初始认领后，20/40/60 秒应分别续租')
  assert.ok(claims.every((item) => item.clientId === 'test-client' && item.sessionId === draft.sessionId))
 client.cleanup()
})

test('复制标签页带入相同 sessionStorage 时也生成不同认领 ID', async (t) => {
  const claims = []
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input), 'http://local')
    if (url.pathname === '/api/harness-share/claim') {
      claims.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ ok: true }))
    }
    if (url.pathname === '/api/harness-share/pending') {
      const sessionId = url.searchParams.get('sessionId')
      if (!sessionId) {
        return new Promise((resolve, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
      }
      return new Response(JSON.stringify({ draft: null }))
    }
    if (url.pathname === '/api/harness-share/release') return new Response(JSON.stringify({ ok: true }))
    throw new Error(`unexpected fetch ${url}`)
  }
  const conversation = { createDrafts() { return [] }, input: { for() { return {} } } }
  const first = setupClient(t, fetchImpl, conversation, 'render-a', 'duplicated-client')
  const second = setupClient(t, fetchImpl, conversation, 'render-b', 'duplicated-client')
  first.emit({ sessionId: 'duplicated-session' })
  second.emit({ sessionId: 'duplicated-session' })
  for (let attempt = 0; attempt < 30 && claims.length < 2; attempt += 1) await Promise.resolve()
  assert.deepEqual(new Set(claims.map((item) => item.clientId)), new Set(['render-a', 'render-b']))
  assert.equal(claims.some((item) => item.clientId === 'duplicated-client'), false)
  first.cleanup()
  second.cleanup()
})
