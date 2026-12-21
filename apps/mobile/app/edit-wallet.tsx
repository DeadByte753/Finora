import { useState } from 'react';
import { Alert, ScrollView, TextInput } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, H, Row, T, styles } from '@/components/ui';

const KIND = { cash: 'Cash', ewallet: 'E-wallet', bank: 'Bank account' } as const;

/** Rename a wallet, change its type or spending flag, or delete it. */
export default function EditWallet() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, refresh } = useFinances();
  const { colors } = useTheme();
  const wallet = data?.wallets.find((w) => w.id === id);

  const [name, setName] = useState(wallet?.name ?? '');
  const [kind, setKind] = useState<'cash' | 'ewallet' | 'bank'>(wallet?.kind ?? 'cash');
  const [spendable, setSpendable] = useState(wallet?.spendable ?? true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = [styles.input, { borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }];

  if (!wallet || !data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <T>That wallet no longer exists.</T>
        <Btn title="Close" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }
  const w = wallet;

  async function save() {
    if (!name.trim()) return setError('Name the wallet, like "Maya".');
    setBusy(true);
    const { data: rows, error: e } = await supabase.from('wallets').update({ name: name.trim(), kind, spendable }).eq('id', w.id).select('id');
    setBusy(false);
    if (e) return setError(e.message);
    if (!rows?.length) return setError('That wallet no longer exists.');
    await refresh();
    router.back();
  }

  function confirmDelete() {
    const txCount = data!.transactions.filter((t) => t.walletId === w.id).length;
    const transferCount = data!.transfers.filter((t) => t.from === w.id || t.to === w.id).length;
    Alert.alert(
      `Delete ${w.name}?`,
      `This also permanently deletes its ${txCount} transaction${txCount === 1 ? '' : 's'} and ${transferCount} transfer${transferCount === 1 ? '' : 's'}. The other wallet in each transfer gets its money back. This can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete wallet',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            const { data: rows, error: e } = await supabase.from('wallets').delete().eq('id', w.id).select('id');
            setBusy(false);
            if (e) return setError(e.message);
            if (!rows?.length) return setError('That wallet no longer exists.');
            await refresh();
            router.back();
          }
        }
      ]
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        <H size={14}>Edit wallet</H>
        <TextInput accessibilityLabel="Wallet name" placeholder="Maya" placeholderTextColor={colors.textMuted} value={name} onChangeText={setName} maxLength={40} style={input} />
        <T muted>Type</T>
        <Row>
          {(['cash', 'ewallet', 'bank'] as const).map((k) => (
            <Btn key={k} title={KIND[k]} variant={kind === k ? 'mint' : 'plain'} onPress={() => setKind(k)} style={{ flex: 1, paddingHorizontal: 4 }} accessibilityState={{ selected: kind === k }} />
          ))}
        </Row>
        <Btn title={spendable ? 'Used for daily spending ✓' : 'Not for spending · turn on'} onPress={() => setSpendable((v) => !v)} accessibilityState={{ checked: spendable }} />
        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.over }}>{error}</T>}
        <Btn title={busy ? 'Saving…' : 'Save changes'} variant="primary" disabled={busy} onPress={save} />
        <Btn title="Cancel" onPress={() => router.back()} />
        <Btn title="Delete wallet" disabled={busy} onPress={confirmDelete} />
      </ScrollView>
    </SafeAreaView>
  );
}
