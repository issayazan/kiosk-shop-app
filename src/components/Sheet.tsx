import { useEffect, useRef, type ReactNode } from 'react'

/**
 * نافذة موحّدة للتطبيق كله.
 *
 * على الموبايل: بتطلع من تحت (bottom sheet) — الإبهام بيوصلها.
 * على الكمبيوتر: بتظهر بالنص (modal) — العين بتلاقيها، والماوس أقرب إلها.
 *
 * وبتسكّر بزر Esc، لأن اللي بيشتغل على كيبورد بيتوقّع هالشي تلقائياً.
 */
export default function Sheet({
  title,
  subtitle,
  onClose,
  children,
  wide,
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    // نوقف تمرير الخلفية عشان ما تتحرك ورا النافذة
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button className="absolute inset-0 bg-ink/50" onClick={onClose} aria-label="إغلاق" />

      <div
        ref={box}
        className={`relative flex max-h-[90vh] w-full flex-col overflow-hidden bg-paper
          rounded-t-3xl md:rounded-2xl md:shadow-2xl
          ${wide ? 'md:max-w-3xl' : 'md:max-w-lg'}`}
      >
        {/* مقبض السحب — للموبايل فقط */}
        <div className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-line md:hidden" />

        <div className="flex shrink-0 items-start justify-between gap-4 px-5 pb-3 pt-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-muted tnum">{subtitle}</p>}
          </div>
          {/* زر إغلاق واضح — على الكمبيوتر مش بديهي إنك تضغط برّا */}
          <button
            onClick={onClose}
            className="tap -mt-1 hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-2xl leading-none text-muted hover:bg-line/50 md:flex"
            aria-label="إغلاق"
          >
            ×
          </button>
        </div>

        <div className="overflow-y-auto px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] md:pb-5">
          {children}
        </div>
      </div>
    </div>
  )
}
