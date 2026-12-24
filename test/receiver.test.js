'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const temporaryHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-share-test-'))
process.env.HARNESS_SHARE_HOME = temporaryHome
const { ShareReceiver, Config, registerDraftRoutes, validatePayload, materializeActionFile } = require('../index.js')

test('Config implements the DSH standard-schema validation contract', () => {
  const valid = Config['~standard'].validate({})
  assert.equal(valid.issues, undefined)
  assert.equal(valid.value.port, 0)
  assert.equal(valid.value.openAfterShare, true)
  const invalid = Config['~standard'].validate({ port: -1 })
  assert.equal(invalid.issues.length, 1)
})

test('target catalog keeps a legacy-decodable path when DSH omits workspace.path', async () => {
  const ctx = {
    sessionController: {
      async list() { return { items: [{ sessionId: 'session-1', updatedAt: 20, running: false }] } },
    },
    workspaceRegistry: {
      list() { return [{ id: 'workspace-desktop', title: 'Desktop', sessionIds: ['session-1'] }] },
    },
  }
  const result = await ShareReceiver.prototype.listTargets.call({ ctx })
  assert.deepEqual(result, {
    workspaces: [{
      id: 'workspace-desktop', title: 'Desktop', path: '',
      sessions: [{ id: 'session-1', title: '未命名会话', updatedAt: 20, running: false }],
    }],
  })
  const encoded = JSON.parse(JSON.stringify(result))
  assert.equal(encoded.workspaces[0].path, '', '旧原生端需要 path 字段存在且为字符串')
})

test('附件 Open / Finder 使用保留原始名称和扩展名的导出副本', (t) => {
  const actionDir = path.join(temporaryHome, 'incoming', 'action-fixture')
  fs.mkdirSync(actionDir, { recursive: true })
  t.after(() => fs.rmSync(actionDir, { recursive: true, force: true }))
  const longName = `${'长'.repeat(200)}.zip`
  const longA = `${'p'.repeat(250)}1.zip`
  const longB = `${'p'.repeat(250)}2.zip`
  const names = ['a.zip', 'a.zip', 'a（2）.zip', longA, longB, longName, '.', '..']
  const draft = {
    requestId: 'action-fixture-request',
    files: names.map((name, index) => {
      const filePath = path.join(actionDir, `${index + 1}-attachment`)
      fs.writeFileSync(filePath, `ZIP-DRAFT-BYTES-${index}`)
      return { path: filePath, name, mimeType: 'application/zip' }
    }),
  }
  const exported = draft.files.map((file, index) => materializeActionFile(draft, index))
  assert.equal(new Set(exported).size, draft.files.length, '任何名称组合都不得映射到同一导出路径')
  assert.equal(path.basename(exported[0]), 'a.zip')
  assert.equal(path.basename(exported[1]), 'a.zip')
  assert.equal(path.basename(exported[2]), 'a（2）.zip')
  assert.equal(path.basename(path.dirname(exported[0])), '0')
  assert.equal(path.basename(path.dirname(exported[1])), '1')
  assert.equal(path.basename(path.dirname(exported[2])), '2')
  const realActionDir = fs.realpathSync(actionDir)
  for (let index = 0; index < exported.length; index += 1) {
    assert.notEqual(exported[index], draft.files[index].path)
    assert.equal(fs.readFileSync(exported[index], 'utf8'), `ZIP-DRAFT-BYTES-${index}`, `附件 ${index} 的字节不得被其他附件覆盖`)
    assert.ok(exported[index].startsWith(`${realActionDir}${path.sep}`))
  }
  assert.ok(Buffer.byteLength(path.basename(exported[3])) <= 250)
  assert.ok(Buffer.byteLength(path.basename(exported[4])) <= 250)
  assert.ok(exported[5].endsWith('.zip'))
  assert.equal(path.basename(exported[6]), 'shared-file')
  assert.equal(path.basename(exported[7]), 'shared-file')
  assert.equal(fs.existsSync(draft.files[0].path), true, '导出不得移除原暂存附件')

  const symlinkDir = path.join(temporaryHome, 'incoming', 'action-symlink')
  fs.mkdirSync(symlinkDir, { recursive: true })
  t.after(() => fs.rmSync(symlinkDir, { recursive: true, force: true }))
  const symlinkSource = path.join(symlinkDir, '1-attachment')
  fs.writeFileSync(symlinkSource, 'ZIP-DRAFT-BYTES')
  fs.symlinkSync(actionDir, path.join(symlinkDir, 'exports'), 'dir')
  assert.throws(() => materializeActionFile({ files: [{ path: symlinkSource, name: 'chat.zip' }] }, 0), /附件导出目录不安全/)
})

test('HTTP receiver supports project targets and unsent new/existing-session drafts', async (t) => {
  const calls = { create: [], rename: [] }
  const routes = new Map()
  const effects = []
  const ctx = {
    logger: { info() {}, error() {} },
    sessionController: {
      async create(request) { calls.create.push(request); return { sessionId: request.sessionId } },
      async rename(request) { calls.rename.push(request); return { title: request.title, seq: 1 } },
      async prompt() { throw new Error('草稿模式禁止调用 prompt') },
      async list() { return { items: [{ sessionId: 'existing-session', updatedAt: 10, cwd: '/project/a', blank: false }] } },
    },
    fileUploads: { async uploadStream() { throw new Error('Host 不应预先上传草稿附件') } },
    workspaceRegistry: {
      resolveByPath() { return { id: 'workspace-desktop' } },
      get(id) { return { id, path: id === 'workspace-a' ? '/project/a' : '/workspace/Desktop' } },
      list() { return [
        { id: 'workspace-a', title: '项目 A', path: '/project/a', sessionIds: ['existing-session'] },
        { id: 'workspace-desktop', title: 'Desktop', path: '/workspace/Desktop', sessionIds: [] },
      ] },
    },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
    effect(fn) { const dispose = fn(); effects.push(dispose); return dispose },
  }
  const receiver = new ShareReceiver(ctx, Config.parse({ port: 0, openAfterShare: false, readyTimeoutMs: 20 }))
  registerDraftRoutes(ctx, receiver)
  const port = await receiver.listen()
  t.after(async () => {
    await receiver.close()
    fs.rmSync(temporaryHome, { recursive: true, force: true })
  })
  const base = `http://127.0.0.1:${port}`
  const token = JSON.parse(fs.readFileSync(path.join(temporaryHome, 'config.json'), 'utf8')).token
 const authorized = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }

  const healthUnauthorized = await fetch(`${base}/health`)
  assert.equal(healthUnauthorized.status, 401)
  const health = await fetch(`${base}/health`, { headers: authorized })
 assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), {
    ok: true, service: 'harness-share', version: require('../package.json').version, mode: 'draft', pendingDraftCount: 0, completedDraftCount: 0,
  })

  const targets = await fetch(`${base}/v1/targets`, { headers: authorized })
  assert.equal(targets.status, 200)
  const targetBody = await targets.json()
  assert.equal(targetBody.version, 1)
  assert.equal(targetBody.workspaces.length, 2)
  assert.deepEqual(targetBody.workspaces[0].sessions, [{ id: 'existing-session', title: '未命名会话', updatedAt: 10, running: false }])

  const unauthorized = await fetch(`${base}/v1/share`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'secret' }),
  })
  assert.equal(unauthorized.status, 401)
  assert.equal(calls.create.length, 0)

  const textResult = await fetch(`${base}/v1/share`, {
    method: 'POST', headers: authorized,
    body: JSON.stringify({ id: '12345678-abcd', text: '来自微信的一段文字', sourceApp: '微信', workspaceId: 'workspace-desktop' }),
  })
  assert.equal(textResult.status, 200)
  const textBody = await textResult.json()
  assert.equal(textBody.draft, 'pending')
  assert.equal(calls.create.length, 1)
  assert.deepEqual(calls.create[0], { sessionId: textBody.sessionId, workspaceId: 'workspace-desktop' })
  assert.equal(calls.rename.length, 0, '新建会话不得改名：用户来源标题会钉住会话')
  assert.equal(receiver.pendingDrafts.get(textBody.sessionId).text, '来自微信的一段文字')

  const incoming = path.join(temporaryHome, 'incoming', 'test')
  fs.mkdirSync(incoming, { recursive: true })
  const sharedFile = path.join(incoming, 'chat.zip')
  fs.writeFileSync(sharedFile, 'ZIP-DRAFT-BYTES')
  const fileResult = await fetch(`${base}/v1/share`, {
    method: 'POST', headers: authorized,
    body: JSON.stringify({
      id: '87654321-dcba', text: '', files: [{ path: sharedFile, name: 'chat.zip', mimeType: 'application/zip' }],
    }),
  })
  assert.equal(fileResult.status, 200)
  const fileBody = await fileResult.json()
  assert.equal(fileBody.fileCount, 1)
  assert.equal(fileBody.draft, 'pending')

  const pending = await routes.get('/api/harness-share/pending').fetch(new Request(`http://local/api/harness-share/pending?sessionId=${fileBody.sessionId}&clientId=test-client`))
  const pendingBody = await pending.json()
  assert.equal(pendingBody.draft.files[0].name, 'chat.zip')
  const longName = `${'长'.repeat(200)}.zip`
  const normalized = validatePayload({ text: '', files: [{ path: sharedFile, name: longName, mimeType: 'application/zip' }] })
  assert.equal(normalized.files[0].name, longName, 'Host 不得截断 macOS 允许的长显示名')
  assert.equal(pendingBody.draft.files[0].size, 15)
  assert.equal(JSON.stringify(pendingBody).includes(temporaryHome), false, '浏览器元数据不得暴露本机路径')

  const claim = await routes.get('/api/harness-share/claim').fetch(new Request('http://local/api/harness-share/claim', {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, clientId: 'test-client' }),
  }))
 assert.equal(claim.status, 200)
  const refresh = await routes.get('/api/harness-share/claim').fetch(new Request('http://local/api/harness-share/claim', {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, clientId: 'test-client' }),
  }))
  assert.equal(refresh.status, 200, '同一认领端可刷新有效租约')
 const conflict = await routes.get('/api/harness-share/claim').fetch(new Request('http://local/api/harness-share/claim', {
   method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, clientId: 'other-client' }),
 }))
 assert.equal(conflict.status, 409)

  const expiringDraft = receiver.pendingDrafts.get(fileBody.sessionId)
  expiringDraft.claimedAt = Date.now() - 120000
  const takeover = await routes.get('/api/harness-share/claim').fetch(new Request('http://local/api/harness-share/claim', {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, clientId: 'other-client' }),
  }))
  assert.equal(takeover.status, 200, '真实过期后另一桌面端可以接管')
  assert.equal(expiringDraft.claimedBy, 'other-client')
  expiringDraft.claimedAt = Date.now() - 120000
 const renewed = await routes.get('/api/harness-share/claim').fetch(new Request('http://local/api/harness-share/claim', {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, clientId: 'test-client' }),
  }))
  assert.equal(renewed.status, 200, '过期后原桌面端可重新取得认领')
  const conflictAfterRenewal = await routes.get('/api/harness-share/claim').fetch(new Request('http://local/api/harness-share/claim', {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, clientId: 'other-client' }),
  }))
  assert.equal(conflictAfterRenewal.status, 409, '续租后第二客户端仍不能接管')

  const pendingActionByOther = await routes.get('/api/harness-share/file-action').fetch(new Request('http://local/api/harness-share/file-action', {
    method: 'POST', body: JSON.stringify({
      sessionId: fileBody.sessionId, requestId: '87654321-dcba', index: 0, action: 'reveal', clientId: 'other-client',
    }),
  }))
  assert.equal(pendingActionByOther.status, 403)

 const fileResponse = await routes.get('/api/harness-share/file').fetch(new Request(`http://local/api/harness-share/file?sessionId=${fileBody.sessionId}&index=0&clientId=test-client`))
 assert.equal(fileResponse.status, 200)
 assert.equal(fileResponse.headers.get('content-type'), 'application/zip')
  assert.equal(fileResponse.headers.get('content-disposition'), 'attachment')
  assert.equal(fileResponse.headers.get('x-content-type-options'), 'nosniff')
 assert.equal(fileResponse.headers.get('content-security-policy'), "sandbox; default-src 'none'")
 assert.equal(await fileResponse.text(), 'ZIP-DRAFT-BYTES')

  const completeWithoutClaim = await routes.get('/api/harness-share/complete').fetch(new Request('http://local/api/harness-share/complete', {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId }),
  }))
  assert.equal(completeWithoutClaim.status, 409)
  const completeByOther = await routes.get('/api/harness-share/complete').fetch(new Request('http://local/api/harness-share/complete', {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, clientId: 'other-client' }),
  }))
  assert.equal(completeByOther.status, 409)
  assert.equal(receiver.pendingDrafts.has(fileBody.sessionId), true)

 const complete = await routes.get('/api/harness-share/complete').fetch(new Request(`http://local/api/harness-share/complete?sessionId=${fileBody.sessionId}`, {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, clientId: 'test-client' }),
  }))
 assert.equal(complete.status, 200)
 assert.equal(receiver.pendingDrafts.has(fileBody.sessionId), false)
  assert.equal(receiver.completedDrafts.has('87654321-dcba'), true)
  assert.equal(receiver.completedDrafts.get('87654321-dcba').text, undefined)
  assert.equal(receiver.completedDrafts.get('87654321-dcba').title, undefined)
  assert.equal(receiver.completedDrafts.get('87654321-dcba').sourceApp, undefined)
  const badAction = await routes.get('/api/harness-share/file-action').fetch(new Request('http://local/api/harness-share/file-action', {
    method: 'POST', body: JSON.stringify({ sessionId: fileBody.sessionId, requestId: 'wrong-request', index: 0, action: 'reveal' }),
  }))
  assert.equal(badAction.status, 403)

  const existing = await fetch(`${base}/v1/share`, {
    method: 'POST', headers: authorized,
    body: JSON.stringify({ id: 'existing-1234', text: '补充材料', sessionId: 'existing-session' }),
  })
  assert.equal(existing.status, 200)
  assert.equal(calls.create.length, 2, '现有会话不得新建')
  assert.equal(calls.rename.length, 0, '现有会话不得改名')
  assert.equal(receiver.pendingDrafts.get('existing-session').sessionId, 'existing-session')

  const rejected = await fetch(`${base}/v1/share`, {
    method: 'POST', headers: authorized,
    body: JSON.stringify({ text: '', files: [{ path: '/etc/passwd', name: 'passwd' }] }),
  })
 assert.equal(rejected.status, 400)
 assert.equal(calls.create.length, 2)

  const stored = JSON.parse(fs.readFileSync(receiver.storePath, 'utf8'))
  stored.completed.push({
    requestId: 'legacy-request', sessionId: 'legacy-session', completedBy: { legacy: Date.now() },
    title: '不得保留的标题', text: '不得保留的正文', sourceApp: '微信', files: [],
  })
  stored.completed.push({
    requestId: 'expired-request', sessionId: 'expired-session', completedAt: Date.now() - 8 * 24 * 60 * 60 * 1000, files: [],
  })
  fs.writeFileSync(receiver.storePath, JSON.stringify(stored), { mode: 0o600 })
 await receiver.close()
 const restarted = new ShareReceiver(ctx, Config.parse({ port: 0, openAfterShare: false }))
 t.after(() => restarted.close())
 assert.equal(await restarted.listen(), port)
  assert.equal(restarted.completedDrafts.has('87654321-dcba'), true, '重载后仍保留 ZIP 文件动作索引')
  assert.equal(restarted.completedDrafts.has('legacy-request'), true, '近期旧格式仅迁移附件操作索引')
  assert.equal(restarted.completedDrafts.get('legacy-request').text, undefined)
  assert.equal(restarted.completedDrafts.get('legacy-request').title, undefined)
  assert.equal(restarted.completedDrafts.has('expired-request'), false, '超过七天的附件操作记录自动清理')
 assert.equal(restarted.pendingDrafts.has('existing-session'), true, '重载后恢复未完成草稿')
  await restarted.close()
})

test('only pending drafts are visible and one desktop client owns a claim', async () => {
  const routes = new Map()
  const completed = { requestId: 'request-share', sessionId: 'shared-session', completedAt: Date.now(), files: [] }
  const pending = {
    requestId: 'pending-request', sessionId: 'pending-session', title: '待处理', text: '仅认领端可见', sourceApp: '微信', files: [],
  }
  const receiver = {
    pendingDrafts: new Map([[pending.sessionId, pending]]),
    completedDrafts: new Map([[completed.requestId, completed]]),
    async waitForDraft() {},
  }
  const ctx = {
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
    effect(fn) { return fn() },
  }
  registerDraftRoutes(ctx, receiver)
  const pendingRoute = routes.get('/api/harness-share/pending')
  const read = async (sessionId, clientId) => {
    const response = await pendingRoute.fetch(new Request(`http://local/api/harness-share/pending?sessionId=${sessionId}&clientId=${clientId}`))
    assert.equal(response.status, 200)
    return response.json()
  }

  assert.equal((await read('shared-session', 'second-client')).draft, null)
  assert.equal((await read('shared-session', 'first-client')).draft, null)
  assert.equal((await read('missing-session', 'second-client')).draft, null)
  const visible = await pendingRoute.fetch(new Request('http://local/api/harness-share/pending?clientId=second-client'))
  assert.equal((await visible.json()).drafts.length, 1)

  const claim = await routes.get('/api/harness-share/claim').fetch(new Request('http://local/api/harness-share/claim', {
    method: 'POST', body: JSON.stringify({ sessionId: 'pending-session', clientId: 'first-client' }),
  }))
  assert.equal(claim.status, 200)
  assert.equal((await read('pending-session', 'second-client')).draft, null)
  assert.equal((await read('pending-session', 'first-client')).draft.requestId, 'pending-request')
  const hidden = await pendingRoute.fetch(new Request('http://local/api/harness-share/pending?clientId=second-client'))
  assert.equal((await hidden.json()).drafts.length, 0)
})

test('目录隐藏归档会话且直接分享归档会话会被拒绝', async () => {
  const ctx = {
    sessionController: {
      async list() { return { items: [
        { sessionId: 'active-session', title: '进行中', updatedAt: 20 },
        { sessionId: 'archived-session', title: '已归档', updatedAt: 30 },
      ] } },
    },
    workspaceRegistry: {
      archivedSessionIds: ['archived-session'],
      list() { return [{ id: 'workspace-a', title: '项目 A', sessionIds: ['active-session', 'archived-session'] }] },
    },
  }
  const result = await ShareReceiver.prototype.listTargets.call({ ctx })
  assert.deepEqual(result.workspaces[0].sessions.map((session) => session.id), ['active-session'])
  const pendingDrafts = new Map()
  await assert.rejects(
    ShareReceiver.prototype.importShare.call({ ctx, config: {}, pendingDrafts }, { id: 'archived-request', sessionId: 'archived-session', text: '', files: [] }),
    (error) => error.statusCode === 400 && error.message.includes('已归档'),
  )
  assert.equal(pendingDrafts.size, 0)
  pendingDrafts.set('active-session', { requestId: 'first-request', files: [] })
  await assert.rejects(
    ShareReceiver.prototype.importShare.call({ ctx, config: {}, pendingDrafts }, { id: 'second-request', sessionId: 'active-session', text: '', files: [] }),
    (error) => error.statusCode === 409 && error.message.includes('待接收'),
  )
  assert.equal(pendingDrafts.get('active-session').requestId, 'first-request', '冲突请求不得覆盖原 pending')
})

test('同一会话的完成等待和附件读取按 requestId 隔离', async () => {
  const receiver = Object.create(ShareReceiver.prototype)
  receiver.pendingDrafts = new Map()
  receiver.completedDrafts = new Map()
  receiver.completionWaiters = new Map()
  receiver.persistDrafts = () => {}
  const makeDraft = (requestId, name) => ({ requestId, sessionId: 'shared-session', title: name, text: '', files: [{ name, path: name, mimeType: 'application/zip', size: 1 }] })

  receiver.pendingDrafts.set('shared-session', makeDraft('request-1', 'one.zip'))
  const firstWait = receiver.waitForCompletion('shared-session', 1000, 'request-1')
  assert.equal(receiver.completeDraft('shared-session', 'request-1'), true)
  assert.equal(await firstWait, true)
  assert.equal(await receiver.waitForCompletion('shared-session', 5, 'request-2'), false, '第二次分享不得复用第一次完成状态')

  receiver.pendingDrafts.set('shared-session', makeDraft('request-2', 'two.zip'))
  const secondWait = receiver.waitForCompletion('shared-session', 1000, 'request-2')
  assert.equal(receiver.completeDraft('shared-session', 'request-2'), true)
  assert.equal(await secondWait, true)
  assert.deepEqual([...receiver.completedDrafts.keys()], ['request-1', 'request-2'])
  assert.equal(receiver.completeDraft('shared-session', 'request-1'), true, '重复完成第一次请求是幂等操作')

  const incoming = path.join(temporaryHome, 'incoming', 'repeat-requests')
  fs.mkdirSync(incoming, { recursive: true })
  for (const [requestId, bytes] of [['request-1', 'FIRST-ZIP'], ['request-2', 'SECOND-ZIP']]) {
    const filePath = path.join(incoming, `${requestId}.zip`)
    fs.writeFileSync(filePath, bytes)
    receiver.completedDrafts.get(requestId).files = [{ name: `${requestId}.zip`, path: filePath, mimeType: 'application/zip', size: bytes.length }]
  }
  const routes = new Map()
  const ctx = {
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
    effect(fn) { return fn() },
  }
  registerDraftRoutes(ctx, receiver)
  for (const [requestId, expected] of [['request-1', 'FIRST-ZIP'], ['request-2', 'SECOND-ZIP']]) {
    const response = await routes.get('/api/harness-share/file').fetch(new Request(`http://local/api/harness-share/file?sessionId=shared-session&requestId=${requestId}&index=0`))
    assert.equal(response.status, 200)
    assert.equal(await response.text(), expected)
  }
  const wrongCredential = await routes.get('/api/harness-share/file').fetch(new Request('http://local/api/harness-share/file?sessionId=shared-session&requestId=wrong-request&index=0'))
  assert.equal(wrongCredential.status, 403)
})

test('同 requestId 重试幂等且并发不同 requestId 不覆盖 pending', async () => {
  const ctx = {
    logger: { info() {}, error() {} },
    sessionController: {
      async list() { return { items: [{ sessionId: 'existing-session', title: '现有会话' }] } },
    },
    workspaceRegistry: {
      archivedSessionIds: [],
      list() { return [{ id: 'workspace-a', title: '项目 A', sessionIds: ['existing-session'] }] },
    },
  }
  const receiver = Object.create(ShareReceiver.prototype)
  Object.assign(receiver, {
    ctx,
    config: { openAfterShare: false, readyTimeoutMs: 1 },
    pendingDrafts: new Map(),
    completedDrafts: new Map(),
    completionWaiters: new Map(),
    persistDrafts() {},
    notifyDraft() {},
    async waitForCompletion() { return false },
  })
  const payload = { id: 'same-request', sessionId: 'existing-session', text: '首次内容', sourceApp: '微信', files: [] }
  assert.equal((await receiver.importShare(payload)).draft, 'pending')
  const original = receiver.pendingDrafts.get('existing-session')
  original.claimedBy = 'test-client'
  original.claimedAt = 123
  const duplicate = await receiver.importShare({ ...payload, text: '重试不得覆盖首次内容' })
  assert.equal(duplicate.draft, 'pending')
  assert.equal(receiver.pendingDrafts.get('existing-session'), original, '同 ID 重试必须保留原 pending 对象')
  assert.equal(original.text, '首次内容')
  assert.equal(original.claimedBy, 'test-client')
  assert.equal(original.claimedAt, 123)
  assert.equal(receiver.completeDraft('existing-session', 'same-request'), true)
  const completedRetry = await receiver.importShare(payload)
  assert.equal(completedRetry.draft, 'ready')
  assert.equal(receiver.pendingDrafts.has('existing-session'), false, '已完成重试不得重新生成 pending')
  assert.equal(receiver.completedDrafts.size, 1)

  receiver.pendingDrafts = new Map()
  receiver.completedDrafts = new Map()
  let listCalls = 0
  let releaseLists
  const barrier = new Promise((resolve) => { releaseLists = resolve })
  ctx.sessionController.list = async () => {
    listCalls += 1
    await barrier
    return { items: [{ sessionId: 'existing-session', title: '现有会话' }] }
  }
  const first = receiver.importShare({ ...payload, id: 'request-1', text: '第一份' })
  const second = receiver.importShare({ ...payload, id: 'request-2', text: '第二份' })
  for (let attempt = 0; attempt < 50 && listCalls < 2; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(listCalls, 2)
  releaseLists()
  const results = await Promise.allSettled([first, second])
  assert.equal(results[0].status, 'fulfilled')
  assert.equal(results[1].status, 'rejected')
  assert.equal(results[1].reason.statusCode, 409)
  assert.equal(receiver.pendingDrafts.get('existing-session').requestId, 'request-1')
  assert.equal(receiver.pendingDrafts.get('existing-session').text, '第一份')
})
