import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, hasFilters, normalizeFilters, textSearchFilter, totals, type Category, type Transaction, type TransactionFilters } from '@finora/core';
import { shortDate, useFinances } from '@/lib/finances';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { Btn, Card, Money, Row, Screen, T, styles } from '@/components/ui';

/** Rows fetched per page; "Show more" asks Postgres for the next batch. */
const PAGE = 40;

export default function Activity() {
  const { data, loading, refresh } = useFinances();
  const { colors } = useTheme();
  const [type, setType] = useState<'all' | 'income' | 'expense'>('all');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [walletId, setWalletId] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [rows, setRows] = useState<Transaction[]>([]);
  const [count, setCount] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const latest = useRef(0);

  // Half-typed dates are ignored until they are a real YYYY-MM-DD.
  const filters: TransactionFilters = normalizeFilters({ q, kind: type === 'all' ? null : type, category, walletId, from, to }, data?.wallets.map((w) => w.id));
  const key = JSON.stringify(filters);
  const active = hasFilters(filters);
  const loaded = data?.transactions; // changes after an edit, add or delete, which re-runs the search

  // The filtering runs in Postgres. Typing waits a beat so each keystroke isn't its own request.
  const runSearch = useCallback(async (f: TransactionFilters, max: number) => {
    const id = ++latest.current;
    setSearching(true);
    let query = supabase.from('transactions').select('*', { count: 'exact' });
    if (f.kind) query = query.eq('kind', f.kind);
    if (f.category) query = query.eq('category', f.category);
    if (f.walletId) query = query.eq('wallet_id', f.walletId);
    if (f.from) query = query.gte('occurred_on', f.from);
    if (f.to) query = query.lte('occurred_on', f.to);
    const text = textSearchFilter(f.q);
    if (text) query = query.or(text);
    const res = await query.order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).range(0, max - 1);
    if (id !== latest.current) return; // a newer search superseded this one
    setSearching(false);
    if (res.error) return setSearchError(res.error.message);
    setSearchError('');
    setCount(res.count ?? res.data.length);
    setRows(
      res.data.map((t) => ({
        id: t.id,
        walletId: t.wallet_id,
        kind: t.kind,
        category: t.category as Category,
        amount: Number(t.amount),
        title: t.title,
        note: t.note,
        occurredOn: t.occurred_on
      }))
    );
  }, []);

  useEffect(() => {
    const t = setTimeout(() => runSearch(JSON.parse(key) as TransactionFilters, limit), 250);
    return () => clearTimeout(t);
  }, [key, limit, loaded, runSearch]);
  useEffect(() => setLimit(PAGE), [key]);

  function clearFilters() {
    setType('all');
    setQ('');
    setCategory(null);
    setWalletId(null);
    setFrom('');
    setTo('');
  }

  if (!data) return <Screen title="Activity">{null}</Screen>;
  const all = totals(data.transactions);
  const walletName = new Map(data.wallets.map((w) => [w.id, w.name]));

  function confirmDelete(id: string, title: string) {
    Alert.alert('Delete transaction?', `"${title}" will be removed and its wallet balance corrected.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await supabase.from('transactions').delete().eq('id', id);
          refresh();
        }
      }
    ]);
  }

  return (
    <Screen title="Activity" refreshing={loading} onRefresh={refresh} right={<Btn title="+" variant="mint" accessibilityLabel="New transaction" onPress={() => router.push('/add')} style={{ width: 48, paddingHorizontal: 0 }} />}>
      <Row>
        <View style={{ flex: 1 }}><Card index={0}><T muted size={17}>Income</T><Money value={all.income} size={10} color={colors.positive} /></Card></View>
        <View style={{ flex: 1 }}><Card index={1}><T muted size={17}>Expenses</T><Money value={all.expenses} size={10} /></Card></View>
      </Row>

      <TextInput
        accessibilityLabel="Search transactions"
        placeholder="Search title or note"
        placeholderTextColor={colors.textMuted}
        value={q}
        onChangeText={setQ}
        style={[styles.input, { borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }]}
      />

      <Row accessibilityRole="radiogroup">
        {(['all', 'income', 'expense'] as const).map((t) => (
          <Btn key={t} title={t[0].toUpperCase() + t.slice(1)} variant={type === t ? 'primary' : 'plain'} onPress={() => setType(t)} style={{ flex: 1 }} accessibilityState={{ selected: type === t }} />
        ))}
      </Row>

      <Row>
        <Btn title={showFilters ? 'Hide filters' : 'More filters'} style={{ flex: 1 }} onPress={() => setShowFilters((v) => !v)} accessibilityState={{ expanded: showFilters }} />
        {active && <Btn title="Clear" onPress={clearFilters} />}
      </Row>

      {showFilters && (
        <Card index={2}>
          <T muted>Category</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            <Btn title="All" variant={category === null ? 'mint' : 'plain'} onPress={() => setCategory(null)} accessibilityState={{ selected: category === null }} />
            {[...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].map((c) => (
              <Btn key={c} title={c} variant={category === c ? 'mint' : 'plain'} onPress={() => setCategory(c)} accessibilityState={{ selected: category === c }} />
            ))}
          </ScrollView>
          <T muted>Wallet</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Btn title="All" variant={walletId === null ? 'mint' : 'plain'} onPress={() => setWalletId(null)} accessibilityState={{ selected: walletId === null }} />
            {data.wallets.map((w) => (
              <Btn key={w.id} title={w.name} variant={walletId === w.id ? 'mint' : 'plain'} onPress={() => setWalletId(w.id)} accessibilityState={{ selected: walletId === w.id }} />
            ))}
          </View>
          <T muted>Date range (YYYY-MM-DD)</T>
          <Row>
            <TextInput accessibilityLabel="From date" placeholder="From" placeholderTextColor={colors.textMuted} value={from} onChangeText={setFrom} maxLength={10} style={[styles.input, { flex: 1, borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }]} />
            <TextInput accessibilityLabel="To date" placeholder="To" placeholderTextColor={colors.textMuted} value={to} onChangeText={setTo} maxLength={10} style={[styles.input, { flex: 1, borderColor: colors.outline, backgroundColor: colors.surface, color: colors.text }]} />
          </Row>
        </Card>
      )}

      <Card index={3}>
        <T muted size={17} accessibilityLiveRegion="polite">{searching ? 'Searching…' : active ? `${count} ${count === 1 ? 'match' : 'matches'}` : `${count} ${count === 1 ? 'transaction' : 'transactions'}`}</T>
        {!!searchError && <T style={{ color: colors.over }}>{searchError}</T>}
        {searching && rows.length === 0 && <ActivityIndicator color={colors.accent} />}
        {!searching && !searchError && rows.length === 0 && <T muted>{active ? 'No transactions match these filters.' : 'No transactions yet.'}</T>}
        {rows.map((t) => (
          <Row key={t.id} style={{ paddingVertical: 8, borderBottomWidth: 2, borderStyle: 'dashed', borderColor: colors.track }}>
            <View style={{ flex: 1 }}>
              <T numberOfLines={1} accessibilityRole="button" accessibilityHint="Opens the editor" onPress={() => router.push({ pathname: '/edit', params: { id: t.id } })} onLongPress={() => confirmDelete(t.id, t.title)}>{t.title}</T>
              <T muted size={16}>{t.category} · {walletName.get(t.walletId)} · {shortDate(t.occurredOn)}</T>
            </View>
            <Money value={t.kind === 'income' ? t.amount : -t.amount} sign size={9} color={t.kind === 'income' ? colors.positive : undefined} />
          </Row>
        ))}
        {count > rows.length && <Btn title={`Show more (${count - rows.length} left)`} onPress={() => setLimit((l) => l + PAGE)} />}
        {rows.length > 0 && <T muted size={16}>Tap a transaction to edit it. Long-press to delete.</T>}
      </Card>
    </Screen>
  );
}
