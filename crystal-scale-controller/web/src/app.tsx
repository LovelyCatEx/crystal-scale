import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { type AuthState, fetchAuthState } from '@/auth';
import { InitPage } from '@/pages/init';
import { LoginPage } from '@/pages/login';
import { NetworkDetailPage } from '@/pages/network';
import { NetworksPage } from '@/pages/networks';

export function App() {
  const [state, setState] = useState<AuthState | null>(null);

  const refresh = useCallback(async () => {
    setState(await fetchAuthState());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (state === null) return null;

  const guard = (element: ReactNode) =>
    state.authenticated ? (
      element
    ) : (
      <Navigate to={state.initialized ? '/login' : '/init'} replace />
    );

  return (
    <Routes>
      <Route
        path="/init"
        element={
          state.initialized ? <Navigate to="/login" replace /> : <InitPage onDone={refresh} />
        }
      />
      <Route
        path="/login"
        element={
          state.authenticated ? <Navigate to="/" replace /> : <LoginPage onDone={refresh} />
        }
      />
      <Route path="/networks/:id" element={guard(<NetworkDetailPage />)} />
      <Route path="*" element={guard(<NetworksPage onDone={refresh} />)} />
    </Routes>
  );
}
