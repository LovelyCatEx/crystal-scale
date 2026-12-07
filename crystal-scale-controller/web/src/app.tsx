import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { type AuthState, fetchAuthState } from '@/auth';
import { HomePage } from '@/pages/home';
import { InitPage } from '@/pages/init';
import { LoginPage } from '@/pages/login';

export function App() {
  const [state, setState] = useState<AuthState | null>(null);

  const refresh = useCallback(async () => {
    setState(await fetchAuthState());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (state === null) return null;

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
      <Route
        path="*"
        element={
          state.authenticated ? (
            <HomePage onDone={refresh} />
          ) : (
            <Navigate to={state.initialized ? '/login' : '/init'} replace />
          )
        }
      />
    </Routes>
  );
}
