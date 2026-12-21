import { useState } from 'react';
import { Alert, ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, expenseAlerts, parsePeso, parseSplits, type Split } from '@finora/core';
import { useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, H, Row, T, styles } from '@/components/ui';

/** Quick add for an expense or income, opened as a modal. */
export default function Add() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const { data, refresh } = useFinances();
  const { colors } = useTheme();
  const [kind, setKind] = useState<'expense' | 'income'>(params.kind === 'income' ? 'income' : 'expense');
  const cats = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const [category, setCategory] = useState<string>(cats[0]);
  const [walletId, setWalletId] = useState(data?.wallets.find((w) => w.spendable)?.id ?? data?.wallets[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [split, setSplit] = useState(false);
  const [shares, setShares] = useState([{ person: '', amount: '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const input = [styles.input, { borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }];

  function switchKind(k: 'expense' | 'income') {
    setKind(k);
    setCategory((k === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES)[0]);
  }

  async function save() {
    const value = parsePeso(amount);
    if (!title.trim()) return setError('Give it a short name, like "Lunch at canteen".');
    if (!value) return setError('Enter an amount above ₱0, like 95 or 1,500.50.');
    if (!walletId) return setError('Add a wallet first.');
    // "Paid for others": check who owes how much before anything is saved.
    let splits: Split[] = [];
    if (kind === 'expense' && split) {
      const result = parseSplits(shares, value);
      if ('error' in result) return setError(result.error);
      splits = result.splits;
    }
    setBusy(true);
    // Work out the budget alerts before saving, from the transactions that don't include this one yet.
    const alerts = kind === 'expense' && data ? expenseAlerts(data.budgets, data.transactions, { category, amount: value, occurredOn: data.today }, data.today) : [];
    const { data: saved, error: e } = await supabase
      .from('transactions')
      .insert({ kind, category, amount: value, title: title.trim(), wallet_id: walletId, occurred_on: data?.today })
      .select('id')
      .single();
    if (e) {
      setBusy(false);
      return setError(e.message);
    }
    if (splits.length) {
      const { error: debtError } = await supabase.from('debts').insert(splits.map((s) => ({ transaction_id: saved.id, person: s.person, amount: s.amount })));
      if (debtError) {
        await supabase.from('transactions').delete().eq('id', saved.id); // don't keep an expense whose split failed
        setBusy(false);
        return setError('Couldn’t save who owes you, so nothing was added. ' + debtError.message);
      }
    }
    setBusy(false);
    await refresh();
    if (alerts.length === 0) return router.back();
    Alert.alert(alerts.length === 1 ? 'Budget alert' : 'Budget alerts', alerts.map((a) => `${a.title}. ${a.message}`).join('\n\n'), [{ text: 'OK', onPress: () => router.back() }]);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        <H size={14}>{kind === 'income' ? 'Add income' : 'Add expense'}</H>
        <Row>
          <Btn title="Expense" variant={kind === 'expense' ? 'primary' : 'plain'} onPress={() => switchKind('expense')} style={{ flex: 1 }} />
          <Btn title="Income" variant={kind === 'income' ? 'primary' : 'plain'} onPress={() => switchKind('income')} style={{ flex: 1 }} />
        </Row>
        <TextInput accessibilityLabel="Amount in pesos" placeholder="₱ 0.00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} style={[input, { fontSize: 32 }]} autoFocus />
        <TextInput accessibilityLabel="What was it?" placeholder={kind === 'income' ? 'Weekly allowance' : 'Lunch at canteen'} placeholderTextColor={colors.textMuted} value={title} onChangeText={setTitle} maxLength={80} style={input} />

        <T muted>Category</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {cats.map((c) => (
            <Btn key={c} title={c} variant={category === c ? 'mint' : 'plain'} onPress={() => setCategory(c)} accessibilityState={{ selected: category === c }} />
          ))}
        </View>

        <T muted>Wallet</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {data?.wallets.map((w) => (
            <Btn key={w.id} title={w.name} variant={walletId === w.id ? 'mint' : 'plain'} onPress={() => setWalletId(w.id)} accessibilityState={{ selected: walletId === w.id }} />
          ))}
        </View>

        {kind === 'expense' && (
          <>
            <Btn title={split ? 'I paid for others ✓' : 'I paid for others (they owe me)'} onPress={() => setSplit((v) => !v)} accessibilityState={{ checked: split }} />
            {split && (
              <View style={{ gap: 10 }}>
                <T muted>Who owes you, and how much?</T>
                {shares.map((s, i) => (
                  <Row key={i}>
                    <TextInput accessibilityLabel={`Person ${i + 1} name`} placeholder="Mia" placeholderTextColor={colors.textMuted} value={s.person} maxLength={40} onChangeText={(v) => setShares((rows) => rows.map((r, j) => (j === i ? { ...r, person: v } : r)))} style={[input, { flex: 1 }]} />
                    <TextInput accessibilityLabel={`Amount person ${i + 1} owes in pesos`} placeholder="₱ 0.00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={s.amount} onChangeText={(v) => setShares((rows) => rows.map((r, j) => (j === i ? { ...r, amount: v } : r)))} style={[input, { width: 120 }]} />
                  </Row>
                ))}
                <Row>
                  <Btn title="+ Add person" style={{ flex: 1 }} onPress={() => setShares((rows) => [...rows, { person: '', amount: '' }])} />
                  {shares.length > 1 && <Btn title="Remove last" onPress={() => setShares((rows) => rows.slice(0, -1))} />}
                </Row>
                <T muted size={16}>Shares can add up to at most what you paid. Your own share isn&apos;t tracked.</T>
              </View>
            )}
          </>
        )}

        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.over }}>{error}</T>}
        <Btn title={busy ? 'Saving…' : 'Save'} variant="primary" disabled={busy} onPress={save} />
        <Btn title="Cancel" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
