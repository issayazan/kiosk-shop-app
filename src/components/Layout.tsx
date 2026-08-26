import { useEffect, useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { startSync, queue, failed } from '../lib/offline'

/**
 * التخطيط.
 *
 * موبايل : شريط تنقّل تحت — الإبهام بيوصله وهو واقف بيخدم.
 * كمبيوتر: قائمة جانبية ثابتة — أوضح لواحد بيشتغل بالماوس، وبتستغل
 *          عرض الشاشة بدل عمود ضيّق بالنص.
 */

const NAV = [
  { to: '/', label: 'بيع', icon: '🛒' },
  { to: '/stock', label: 'بضاعة', icon: '📦' },
  { to: '/products', label: 'أصناف', icon: '🏷️' },
  { to: '/debts', label: 'الدفتر', icon: '📒' },
  { to: '/reports', label: 'تقارير', icon: '📊' },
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

  const status = (
    <>
      {(!online || pending > 0) && (
        <span className="rounded-full bg-brass-light px-2.5 py-1 text-xs text-brass tnum">
          {online ? `${pending} بانتظار الرفع` : 'بدون نت'}
        </span>
      )}
      {failedCount > 0 && (
        <span className="rounded-full bg-clay-light px-2.5 py-1 text-xs text-clay tnum">
          {failedCount} ما انرفعت
        </span>
      )}
    </>
  )

  return (
    <div className="min-h-dvh md:flex">
      {/* ─── القائمة الجانبية — كمبيوتر ─── */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-l border-line bg-card md:flex">
        <div className="border-b border-line px-5 py-5">
          <h1 className="text-lg font-bold">{shopName ?? 'كشك الديراوي'}</h1>
          <div className="mt-2 flex flex-wrap gap-1.5">{status}</div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-4 py-3 text-base font-medium transition-colors ${
                  isActive ? 'bg-pine text-white' : 'text-ink hover:bg-paper'
                }`
              }
            >
              <span aria-hidden className="text-lg">{n.icon}</span>
              {n.label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-line p-3">
          <button
            onClick={signOut}
            className="w-full rounded-xl px-4 py-3 text-right text-sm text-muted hover:bg-paper"
          >
            تسجيل خروج
          </button>
        </div>
      </aside>

      {/* ─── المحتوى ─── */}
      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b border-line bg-card px-4 py-3 md:hidden">
          <h1 className="font-bold">{shopName ?? 'كشك الديراوي'}</h1>
          <div className="flex items-center gap-3">
            {status}
            <button onClick={signOut} className="text-sm text-muted">خروج</button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl pb-16 md:pb-0">{children}</main>
      </div>

      {/* ─── شريط التنقّل — موبايل ─── */}
      <nav className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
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
