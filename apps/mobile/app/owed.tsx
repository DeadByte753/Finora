import { useState } from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import { formatPeso, owedByPerson, type PersonOwed } from '@finora/core';
import { shortDate, useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, Card, H, Money, Row, Screen, T } from '@/components/ui';

/** Who owes you for bills you paid, with a way to record the money coming back. */
export default function Owed() {
  const { data, loading, refresh } = useFinances();
  const { colors } = useTheme();
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [walletId, setWalletId] = useState(data?.wallets.find((w) => w.spendable)?.id ?? data?.wallets[0]?.id ?? '');
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const people = owedByPerson(data?.debts ?? []);
  const total = people.reduce((s, p) => s + p.total, 0);
  const wallets = data?.wallets ?? [];
  const settled = (data?.debts ?? []).filter((d) => d.settledOn !== null).sort((a, b) => b.settledOn!.localeCompare(a.settledOn!));

  function toggle(id: string) {
    setUnticked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function settle(p: PersonOwed) {
    const ids = p.debts.filter((d) => !unticked.has(d.id)).map((d) => d.id);
    if (ids.length === 0) return setMessage({ text: 'Tick at least one item to settle.', ok: false });
    if (!walletId) return setMessage({ text: 'Pick the wallet the money went into.', ok: false });
    setBusy(true);
    const { data: paid, error } = await supabase.rpc('settle_debts', { p_debt_ids: ids, p_wallet_id: walletId });
    setBusy(false);
    if (error) return setMessage({ text: error.message, ok: false });
    setMessage({ text: `Settled. ${formatPeso(Number(paid))} added as income.`, ok: true });
    await refresh();
  }

  function remove(id: string, person: string, title: string, amount: number) {
    Alert.alert('Remove this?', `Stop tracking ${person}'s ${formatPeso(amount)} for "${title}"? Your wallets and the expense stay as they are.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const { data: rows, error } = await supabase.from('debts').delete().eq('id', id).is('settled_on', null).select('id');
          if (error) return setMessage({ text: error.message, ok: false });
          if (!rows?.length) return setMessage({ text: 'That one is already settled or gone.', ok: false });
          await refresh();
        }
      }
    ]);
  }

  return (
    <Screen title="Who owes me" refreshing={loading} onRefresh={refresh} right={<Btn title="Back" onPress={() => router.back()} />}>
      {!!data?.debtsError && (
        <Card style={{ backgroundColor: colors.overBg }}>
          <T style={{ color: colors.over }}>Split bills aren&apos;t set up yet. Run the 20261221000200_debts.sql migration in Supabase, then pull to refresh.</T>
        </Card>
      )}

      <Card tone="hero" index={0}>
        <T style={{ color: '#B8C2D9' }}>Owed to you</T>
        <H size={18} style={{ color: '#FFFFFF' }}>{formatPeso(total)}</H>
        <T style={{ color: '#6EE7B7' }}>{people.length} {people.length === 1 ? 'person' : 'people'}</T>
      </Card>

      {people.length === 0 && <T muted>Nobody owes you right now. When you pay for friends, choose &quot;I paid for others&quot; while adding an expense.</T>}

      {wallets.length > 0 && people.length > 0 && (
        <Card index={1}>
          <T muted>Paid back into</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {wallets.map((w) => (
              <Btn key={w.id} title={w.name} variant={walletId === w.id ? 'mint' : 'plain'} onPress={() => setWalletId(w.id)} accessibilityState={{ selected: walletId === w.id }} />
            ))}
          </View>
        </Card>
      )}

      {!!message && <T accessibilityLiveRegion="polite" style={{ color: message.ok ? colors.positive : colors.over }}>{message.text}</T>}

      {people.map((p, i) => {
        const picked = p.debts.filter((d) => !unticked.has(d.id)).reduce((s, d) => s + d.amount, 0);
        return (
          <Card key={p.person.toLowerCase()} index={i + 2}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T size={22}>{p.person}</T>
              <Money value={p.total} size={11} />
            </Row>
            {p.debts.map((d) => {
              const on = !unticked.has(d.id);
              return (
                <Row key={d.id} style={{ paddingVertical: 6, borderBottomWidth: 2, borderStyle: 'dashed', borderColor: colors.track }}>
                  <Btn title={on ? '✓' : ''} variant={on ? 'mint' : 'plain'} onPress={() => toggle(d.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${d.expenseTitle}, ${formatPeso(d.amount)}`} style={{ width: 44, paddingHorizontal: 0 }} />
                  <View style={{ flex: 1 }}>
                    <T numberOfLines={1}>{d.expenseTitle}</T>
                    <T muted size={16}>{shortDate(d.expenseOn)} · {formatPeso(d.amount)}</T>
                  </View>
                  <T size={18} style={{ color: colors.over, textDecorationLine: 'underline' }} accessibilityRole="button" onPress={() => remove(d.id, p.person, d.expenseTitle, d.amount)}>Remove</T>
                </Row>
              );
            })}
            <Btn title={busy ? 'Saving…' : `Mark settled · ${formatPeso(picked)}`} variant="primary" disabled={busy || picked === 0} onPress={() => settle(p)} />
          </Card>
        );
      })}

      {settled.length > 0 && (
        <Card index={people.length + 2}>
          <H size={11}>Paid back</H>
          {settled.slice(0, 15).map((d) => (
            <Row key={d.id} style={{ paddingVertical: 4 }}>
              <View style={{ flex: 1 }}>
                <T numberOfLines={1}>{d.person} · {d.expenseTitle}</T>
                <T muted size={16}>Paid back {shortDate(d.settledOn!)}</T>
              </View>
              <Money value={d.amount} size={9} color={colors.positive} />
            </Row>
          ))}
        </Card>
      )}
    </Screen>
  );
}
