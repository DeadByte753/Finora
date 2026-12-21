import { useState } from 'react';
import { Alert, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { formatPeso, parsePeso, todayIn } from '@finora/core';
import { shortDate, useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, Card, H, Money, Row, Screen, T, styles } from '@/components/ui';

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Upcoming bills: add one, mark it paid from a wallet, or delete it. */
export default function Bills() {
  const { data, loading, refresh } = useFinances();
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dueOn, setDueOn] = useState(data?.today ?? '');
  const [payFrom, setPayFrom] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const input = [styles.input, { borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }];
  const bills = data?.bills ?? [];
  const wallets = data?.wallets ?? [];
  const defaultWallet = wallets.find((w) => w.spendable)?.id ?? wallets[0]?.id ?? '';

  async function add() {
    const value = parsePeso(amount);
    if (!name.trim()) return setError('Name the bill, like "Phone load".');
    if (!value) return setError('Enter an amount above ₱0.');
    if (!isDate(dueOn)) return setError('Use a due date like 2026-12-31.');
    setBusy(true);
    const { error: e } = await supabase.from('bills').insert({ name: name.trim(), amount: value, due_on: dueOn });
    setBusy(false);
    if (e) return setError(e.message);
    setName('');
    setAmount('');
    setError('');
    await refresh();
  }

  function remove(id: string, label: string) {
    Alert.alert('Delete bill?', label, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { error: e } = await supabase.from('bills').delete().eq('id', id);
          if (e) setError(e.message);
          else await refresh();
        }
      }
    ]);
  }

  async function pay(id: string) {
    const bill = bills.find((b) => b.id === id);
    const walletId = payFrom[id] ?? defaultWallet;
    if (!bill) return;
    if (!walletId) return setError('Add a wallet first.');
    setBusy(true);
    const { data: tx, error: txError } = await supabase
      .from('transactions')
      .insert({
        kind: 'expense',
        category: 'Others',
        amount: bill.amount,
        title: bill.name.slice(0, 80),
        note: 'Bill paid',
        occurred_on: data?.today ?? todayIn(),
        wallet_id: walletId
      })
      .select('id')
      .single();
    if (txError) {
      setBusy(false);
      return setError('Couldn’t record the payment. ' + txError.message);
    }
    const { error: delError } = await supabase.from('bills').delete().eq('id', id);
    if (delError) {
      await supabase.from('transactions').delete().eq('id', tx.id); // roll back so it isn't paid twice
      setBusy(false);
      return setError('Couldn’t clear the bill. ' + delError.message);
    }
    setBusy(false);
    setError('');
    await refresh();
  }

  return (
    <Screen title="Bills" refreshing={loading} onRefresh={refresh} right={<Btn title="Back" onPress={() => router.back()} />}>
      <Card>
        <H size={11}>Add a bill</H>
        <TextInput accessibilityLabel="Bill name" placeholder="Phone load" placeholderTextColor={colors.textMuted} value={name} onChangeText={setName} maxLength={60} style={input} />
        <TextInput accessibilityLabel="Amount in pesos" placeholder="₱ 0.00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} style={input} />
        <TextInput accessibilityLabel="Due date, year-month-day" placeholder="2026-12-31" placeholderTextColor={colors.textMuted} value={dueOn} onChangeText={setDueOn} maxLength={10} style={input} />
        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.over }}>{error}</T>}
        <Btn title={busy ? 'Saving…' : 'Add bill'} variant="primary" disabled={busy} onPress={add} />
      </Card>

      <H size={11}>Upcoming ({bills.length})</H>
      {bills.length === 0 && <T muted>No bills yet. Add one and Finora reserves it from your daily budget.</T>}
      {bills.map((b, i) => {
        const late = !!data && b.dueOn < data.today;
        const selected = payFrom[b.id] ?? defaultWallet;
        return (
          <Card key={b.id} index={i}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T numberOfLines={1}>{b.name}</T>
                <T muted size={16} style={late ? { color: colors.over } : undefined}>{late ? 'Overdue · ' : 'Due '}{shortDate(b.dueOn)} · {formatPeso(b.amount)}</T>
              </View>
              <Money value={b.amount} size={10} />
            </Row>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {wallets.map((w) => (
                <Btn key={w.id} title={w.name} variant={selected === w.id ? 'mint' : 'plain'} onPress={() => setPayFrom((p) => ({ ...p, [b.id]: w.id }))} accessibilityState={{ selected: selected === w.id }} />
              ))}
            </View>
            <Row>
              <Btn title="Mark paid" variant="primary" disabled={busy} style={{ flex: 1 }} onPress={() => pay(b.id)} />
              <Btn title="Delete" disabled={busy} onPress={() => remove(b.id, b.name)} />
            </Row>
          </Card>
        );
      })}
    </Screen>
  );
}
