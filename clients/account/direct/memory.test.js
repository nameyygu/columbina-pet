'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const {DatabaseSync} = require('node:sqlite')
const {createMemoryStore} = require('./memory')

function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return {db, sync: createMemoryStore(db)}
}

test('independent merges, overwrite, pinning, deletion and offline replay', async t => {
  const {sync} = setup(t)
  const {createSync} = await import('../../web/public/account/sync.js')
  let lost = false
  function client(items) {
    let state = {items, account: null}
    const engine = createSync({
      read: () => structuredClone(state),
      write: async (_, next) => { state = structuredClone(next); return true }
    }, {
      verify: async () => ({
        access_token: 'test', refresh_token: 'mock', user: {id: 'u'}, expires_in: 3600
      }),
      cloud: async (_, body) => {
        const result = sync('u', body)
        if (lost) {
          lost = false
          throw Error('Lost response')
        }
        return result
      }
    })
    return {engine, items: () => state.items}
  }
  const a = client({茶: false}), b = client({茶: true, 梨: false}), c = client({私人: true})
  const [pa, pb, pc] = await Promise.all([a, b, c].map(d => d.engine.verify({}, 'test@example.org', '123456')))
  await c.engine.join(pc, false)
  assert.deepEqual(c.items(), {})
  await Promise.all([a.engine.join(pa, true), b.engine.join(pb, true)])
  await c.engine.tick()
  assert.deepEqual(c.items(), {茶: true, 梨: false})
  delete c.items().梨
  lost = true
  await assert.rejects(c.engine.tick(), /Lost response/)
  b.items().梨 = true
  await b.engine.tick()
  assert.deepEqual(b.items(), {茶: true})
  b.items().梨 = false
  await b.engine.tick()
  await c.engine.tick()
  assert.deepEqual(c.items(), {茶: true, 梨: false})
  await c.engine.logout(false)
  assert.deepEqual(c.items(), {私人: true})
})

test('device sequences survive reopen, reject gaps and stay scoped to owner', t => {
  const {sync, db} = setup(t)
  const device_id = randomUUID()
  const initial = {device_id, step: 1, additions: {西瓜: true}}
  assert.deepEqual(sync('a', initial), {items: {西瓜: true}, revision: 1})
  assert.deepEqual(sync('b', {}), {items: {}, revision: 0})
  assert.equal(sync('b', {...initial, additions: {草莓: false}}).revision, 1)
  const resumed = createMemoryStore(db)
  assert.throws(() => resumed('a', {device_id, step: 3}), {status: 409})
  assert.equal(resumed('a', {device_id, step: 2, additions: {西瓜: false}}).revision, 1)
  assert.equal(resumed('a', {device_id, step: 3, removals: ['西瓜']}).revision, 2)
  assert.deepEqual(resumed('a', initial), {items: {}, revision: 2})
  assert.deepEqual(resumed('b', {}).items, {草莓: false})
})

test('untrusted memory names round-trip without affecting prototypes', t => {
  const {sync} = setup(t)
  const device_id = randomUUID()
  const additions = {['__proto__']: true, constructor: false, toString: true, "a'b": true}
  sync('u', {device_id, step: 1, additions})
  const {items} = sync('u', {})
  assert.deepEqual(items, additions)
  assert.equal(Object.getPrototypeOf(items), Object.prototype)
  assert.deepEqual(sync('u', {device_id, step: 2, removals: ['__proto__', "a'b"]}).items,
    {constructor: false, toString: true})
})

test('invalid or oversized changes and failed acknowledgements roll back', t => {
  const {sync, db} = setup(t)
  const first = {device_id: randomUUID(), step: 1}
  for (const body of [null, [], {owner: 'b'}, {additions: {x: false}}, {...first, step: 0},
      {...first, device_id: 'invalid'}, {...first, additions: {x: 1}}, {...first, pins: {' ': true}},
      {...first, pins: null}, {...first, removals: [false]}, {...first, additions: {['a'.repeat(401)]: true}}]) {
    assert.throws(() => sync('u', body), {status: 400})
  }
  const large = Object.fromEntries(Array.from({length: 4000}, (_, i) => ['猫'.repeat(390) + i, true]))
  assert.throws(() => sync('u', {...first, additions: large}), {status: 413})
  assert.throws(() => sync('u', {...first, additions: large, pins: large}), {status: 413})
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON memory_devices BEGIN SELECT RAISE(ABORT,'fail'); END")
  assert.throws(() => sync('u', {...first, additions: {甲: true}}), /fail/)
  db.exec('DROP TRIGGER fail')
  assert.deepEqual(sync('u', {}), {items: {}, revision: 0})
  assert.deepEqual(sync('u', {...first, additions: {乙: false}}), {items: {乙: false}, revision: 1})
})
