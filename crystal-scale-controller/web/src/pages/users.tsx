import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { reasonOf } from '@/api/client';
import { type UserSummary, createUser, fetchUsers } from '@/api/users';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function UsersPage() {
  const { t } = useTranslation();
  const [users, setUsers] = useState<UserSummary[] | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setUsers(await fetchUsers());
  }, []);

  useEffect(() => {
    void load().catch((cause: unknown) => setError(reasonOf(cause)));
  }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      await createUser(username, password);
      setUsername('');
      setPassword('');
      await load();
    } catch (cause) {
      setError(`${t('users.createFailed')} ${reasonOf(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold">{t('users.title')}</h1>

      <form onSubmit={create} className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="user-username">{t('users.username')}</Label>
          <Input
            id="user-username"
            value={username}
            autoComplete="off"
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="user-password">{t('users.password')}</Label>
          <Input
            id="user-password"
            type="password"
            value={password}
            autoComplete="new-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={busy || username === '' || password === ''}>
          {t('users.create')}
        </Button>
      </form>

      {error === null ? null : <p className="text-sm text-destructive">{error}</p>}

      {users === null ? null : users.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('users.empty')}</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr className="border-b">
              <th className="py-2 font-medium">{t('users.columns.username')}</th>
              <th className="py-2 font-medium">{t('users.columns.networks')}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id} className="border-b">
                <td className="py-2 font-mono">{user.username}</td>
                <td className="py-2">
                  {user.networks.length === 0
                    ? t('users.noNetworks')
                    : user.networks.map((network) => network.name).join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
