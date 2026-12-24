'use strict'
// Opt-in end-to-end smoke test against the installed plugin. It creates one real Session.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')

async function main() {
  const home = path.join(os.homedir(), 'Library/Containers/dev.harness-share.macos.share-extension/Data/Library/Application Support/HarnessShare')
  const config = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
  const id = crypto.randomUUID()
  const directory = path.join(home, 'incoming', id)
  fs.mkdirSync(directory, { recursive: true })
  const suppliedFile = process.argv[2] ? path.resolve(process.argv[2]) : ''
  let file = suppliedFile || path.join(directory, 'Harness Share 实测.txt')
  if (suppliedFile) {
    const copied = path.join(directory, path.basename(suppliedFile))
    fs.copyFileSync(suppliedFile, copied)
    file = copied
  } else {
    fs.writeFileSync(file, '这是从 macOS 分享链路发送到 Harness 的端到端附件自测。\n')
  }
  const fileName = path.basename(file)
  const isArchive = /\.zip$/i.test(fileName)
  const response = await fetch(`http://127.0.0.1:${config.port}/v1/share`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id,
      text: '',
      sourceApp: isArchive ? '微信聊天记录文件夹端到端自动化实测' : '端到端自动化实测',
      files: [{ path: file, name: fileName, mimeType: isArchive ? 'application/zip' : 'text/plain' }],
      clientTimeZone: 'Asia/Shanghai',
    }),
    signal: AbortSignal.timeout(120000),
  })
  const result = await response.json()
  console.log(JSON.stringify({ httpStatus: response.status, result }, null, 2))
  if (!response.ok || !result.ok) process.exitCode = 1
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
