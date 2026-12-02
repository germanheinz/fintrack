import React, { useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, Platform, ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { getCategories, getTransactions, createTransactionsBulk } from '../db/localDb';
import { parseStatementFile, splitDuplicates } from '../statements/parseStatement';
import { resolveCategoryId } from '../statements/categorize';

const PREVIEW_ROWS = 8;
const money = (n) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ImportStatementScreen({ navigation }) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(null);

  const readAsset = async (asset) => {
    const isText = /\.(csv|txt)$/i.test(asset.name || '');
    if (Platform.OS === 'web') {
      const response = await fetch(asset.uri);
      if (isText) return { content: await response.text(), isText };
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = '';
      bytes.forEach((b) => { binary += String.fromCharCode(b); });
      return { content: btoa(binary), isText };
    }
    // The new File API reads content:// URIs (Android Downloads) without copying first.
    const file = new File(asset.uri);
    return { content: isText ? await file.text() : await file.base64(), isText };
  };

  const pickFile = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: false,
      });
      if (picked.canceled || !picked.assets?.length) return;
      const asset = picked.assets[0];

      if (/\.pdf$/i.test(asset.name || '')) {
        Alert.alert('PDF not supported yet', 'Download the statement as Excel (.xlsx) or CSV from your bank and try again.');
        return;
      }

      setBusy(true);
      const { content, isText } = await readAsset(asset);
      const { transactions, skipped } = parseStatementFile(content, { isText });

      const [categories, existing] = await Promise.all([
        getCategories(user.id),
        getTransactions(user.id),
      ]);
      const { fresh, duplicates } = splitDuplicates(transactions, existing);
      const rows = fresh.map((t) => {
        const categoryId = resolveCategoryId(categories, t.description, t.type);
        return { ...t, categoryId, category: categories.find((c) => c.id === categoryId) };
      });

      if (rows.some((r) => !r.categoryId)) {
        throw new Error('You need at least one income and one expense category before importing');
      }
      setPlan({ fileName: asset.name, rows, duplicates, skipped, total: transactions.length });
    } catch (e) {
      setPlan(null);
      Alert.alert('Could not read the statement', e.message || 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = async () => {
    try {
      setBusy(true);
      const count = await createTransactionsBulk(user.id, plan.rows);
      Alert.alert('Import complete', `${count} transactions added.`, [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (e) {
      Alert.alert('Import failed', e.message || 'Could not save the transactions');
    } finally {
      setBusy(false);
    }
  };

  const income = plan ? plan.rows.filter((r) => r.type === 'INCOME').reduce((s, r) => s + r.amount, 0) : 0;
  const expenses = plan ? plan.rows.filter((r) => r.type === 'EXPENSE').reduce((s, r) => s + r.amount, 0) : 0;

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={26} color="#333" />
        </TouchableOpacity>
        <Text style={styles.title}>Import bank statement</Text>
        <View style={styles.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}>
        <Text style={styles.hint}>
          Download your movements from your bank as Excel (.xlsx) or CSV (BBVA: Cuentas →
          Movimientos → Descargar) and select the file. Transactions are categorized
          automatically, and the ones already in the app are skipped.
        </Text>

        <TouchableOpacity style={styles.pickBtn} onPress={pickFile} disabled={busy}>
          <Ionicons name="document-attach-outline" size={22} color="#6C63FF" />
          <Text style={styles.pickText}>{plan ? 'Choose another file' : 'Choose file'}</Text>
        </TouchableOpacity>

        {plan && (
          <>
            <View style={styles.card}>
              <Text style={styles.fileName} numberOfLines={1}>{plan.fileName}</Text>
              <Text style={styles.stat}>{plan.rows.length} new transactions to import</Text>
              {plan.duplicates > 0 && (
                <Text style={styles.statMuted}>{plan.duplicates} already in the app (skipped)</Text>
              )}
              {plan.skipped > 0 && (
                <Text style={styles.statMuted}>{plan.skipped} rows without a valid date/amount (ignored)</Text>
              )}
              <View style={styles.totals}>
                <Text style={[styles.total, { color: '#4CAF50' }]}>+{money(income)}</Text>
                <Text style={[styles.total, { color: '#F44336' }]}>-{money(expenses)}</Text>
              </View>
            </View>

            {plan.rows.slice(0, PREVIEW_ROWS).map((r, i) => (
              <View key={i} style={styles.row}>
                <Text style={styles.rowIcon}>{r.category?.icon}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowDesc} numberOfLines={1}>{r.description || r.category?.name}</Text>
                  <Text style={styles.rowSub}>{r.date} · {r.category?.name}</Text>
                </View>
                <Text style={[styles.rowAmount, { color: r.type === 'INCOME' ? '#4CAF50' : '#F44336' }]}>
                  {r.type === 'INCOME' ? '+' : '-'}{money(r.amount)}
                </Text>
              </View>
            ))}
            {plan.rows.length > PREVIEW_ROWS && (
              <Text style={styles.more}>…and {plan.rows.length - PREVIEW_ROWS} more</Text>
            )}

            <TouchableOpacity
              style={[styles.importBtn, plan.rows.length === 0 && { opacity: 0.4 }]}
              onPress={confirmImport}
              disabled={busy || plan.rows.length === 0}
            >
              <Text style={styles.importText}>Import {plan.rows.length} transactions</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {busy && (
        <View style={styles.overlay}>
          <ActivityIndicator size="large" color="#6C63FF" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F8FF' },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingBottom: 12, backgroundColor: '#fff',
    borderBottomWidth: 1, borderBottomColor: '#F0F0F0',
  },
  iconBtn: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#333' },
  body: { padding: 16 },
  hint: { fontSize: 13, color: '#777', lineHeight: 19, marginBottom: 16 },
  pickBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#EDEBFF', borderRadius: 14, padding: 16, marginBottom: 16,
  },
  pickText: { fontSize: 15, fontWeight: '600', color: '#6C63FF' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, marginBottom: 12 },
  fileName: { fontSize: 12, color: '#999', marginBottom: 6 },
  stat: { fontSize: 16, fontWeight: '700', color: '#333' },
  statMuted: { fontSize: 13, color: '#888', marginTop: 4 },
  totals: { flexDirection: 'row', gap: 16, marginTop: 10 },
  total: { fontSize: 15, fontWeight: '700' },
  row: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    borderRadius: 12, padding: 12, marginBottom: 8, gap: 10,
  },
  rowIcon: { fontSize: 20 },
  rowDesc: { fontSize: 14, fontWeight: '600', color: '#333' },
  rowSub: { fontSize: 11, color: '#999', marginTop: 2 },
  rowAmount: { fontSize: 14, fontWeight: '700' },
  more: { textAlign: 'center', color: '#999', fontSize: 12, marginVertical: 6 },
  importBtn: { backgroundColor: '#6C63FF', borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 12 },
  importText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.15)', justifyContent: 'center', alignItems: 'center',
  },
});
