import { useState } from 'react';
import { Alert, ScrollView, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { EXPENSE_CATEGORIES, FREQUENCIES, INCOME_CATEGORIES, formatPeso, isIsoDate, kindOfCategory, parsePeso, type Frequency } from '@finora/core';
import { shortDate, useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, Card, H, Money, Row, Screen, T, styles } from '@/components/ui';

const EVERY: Record<Frequency, string> = { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };

/** Transactions that repeat: weekly allowance, daily fare, monthly subscriptions. */
export default function Recurring() {
  const { data, loading, refresh } = useFinances();
  const { colors } = useTheme();
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<string>(INCOME_CATEGORIES[0]);
  const [walletId, setWalletId] = useState(data?.wallets.find((w) => w.spendable)?.id ?? data?.wallets[0]?.id ?? '');
  const [frequency, setFrequency] = useState<Frequency>('weekly');
  const [startOn, setStartOn] = useState(data?.today ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const input = [styles.input, { borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }];
  const wallets = data?.wallets ?? [];
  const rules = data?.recurring ?? [];
  const walletName = new Map(wallets.map((w) => [w.id, w.name]));

  async function add() {
    const value = parsePeso(amount);
    const kind = kindOfCategory(category);
    if (!title.trim()) return setError('Give it a short name, like "Weekly allowance".');
    if (!value) return setError('Enter an amount above ₱0.');
    if (!kind) return setError('Pick a category.');
    if (!walletId) return setError('Add a wallet first.');
    if (!isIsoDate(startOn)) return setError('Use a first date like 2026-12-31.');
    // A past start date would back-fill every missed occurrence at once.
    if (data && startOn < data.today) return setError('Start today or a later date.');
    setBusy(true);
    const { error: e } = await supabase
      .from('recurring_rules')
      .insert({ title: title.trim(), amount: value, category, kind, wallet_id: walletId, frequency, next_run_on: startOn });
    setBusy(false);
    if (e) return setError(e.message);
    setTitle('');
    setAmount('');
    setError('');
    await refresh(); // loading also adds anything due today
  }

  async function toggle(id: string, active: boolean) {
    const { error: e } = await supabase.from('recurring_rules').update({ active }).eq('id', id);
    if (e) return setError(e.message);
    await refresh();
  }

  function remove(id: string, label: string) {
    Alert.alert('Delete recurring?', `"${label}" stops repeating. Transactions it already added stay in your history.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { error: e } = await supabase.from('recurring_rules').delete().eq('id', id);
          if (e) setError(e.message);
          else await refresh();
        }
      }
    ]);
  }

  return (
    <Screen title="Recurring" refreshing={loading} onRefresh={refresh} right={<Btn title="Back" onPress={() => router.back()} />}>
      {!!data?.recurringError && (
        <Card style={{ backgroundColor: colors.overBg }}>
          <T style={{ color: colors.over }}>Recurring isn&apos;t set up yet. Run the 20261221000100_recurring_rules.sql migration in Supabase, then pull to refresh.</T>
        </Card>
      )}

      <Card>
        <H size={11}>Add a recurring transaction</H>
        <TextInput accessibilityLabel="What is it?" placeholder="Weekly allowance, Jeepney fare…" placeholderTextColor={colors.textMuted} value={title} onChangeText={setTitle} maxLength={80} style={input} />
        <TextInput accessibilityLabel="Amount in pesos" placeholder="₱ 0.00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} style={input} />

        <T muted>Category</T>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES].map((c) => (
            <Btn key={c} title={c} variant={category === c ? 'mint' : 'plain'} onPress={() => setCategory(c)} accessibilityState={{ selected: category === c }} />
          ))}
        </ScrollView>
        <T muted size={16}>{kindOfCategory(category) === 'income' ? 'Adds money to the wallet.' : 'Takes money out of the wallet.'}</T>

        <T muted>Wallet</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {wallets.map((w) => (
            <Btn key={w.id} title={w.name} variant={walletId === w.id ? 'mint' : 'plain'} onPress={() => setWalletId(w.id)} accessibilityState={{ selected: walletId === w.id }} />
          ))}
        </View>

        <T muted>Repeats</T>
        <Row>
          {FREQUENCIES.map((fq) => (
            <Btn key={fq} title={fq[0].toUpperCase() + fq.slice(1)} variant={frequency === fq ? 'mint' : 'plain'} style={{ flex: 1, paddingHorizontal: 4 }} onPress={() => setFrequency(fq)} accessibilityState={{ selected: frequency === fq }} />
          ))}
        </Row>

        <T muted>First date (YYYY-MM-DD)</T>
        <TextInput accessibilityLabel="First date, year-month-day" placeholder="2026-12-31" placeholderTextColor={colors.textMuted} value={startOn} onChangeText={setStartOn} maxLength={10} style={input} />
        <T muted size={16}>Starting today adds the first one right away.</T>
        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.over }}>{error}</T>}
        <Btn title={busy ? 'Saving…' : 'Save recurring'} variant="primary" disabled={busy || !!data?.recurringError} onPress={add} />
      </Card>

      <H size={11}>Your recurring ({rules.length})</H>
      {rules.length === 0 && <T muted>Nothing repeating yet. Add your allowance or daily fare so you don&apos;t have to log it every time.</T>}
      {rules.map((r, i) => (
        <Card key={r.id} index={i} style={r.active ? undefined : { opacity: 0.75 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T numberOfLines={1}>{r.title}{r.active ? '' : ' · paused'}</T>
              <T muted size={16}>{EVERY[r.frequency]} · {r.category} · {walletName.get(r.walletId) ?? 'Unknown wallet'}</T>
              <T muted size={16}>{r.active ? `Next: ${shortDate(r.nextRunOn)}` : 'Not running'}</T>
            </View>
            <Money value={r.kind === 'income' ? r.amount : -r.amount} sign size={9} color={r.kind === 'income' ? colors.positive : undefined} />
          </Row>
          <Row>
            <Btn title={r.active ? 'Pause' : 'Resume'} style={{ flex: 1 }} onPress={() => toggle(r.id, !r.active)} accessibilityLabel={`${r.active ? 'Pause' : 'Resume'} ${r.title}`} />
            <Btn title="Delete" onPress={() => remove(r.id, r.title)} accessibilityLabel={`Delete ${r.title} recurring`} />
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
