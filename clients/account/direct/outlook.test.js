'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {randomUUID} = require('node:crypto')
const {authorize, createMailer} = require('./outlook')

const clientId = randomUUID()
const email = 'target@example.org'
const mail = {purpose: 'login', code: '001257', email: 'other@example.org'}
const auth = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/'
const graph = 'https://graph.microsoft.com'
const json = (body, status = 200) => Response.json(body, {status})
const accepted = () => new Response(null, {status: 202})

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlook-test-'))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  const file = path.join(dir, 'outlook.json')
  function write(refreshToken) {
    fs.writeFileSync(file, JSON.stringify({clientId, refreshToken}), {mode: 0o600})
  }
  return {dir, file, write, read: () => JSON.parse(fs.readFileSync(file, 'utf8'))}
}

function deviceFlow(dir, reportedEmail = email) {
  const codes = [], intervals = [], requests = []
  const replies = [
    json({user_code: 'ABC-DEFGH', device_code: 'device', expires_in: 900, interval: 3}),
    json({error: 'authorization_pending'}, 400),
    json({error: 'slow_down'}, 400),
    json({access_token: 'access', refresh_token: 'first'}),
    json({email: reportedEmail})
  ]
  return {
    codes, intervals, requests,
    run: () => authorize({
      dir, clientId, email, showCode: code => codes.push(code),
      sleep: async delay => intervals.push(delay),
      fetchImpl: async (url, options) => {
        requests.push({url, ...options})
        return replies.shift()
      }
    })
  }
}

test('device flow requests only identity, offline and send scopes, validates mailbox and stores refresh token privately', async t => {
  const {dir, file, read} = fixture(t)
  const flow = deviceFlow(dir, email.toUpperCase())
  await flow.run()
  assert.deepEqual(flow.codes, ['ABC-DEFGH'])
  assert.deepEqual(flow.intervals, [3000, 3000, 8000])
  assert.equal(flow.requests[0].url, auth + 'devicecode')
  assert.equal(flow.requests[0].body.get('client_id'), clientId)
  assert.equal(flow.requests[0].body.get('scope'), 'openid email offline_access https://graph.microsoft.com/Mail.Send')
  assert.equal(flow.requests[1].url, auth + 'token')
  assert.equal(flow.requests[1].body.get('device_code'), 'device')
  assert.equal(flow.requests.at(-1).url, graph + '/oidc/userinfo')
  assert.equal(flow.requests.at(-1).headers.Authorization, 'Bearer access')
  assert.deepEqual(read(), {clientId, refreshToken: 'first'})
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(fs.readdirSync(dir), ['outlook.json'])
})

test('an unexpected signed-in mailbox cannot replace an existing authorization', async t => {
  const {dir, read, write} = fixture(t)
  write('original')
  await assert.rejects(deviceFlow(dir, 'other@example.org').run(), /主邮箱不符/)
  assert.equal(read().refreshToken, 'original')
})

test('lazy configuration, concurrent refresh, rotation, all message purposes and reauthorization', async t => {
  const {dir, read, write} = fixture(t)
  const requests = [], tokens = []
  const sender = createMailer({dir, fetchImpl: async (url, options) => {
    requests.push({url, ...options})
    if (url === auth + 'token') {
      tokens.push(options.body.get('refresh_token'))
      return json({access_token: 'active', refresh_token: 'rotated', expires_in: 3600})
    }
    return accepted()
  }})
  await assert.rejects(sender(mail), /授权不可用/)
  assert.equal(requests.length, 0)
  write('first')
  await Promise.all(['signup', 'login', 'reset'].map(purpose => sender({...mail, purpose})))
  assert.equal(read().refreshToken, 'rotated')
  assert.deepEqual(tokens, ['first'])
  const messages = requests.slice(1)
  assert.equal(messages.length, 3)
  assert.equal(new Set(messages.map(r => JSON.parse(r.body).message.subject)).size, 3)
  for (const request of messages) {
    assert.equal(request.url, graph + '/v1.0/me/sendMail')
    assert.equal(request.headers.Authorization, 'Bearer active')
    assert.equal(request.redirect, 'error')
    assert(request.signal instanceof AbortSignal)
    const {message, saveToSentItems} = JSON.parse(request.body)
    assert.equal(saveToSentItems, false)
    assert.equal(message.body.contentType, 'Text')
    assert(message.body.content.includes(mail.code))
    assert(message.body.content.includes('10 分钟'))
    assert.deepEqual(message.toRecipients, [{emailAddress: {address: mail.email}}])
  }
  write('external')
  await sender(mail)
  assert.deepEqual(tokens, ['first', 'external'])
})

test('retry only after explicit denial, never after uncertain delivery or timeout', async t => {
  const {dir, write} = fixture(t)
  write('start')
  const replies = [
    json({access_token: 'a', refresh_token: 'next', expires_in: 3600}),
    new Response(null, {status: 401}),
    json({access_token: 'b', expires_in: 3600}),
    accepted(),
    json({error: 'provider detail'}, 403)
  ]
  let calls = 0
  const sender = createMailer({dir, fetchImpl: async () => {
    calls++
    if (!replies.length) throw Error('provider detail')
    return replies.shift()
  }})
  await sender(mail)
  assert.equal(calls, 4)
  await assert.rejects(sender(mail), /未接受请求/)
  assert.equal(calls, 5)
  await assert.rejects(sender(mail), /失败或超时/)
  assert.equal(calls, 6)
  await assert.rejects(sender({...mail, email: 'a@example.org\r\nb@example.org'}), /无效/)
  assert.equal(calls, 6)
})

test('reauthorization during an in-flight refresh wins', async t => {
  const {dir, write, read} = fixture(t)
  write('old')
  const sender = createMailer({dir, fetchImpl: async () => {
    write('external')
    return json({access_token: 'a', refresh_token: 'stale', expires_in: 3600})
  }})
  await assert.rejects(sender(mail), /刚刚更新/)
  assert.equal(read().refreshToken, 'external')
})
