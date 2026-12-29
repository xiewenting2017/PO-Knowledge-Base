import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// supabase.ts 内部通过 localStorage 读写登录态、通过 fetch 调用本地接口；
// 测试环境（node）下注入最小 localStorage / window / fetch 桩，避免引入新依赖。
function installBrowserStubs() {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: (k) => { store.delete(k) },
    clear: () => { store.clear() },
  }
  globalThis.window = { location: { hostname: 'localhost' } }
  return store
}

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

let store
let supabase
let onAuthStateChange

beforeEach(async () => {
  vi.resetModules()
  store = installBrowserStubs()
  supabase = await import('./supabase')
  onAuthStateChange = supabase.onAuthStateChange
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function seedSession(user, token = 'token-1') {
  store.set('kb_local_auth_token', token)
  store.set('kb_local_auth_user', JSON.stringify(user))
}

describe('getCurrentSession：每次加载以后端用户为准刷新本地缓存', () => {
  it('本地已有旧 menus 时，仍请求 /api/auth/user 并以后端最新 menus 更新缓存', async () => {
    const staleUser = { id: 'u1', role: 'user', menus: ['dashboard', 'handform'] }
    const freshUser = { id: 'u1', role: 'user', menus: ['dashboard', 'handform', 'templates', 'knowledge'] }
    seedSession(staleUser)
    const fetchMock = vi.fn(async () => jsonResponse({ user: freshUser }))
    vi.stubGlobal('fetch', fetchMock)

    const session = await supabase.getCurrentSession()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/auth/user')
    expect(session.user.menus).toEqual(freshUser.menus)
    expect(JSON.parse(store.get('kb_local_auth_user')).menus).toEqual(freshUser.menus)
  })

  it('后端返回空用户时返回 null', async () => {
    seedSession({ id: 'u1', role: 'user', menus: ['dashboard'] })
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ user: null })))
    expect(await supabase.getCurrentSession()).toBeNull()
  })

  it('请求失败但本地快照完整（含 menus）时回落本地用户', async () => {
    const cached = { id: 'u1', role: 'user', menus: ['dashboard'] }
    seedSession(cached)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))

    const session = await supabase.getCurrentSession()
    expect(session).not.toBeNull()
    expect(session.user.menus).toEqual(cached.menus)
  })

  it('请求失败且本地快照缺少 menus 时返回 null（旧会话需重新登录）', async () => {
    seedSession({ id: 'u1', role: 'user' })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    expect(await supabase.getCurrentSession()).toBeNull()
  })

  it('无 token 或本地无用户时直接返回 null，不发请求', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ user: { id: 'u1', menus: [] } }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await supabase.getCurrentSession()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('adminUpdateRoleMenus：保存后同步本地用户缓存并广播', () => {
  it('PUT 成功后拉取 /api/auth/user，更新缓存并触发 USER_UPDATED，返回原保存结果', async () => {
    const token = 'admin-token'
    const oldUser = { id: 'admin', role: 'super_admin', menus: ['dashboard'] }
    const latestUser = { id: 'admin', role: 'super_admin', menus: ['dashboard', 'menu_permissions', 'templates'] }
    seedSession(oldUser, token)
    const putResult = { role: 'user', menus: ['dashboard', 'templates'] }
    const fetchMock = vi.fn(async (url, init) => {
      if (String(url).includes('/api/admin/menus')) return jsonResponse(putResult)
      if (String(url).includes('/api/auth/user')) return jsonResponse({ user: latestUser })
      throw new Error(`unexpected url: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const events = []
    const { data } = onAuthStateChange((event, session) => events.push({ event, session }))
    const result = await supabase.adminUpdateRoleMenus('user', ['dashboard', 'templates'])

    expect(result).toEqual(putResult)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const putCall = fetchMock.mock.calls[0]
    expect(String(putCall[0])).toContain('/api/admin/menus')
    expect(putCall[1].method).toBe('PUT')
    expect(JSON.parse(putCall[1].body)).toEqual({ role: 'user', menus: ['dashboard', 'templates'] })
    expect(putCall[1].headers.Authorization).toBe(`Bearer ${token}`)
    // 本地缓存已刷新为最新菜单
    expect(JSON.parse(store.get('kb_local_auth_user')).menus).toEqual(latestUser.menus)
    // 广播 USER_UPDATED，携带最新用户
    expect(events.some((e) => e.event === 'USER_UPDATED' && e.session.user.menus.includes('menu_permissions'))).toBe(true)
    data.subscription.unsubscribe()
  })

  it('保存失败时直接抛出，不触发二次拉取与广播', async () => {
    seedSession({ id: 'admin', role: 'super_admin', menus: ['dashboard'] }, 'admin-token')
    const fetchMock = vi.fn(async () => jsonResponse({ error: '无权限' }, 403))
    vi.stubGlobal('fetch', fetchMock)
    const events = []
    const { data } = onAuthStateChange((event) => events.push(event))

    await expect(supabase.adminUpdateRoleMenus('user', ['dashboard'])).rejects.toThrow('无权限')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(events).not.toContain('USER_UPDATED')
    data.subscription.unsubscribe()
  })

  it('PUT 成功但刷新用户失败时仍返回保存结果（不因二次请求失败而报错）', async () => {
    seedSession({ id: 'admin', role: 'super_admin', menus: ['dashboard'] }, 'admin-token')
    const putResult = { role: 'user', menus: ['dashboard', 'help'] }
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/api/admin/menus')) return jsonResponse(putResult)
      throw new Error('refresh failed')
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(supabase.adminUpdateRoleMenus('user', ['dashboard', 'help'])).resolves.toEqual(putResult)
  })
})
