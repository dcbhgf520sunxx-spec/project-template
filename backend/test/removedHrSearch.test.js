const assert = require('node:assert/strict')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const db = require('../src/db')
const accessLog = require('../src/services/accessLogService')

process.env.JWT_SECRET = 'test-only-removed-hr-search-secret'
const app = require('../src/app')
const httpFetch = globalThis.fetch

async function fixture(t, { permitted = true } = {}) {
  const queries = []
  let outboundCalls = 0
  const previousHrUrl = process.env.HR_API_URL
  process.env.HR_API_URL = 'http://hr.invalid'
  t.after(() => {
    if (previousHrUrl === undefined) delete process.env.HR_API_URL
    else process.env.HR_API_URL = previousHrUrl
  })
  t.mock.method(globalThis, 'fetch', async () => {
    outboundCalls++
    throw new Error('移除 HR 查询后不应再发起外部请求')
  })
  t.mock.method(accessLog, 'isSessionActive', async () => true)
  t.mock.method(db, 'prepare', sql => {
    queries.push(sql)
    if (sql.includes('SELECT first_login')) return { get: async () => ({ first_login: 0 }) }
    if (sql.includes('FROM pms_menu')) return { get: async () => ({ id: 1 }) }
    if (sql.includes('FROM pms_role_menu')) return { all: async () => permitted ? [{}] : [] }
    if (sql.includes('WHERE pms_user.id = ?')) {
      return { get: async id => {
        assert.equal(id, '7')
        return { id: 7, employee_no: 'test-7', real_name: '测试用户', status: 1 }
      } }
    }
    if (sql.includes('FROM pms_user_role')) return { all: async () => [] }
    throw new Error(`Unexpected SQL: ${sql}`)
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const token = jwt.sign({ userId: 1, sessionId: 'test-session' }, process.env.JWT_SECRET)
  const request = async (path, { auth = true, method = 'GET' } = {}) => {
    const response = await httpFetch(`http://127.0.0.1:${server.address().port}/api/users${path}`, {
      method,
      headers: auth ? { authorization: `Bearer ${token}` } : {}
    })
    return { status: response.status, body: await response.json() }
  }
  return { request, queries, outboundCalls: () => outboundCalls }
}

test('即使配置 HR 地址，有权限的用户访问旧查询地址也只返回 404，不访问 HR 或查询用户详情', async t => {
  const f = await fixture(t)
  for (const path of ['/hr-search', '/hr-search?keyword=a', '/HR-SEARCH/?keyword=admin', '/hr%2Dsearch?keyword=7']) {
    const result = await f.request(path)
    assert.equal(result.status, 404)
    assert.equal(result.body.data, null)
  }
  assert.equal(f.outboundCalls(), 0)
  assert.ok(!f.queries.some(sql => sql.includes('WHERE pms_user.id = ?')))
})

test('移除 HR 查询后正常用户详情仍由原接口返回', async t => {
  const f = await fixture(t)
  const result = await f.request('/7')
  assert.equal(result.status, 200)
  assert.equal(result.body.data.employee_no, 'test-7')
  assert.deepEqual(result.body.data.role_ids, [])
  assert.equal(f.outboundCalls(), 0)
})

test('无效用户 ID 不进入写入处理', async t => {
  const f = await fixture(t)
  for (const [method, path] of [['PUT', '/hr-search'], ['DELETE', '/hr-search'], ['PUT', '/hr-search/status'], ['PUT', '/hr-search/reset-password']]) {
    assert.equal((await f.request(path, { method })).status, 404)
  }
  assert.equal(f.outboundCalls(), 0)
})

test('用户接口继续保留登录与用户管理权限检查', async t => {
  const f = await fixture(t, { permitted: false })
  assert.equal((await f.request('/7', { auth: false })).status, 401)
  assert.equal((await f.request('/7')).status, 403)
  assert.equal((await f.request('/hr-search')).status, 403)
  assert.equal(f.outboundCalls(), 0)
})
