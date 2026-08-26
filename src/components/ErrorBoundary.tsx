import { Component, type ReactNode } from 'react'

/**
 * بدون هالمكوّن، أي خطأ غير متوقّع بيطفّي الشاشة كلها ويخلّيها بيضا —
 * وصاحب الكشك واقف قدام زبون وما بيعرف شو صار ولا شو يعمل.
 */
export default class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid min-h-dvh place-items-center px-8 text-center">
        <div>
          <h2 className="mb-2 text-xl font-bold">صار خلل بالشاشة</h2>
          <p className="mb-1 text-sm text-muted">
            مبيعاتك المحفوظة ما بتضيع — محفوظة بالجهاز وبترفع لما ترجع.
          </p>
          <p className="mb-6 text-xs text-muted">{this.state.error.message}</p>
          <button onClick={() => location.reload()} className="btn-primary">
            افتح من جديد
          </button>
        </div>
      </div>
    )
  }
}
