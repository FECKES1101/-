import { createServer } from 'node:http'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('.', import.meta.url)))
const dist = join(root, 'dist')
const dataDirectory = resolve(process.env.ONLY_US_DATA_DIR || join(root, 'data'))
const mediaDirectory = join(dataDirectory, 'media')
const stateFile = join(dataDirectory, 'shared-state.json')
const authFile = join(dataDirectory, 'auth.json')
// Keep the shared server separate from Vite's usual development port.
// Tailscale Serve proxies this local port for remote devices.
const port = Number(process.env.PORT || 5180)
const scrypt = promisify(scryptCallback)
const sessions = new Map()
const loginAttempts = []
const SESSION_DURATION = 30 * 24 * 60 * 60 * 1000
const LOGIN_WINDOW = 15 * 60 * 1000
const LOGIN_LIMIT = 10

function safeMediaKey(key) {
  return /^(hero-image|album-image:[\w-]+)$/.test(key) ? key : null
}

function mediaPaths(key) {
  const encoded = Buffer.from(key).toString('base64url')
  const mediaFile = resolve(mediaDirectory, encoded)
  return { mediaFile, metaFile: `${mediaFile}.json` }
}

async function readBody(request, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new Error('请求内容过大。')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function authConfigured() {
  try {
    await readFile(authFile)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

function getCookie(request, name) {
  const cookies = request.headers.cookie?.split(';') ?? []
  const entry = cookies.map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(`${name}=`))
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : ''
}

function authorized(request) {
  const token = getCookie(request, 'only_us_session')
  const expiresAt = sessions.get(token)
  if (!expiresAt) return false
  if (expiresAt <= Date.now()) {
    sessions.delete(token)
    return false
  }
  return true
}

function setSession(request, response) {
  const token = randomBytes(32).toString('base64url')
  sessions.set(token, Date.now() + SESSION_DURATION)
  const forwardedProtocol = String(request.headers['x-forwarded-proto'] || '')
  const secure = forwardedProtocol === 'https' || request.socket.encrypted
  response.setHeader('Set-Cookie', `only_us_session=${token}; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict; Max-Age=${SESSION_DURATION / 1000}`)
}

function clearSession(request, response) {
  sessions.delete(getCookie(request, 'only_us_session'))
  response.setHeader('Set-Cookie', 'only_us_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0')
}

function sameOrigin(request) {
  const origin = request.headers.origin
  if (!origin) return request.headers['sec-fetch-site'] !== 'cross-site'
  try {
    return new URL(origin).host === request.headers.host
  } catch {
    return false
  }
}

async function passwordMatches(password) {
  const saved = JSON.parse(await readFile(authFile, 'utf8'))
  const salt = Buffer.from(saved.salt, 'base64url')
  const expected = Buffer.from(saved.hash, 'base64url')
  const actual = await scrypt(password, salt, expected.length)
  return timingSafeEqual(expected, actual)
}

function loginLimited() {
  const now = Date.now()
  while (loginAttempts.length && loginAttempts[0] < now - LOGIN_WINDOW) loginAttempts.shift()
  return loginAttempts.length >= LOGIN_LIMIT
}

async function api(request, response, pathname) {
  response.setHeader('Cache-Control', 'no-store')

  if (pathname === '/api/auth/status' && request.method === 'GET') {
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({ configured: await authConfigured(), authenticated: authorized(request) }))
    return true
  }

  if (pathname === '/api/auth/login' && request.method === 'POST') {
    if (!sameOrigin(request)) {
      response.statusCode = 403
      response.end('Forbidden')
      return true
    }
    if (loginLimited()) {
      response.statusCode = 429
      response.end('Too many attempts. Try again later.')
      return true
    }
    let body
    try {
      body = JSON.parse((await readBody(request, 4096)).toString('utf8'))
    } catch {
      response.statusCode = 400
      response.end('Invalid request')
      return true
    }
    if (!(await authConfigured())) {
      response.statusCode = 503
      response.end('Set the shared password on the Mac first.')
      return true
    }
    if (typeof body.password !== 'string' || !(await passwordMatches(body.password))) {
      loginAttempts.push(Date.now())
      response.statusCode = 401
      response.end('Incorrect password')
      return true
    }
    loginAttempts.length = 0
    setSession(request, response)
    response.statusCode = 204
    response.end()
    return true
  }

  if (pathname === '/api/auth/logout' && request.method === 'POST') {
    if (!sameOrigin(request)) {
      response.statusCode = 403
      response.end('Forbidden')
      return true
    }
    clearSession(request, response)
    response.statusCode = 204
    response.end()
    return true
  }

  if (pathname.startsWith('/api/') && pathname !== '/api/health' && !authorized(request)) {
    response.statusCode = 401
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({ error: 'authentication required' }))
    return true
  }

  if (pathname === '/api/health') {
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({ ok: true }))
    return true
  }

  if (pathname === '/api/state' && request.method === 'GET') {
    try {
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.end(await readFile(stateFile, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      response.statusCode = 404
      response.end()
    }
    return true
  }

  if (pathname === '/api/state' && request.method === 'PUT') {
    const state = JSON.parse((await readBody(request, 5 * 1024 * 1024)).toString('utf8'))
    if (!state?.profile || !Array.isArray(state.calendar) || !Array.isArray(state.letters) || !Array.isArray(state.album) || !Array.isArray(state.plans)) {
      response.statusCode = 400
      response.end('Invalid shared state')
      return true
    }
    await mkdir(dataDirectory, { recursive: true })
    const { entryPassword: _legacyPassword, ...safeProfile } = state.profile
    const updated = { ...state, profile: safeProfile, updatedAt: new Date().toISOString() }
    await writeFile(stateFile, JSON.stringify(updated), { mode: 0o600 })
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({ updatedAt: updated.updatedAt }))
    return true
  }

  if (pathname.startsWith('/api/media/')) {
    const key = safeMediaKey(decodeURIComponent(pathname.slice('/api/media/'.length)))
    if (!key) {
      response.statusCode = 400
      response.end('Invalid media key')
      return true
    }
    const { mediaFile, metaFile } = mediaPaths(key)
    if (request.method === 'GET') {
      try {
        const [bytes, metadata] = await Promise.all([readFile(mediaFile), readFile(metaFile, 'utf8')])
        response.setHeader('Content-Type', JSON.parse(metadata).type || 'application/octet-stream')
        response.end(bytes)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        response.statusCode = 404
        response.end()
      }
      return true
    }
    if (request.method === 'PUT') {
      const bytes = await readBody(request, 25 * 1024 * 1024)
      await mkdir(mediaDirectory, { recursive: true })
      await Promise.all([
        writeFile(mediaFile, bytes, { mode: 0o600 }),
        writeFile(metaFile, JSON.stringify({ type: request.headers['content-type'] || 'application/octet-stream' }), { mode: 0o600 }),
      ])
      response.statusCode = 204
      response.end()
      return true
    }
    if (request.method === 'DELETE') {
      await Promise.all([unlink(mediaFile).catch(() => undefined), unlink(metaFile).catch(() => undefined)])
      response.statusCode = 204
      response.end()
      return true
    }
  }

  response.statusCode = 404
  response.end()
  return true
}

async function serveStatic(response, pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname
  const filePath = resolve(dist, `.${requested}`)
  const target = filePath.startsWith(dist) && existsSync(filePath) ? filePath : join(dist, 'index.html')
  const content = await readFile(target)
  const extension = extname(target)
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
  response.setHeader('Content-Type', types[extension] || 'application/octet-stream')
  response.end(content)
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
    if (url.pathname.startsWith('/api/')) await api(request, response, url.pathname)
    else await serveStatic(response, url.pathname)
  } catch (error) {
    response.statusCode = error instanceof SyntaxError ? 400 : 500
    response.end(error instanceof Error ? error.message : 'Only Us server error')
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Only Us is running at http://127.0.0.1:${port}`)
})
