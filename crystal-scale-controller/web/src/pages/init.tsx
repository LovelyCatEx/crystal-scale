import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { reasonOf } from '@/api/client';
import { initWithCredentials } from '@/auth';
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

    try {
      await initWithCredentials(username, password);
      await onDone();
      navigate('/', { replace: true });
    } catch (cause) {
      // 已初始化时返回 409;刷新状态后由路由跳转至登录页
      setError(reasonOf(cause));
      await onDone();
    }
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
