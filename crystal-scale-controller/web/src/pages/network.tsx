import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';

import {
  type MemberSummary,
  type NetworkSummary,
  deleteNetwork,
  fetchMembers,
  fetchNetworks,
  removeMember,
  resetInvite,
} from '@/api/networks';
import { Button } from '@/components/ui/button';

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function NetworkDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [network, setNetwork] = useState<NetworkSummary | null>(null);
  const [members, setMembers] = useState<MemberSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [all, list] = await Promise.all([fetchNetworks(), fetchMembers(id)]);

    setNetwork(all.find((item) => item.id === id) ?? null);
    setMembers(list);
  }, [id]);

  useEffect(() => {
    void load().catch((cause: unknown) => setError(reason(cause)));
  }, [load]);

  async function reset() {
    setError(null);

    try {
      const { invite } = await resetInvite(id);

      setNetwork((current) => (current === null ? current : { ...current, invite }));
    } catch (cause) {
      setError(reason(cause));
    }
  }

  async function remove(memberId: string) {
    setError(null);

    try {
      await removeMember(memberId);
      await load();
    } catch (cause) {
      setError(reason(cause));
    }
  }

  async function removeNetwork() {
    if (!window.confirm(t('network.deleteConfirm'))) return;

    setError(null);

    try {
      await deleteNetwork(id);
      navigate('/', { replace: true });
    } catch (cause) {
      setError(reason(cause));
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-6 p-8">
      <div className="flex items-center justify-between">
        <Link className="text-sm text-muted-foreground underline-offset-4 hover:underline" to="/">
          {t('common.back')}
        </Link>
        <Button variant="destructive" onClick={removeNetwork}>
          {t('network.delete')}
        </Button>
      </div>

      <h1 className="text-2xl font-semibold">{network?.name ?? '—'}</h1>

      {network === null ? null : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted-foreground">{t('networks.columns.cidr')}</dt>
          <dd className="font-mono">{network.cidr}</dd>
          <dt className="text-muted-foreground">{t('networks.columns.port')}</dt>
          <dd className="font-mono">{network.port}</dd>
          <dt className="text-muted-foreground">{t('networks.columns.invite')}</dt>
          <dd className="flex items-center gap-3">
            <span className="font-mono">{network.invite}</span>
            <Button variant="outline" size="sm" onClick={reset}>
              {t('network.resetInvite')}
            </Button>
          </dd>
        </dl>
      )}

      {error === null ? null : <p className="text-sm text-destructive">{error}</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t('network.members')}</h2>

        {members === null ? null : members.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('network.noMembers')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 font-medium">{t('network.columns.ip')}</th>
                <th className="py-2 font-medium">{t('network.columns.device')}</th>
                <th className="py-2 font-medium">{t('network.columns.platform')}</th>
                <th className="py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="border-b">
                  <td className="py-2 font-mono">{member.ip}</td>
                  <td className="py-2">{member.label ?? member.deviceName}</td>
                  <td className="py-2">{member.platform}</td>
                  <td className="py-2 text-right">
                    <Button variant="outline" size="sm" onClick={() => remove(member.id)}>
                      {t('network.remove')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
