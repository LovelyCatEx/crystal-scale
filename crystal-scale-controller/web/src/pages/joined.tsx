import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { reasonOf } from '@/api/client';
import { type JoinedNetwork, fetchJoinedNetworks, joinNetwork } from '@/api/networks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function JoinedNetworksPage() {
  const { t } = useTranslation();
  const [networks, setNetworks] = useState<JoinedNetwork[] | null>(null);
  const [query, setQuery] = useState('');
  const [invite, setInvite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setNetworks(await fetchJoinedNetworks());
  }, []);

  useEffect(() => {
    void load().catch((cause: unknown) => setError(reasonOf(cause)));
  }, [load]);

  async function join(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      await joinNetwork(invite);
      setInvite('');
      await load();
    } catch (cause) {
      setError(`${t('joined.joinFailed')} ${reasonOf(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  const keyword = query.trim().toLowerCase();
  const shown = (networks ?? []).filter(
    (network) =>
      keyword === '' ||
      network.name.toLowerCase().includes(keyword) ||
      network.cidr.includes(keyword),
  );

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold">{t('joined.title')}</h1>

      <form onSubmit={join} className="flex flex-wrap items-end gap-3">
        <Input
          className="max-w-xs"
          value={invite}
          placeholder={t('joined.invitePlaceholder')}
          onChange={(event) => setInvite(event.target.value)}
        />
        <Button type="submit" disabled={busy || invite === ''}>
          {t('joined.join')}
        </Button>
      </form>

      <Input
        className="max-w-xs"
        value={query}
        placeholder={t('joined.search')}
        onChange={(event) => setQuery(event.target.value)}
      />

      {error === null ? null : <p className="text-sm text-destructive">{error}</p>}

      {networks === null ? null : networks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('joined.empty')}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('joined.noMatch')}</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr className="border-b">
              <th className="py-2 font-medium">{t('networks.columns.name')}</th>
              <th className="py-2 font-medium">{t('networks.columns.cidr')}</th>
              <th className="py-2 font-medium">{t('networks.columns.port')}</th>
              <th className="py-2 font-medium">{t('networks.columns.members')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((network) => (
              <tr key={network.id} className="border-b">
                <td className="py-2">
                  <Link
                    className="underline-offset-4 hover:underline"
                    to={`/networks/${network.id}`}
                  >
                    {network.name}
                  </Link>
                </td>
                <td className="py-2 font-mono">{network.cidr}</td>
                <td className="py-2 font-mono">{network.port}</td>
                <td className="py-2">
                  {t('networks.membersCell', {
                    devices: network.memberCount,
                    users: network.userCount,
                  })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
