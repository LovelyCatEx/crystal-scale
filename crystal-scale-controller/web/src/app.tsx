import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import {
  type AuthState,
  type CurrentUser,
  fetchAuthState,
  fetchCurrentUser,
  logout,
} from '@/auth';
import { AppShell } from '@/components/app-shell';
import { InitPage } from '@/pages/init';
import { JoinedNetworksPage } from '@/pages/joined';
import { LoginPage } from '@/pages/login';
import { NetworkDetailPage } from '@/pages/network';
import { NetworksPage } from '@/pages/networks';
import { UsersPage } from '@/pages/users';

export function App() {
  const [state, setState] = useState<AuthState | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);

  const refresh = useCallback(async () => {
    setState(await fetchAuthState());
    setUser(await fetchCurrentUser());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signOut = useCallback(() => {
    logout();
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
        element={user !== null ? <Navigate to="/" replace /> : <LoginPage onDone={refresh} />}
      />
      <Route
        element={
          user === null ? (
            <Navigate to={state.initialized ? '/login' : '/init'} replace />
          ) : (
            <AppShell username={user.username} onLogout={signOut} />
          )
        }
      >
        <Route path="/" element={<NetworksPage />} />
        <Route path="/joined" element={<JoinedNetworksPage />} />
        <Route path="/networks/:id" element={<NetworkDetailPage />} />
        <Route path="/users" element={<UsersPage />} />
      </Route>
    </Routes>
  );
}
