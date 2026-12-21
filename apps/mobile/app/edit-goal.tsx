import { useState } from 'react';
import { Alert, ScrollView, TextInput } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatPeso, isIsoDate, parsePeso } from '@finora/core';
import { useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, H, T, styles } from '@/components/ui';

/** Edit a savings goal's name, target and date, or delete it. */
export default function EditGoal() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, refresh } = useFinances();
  const { colors } = useTheme();
  const goal = data?.goals.find((g) => g.id === id);

  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? (goal.target / 100).toFixed(2) : '');
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = [styles.input, { borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }];

  if (!goal) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <T>That goal no longer exists.</T>
        <Btn title="Close" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }
  const g = goal;

  async function save() {
    const value = parsePeso(target);
    if (!name.trim()) return setError('Name your goal, like "New laptop".');
    if (!value) return setError('Enter a target above ₱0.');
    if (targetDate && !isIsoDate(targetDate)) return setError('Use a date like 2026-12-31, or leave it empty.');
    setBusy(true);
    // The goal_target_edit trigger re-checks whether the goal is reached after a target change.
    const { data: rows, error: e } = await supabase.from('goals').update({ name: name.trim(), target: value, target_date: targetDate || null }).eq('id', g.id).select('id');
    setBusy(false);
    if (e) return setError(e.message);
    if (!rows?.length) return setError('That goal no longer exists.');
    await refresh();
    router.back();
  }

  function confirmDelete() {
    Alert.alert(`Delete ${g.name}?`, `Its ${formatPeso(g.saved)} saved and its deposit history are removed. Your wallets are not changed. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete goal',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          const { data: rows, error: e } = await supabase.from('goals').delete().eq('id', g.id).select('id');
          setBusy(false);
          if (e) return setError(e.message);
          if (!rows?.length) return setError('That goal no longer exists.');
          await refresh();
          router.back();
        }
      }
    ]);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        <H size={14}>Edit goal</H>
        <T muted>You have {formatPeso(g.saved)} saved toward this goal.</T>
        <TextInput accessibilityLabel="Goal name" placeholder="New laptop" placeholderTextColor={colors.textMuted} value={name} onChangeText={setName} maxLength={60} style={input} />
        <TextInput accessibilityLabel="Target in pesos" placeholder="Target (₱)" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" value={target} onChangeText={setTarget} style={input} />
        <TextInput accessibilityLabel="Target date, year-month-day, optional" placeholder="Target date (optional) 2026-12-31" placeholderTextColor={colors.textMuted} value={targetDate} onChangeText={setTargetDate} maxLength={10} style={input} />
        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.over }}>{error}</T>}
        <Btn title={busy ? 'Saving…' : 'Save changes'} variant="primary" disabled={busy} onPress={save} />
        <Btn title="Cancel" onPress={() => router.back()} />
        <Btn title="Delete goal" disabled={busy} onPress={confirmDelete} />
      </ScrollView>
    </SafeAreaView>
  );
}
