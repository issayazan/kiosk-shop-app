import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    setBusy(true)
    setErr(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
    if (error) setErr('الإيميل أو كلمة السر غلط.')
    setBusy(false)
  }

  return (
    <div className="flex min-h-dvh flex-col justify-center px-6">
      <div className="mx-auto w-full max-w-sm">
        <h1 className="mb-1 text-3xl font-bold">كشك الديراوي</h1>
        <p className="mb-8 text-muted">سجّل دخولك عشان تبلّش البيع.</p>

        <div className="space-y-3">
          <input
            className="field"
            type="email"
            inputMode="email"
            autoComplete="username"
            placeholder="الإيميل"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="field"
            type="password"
            autoComplete="current-password"
            placeholder="كلمة السر"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          {err && (
            <p className="rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{err}</p>
          )}
          <button onClick={submit} disabled={busy || !email || !pw} className="btn-primary w-full">
            {busy ? 'لحظة…' : 'دخول'}
          </button>
        </div>
      </div>
    </div>
  )
}
