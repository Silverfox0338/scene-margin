// Run with: npm run test:server. Needs openssl to make throwaway certificates; skipped without it.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request as plainRequest } from 'node:http'
import { request as secureRequest } from 'node:https'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { connect } from 'node:tls'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const program = join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')
const folder = mkdtempSync(join(tmpdir(), 'scenemargin-https-'))
const secret = randomBytes(12).toString('hex')
const hasOpenssl = spawnSync('openssl', ['version']).status === 0
const certFile = join(folder, 'cert.pem')
const keyFile = join(folder, 'key.pem')
const running = new Set()

function makeCertificate(name) {
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2',
    '-keyout', keyFile, '-out', certFile, '-subj', `/CN=${name}`, '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { encoding: 'utf8' })
  assert.equal(made.status, 0, made.stderr)
}

function environment(name, extra = {}) {
  return { ...process.env, SCENEMARGIN_SITE: join(folder, 'site'), SCENEMARGIN_DATA: join(folder, name), SCENEMARGIN_PORT: '0', SCENEMARGIN_HOST: '127.0.0.1', ...extra }
}

/** Starts a server. waitFor resolves when a line matching the pattern appears after the call, or rejects with the output if the server stops. */
function start(args, env) {
  const child = spawn(process.execPath, [program, ...args], { env })
  running.add(child)
  let output = ''
  const waiting = new Set()
  const check = () => { for (const wait of waiting) { const match = output.slice(wait.from).match(wait.pattern); if (match) { waiting.delete(wait); wait.resolve(match[1]) } } }
  child.stdout.on('data', data => { output += data; check() })
  child.stderr.on('data', data => { output += data; check() })
  const exited = new Promise(resolve => child.on('exit', code => {
    running.delete(child)
    for (const wait of waiting) wait.reject(new Error(`The server stopped (${code}): ${output}`))
    resolve({ code, output })
  }))
  const waitFor = (pattern, from = output.length) => new Promise((resolve, reject) => { waiting.add({ pattern, from, resolve, reject }); check() })
  const address = waitFor(/Scene Margin is at (https?:\S+)\//, 0)
  address.catch(() => {})
  return { waitFor, exited, address, stop: () => { child.kill(); return exited } }
}

/** One request with node's own client, so the Host header and certificate are under the test's control. */
function call(address, method, path, { body, headers = {}, ca } = {}) {
  const url = new URL(path, address)
  const send = url.protocol === 'https:' ? secureRequest : plainRequest
  return new Promise((resolve, reject) => {
    const outgoing = send(url, { method, ca, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, response => {
      let text = ''
      response.on('data', chunk => { text += chunk })
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: text.startsWith('{') ? JSON.parse(text) : text }))
    })
    outgoing.on('error', reject)
    outgoing.end(body && JSON.stringify(body))
  })
}

function certificateName(port) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port, rejectUnauthorized: false }, () => { resolve(socket.getPeerCertificate().subject.CN); socket.end() })
    socket.on('error', reject)
  })
}

before(() => {
  mkdirSync(join(folder, 'site'), { recursive: true })
  writeFileSync(join(folder, 'site', 'index.html'), '<!doctype html><title>Scene Margin</title>')
  if (hasOpenssl) makeCertificate('first')
})
after(async () => {
  await Promise.all([...running].map(child => new Promise(resolve => { child.on('exit', resolve); child.kill() })))
  rmSync(folder, { recursive: true, force: true })
})

test('serves over HTTPS with a Secure cookie and sends plain HTTP there', { skip: !hasOpenssl && 'openssl is not installed' }, async () => {
  const redirectPort = 20000 + Math.floor(Math.random() * 20000)
  const server = start(['--tls-cert', certFile, '--tls-key', keyFile, '--redirect-port', String(redirectPort)], environment('tls', { SCENEMARGIN_TLS_CHECK_SECONDS: '0.2' }))
  const address = await server.address
  assert.match(address, /^https:\/\/127\.0\.0\.1:\d+$/)
  const ca = readFileSync(certFile)
  const page = await call(address, 'GET', '/', { ca })
  assert.equal(page.status, 200)
  assert.match(page.body, /Scene Margin/)

  const port = new URL(address).port
  assert.equal((await call(address, 'POST', '/api/setup', { ca, body: { passphrase: secret }, headers: { origin: `http://127.0.0.1:${port}` } })).status, 403,
    'a page on plain HTTP is another site')
  const setup = await call(address, 'POST', '/api/setup', { ca, body: { passphrase: secret }, headers: { origin: `https://127.0.0.1:${port}` } })
  assert.equal(setup.status, 200)
  assert.match(setup.headers['set-cookie'][0], /HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/)

  await server.waitFor(/(Plain HTTP on port \d+)/, 0)
  const moved = await call(`http://127.0.0.1:${redirectPort}`, 'GET', '/#/documents?x=1', { headers: { host: `scripts.local:${redirectPort}` } })
  assert.equal(moved.status, 301)
  assert.equal(moved.headers.location, `https://scripts.local:${port}/`)
  const deep = await call(`http://127.0.0.1:${redirectPort}`, 'GET', '/assets/a.js?v=2', { headers: { host: 'evil.example' } })
  assert.equal(deep.headers.location, `https://127.0.0.1:${port}/assets/a.js?v=2`, 'an unknown name falls back to the server address')

  // A renewed certificate is used without a restart, and a broken one is ignored.
  assert.equal(await certificateName(port), 'first')
  const renewed = server.waitFor(/(Loaded the renewed certificate)/)
  makeCertificate('renewed')
  await renewed
  assert.equal(await certificateName(port), 'renewed')
  const broken = server.waitFor(/(previous one stays in use)/)
  writeFileSync(keyFile, 'not a key')
  await broken
  assert.equal(await certificateName(port), 'renewed')
  await server.stop()
  makeCertificate('first')
})

test('trusts a proxy only when told to', async () => {
  const proxied = start(['--behind-proxy', '--allow-host', 'Scripts.Example.com'], environment('proxy'))
  const address = await proxied.address
  const fromProxy = { host: 'scripts.example.com', origin: 'https://scripts.example.com', 'x-forwarded-proto': 'https' }
  const setup = await call(address, 'POST', '/api/setup', { body: { passphrase: secret }, headers: fromProxy })
  assert.equal(setup.status, 200)
  assert.match(setup.headers['set-cookie'][0], /; Secure$/)
  assert.equal((await call(address, 'GET', '/api/status', { headers: { ...fromProxy, host: 'evil.example', origin: 'https://evil.example' } })).status, 403,
    'names that were not allowed are still refused')
  const local = await call(address, 'POST', '/api/login', { body: { passphrase: secret }, headers: { host: 'scenemargin:8787', origin: 'http://scenemargin:8787' } })
  assert.equal(local.status, 200, 'plain HTTP on the home network still works behind the proxy')
  assert.doesNotMatch(local.headers['set-cookie'][0], /Secure/)
  await proxied.stop()

  const direct = start([], environment('direct'))
  const plain = await direct.address
  const spoofed = await call(plain, 'POST', '/api/setup', { body: { passphrase: secret }, headers: { host: 'scenemargin', origin: 'https://scenemargin', 'x-forwarded-proto': 'https' } })
  assert.equal(spoofed.status, 403, 'X-Forwarded-Proto means nothing without --behind-proxy')
  assert.equal((await call(plain, 'GET', '/api/status', { headers: { host: 'scripts.example.com' } })).status, 403)
  await direct.stop()
})

test('refuses settings that cannot work', async () => {
  const cases = [
    [['--tls-cert', certFile], /both a certificate/],
    [['--redirect-port', '8080'], /needs --tls-cert/],
    [['--tls-cert', certFile, '--tls-key', keyFile, '--behind-proxy'], /either --tls-cert or --behind-proxy/],
    [['--tls-cert', join(folder, 'missing.pem'), '--tls-key', keyFile], /could not be used/],
  ]
  for (const [args, message] of cases) {
    const { code, output } = await start(args, environment('refused')).exited
    assert.equal(code, 1, args.join(' '))
    assert.match(output, message)
  }
})
