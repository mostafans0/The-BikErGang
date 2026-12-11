// Who is signed in. On load we ask the API (`GET /api/auth/me`); the session
// lives in an httpOnly cookie, so there is nothing to read from JavaScript and
// nothing kept in localStorage.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, ApiError, type User } from '@/lib/api'

type AuthState = {
  /** undefined while the first check is in flight; null when signed out. */
  user: User | null | undefined
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  /** Call when the API answers 401 mid-session (expired or revoked token). */
  sessionEnded: () => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined)

  useEffect(() => {
    let alive = true
    api
      .get<{ user: User | null }>('/api/auth/me') // 200 either way; `user` is null when signed out
      .then((r) => alive && setUser(r.user))
      .catch(() => alive && setUser(null)) // API unreachable → treated as signed out
    return () => {
      alive = false
    }
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const r = await api.post<{ user: User }>('/api/auth/login', { email, password })
    setUser(r.user)
  }, [])
  const register = useCallback(async (name: string, email: string, password: string) => {
    const r = await api.post<{ user: User }>('/api/auth/register', { name, email, password })
    setUser(r.user)
  }, [])
  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout')
    } catch (e) {
      // "Already signed out on the server" (401) counts as success. Anything
      // else (e.g. the network is down) means the server session is STILL
      // alive, so stay signed in here and let the caller show the error.
      if (!(e instanceof ApiError && e.status === 401)) throw e
    }
    setUser(null)
  }, [])
  const sessionEnded = useCallback(() => setUser(null), [])

  const value = useMemo(() => ({ user, login, register, logout, sessionEnded }), [user, login, register, logout, sessionEnded])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
