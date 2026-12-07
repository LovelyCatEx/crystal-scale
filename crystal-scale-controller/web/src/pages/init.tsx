import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { initAccount } from '@/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function InitPage({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();

    if (password !== confirm) {
      setError(t('init.mismatch'));

      return;
    }

    const response = await initAccount(username, password);

    // 已初始化说明别人先建过账号,直接转登录。
    if (response.status === 409) {
      navigate('/login', { replace: true });

      return;
    }

    if (!response.ok) {
      setError(t('init.failed'));

      return;
    }

    await onDone();
    navigate('/', { replace: true });
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">{t('init.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('init.description')}</p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="init-username">{t('init.username')}</Label>
          <Input
            id="init-username"
            value={username}
            autoComplete="username"
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="init-password">{t('init.password')}</Label>
          <Input
            id="init-password"
            type="password"
            value={password}
            autoComplete="new-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="init-confirm">{t('init.confirm')}</Label>
          <Input
            id="init-confirm"
            type="password"
            value={confirm}
            autoComplete="new-password"
            onChange={(event) => setConfirm(event.target.value)}
          />
        </div>

        {error === null ? null : <p className="text-sm text-destructive">{error}</p>}

        <Button type="submit" disabled={username === '' || password === '' || confirm === ''}>
          {t('init.submit')}
        </Button>
      </form>
    </main>
  );
}
