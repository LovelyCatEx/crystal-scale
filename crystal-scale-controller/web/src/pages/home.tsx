import { useTranslation } from 'react-i18next';

import { logoutAccount } from '@/auth';
import { Button } from '@/components/ui/button';

export function HomePage({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useTranslation();

  async function logout() {
    await logoutAccount();
    await onDone();
  }

  return (
    <main className="flex min-h-dvh flex-col gap-6 p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('app.title')}</h1>
        <Button variant="outline" onClick={logout}>
          {t('home.logout')}
        </Button>
      </div>
    </main>
  );
}
