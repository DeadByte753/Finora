import { useState } from 'react';
import { Alert, ScrollView, TextInput } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatPeso, parsePeso } from '@finora/core';
import { shortDate, useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, H, T, styles } from '@/components/ui';

/** Change a transfer's amount or note, or delete it. Wallet balances follow through the database trigger. */
export default function EditTransfer() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, refresh } = useFinances();
  const { colors } = useTheme();
  const transfer = data?.transfers.find((t) => t.id === id);

  const [amount, setAmount] = useState(transfer ? (transfer.amount / 100).toFixed(2) : '');
  const [note, setNote] = useState(transfer?.note ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = [styles.input, { borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }];

  if (!transfer || !data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <T>That transfer no longer exists.</T>
        <Btn title="Close" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }
  const t = transfer;
  const names = new Map(data.wallets.map((w) => [w.id, w.name]));
  const route = `${names.get(t.from)} → ${names.get(t.to)}`;

  async function save() {
    const value = parsePeso(amount);
    if (!value) return setError('Enter an amount above ₱0.');
    setBusy(true);
    const { data: rows, error: e } = await supabase.from('transfers').update({ amount: value, note: note.trim() || null }).eq('id', t.id).select('id');
    setBusy(false);
    if (e) return setError(e.message);
    if (!rows?.length) return setError('That transfer no longer exists.');
    await refresh();
    router.back();
  }

  function confirmDelete() {
    Alert.alert('Delete transfer?', `${formatPeso(t.amount)} goes back to ${names.get(t.from)}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete transfer',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          const { data: rows, error: e } = await supabase.from('transfers').delete().eq('id', t.id).select('id');
          setBusy(false);
          if (e) return setError(e.message);
          if (!rows?.length) return setError('That transfer no longer exists.');
          await refresh();
          router.back();
        }
      }
    ]);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        <H size={14}>Edit transfer</H>
        <T muted>{route} · {shortDate(t.occurredOn)}. Wallet balances adjust to the new amount.</T>
        <TextInput accessibilityLabel="Amount in pesos" placeholder="₱ 0.00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} style={[input, { fontSize: 32 }]} />
        <TextInput accessibilityLabel="Note" placeholder="Note (optional)" placeholderTextColor={colors.textMuted} value={note} onChangeText={setNote} maxLength={120} style={input} />
        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.over }}>{error}</T>}
        <Btn title={busy ? 'Saving…' : 'Save changes'} variant="primary" disabled={busy} onPress={save} />
        <Btn title="Cancel" onPress={() => router.back()} />
        <Btn title="Delete transfer" disabled={busy} onPress={confirmDelete} />
      </ScrollView>
    </SafeAreaView>
  );
}
