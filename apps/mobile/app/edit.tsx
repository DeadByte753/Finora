import { useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, parsePeso } from '@finora/core';
import { useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, H, T, styles } from '@/components/ui';

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Edit an existing transaction, opened as a modal from the Activity list. */
export default function Edit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, refresh } = useFinances();
  const { colors } = useTheme();
  const tx = data?.transactions.find((t) => t.id === id);

  const [title, setTitle] = useState(tx?.title ?? '');
  const [amount, setAmount] = useState(tx ? (tx.amount / 100).toFixed(2) : '');
  const [category, setCategory] = useState<string>(tx?.category ?? '');
  const [walletId, setWalletId] = useState(tx?.walletId ?? '');
  const [occurredOn, setOccurredOn] = useState(tx?.occurredOn ?? '');
  const [note, setNote] = useState(tx?.note ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const input = [styles.input, { borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }];

  if (!tx || !data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ padding: 20, gap: 14 }}>
          <T>That transaction no longer exists.</T>
          <Btn title="Close" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const cats: readonly string[] = tx.kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  async function save() {
    const value = parsePeso(amount);
    if (!title.trim()) return setError('Give it a short name, like "Lunch at canteen".');
    if (!value) return setError('Enter an amount above ₱0, like 95 or 1,500.50.');
    if (!cats.includes(category)) return setError('Pick a category.');
    if (!walletId) return setError('Pick a wallet.');
    if (!isDate(occurredOn)) return setError('Use a date like 2026-12-31.');
    setBusy(true);
    const { data: rows, error: e } = await supabase
      .from('transactions')
      .update({ category, amount: value, title: title.trim(), note: note.trim() || null, occurred_on: occurredOn, wallet_id: walletId })
      .eq('id', tx!.id)
      .select('id');
    setBusy(false);
    if (e) return setError(e.message);
    if (!rows?.length) return setError('That transaction no longer exists.');
    await refresh();
    router.back();
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        <H size={14}>{tx.kind === 'income' ? 'Edit income' : 'Edit expense'}</H>
        <TextInput accessibilityLabel="Amount in pesos" placeholder="₱ 0.00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} style={[input, { fontSize: 32 }]} />
        <TextInput accessibilityLabel="What was it?" placeholder="Lunch at canteen" placeholderTextColor={colors.textMuted} value={title} onChangeText={setTitle} maxLength={80} style={input} />

        <T muted>Category</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {cats.map((c) => (
            <Btn key={c} title={c} variant={category === c ? 'mint' : 'plain'} onPress={() => setCategory(c)} accessibilityState={{ selected: category === c }} />
          ))}
        </View>

        <T muted>Wallet</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {data.wallets.map((w) => (
            <Btn key={w.id} title={w.name} variant={walletId === w.id ? 'mint' : 'plain'} onPress={() => setWalletId(w.id)} accessibilityState={{ selected: walletId === w.id }} />
          ))}
        </View>

        <T muted>Date</T>
        <TextInput accessibilityLabel="Date, year-month-day" placeholder="2026-12-31" placeholderTextColor={colors.textMuted} value={occurredOn} onChangeText={setOccurredOn} maxLength={10} style={input} />
        <TextInput accessibilityLabel="Note (optional)" placeholder="Note (optional)" placeholderTextColor={colors.textMuted} value={note} onChangeText={setNote} maxLength={120} style={input} />

        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.over }}>{error}</T>}
        <Btn title={busy ? 'Saving…' : 'Save changes'} variant="primary" disabled={busy} onPress={save} />
        <Btn title="Cancel" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
