import { useEffect, useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { startSync, queue, failed } from '../lib/offline'

const NAV = [
  { to: '/', label: 'بيع' },
  { to: '/stock', label: 'بضاعة' },
  { to: '/products', label: 'أصناف' },
  { to: '/debts', label: 'الدفتر' },
  { to: '/reports', label: 'تقارير' },
]

export default function Layout({ children }: { children: ReactNode }) {
  const { shopName, signOut } = useAuth()
  const [pending, setPending] = useState(0)
  const [failedCount, setFailedCount] = useState(0)
  const [online, setOnline] = useState(navigator.onLine)

  useEffect(() => {
    queue.count().then(setPending)
    failed.count().then(setFailedCount)
    const stop = startSync((left, bad) => {
      setPending(left)
      setFailedCount(bad)
    })
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      stop()
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between border-b border-line bg-card px-4 py-3">
        <h1 className="font-bold">{shopName ?? 'كشك الديراوي'}</h1>
        <div className="flex items-center gap-3">
          {/* حالة المزامنة: لازم يشوفها بلمحة، مش مخبّاة بشاشة إعدادات */}
          {(!online || pending > 0) && (
            <span className="rounded-full bg-brass-light px-2.5 py-1 text-xs text-brass tnum">
              {online ? `${pending} بانتظار الرفع` : 'بدون نت'}
            </span>
          )}
          {/* بيعات رفضتها القاعدة نهائياً — لازم يشوفها، مش تضيع بصمت */}
          {failedCount > 0 && (
            <span className="rounded-full bg-clay-light px-2.5 py-1 text-xs text-clay tnum">
              {failedCount} ما انرفعت
            </span>
          )}
          <button onClick={signOut} className="text-sm text-muted">
            خروج
          </button>
        </div>
      </header>

      <main>{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-line bg-card pb-[env(safe-area-inset-bottom)]">
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            className={({ isActive }) =>
              `py-3 text-center text-sm font-medium ${isActive ? 'text-pine' : 'text-muted'}`
            }
          >
            {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
