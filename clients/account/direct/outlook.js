'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {randomUUID} = require('node:crypto')
const {setTimeout: wait} = require('node:timers/promises')

const login = 'https://login.microsoftonline.com/consumers/oauth2/v2.0'
const graph = 'https://graph.microsoft.com'
const scope = 'openid email offline_access https://graph.microsoft.com/Mail.Send'
const clientPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const mailboxPattern = /^[-a-z0-9._+%]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i
const actions = {signup: '注册账号', login: '登录账号', reset: '重置密码'}

function credentialsFile(dir = process.env.OUTLOOK_DIR || process.cwd()) {
  return path.resolve(dir, 'outlook.json')
}

function save(file, clientId, refreshToken) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, JSON.stringify({clientId, refreshToken}), {mode: 0o600, flag: 'wx', flush: true})
    fs.renameSync(tmp, file)
  } finally {
    fs.rmSync(tmp, {force: true})
  }
}

function read(file) {
  try {
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || (process.platform !== 'win32' && (stat.mode & 0o077))) throw Error()
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!clientPattern.test(value.clientId) || typeof value.refreshToken !== 'string' || !value.refreshToken) throw Error()
    return value
  } catch {
    throw Error('邮箱授权不可用，请检查凭据文件和权限。')
  }
}

async function request(fetchImpl, url, options, timeout = 12000) {
  try {
    const response = await fetchImpl(url, {...options, redirect: 'error', signal: AbortSignal.timeout(timeout)})
    if (response.status === 202 || response.status === 401) return {status: response.status}
    return {status: response.status, data: await response.json()}
  } catch {
    throw Error('邮件服务请求失败或超时。')
  }
}

function oauth(fetchImpl, endpoint, params) {
  return request(fetchImpl, login + '/' + endpoint, {method: 'POST', body: new URLSearchParams(params)})
}

async function authorize({clientId, email, dir, showCode, fetchImpl = fetch, sleep = wait}) {
  if (!clientPattern.test(clientId) || typeof email !== 'string' || !mailboxPattern.test(email))
    throw Error('请填写应用客户端 ID 和预期的主邮箱。')
  const file = credentialsFile(dir)
  fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700})
  const start = await oauth(fetchImpl, 'devicecode', {client_id: clientId, scope})
  const device = start.data
  if (start.status !== 200 || !device?.device_code || typeof device.user_code !== 'string' || !/^[A-Z0-9-]{6,20}$/i.test(device.user_code) ||
      !Number.isFinite(device.expires_in) || device.expires_in <= 0)
    throw Error('获取设备授权码失败，请检查是否启用个人账号和公共客户端流程。')
  const expires = Date.now() + device.expires_in * 1000
  let interval = (device.interval > 0 ? device.interval : 5) * 1000
  showCode(device.user_code)
  while (Date.now() + interval < expires) {
    await sleep(interval)
    const {status, data} = await oauth(fetchImpl, 'token', {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: clientId, device_code: device.device_code
    })
    if (data?.error === 'authorization_pending') continue
    if (data?.error === 'slow_down') {
      interval += 5000
      continue
    }
    if (status !== 200 || !data?.access_token || !data.refresh_token) throw Error('账号授权未完成，请重试。')
    const identity = await request(fetchImpl, graph + '/oidc/userinfo', {
      headers: {Authorization: 'Bearer ' + data.access_token}
    })
    if (identity.status !== 200 || typeof identity.data?.email !== 'string' || identity.data.email.toLowerCase() !== email.toLowerCase())
      throw Error('微软返回的邮箱与预期主邮箱不符，请切换账号后重试。')
    save(file, clientId, data.refresh_token)
    return
  }
  throw Error('设备授权码已过期，请重新运行。')
}

function createMailer({dir, fetchImpl = fetch} = {}) {
  const file = credentialsFile(dir)
  let cached, refreshing

  async function refresh({clientId, refreshToken}) {
    const {status, data} = await oauth(fetchImpl, 'token', {
      client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken, scope
    })
    if (status !== 200 || !data?.access_token || !Number.isFinite(data.expires_in))
      throw Error('发信凭据刷新失败，请检查邮箱授权。')
    const latest = read(file)
    if (latest.clientId !== clientId || latest.refreshToken !== refreshToken)
      throw Error('邮箱授权刚刚更新，请重试。')
    const rotated = data.refresh_token || refreshToken
    if (rotated !== refreshToken) save(file, clientId, rotated)
    cached = {clientId, refreshToken: rotated, token: data.access_token, until: Date.now() + data.expires_in * 1000}
    return cached
  }

  async function access() {
    if (refreshing) return refreshing
    const stored = read(file)
    if (cached?.clientId === stored.clientId && cached.refreshToken === stored.refreshToken &&
        cached.until > Date.now() + 60000) return cached
    refreshing = refresh(stored).finally(() => { refreshing = null })
    return refreshing
  }

  return async function sendCode({email, code, purpose}) {
    if (typeof email !== 'string' || !mailboxPattern.test(email) || email.length > 254 ||
        !['string','number'].includes(typeof code) || !/^\d{6,10}$/.test(code) ||
        typeof purpose !== 'string' || !Object.hasOwn(actions, purpose))
      throw Error('无效的发信请求。')
    const action = actions[purpose]
    const payload = JSON.stringify({
      message: {
        subject: '桌宠 · ' + action + '验证码',
        body: {contentType: 'Text', content: '你正在' + action + '。验证码为 ' + code +
          '，10 分钟内有效。请勿转发。若非本人操作，可忽略此邮件。'},
        toRecipients: [{emailAddress: {address: email}}]
      },
      saveToSentItems: false
    })
    for (let attempt = 0; attempt < 2; attempt++) {
      const auth = await access()
      const {status} = await request(fetchImpl, graph + '/v1.0/me/sendMail', {
        method: 'POST', body: payload,
        headers: {Authorization: 'Bearer ' + auth.token, 'Content-Type': 'application/json'}
      })
      if (status === 202) return
      if (status !== 401) break
      if (cached === auth) cached = null
    }
    throw Error('邮件服务未接受请求，请稍后重试。')
  }
}

module.exports = {createMailer, authorize}
