'use strict'

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { execFile } = require('node:child_process')
const { version: VERSION } = require('./package.json')

// Keep the published Host bundle dependency-free. The configuration surface is
// intentionally small, so explicit validation is clearer and avoids requiring
// pnpm/npm installation on another computer.
const Config = {
  parse(value = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Harness Share 配置必须是对象')
    const integer = (name, fallback, minimum, maximum) => {
      const candidate = value[name] === undefined ? fallback : value[name]
      if (!Number.isInteger(candidate) || candidate < minimum || candidate > maximum) {
        throw new TypeError(`${name} 必须是 ${minimum}–${maximum} 之间的整数`)
      }
      return candidate
    }
    if (value.cwd !== undefined && typeof value.cwd !== 'string') throw new TypeError('cwd 必须是字符串')
    if (value.openAfterShare !== undefined && typeof value.openAfterShare !== 'boolean') throw new TypeError('openAfterShare 必须是布尔值')
    return {
      port: integer('port', 0, 0, 65535),
      cwd: value.cwd || '',
      maxFileBytes: integer('maxFileBytes', 512 * 1024 * 1024, 1024, Number.MAX_SAFE_INTEGER),
      openAfterShare: value.openAfterShare === undefined ? true : value.openAfterShare,
      readyTimeoutMs: integer('readyTimeoutMs', 15000, 0, 60000),
    }
  },
  '~standard': {
    version: 1,
    vendor: 'harness-share',
    validate(value) {
      try {
        return { value: Config.parse(value) }
      } catch (error) {
        return { issues: [{ message: error instanceof Error ? error.message : String(error) }] }
      }
    },
  },
}

const SHARE_HOME = process.env.HARNESS_SHARE_HOME || path.join(os.homedir(), 'Library', 'Containers', 'dev.harness-share.macos.share-extension', 'Data', 'Library', 'Application Support', 'HarnessShare')
const CONFIG_PATH = path.join(SHARE_HOME, 'config.json')
const INCOMING_DIR = path.join(SHARE_HOME, 'incoming')
const MAX_BODY_BYTES = 2 * 1024 * 1024
const MAX_FILES = 20
const DRAFT_API = '/api/harness-share'
const COMPLETED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000

function ensureSharedConfig() {
  fs.mkdirSync(INCOMING_DIR, { recursive: true, mode: 0o700 })
  let value = {}
  try {
    value = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`无法读取 Harness Share 配置：${error.message}`)
  }
  if (typeof value.token !== 'string' || value.token.length < 32) {
    value.token = crypto.randomBytes(32).toString('hex')
  }
  const temporary = `${CONFIG_PATH}.${process.pid}.tmp`
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  fs.renameSync(temporary, CONFIG_PATH)
  try { fs.chmodSync(CONFIG_PATH, 0o600) } catch {}
  return value
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''))
  const b = Buffer.from(String(right || ''))
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function cleanFileName(value) {
  const name = path.basename(String(value || 'shared-file'))
  // macOS permits names beyond 180 UTF-8 bytes. Keep the complete display name
  // for tooltips and accessibility while bounding untrusted provider metadata.
  return name.replace(/[\u0000-\u001f/\\]/g, '_').slice(0, 512) || 'shared-file'
}

function isInsideIncoming(filePath) {
  const unresolvedRoot = path.resolve(INCOMING_DIR)
  const root = fs.existsSync(unresolvedRoot) ? fs.realpathSync(unresolvedRoot) : unresolvedRoot
  const unresolvedTarget = path.resolve(filePath)
  const target = fs.existsSync(unresolvedTarget) ? fs.realpathSync(unresolvedTarget) : unresolvedTarget
  return target !== root && target.startsWith(`${root}${path.sep}`)
}

function checkedFilePath(filePath) {
  const real = fs.realpathSync(filePath)
  if (!isInsideIncoming(real) || !fs.statSync(real).isFile()) {
    throw Object.assign(new Error('附件不是接收目录内的普通文件'), { statusCode: 400 })
  }
  return real
}

function actionExportName(value) {
  let cleaned = cleanFileName(value)
  if (cleaned === '.' || cleaned === '..') cleaned = 'shared-file'
  const rawExtension = path.extname(cleaned)
  const extension = rawExtension && Buffer.byteLength(rawExtension) <= 32 ? rawExtension : ''
  const stem = cleaned.slice(0, cleaned.length - (extension ? rawExtension.length : 0))
  if (Buffer.byteLength(cleaned) <= 250) return cleaned
  const characters = Array.from(stem)
  while (characters.length > 0 && Buffer.byteLength(`${characters.join('')}${extension}`) > 250) characters.pop()
  return `${characters.join('') || 'shared-file'}${extension}`
}

function actionExportDirectory(sourcePath, index) {
  const base = path.join(path.dirname(sourcePath), 'exports')
  const indexed = path.join(base, String(index))
  for (const directory of [base, indexed]) {
    if (fs.existsSync(directory)) {
      const stat = fs.lstatSync(directory)
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw Object.assign(new Error('附件导出目录不安全'), { statusCode: 400 })
      }
    } else {
      fs.mkdirSync(directory, { mode: 0o700 })
    }
  }
  const real = fs.realpathSync(indexed)
  if (!isInsideIncoming(real)) {
    throw Object.assign(new Error('附件导出目录超出接收目录'), { statusCode: 400 })
  }
  return real
}

function materializeActionFile(draft, index) {
  const file = draft.files[index]
  const sourcePath = checkedFilePath(file.path)
  const exportDir = actionExportDirectory(sourcePath, index)
  const exportPath = path.join(exportDir, actionExportName(file.name))
  const temporary = path.join(exportDir, `.attachment-${process.pid}-${crypto.randomUUID()}.tmp`)
  try {
    fs.copyFileSync(sourcePath, temporary)
    fs.chmodSync(temporary, 0o600)
    fs.renameSync(temporary, exportPath)
  } finally {
    if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true })
  }
  return exportPath
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('分享内容描述超过 2 MB 限制'), { statusCode: 413 }))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch {
        reject(Object.assign(new Error('请求不是有效 JSON'), { statusCode: 400 }))
      }
    })
    request.on('error', reject)
  })
}

function validatePayload(payload) {
  if (!payload || typeof payload !== 'object') throw Object.assign(new Error('请求内容无效'), { statusCode: 400 })
  const text = typeof payload.text === 'string' ? payload.text.slice(0, 1024 * 1024) : ''
  const files = Array.isArray(payload.files) ? payload.files : []
  if (!text.trim() && files.length === 0) throw Object.assign(new Error('没有可分享的文本或文件'), { statusCode: 400 })
  if (files.length > MAX_FILES) throw Object.assign(new Error(`一次最多分享 ${MAX_FILES} 个文件`), { statusCode: 400 })
  for (const file of files) {
    if (!file || typeof file.path !== 'string' || !isInsideIncoming(file.path)) {
      throw Object.assign(new Error('文件不在 Harness Share 安全接收目录内'), { statusCode: 400 })
    }
  }
  const optionalId = (value) => typeof value === 'string' && /^[a-zA-Z0-9-]{8,80}$/.test(value) ? value : ''
  return {
    id: optionalId(payload.id) || crypto.randomUUID(),
    workspaceId: optionalId(payload.workspaceId),
    sessionId: optionalId(payload.sessionId),
    text,
    sourceApp: typeof payload.sourceApp === 'string' ? payload.sourceApp.slice(0, 120) : 'macOS 分享菜单',
    files: files.map((file) => ({
      path: path.resolve(file.path),
      name: cleanFileName(file.name || file.path),
      mimeType: typeof file.mimeType === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(file.mimeType) ? file.mimeType : 'application/octet-stream',
    })),
  }
}

function makeTitle(payload) {
  const firstText = payload.text.trim().split(/\r?\n/).find((line) => line.trim()) || ''
  const base = firstText || payload.files[0]?.name || '新分享'
  return `📎 ${base.replace(/\s+/g, ' ').slice(0, 56)}`
}

function focusHarness() {
  if (process.platform !== 'darwin') return Promise.resolve()
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/open', ['dsh://open'], { timeout: 10000 }, (error) => {
      if (error) reject(new Error(`无法自动打开 Harness：${error.message}`))
      else resolve()
    })
  })
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function publicDraft(draft) {
  return {
    requestId: draft.requestId,
    sessionId: draft.sessionId,
    title: draft.title,
    text: draft.text,
    sourceApp: draft.sourceApp,
    files: draft.files.map((file) => ({ name: file.name, mimeType: file.mimeType, size: file.size })),
  }
}

function completedFileIndex(draft, completedAt = Date.now()) {
  return {
    requestId: draft.requestId,
    sessionId: draft.sessionId,
    completedAt,
    files: (Array.isArray(draft.files) ? draft.files : []).map((file) => ({
      name: file.name,
      path: file.path,
      mimeType: file.mimeType,
      size: file.size,
    })),
  }
}

function registerDraftRoutes(ctx, receiver) {
  const pendingDrafts = receiver.pendingDrafts
  const findCompleted = (sessionId, requestId = '') => {
    if (requestId) {
      const exact = receiver.completedDrafts.get(requestId)
      if (exact && exact.sessionId === sessionId) return exact
    }
    let latest
    for (const draft of receiver.completedDrafts.values()) {
      if (draft.sessionId === sessionId && (!latest || (draft.completedAt || 0) > (latest.completedAt || 0))) latest = draft
    }
    return latest
  }
  const findAny = (sessionId, requestId = '') => {
    const pending = pendingDrafts.get(sessionId)
    if (pending && (!requestId || pending.requestId === requestId)) return pending
    return findCompleted(sessionId, requestId)
  }
  const removeCompleted = (draft) => {
    for (const [key, value] of receiver.completedDrafts) {
      if (value === draft) {
        receiver.completedDrafts.delete(key)
        return
      }
    }
  }
  const pendingVisible = (draft, clientId) => !draft.claimedBy || draft.claimedBy === clientId || Date.now() - (draft.claimedAt || 0) >= 60000
  const expired = (draft) => !Number.isFinite(draft.completedAt) || Date.now() - draft.completedAt > COMPLETED_RETENTION_MS
  const routes = [
    {
      path: `${DRAFT_API}/pending`, methods: ['GET'], requestBody: 'buffered',
      async fetch(request) {
        const url = new URL(request.url, 'http://local')
        const sessionId = url.searchParams.get('sessionId')
        const clientId = url.searchParams.get('clientId') || ''
        if (!clientId) return json({ error: '缺少 clientId' }, 400)
        if (sessionId) {
          const draft = pendingDrafts.get(sessionId)
          return json({ draft: draft && pendingVisible(draft, clientId) ? publicDraft(draft) : null })
        }
        let drafts = [...pendingDrafts.values()].filter((draft) => pendingVisible(draft, clientId))
        const wait = Math.min(30000, Math.max(0, Number(url.searchParams.get('wait')) || 0))
        if (drafts.length === 0 && wait > 0) {
          await receiver.waitForDraft(wait)
          drafts = [...pendingDrafts.values()].filter((draft) => pendingVisible(draft, clientId))
        }
        return json({ drafts: drafts.map(publicDraft) })
      },
    },
    {
      path: `${DRAFT_API}/claim`, methods: ['POST'], requestBody: 'buffered',
      async fetch(request) {
        const body = await request.json()
        const draft = pendingDrafts.get(body.sessionId)
        if (!draft) return json({ error: '分享草稿不存在或已完成' }, 404)
        if (!body.clientId) return json({ error: '缺少 clientId' }, 400)
        if (draft.claimedBy && draft.claimedBy !== body.clientId && Date.now() - (draft.claimedAt || 0) < 60000) {
          return json({ error: '另一 Harness 窗口正在处理该草稿' }, 409)
        }
        draft.claimedBy = String(body.clientId || '')
        draft.claimedAt = Date.now()
        return json({ ok: true })
      },
    },
    {
      path: `${DRAFT_API}/release`, methods: ['POST'], requestBody: 'buffered',
      async fetch(request) {
        const body = await request.json()
        const draft = pendingDrafts.get(body.sessionId)
        if (draft && draft.claimedBy === body.clientId) {
          delete draft.claimedBy
          delete draft.claimedAt
          receiver.notifyDraft()
        }
        return json({ ok: true })
      },
    },
    {
      path: `${DRAFT_API}/file`, methods: ['GET'], requestBody: 'buffered',
      async fetch(request) {
        const url = new URL(request.url, 'http://local')
        const sessionId = url.searchParams.get('sessionId') || ''
        const requestId = url.searchParams.get('requestId') || ''
        const draft = findAny(sessionId, requestId)
        const index = Number(url.searchParams.get('index'))
        if (!draft || !Number.isInteger(index) || !draft.files[index]) return json({ error: '分享草稿或附件不存在' }, 404)
        const isPending = pendingDrafts.get(sessionId) === draft
        if (!isPending && expired(draft)) {
          removeCompleted(draft)
          receiver.persistDrafts()
          return json({ error: '附件操作已过期' }, 404)
        }
        const clientId = url.searchParams.get('clientId') || ''
        const allowed = isPending ? Boolean(clientId) && draft.claimedBy === clientId : Boolean(requestId) && draft.requestId === requestId
        if (!allowed) return json({ error: '附件访问未授权或认领已失效' }, 403)
        const file = draft.files[index]
        const filePath = checkedFilePath(file.path)
        return new Response(fs.createReadStream(filePath), {
          headers: {
            'content-type': file.mimeType,
            'content-length': String(file.size),
            'cache-control': 'no-store',
            'content-disposition': 'attachment',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "sandbox; default-src 'none'",
          },
        })
      },
    },
    {
      path: `${DRAFT_API}/complete`, methods: ['POST'], requestBody: 'buffered',
      async fetch(request) {
        const body = await request.json().catch(() => ({}))
        const url = new URL(request.url, 'http://local')
        const sessionId = String(body.sessionId || url.searchParams.get('sessionId') || '')
        const requestId = String(body.requestId || url.searchParams.get('requestId') || '')
        const clientId = String(body.clientId || '')
        const pending = pendingDrafts.get(sessionId)
        if (pending && requestId && pending.requestId !== requestId) return json({ error: '分享请求已变化，请刷新后重试' }, 409)
        if (pending && (!clientId || pending.claimedBy !== clientId)) return json({ error: '只有认领该分享的桌面端可以完成清理' }, 409)
        if (!receiver.completeDraft(sessionId, requestId)) return json({ error: '分享草稿不存在' }, 404)
        return json({ ok: true })
      },
    },
    {
      path: `${DRAFT_API}/file-action`, methods: ['POST'], requestBody: 'buffered',
      async fetch(request) {
        const body = await request.json()
        const sessionId = String(body.sessionId || '')
        const draft = findAny(sessionId, String(body.requestId || ''))
        const index = Number(body.index)
        if (!draft || !Number.isInteger(index) || !draft.files[index]) return json({ error: '附件不存在' }, 404)
        const isPending = pendingDrafts.get(sessionId) === draft
        if (!isPending && expired(draft)) {
          removeCompleted(draft)
          receiver.persistDrafts()
          return json({ error: '附件操作已过期' }, 404)
        }
        if (body.requestId !== draft.requestId) return json({ error: '附件操作凭证不匹配' }, 403)
        if (isPending) {
          const clientId = String(body.clientId || '')
          if (!clientId || draft.claimedBy !== clientId) return json({ error: '只有认领该分享的桌面端可以操作附件' }, 403)
        }
       if (body.action !== 'open' && body.action !== 'reveal') return json({ error: '不支持的附件操作' }, 400)
        const filePath = materializeActionFile(draft, index)
        await new Promise((resolve, reject) => {
          const args = body.action === 'reveal' ? ['-R', filePath] : [filePath]
          execFile('/usr/bin/open', args, { timeout: 10000 }, (error) => error ? reject(error) : resolve())
        })
        return json({ ok: true })
      },
    },
  ]
  for (const route of routes) {
    ctx.effect(() => ctx.connection.fetch.register(route), `harness-share: ${route.path}`)
  }
}

class ShareReceiver {
  constructor(ctx, config) {
    this.ctx = ctx
    this.config = config
    this.pendingDrafts = new Map()
    this.completedDrafts = new Map()
    this.draftWaiters = new Set()
    this.completionWaiters = new Map()
    this.shared = ensureSharedConfig()
    this.storePath = path.join(INCOMING_DIR, 'drafts.json')
    this.restoreDrafts()
    if (config.port === 0 && Number.isInteger(this.shared.port) && this.shared.port > 0) {
      this.config = { ...config, port: this.shared.port }
    }
    this.shared.port = this.config.port
    fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(this.shared, null, 2)}\n`, { mode: 0o600 })
    this.server = http.createServer((request, response) => {
      this.handle(request, response).catch((error) => {
        const status = error.statusCode || 500
        this.log('error', `分享接收失败：${error instanceof Error ? error.name : 'Error'}`)
        if (!response.headersSent) response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
        if (!response.destroyed) response.end(JSON.stringify({ ok: false, error: error.message }))
      })
    })
    this.server.on('connection', (socket) => socket.unref())
  }

  log(level, message) {
    const logger = this.ctx.logger || console
    if (typeof logger[level] === 'function') logger[level](`[harness-share] ${message}`)
  }

  restoreDrafts() {
    try {
      const stored = JSON.parse(fs.readFileSync(this.storePath, 'utf8'))
      for (const draft of stored.pending || []) {
        delete draft.claimedBy
        delete draft.claimedAt
        this.pendingDrafts.set(draft.sessionId, draft)
      }
      for (const draft of stored.completed || []) {
        const timestamps = Object.values(draft.completedBy || {}).filter(Number.isFinite)
        const completedAt = Number.isFinite(draft.completedAt) ? draft.completedAt : Math.max(0, ...timestamps)
        if (draft.sessionId && completedAt > 0 && Date.now() - completedAt <= COMPLETED_RETENTION_MS) {
          this.completedDrafts.set(draft.requestId || draft.sessionId, completedFileIndex(draft, completedAt))
        }
      }
      this.pruneCompletedDrafts()
      this.persistDrafts()
    } catch (error) {
      if (error.code !== 'ENOENT') this.log('warn', `分享草稿索引读取失败：${error.message}`)
    }
  }

  pruneCompletedDrafts() {
    for (const [requestId, draft] of this.completedDrafts) {
      if (!Number.isFinite(draft.completedAt) || Date.now() - draft.completedAt > COMPLETED_RETENTION_MS) {
        this.completedDrafts.delete(requestId)
      }
    }
  }

  persistDrafts() {
    this.pruneCompletedDrafts()
    const temporary = `${this.storePath}.${process.pid}.tmp`
    fs.writeFileSync(temporary, JSON.stringify({
      version: 1,
      pending: [...this.pendingDrafts.values()],
      completed: [...this.completedDrafts.values()].map((draft) => completedFileIndex(draft, draft.completedAt)),
    }), { mode: 0o600 })
    fs.renameSync(temporary, this.storePath)
  }

  notifyDraft() {
    for (const resolve of this.draftWaiters) resolve()
    this.draftWaiters.clear()
  }

  waitForDraft(timeoutMs) {
    if (this.pendingDrafts.size > 0) return Promise.resolve()
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.draftWaiters.delete(done)
        resolve()
      }
      const timer = setTimeout(done, timeoutMs)
      timer.unref?.()
      this.draftWaiters.add(done)
    })
  }

  completeDraft(sessionId, requestId = '') {
    const draft = this.pendingDrafts.get(sessionId)
    if (draft && requestId && draft.requestId !== requestId) return false
    let completed
    if (draft) {
      this.pendingDrafts.delete(sessionId)
      completed = completedFileIndex(draft)
      this.completedDrafts.set(completed.requestId || sessionId, completed)
      this.persistDrafts()
    } else {
      completed = requestId ? this.completedDrafts.get(requestId) : [...this.completedDrafts.values()].find((item) => item.sessionId === sessionId)
      if (!completed || completed.sessionId !== sessionId) return false
    }
    for (const key of new Set([requestId || completed.requestId || sessionId, sessionId])) {
      const resolve = this.completionWaiters.get(key)
      if (resolve) resolve(true)
      this.completionWaiters.delete(key)
    }
    return true
  }

  waitForCompletion(sessionId, timeoutMs = 20000, requestId = '') {
    const alreadyCompleted = requestId
      ? this.completedDrafts.get(requestId)?.sessionId === sessionId
      : [...this.completedDrafts.values()].some((draft) => draft.sessionId === sessionId)
    if (alreadyCompleted) return Promise.resolve(true)
    const waiterKey = requestId || sessionId
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.completionWaiters.delete(waiterKey)
        resolve(false)
      }, timeoutMs)
      timer.unref?.()
      this.completionWaiters.set(waiterKey, (completed) => {
        clearTimeout(timer)
        resolve(completed)
      })
    })
  }

  async listTargets() {
    if (!this.ctx.workspaceRegistry) return { workspaces: [] }
    const archivedValue = this.ctx.workspaceRegistry.archivedSessionIds
    const archivedSessionIds = new Set(Array.isArray(archivedValue) ? archivedValue : [])
    const listed = await this.ctx.sessionController.list({}, new AbortController().signal)
    const summaries = new Map(listed.items.map((item) => [item.sessionId, item]))
    const workspaces = this.ctx.workspaceRegistry.list().map((workspace) => {
      const workspacePath = typeof workspace.path === 'string' ? workspace.path : ''
      const sessionIds = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []
      return {
        id: workspace.id,
        title: workspace.title || (workspacePath ? path.basename(workspacePath) : '未命名项目'),
        // Current DSH workspaces may omit path. Keep a string for older native clients.
        path: workspacePath,
        sessions: sessionIds.filter((sessionId) => !archivedSessionIds.has(sessionId)).map((sessionId) => {
          const summary = summaries.get(sessionId)
          return {
            id: sessionId,
            title: summary?.projections?.values?.title || summary?.title || '未命名会话',
            updatedAt: summary?.updatedAt || 0,
            running: summary?.running || false,
          }
        }).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 50),
      }
    })
    return { workspaces }
  }

  async listen() {
    if (this.server.listening) return this.server.address().port
    await new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(this.config.port, '127.0.0.1', resolve)
    })
    const address = this.server.address()
    this.shared.port = address.port
    fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(this.shared, null, 2)}\n`, { mode: 0o600 })
    this.log('info', `本机分享接收器已监听 127.0.0.1:${address.port}`)
    return address.port
  }

  async close() {
    this.notifyDraft()
    for (const resolve of this.completionWaiters.values()) resolve(false)
    this.completionWaiters.clear()
    if (!this.server.listening) return
    await new Promise((resolve) => this.server.close(resolve))
  }

  async handle(request, response) {
    const url = new URL(request.url, 'http://127.0.0.1')
    if (request.method === 'GET' && url.pathname === '/health') {
      const authorization = request.headers.authorization || ''
      if (!safeEqual(authorization, `Bearer ${this.shared.token}`)) {
        response.writeHead(401, { 'content-type': 'application/json; charset=utf-8' })
        response.end(JSON.stringify({ ok: false, error: '分享令牌无效，请重新打开 Harness Share App 后再试' }))
        return
      }
      response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      response.end(JSON.stringify({
        ok: true, service: 'harness-share', version: VERSION, mode: 'draft',
        pendingDraftCount: this.pendingDrafts.size, completedDraftCount: this.completedDrafts.size,
      }))
      return
    }
    const isTargets = request.method === 'GET' && url.pathname === '/v1/targets'
    const isShare = request.method === 'POST' && url.pathname === '/v1/share'
    if (!isTargets && !isShare) {
      response.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ ok: false, error: 'Not found' }))
      return
    }
    const authorization = request.headers.authorization || ''
    if (!safeEqual(authorization, `Bearer ${this.shared.token}`)) {
      response.writeHead(401, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ ok: false, error: '分享令牌无效，请重新打开 Harness Share App 后再试' }))
      return
    }
    if (isTargets) {
      const targets = await this.listTargets()
      response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      response.end(JSON.stringify({ ok: true, version: 1, ...targets }))
      return
    }
    const payload = validatePayload(await readJson(request))
    const result = await this.importShare(payload)
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    response.end(JSON.stringify({ ok: true, ...result }))
  }

  async importShare(payload) {
    const existingSession = Boolean(payload.sessionId)
    const requestedSessionId = payload.sessionId || crypto.randomUUID()
    const archivedSessionIds = this.ctx.workspaceRegistry?.archivedSessionIds
    if (existingSession && Array.isArray(archivedSessionIds) && archivedSessionIds.includes(requestedSessionId)) {
      throw Object.assign(new Error('所选会话已归档，请先取消归档或选择其他会话'), { statusCode: 400 })
    }
    const existingPending = this.pendingDrafts.get(requestedSessionId)
    if (existingSession && existingPending && existingPending.requestId !== payload.id) {
      throw Object.assign(new Error('该会话已有待接收的分享，请先完成或取消上一次分享'), { statusCode: 409 })
    }
    if (existingSession && existingPending) {
      return { sessionId: requestedSessionId, title: existingPending.title, fileCount: existingPending.files.length, draft: 'pending' }
    }
    const existingCompleted = existingSession ? this.completedDrafts?.get(payload.id) : undefined
    if (existingCompleted) {
      if (existingCompleted.sessionId !== requestedSessionId) {
        throw Object.assign(new Error('分享请求标识已被其他会话使用，请重新分享'), { statusCode: 409 })
      }
      return { sessionId: requestedSessionId, title: makeTitle(payload), fileCount: existingCompleted.files.length, draft: 'ready' }
    }
    // Label for logs, drafts.json and the response only. It is deliberately not
    // applied to the Session: a user-sourced title pins the Session, freezing the
    // shared filename as its permanent name.
    let title = makeTitle(payload)
    const cwd = this.config.cwd || (fs.existsSync(path.join(os.homedir(), 'Desktop')) ? path.join(os.homedir(), 'Desktop') : os.homedir())
    const files = []
    for (const file of payload.files) {
      const filePath = checkedFilePath(file.path)
      const stat = await fs.promises.stat(filePath)
      if (stat.size > this.config.maxFileBytes) throw new Error(`${file.name} 超过单文件大小限制`)
      files.push({ ...file, path: filePath, size: stat.size })
    }

    // Focus the real desktop before publishing the draft. The Client then opens
    // the selected Session and acknowledges completion; focus once more after
    // that acknowledgement so dsh://open cannot race ahead of navigation.
    if (this.config.openAfterShare) {
      try { await focusHarness() } catch (error) { this.log('error', error.message) }
    }

    const workspaces = this.ctx.workspaceRegistry ? this.ctx.workspaceRegistry.list() : []
    const workspace = payload.workspaceId
      ? workspaces.find((item) => item.id === payload.workspaceId)
      : existingSession
        ? workspaces.find((item) => item.sessionIds.includes(requestedSessionId))
        : this.ctx.workspaceRegistry ? await this.ctx.workspaceRegistry.resolveByPath(cwd) : undefined
    if (payload.workspaceId && !workspace) throw Object.assign(new Error('所选项目不存在或已移除'), { statusCode: 400 })
    if (existingSession && workspace && !workspace.sessionIds.includes(requestedSessionId)) {
      throw Object.assign(new Error('所选会话不属于该项目，请重新选择'), { statusCode: 400 })
    }

    if (existingSession) {
      const listed = await this.ctx.sessionController.list({}, new AbortController().signal)
      const summary = listed.items.find((item) => item.sessionId === requestedSessionId)
      if (!summary) throw Object.assign(new Error('所选会话不存在，请重新选择'), { statusCode: 400 })
      title = summary.projections?.values?.title || summary.title || title
    }

    // Revalidate after every await: another import may have published the same
    // Session while this request was reading files or resolving its target.
    const concurrentPending = this.pendingDrafts.get(requestedSessionId)
    if (existingSession && concurrentPending) {
      if (concurrentPending.requestId !== payload.id) {
        throw Object.assign(new Error('该会话已有待接收的分享，请先完成或取消上一次分享'), { statusCode: 409 })
      }
      return { sessionId: requestedSessionId, title: concurrentPending.title, fileCount: concurrentPending.files.length, draft: 'pending' }
    }
    const concurrentCompleted = existingSession ? this.completedDrafts?.get(payload.id) : undefined
    if (concurrentCompleted) {
      if (concurrentCompleted.sessionId !== requestedSessionId) {
        throw Object.assign(new Error('分享请求标识已被其他会话使用，请重新分享'), { statusCode: 409 })
      }
      return { sessionId: requestedSessionId, title, fileCount: files.length, draft: 'ready' }
    }

    // Register before create: api-session/added may reach the browser immediately.
    this.pendingDrafts.set(requestedSessionId, {
      requestId: payload.id, sessionId: requestedSessionId, title, text: payload.text, sourceApp: payload.sourceApp, files,
    })
    let actualSessionId = requestedSessionId
    try {
      if (!existingSession) {
        // A blank Session needs an owning Workspace for the desktop composer to
        // render immediately; cwd alone leaves the generic workspace picker up.
        const created = await this.ctx.sessionController.create(workspace
          ? { sessionId: requestedSessionId, workspaceId: workspace.id }
          : { sessionId: requestedSessionId, cwd })
        actualSessionId = created.sessionId
        const draft = this.pendingDrafts.get(requestedSessionId)
        if (actualSessionId !== requestedSessionId) {
          this.pendingDrafts.delete(requestedSessionId)
          draft.sessionId = actualSessionId
          this.pendingDrafts.set(actualSessionId, draft)
        }
        // Leave the new Session untitled. `rename` writes a user-sourced title,
        // which pins the Session: a blank share Session called "📎 <file>" keeps
        // that filename after the user opens it for a real conversation, and a
        // subsequent "New session" can reuse the blank Session together with the
        // pinned title. Harness derives the title from the first message the user
        // actually sends, so a new share Session should stay unnamed.
      }
      this.persistDrafts()
      this.notifyDraft()
    } catch (error) {
      this.pendingDrafts.delete(requestedSessionId)
      this.pendingDrafts.delete(actualSessionId)
      this.persistDrafts()
      throw error
    }

    const completed = await this.waitForCompletion(actualSessionId, this.config.readyTimeoutMs, payload.id)
    if (this.config.openAfterShare) {
      try { await focusHarness() } catch (error) { this.log('error', error.message) }
    }
    // Session ids and user-sourced titles are useful for debugging but are not
    // necessary in persistent Host logs. Keep shared content out of diagnostics.
    this.log('info', `${existingSession ? '已添加到现有会话' : '已创建新会话'}，附件 ${files.length} 个，草稿${completed ? '就绪' : '等待客户端接收'}`)
    return { sessionId: actualSessionId, title, fileCount: files.length, draft: completed ? 'ready' : 'pending' }
  }
}

exports.name = 'harness-share'
exports.inject = ['sessionController', 'connection', 'workspaceRegistry']
exports.Config = Config
exports.apply = async (ctx, config) => {
  const receiver = new ShareReceiver(ctx, config)
  registerDraftRoutes(ctx, receiver)
  await receiver.listen()
  ctx.effect(() => () => receiver.close(), 'harness-share: loopback receiver')
}
exports.ShareReceiver = ShareReceiver
exports.ensureSharedConfig = ensureSharedConfig
exports.registerDraftRoutes = registerDraftRoutes
exports.validatePayload = validatePayload
exports.materializeActionFile = materializeActionFile
