import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'

const scrypt = promisify(scryptCallback)
const root = dirname(fileURLToPath(import.meta.url))
const dataDirectory = join(root, 'data')
const authFile = join(dataDirectory, 'auth.json')

async function configured() {
  try {
    await readFile(authFile)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

async function hiddenPrompt(prompt) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  const stdin = process.stdin
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    terminal.close()
    throw new Error('请在 Mac 的终端窗口中运行此设置步骤。')
  }
  terminal.close()
  stdin.setRawMode(true)
  stdin.resume()
  process.stdout.write(prompt)
  return await new Promise((resolve) => {
    let value = ''
    const onData = (chunk) => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') {
          stdin.off('data', onData)
          stdin.setRawMode(false)
          process.stdout.write('\n')
          process.exit(130)
        }
        if (character === '\r' || character === '\n') {
          stdin.off('data', onData)
          stdin.setRawMode(false)
          process.stdout.write('\n')
          resolve(value)
        } else if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1)
        } else if (character >= ' ') {
          value += character
        }
      }
    }
    stdin.on('data', onData)
  })
}

if (await configured()) {
  console.log('Only Us 访问口令已经设置。')
  process.exit(0)
}

try {
  const password = await hiddenPrompt('请设置两个人共用的访问口令（至少 12 个字符，不会显示）：')
  if (password.length < 12) throw new Error('口令至少需要 12 个字符。')
  const confirm = await hiddenPrompt('请再输入一次确认：')
  if (password !== confirm) throw new Error('两次输入不一致，请重新运行启动文件设置。')

  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, 64)
  await mkdir(dataDirectory, { recursive: true, mode: 0o700 })
  await writeFile(authFile, JSON.stringify({ salt: salt.toString('base64url'), hash: hash.toString('base64url') }), { mode: 0o600 })
  console.log('访问口令已保存在 Mac 本机。请勿通过聊天发送口令。')
} catch (error) {
  console.error(error instanceof Error ? error.message : '无法设置访问口令。')
  process.exitCode = 1
}
