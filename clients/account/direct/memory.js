'use strict'

const maxMemoryBytes = 4_000_000
const maxUpdateBytes = 8_000_000
const devicePattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const fields = new Set(['device_id', 'step', 'additions', 'pins', 'removals'])

function reject(status, message) {
  throw Object.assign(new Error(message), {status})
}

function record(value) {
  if (!value || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function validText(text) {
  return typeof text === 'string' && text.length <= 400 && text.trim() !== '' && text.isWellFormed()
}

function validate(owner, body) {
  if (typeof owner !== 'string' || !owner.trim() || owner.includes('\0') || !owner.isWellFormed())
    reject(400, 'Invalid owner')
  if (!record(body) || Object.keys(body).some(key => !fields.has(key)))
    reject(400, 'Invalid request')
  const {device_id: device = null, step = 0, additions = {}, pins = {}, removals = []} = body
  for (const map of [additions, pins]) {
    if (!record(map)) reject(400, 'Invalid memory map')
    for (const [text, pin] of Object.entries(map)) {
      if (!validText(text) || typeof pin !== 'boolean') reject(400, 'Invalid memory entry')
    }
  }
  if (!Array.isArray(removals) || !removals.every(validText)) reject(400, 'Invalid removals')
  if (device === null && step === 0 && !Object.keys(additions).length &&
      !Object.keys(pins).length && !removals.length) return null
  if (typeof device !== 'string' || !devicePattern.test(device) || !Number.isSafeInteger(step) || step < 1)
    reject(400, 'Invalid device or sequence')
  if (Buffer.byteLength(JSON.stringify(body)) > maxUpdateBytes) reject(413, 'Update too large')
  return {device: device.toLowerCase(), step, additions, pins, removals}
}

function createMemoryStore(db) {
  if (!db.prepare('PRAGMA busy_timeout').get().timeout) db.exec('PRAGMA busy_timeout=5000')
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_accounts (
      owner TEXT PRIMARY KEY, items TEXT NOT NULL, revision INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS memory_devices (
      owner TEXT NOT NULL REFERENCES memory_accounts(owner) ON DELETE CASCADE,
      device TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(owner,device)
    ) STRICT;
  `)
  const read = db.prepare('SELECT items,revision FROM memory_accounts WHERE owner=?')
  const getSeq = db.prepare('SELECT seq FROM memory_devices WHERE owner=? AND device=?')
  const save = db.prepare(`
    INSERT INTO memory_accounts(owner,items,revision) VALUES(?,?,?)
    ON CONFLICT(owner) DO UPDATE SET items=excluded.items, revision=excluded.revision
  `)
  const acknowledge = db.prepare(`
    INSERT INTO memory_devices(owner,device,seq) VALUES(?,?,?)
    ON CONFLICT(owner,device) DO UPDATE SET seq=excluded.seq
  `)

  function snapshot(owner) {
    const row = read.get(owner)
    return row ? {items: JSON.parse(row.items), revision: row.revision} : {items: {}, revision: 0}
  }

  function apply(owner, update) {
    const {device, step, removals, additions, pins} = update
    const last = getSeq.get(owner, device)?.seq ?? 0
    if (step > last + 1) reject(409, 'Unexpected sequence')
    const current = snapshot(owner)
    if (step <= last) return current

    const result = new Map(Object.entries(current.items))
    for (const text of removals) result.delete(text)
    for (const [text, pin] of Object.entries(additions)) result.set(text, pin || result.get(text) === true)
    for (const [text, pin] of Object.entries(pins)) {
      if (result.has(text)) result.set(text, pin)
    }
    const changed = result.size !== Object.keys(current.items).length ||
      [...result].some(([text, pin]) => current.items[text] !== pin)
    if (changed || !last) {
      const items = Object.fromEntries(result)
      const json = JSON.stringify(items)
      if (Buffer.byteLength(json) > maxMemoryBytes) reject(413, 'Memory size limit')
      current.items = items
      if (changed) current.revision++
      save.run(owner, json, current.revision)
    }
    acknowledge.run(owner, device, step)
    return current
  }

  return function sync(owner, body) {
    const update = validate(owner, body)
    if (!update) return snapshot(owner)
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = apply(owner, update)
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }
}

module.exports = {createMemoryStore}
