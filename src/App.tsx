import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import Layout from './components/Layout'
import ErrorBoundary from './components/ErrorBoundary'
import Login from './pages/Login'
import POS from './pages/POS'
import Stock from './pages/Stock'
import Products from './pages/Products'
import Debts from './pages/Debts'
import Reports from './pages/Reports'

function Shell() {
  const { session, loading, noShop } = useAuth()

  if (loading) {
    return <div className="grid min-h-dvh place-items-center text-muted">لحظة…</div>
  }
  if (!session) return <Login />
  if (noShop) {
    return (
      <div className="grid min-h-dvh place-items-center px-8 text-center">
        <div>
          <h2 className="mb-2 text-xl font-bold">حسابك مش مربوط بمتجر</h2>
          <p className="text-muted">شغّل ملف 06_link_user.sql في Supabase وبعدين افتح من جديد.</p>
        </div>
      </div>
    )
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<POS />} />
        <Route path="/stock" element={<Stock />} />
        <Route path="/products" element={<Products />} />
        <Route path="/debts" element={<Debts />} />
        <Route path="/reports" element={<Reports />} />
      </Routes>
    </Layout>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <Shell />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  )
}
