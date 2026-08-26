import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

interface AuthState {
  session: Session | null
  shopId: string | null
  shopName: string | null
  loading: boolean
  /** المستخدم مسجّل دخول لكن حسابه مش مربوط بأي متجر */
  noShop: boolean
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [shopId, setShopId] = useState<string | null>(null)
  const [shopName, setShopName] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [noShop, setNoShop] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) {
      setShopId(null)
      setShopName(null)
      setNoShop(false)
      setLoading(false)
      return
    }
    let cancelled = false
    ;(async () => {
      setLoading(true)
      const { data } = await supabase
        .from('shop_users')
        .select('shop_id, shops(name)')
        .eq('active', true)
        .limit(1)
        .maybeSingle()

      if (cancelled) return
      if (data?.shop_id) {
        setShopId(data.shop_id)
        setShopName((data as any).shops?.name ?? null)
        setNoShop(false)
      } else {
        setNoShop(true)
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [session])

  const signOut = async () => {
    await supabase.auth.signOut()
  }

  return (
    <Ctx.Provider value={{ session, shopId, shopName, loading, noShop, signOut }}>
      {children}
    </Ctx.Provider>
  )
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth لازم يكون جوا AuthProvider')
  return v
}
