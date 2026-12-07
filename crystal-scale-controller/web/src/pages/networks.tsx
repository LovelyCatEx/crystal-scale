import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { logoutAccount } from '@/auth';
import { type NetworkSummary, createNetwork, fetchNetworks } from '@/api/networks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function NetworksPage({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const [networks, setNetworks] = useState<NetworkSummary[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setNetworks(await fetchNetworks());
  }, []);

  useEffect(() => {
    void load().catch((cause: unknown) => setError(reason(cause)));
  }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      await createNetwork(name);
      setName('');
      await load();
    } catch (cause) {
      setError(`${t('networks.createFailed')} ${reason(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await logoutAccount();
    await onDone();
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-8 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('networks.title')}</h1>
        <Button variant="outline" onClick={logout}>
          {t('common.logout')}
        </Button>
      </header>

      <form onSubmit={create} className="flex items-end gap-2">
        <Input
          value={name}
          placeholder={t('networks.namePlaceholder')}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" disabled={busy || name === ''}>
          {t('networks.create')}
        </Button>
      </form>

      {error === null ? null : <p className="text-sm text-destructive">{error}</p>}

      {networks === null ? null : networks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('networks.empty')}</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr className="border-b">
              <th className="py-2 font-medium">{t('networks.columns.name')}</th>
              <th className="py-2 font-medium">{t('networks.columns.cidr')}</th>
              <th className="py-2 font-medium">{t('networks.columns.port')}</th>
              <th className="py-2 font-medium">{t('networks.columns.members')}</th>
              <th className="py-2 font-medium">{t('networks.columns.invite')}</th>
            </tr>
          </thead>
          <tbody>
            {networks.map((network) => (
              <tr key={network.id} className="border-b">
                <td className="py-2">
                  <Link className="underline-offset-4 hover:underline" to={`/networks/${network.id}`}>
                    {network.name}
                  </Link>
                </td>
                <td className="py-2 font-mono">{network.cidr}</td>
                <td className="py-2 font-mono">{network.port}</td>
                <td className="py-2">{network.memberCount}</td>
                <td className="py-2 font-mono">{network.invite}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
