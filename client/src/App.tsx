import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './hooks';
import Home from './pages/Home';
import Search from './pages/Search';
import ListingPage from './pages/ListingPage';
import { Login, Register } from './pages/Auth';

const Cabinet = lazy(() => import('./pages/Cabinet'));
const Editor = lazy(() => import('./pages/Editor'));
const Messages = lazy(() => import('./pages/Messages'));
const Compare = lazy(() => import('./pages/Compare'));
const Pay = lazy(() => import('./pages/Pay'));
const Admin = lazy(() => import('./pages/Admin'));

function Private({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useAuth(); const loc = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname + loc.search }} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="search" element={<Search />} />
          <Route path="listing/:id" element={<ListingPage />} />
          <Route path="compare" element={<Compare />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="cabinet/*" element={<Private><Cabinet /></Private>} />
          <Route path="new" element={<Private><Editor /></Private>} />
          <Route path="edit/:id" element={<Private><Editor /></Private>} />
          <Route path="messages" element={<Private><Messages /></Private>} />
          <Route path="messages/:id" element={<Private><Messages /></Private>} />
          <Route path="pay/:id" element={<Private><Pay /></Private>} />
          <Route path="admin/*" element={<Private admin><Admin /></Private>} />
          <Route path="*" element={<div className="wrap"><div className="empty"><h3>Страница не найдена</h3><a className="btn primary" href="/">На главную</a></div></div>} />
        </Route>
      </Routes>
    </Suspense>
  );
}
