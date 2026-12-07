import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { reasonOf } from '@/api/client';
import { loginAccount } from '@/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function LoginPage({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();

    try {
      await loginAccount(username, password);
      await onDone();
      navigate('/', { replace: true });
    } catch (cause) {
      setError(`${t('login.invalid')} ${reasonOf(cause)}`);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4">
        <h1 className="text-xl font-semibold">{t('login.title')}</h1>

        <div className="flex flex-col gap-2">
          <Label htmlFor="login-username">{t('login.username')}</Label>
          <Input
            id="login-username"
            value={username}
            autoComplete="username"
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="login-password">{t('login.password')}</Label>
          <Input
            id="login-password"
            type="password"
            value={password}
            autoComplete="current-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        {error === null ? null : <p className="text-sm text-destructive">{error}</p>}

        <Button type="submit" disabled={username === '' || password === ''}>
          {t('login.submit')}
        </Button>
      </form>
    </main>
  );
}
