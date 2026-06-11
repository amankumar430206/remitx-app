import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, ActivityIndicator, Modal,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import beneficiariesApi, { type Beneficiary } from '@/api/beneficiaries'
import fxApi, { type FxQuote } from '@/api/fx'
import paymentsApi, { type FeePreview } from '@/api/payments'
import accountsApi from '@/api/accounts'
import { useColors, type Colors } from '@/hooks/useColors'
import { spacing, fontSize, radius } from '@/theme/spacing'
import { formatMoney, generateIdempotencyKey, currencyColor } from '@/utils/format'
import { useNetworkStatus } from '@/hooks/useNetworkStatus'
import { getApiError } from '@/utils/apiError'
import { useAlert } from '@/hooks/useAlert'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { ScreenHeader } from '@/components/ui/ScreenHeader'
import { Card } from '@/components/ui/Card'
import { BeneficiaryNew } from '@/screens/Beneficiaries/BeneficiaryNew'

type Step = 'beneficiary' | 'amount' | 'review' | 'done'

interface Props { onClose: () => void }

const PURPOSE_CODES = ['TRADE', 'SUPPLIER', 'SALARY', 'SERVICES', 'CONTRACTOR', 'OTHER']

function StepBar({ current }: { current: number }) {
  const colors = useColors()
  const bar = useMemo(() => createBarStyles(colors), [colors])
  return (
    <View style={bar.wrap}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[bar.seg, i <= current && bar.segActive]} />
      ))}
    </View>
  )
}

export function NewPayment({ onClose }: Props) {
  const { showAlert } = useAlert()
  const colors = useColors()
  const styles = useMemo(() => createStyles(colors), [colors])
  const { isOnline } = useNetworkStatus()
  const qc = useQueryClient()
  const [step, setStep] = useState<Step>('beneficiary')
  const [selectedBene, setSelectedBene] = useState<Beneficiary | null>(null)
  const [amount, setAmount] = useState('')
  const [purposeCode, setPurposeCode] = useState('TRADE')
  const [note, setNote] = useState('')
  const [quote, setQuote] = useState<FxQuote | null>(null)
  const [feePreview, setFeePreview] = useState<FeePreview | null>(null)
  const [countdown, setCountdown] = useState(0)
  const [showAddBene, setShowAddBene] = useState(false)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const idempotencyKey = useRef(generateIdempotencyKey())

  const { data: benes, isLoading: loadingBenes } = useQuery({
    queryKey: ['beneficiaries'],
    queryFn: () => beneficiariesApi.list({ limit: 50 }).then((r) => r.data.data),
  })

  const { data: accountsList } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.list().then((r) => r.data.data),
  })

  const sourceAccount = accountsList?.find(a => a.currency === 'USD' && a.status === 'active')
    ?? accountsList?.[0]

  const quoteMutation = useMutation({
    mutationFn: async () => {
      const [quoteRes, feeRes] = await Promise.allSettled([
        fxApi.quote('USD', selectedBene!.currency, amount).then((r) => r.data.data),
        paymentsApi.feePreview('USD', selectedBene!.currency, amount).then((r) => r.data.data),
      ])
      if (quoteRes.status === 'rejected') throw quoteRes.reason
      return {
        quote: quoteRes.value,
        fee: feeRes.status === 'fulfilled' ? feeRes.value : null,
      }
    },
    onSuccess: ({ quote: q, fee }) => {
      setQuote(q)
      setFeePreview(fee)
      const secs = Math.floor((new Date(q.expiresAt).getTime() - Date.now()) / 1000)
      setCountdown(secs)
      setStep('review')
    },
    onError: (err) => showAlert('Error', getApiError(err, 'Could not get FX quote. Please try again.')),
  })

  const submitMutation = useMutation({
    mutationFn: () => {
      if (!sourceAccount) return Promise.reject(new Error('No source account found'))
      return paymentsApi.submit({
        beneficiaryId: selectedBene!.id,
        accountId: sourceAccount.id,
        quoteId: quote!.quoteId,
        purposeCode,
        note: note || undefined,
      }, idempotencyKey.current).then((r) => r.data.data)
    },
    onSuccess: () => setStep('done'),
    onError: (err) => showAlert('Error', getApiError(err, 'Payment submission failed. Please try again.')),
  })

  // Countdown timer for FX quote
  useEffect(() => {
    if (step === 'review' && countdown > 0) {
      timerRef.current = setInterval(() => {
        setCountdown((c) => {
          if (c <= 1) {
            clearInterval(timerRef.current!)
            showAlert('Quote expired', 'The FX rate has expired. Please get a new quote.', [
              { text: 'Get new quote', onPress: () => { setStep('amount'); setQuote(null); setFeePreview(null) } },
            ])
            return 0
          }
          return c - 1
        })
      }, 1000)
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [step, quote])

  // Fee display helper
  const feeLabel = (() => {
    if (!feePreview) return null
    if (!feePreview.configured) return 'No fee configured'
    const amt = parseFloat(feePreview.feeAmount)
    return amt === 0 ? 'Free' : formatMoney(feePreview.feeAmount, 'USD')
  })()

  const totalDebit = (() => {
    if (!feePreview?.configured || !amount) return null
    const total = parseFloat(amount) + parseFloat(feePreview.feeAmount)
    return formatMoney(String(total), 'USD')
  })()

  // ─── Step: Beneficiary ───────────────────────────────────────────────────
  if (step === 'beneficiary') {
    const activeBenes = (benes ?? []).filter((b) => b.is_active)

    return (
      <SafeAreaView style={styles.safe}>
        <ScreenHeader title="New Payment" subtitle="Step 1 of 3 — Select recipient" onBack={onClose} />
        <StepBar current={0} />

        {loadingBenes ? (
          <ActivityIndicator color={colors.primary} style={styles.loader} />
        ) : activeBenes.length === 0 ? (
          <View style={styles.emptyWrap}>
            <LinearGradient colors={['#6366F115', '#6366F108']} style={styles.emptyIconWrap} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
              <Ionicons name="people-outline" size={36} color={colors.primary + '80'} />
            </LinearGradient>
            <Text style={styles.emptyTitle}>No recipients yet</Text>
            <Text style={styles.emptySubtitle}>Add a beneficiary to start sending payments</Text>
            <TouchableOpacity
              style={styles.emptyCtaWrap}
              onPress={() => setShowAddBene(true)}
              activeOpacity={0.85}
            >
              <LinearGradient colors={['#6366F1', '#4F46E5']} style={styles.emptyCta} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                <Ionicons name="person-add-outline" size={18} color={colors.white} />
                <Text style={styles.emptyCtaText}>Add beneficiary</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.scroll}>
            {activeBenes.map((b) => {
              const cc = currencyColor(b.currency)
              return (
                <TouchableOpacity
                  key={b.id}
                  style={styles.beneRow}
                  onPress={() => { setSelectedBene(b); setStep('amount') }}
                  activeOpacity={0.75}
                >
                  <View style={[styles.beneAvatar, { backgroundColor: cc + '22' }]}>
                    <Text style={[styles.beneAvatarText, { color: cc }]}>{b.name[0]}</Text>
                  </View>
                  <View style={styles.beneMeta}>
                    <Text style={styles.beneName}>{b.name}</Text>
                    <Text style={styles.beneInfo}>{b.bank_name ?? b.country_code} · {b.currency}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              )
            })}
            <TouchableOpacity style={styles.addBeneRow} onPress={() => setShowAddBene(true)} activeOpacity={0.75}>
              <View style={styles.addBeneIcon}>
                <Ionicons name="add" size={20} color={colors.primary} />
              </View>
              <Text style={styles.addBeneText}>Add new beneficiary</Text>
            </TouchableOpacity>
          </ScrollView>
        )}

        <Modal visible={showAddBene} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setShowAddBene(false)}>
          <BeneficiaryNew
            onClose={() => {
              setShowAddBene(false)
              qc.invalidateQueries({ queryKey: ['beneficiaries'] })
            }}
          />
        </Modal>
      </SafeAreaView>
    )
  }

  // ─── Step: Amount + purpose ──────────────────────────────────────────────
  if (step === 'amount') {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenHeader title="New Payment" subtitle="Step 2 of 3 — Amount & purpose" onBack={() => setStep('beneficiary')} />
        <StepBar current={1} />
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Card style={styles.beneCard}>
            <Text style={styles.fieldLabel}>Sending to</Text>
            <Text style={styles.beneName}>{selectedBene?.name}</Text>
            <Text style={styles.beneInfo}>{selectedBene?.bank_name} · {selectedBene?.currency}</Text>
          </Card>

          <View style={styles.amountWrap}>
            <Text style={styles.fieldLabel}>Amount (USD)</Text>
            <View style={styles.amountRow}>
              <Text style={styles.currencySymbol}>$</Text>
              <TextInput
                style={styles.amountInput}
                value={amount}
                onChangeText={setAmount}
                placeholder="0.00"
                placeholderTextColor={colors.textDisabled}
                keyboardType="decimal-pad"
                autoFocus
              />
            </View>
          </View>

          <Text style={styles.fieldLabel}>Purpose</Text>
          <View style={styles.purposeGrid}>
            {PURPOSE_CODES.map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.purposeChip, purposeCode === p && styles.purposeChipActive]}
                onPress={() => setPurposeCode(p)}
              >
                <Text style={[styles.purposeChipText, purposeCode === p && styles.purposeChipTextActive]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Input
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
            placeholder="Invoice #, note..."
            leftIcon="document-text-outline"
          />

          <Button
            label="Get FX Quote"
            onPress={() => {
              if (!isOnline) { showAlert('Offline', 'Please check your connection and try again.'); return }
              quoteMutation.mutate()
            }}
            loading={quoteMutation.isPending}
            disabled={!amount || parseFloat(amount) <= 0 || !isOnline}
            style={styles.actionBtn}
          />
        </ScrollView>
      </SafeAreaView>
    )
  }

  // ─── Step: Review ────────────────────────────────────────────────────────
  if (step === 'review' && quote) {
    const mins = Math.floor(countdown / 60)
    const secs = countdown % 60
    const urgentTimer = countdown < 30
    const beneInitial = selectedBene?.name?.[0]?.toUpperCase() ?? '?'
    const beneColor = currencyColor(selectedBene?.currency ?? 'USD')

    const detailRows: Array<{ icon: string; label: string; value: string; valueColor?: string; highlight?: boolean }> = [
      ...(feePreview ? [{
        icon: 'receipt-outline',
        label: 'Transfer fee',
        value: feeLabel ?? '—',
        valueColor: parseFloat(feePreview.feeAmount) === 0 ? colors.success : undefined,
      }] : []),
      ...(totalDebit ? [{
        icon: 'wallet-outline',
        label: 'Total debit',
        value: totalDebit,
        highlight: true,
      }] : []),
      { icon: 'briefcase-outline', label: 'Purpose', value: purposeCode },
      ...(note ? [{ icon: 'document-text-outline', label: 'Note', value: note }] : []),
    ]

    return (
      <SafeAreaView style={styles.safe}>
        <ScreenHeader title="New Payment" subtitle="Step 3 of 3 — Review & confirm" onBack={() => { setStep('amount'); setQuote(null); setFeePreview(null) }} />
        <StepBar current={2} />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

          {/* FX Rate countdown */}
          <View style={[styles.timerPill, urgentTimer && styles.timerPillUrgent]}>
            <Ionicons name="time-outline" size={14} color={urgentTimer ? colors.danger : colors.warning} />
            <Text style={[styles.timerPillText, urgentTimer && styles.timerPillTextUrgent]}>
              Rate expires in {mins}:{String(secs).padStart(2, '0')}
            </Text>
            {urgentTimer && (
              <View style={styles.timerUrgentDot} />
            )}
          </View>

          {/* Transfer hero */}
          <LinearGradient
            colors={['#1a1d3a', '#111827']}
            style={styles.heroCard}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
          >
            <View style={styles.heroSide}>
              <Text style={styles.heroDirectionLabel}>You send</Text>
              <Text style={styles.heroAmount}>{formatMoney(amount, 'USD')}</Text>
              <View style={styles.heroCurrencyPill}>
                <Text style={styles.heroCurrencyText}>USD</Text>
              </View>
            </View>

            <View style={styles.heroCenter}>
              <LinearGradient
                colors={[colors.primary, colors.primaryDark]}
                style={styles.heroArrowCircle}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
              >
                <Ionicons name="arrow-forward" size={20} color={colors.white} />
              </LinearGradient>
              <View style={styles.rateTagWrap}>
                <Text style={styles.rateTag}>
                  1 USD = {parseFloat(quote.rate).toFixed(4)} {quote.to}
                </Text>
              </View>
            </View>

            <View style={styles.heroSide}>
              <Text style={styles.heroDirectionLabel}>They receive</Text>
              <Text style={[styles.heroAmount, { color: colors.success }]}>
                {formatMoney(quote.toAmount, quote.to)}
              </Text>
              <View style={[styles.heroCurrencyPill, { backgroundColor: colors.successFaded }]}>
                <Text style={[styles.heroCurrencyText, { color: colors.success }]}>{quote.to}</Text>
              </View>
            </View>
          </LinearGradient>

          {/* Recipient */}
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>RECIPIENT</Text>
            <View style={styles.recipientRow}>
              <View style={[styles.recipientAvatar, { backgroundColor: beneColor + '22' }]}>
                <Text style={[styles.recipientAvatarText, { color: beneColor }]}>{beneInitial}</Text>
              </View>
              <View style={styles.recipientMeta}>
                <Text style={styles.recipientName}>{selectedBene?.name}</Text>
                <Text style={styles.recipientSub}>
                  {selectedBene?.bank_name ?? selectedBene?.country_code} · {selectedBene?.currency}
                </Text>
              </View>
              <View style={styles.recipientBadge}>
                <Ionicons name="checkmark-circle" size={18} color={colors.success} />
              </View>
            </View>
          </Card>

          {/* Detail rows */}
          {detailRows.length > 0 && (
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionLabel}>TRANSFER DETAILS</Text>
              {detailRows.map(({ icon, label, value, valueColor, highlight }, idx) => (
                <View
                  key={label}
                  style={[
                    styles.detailRow,
                    highlight && styles.detailRowHighlight,
                    idx === detailRows.length - 1 && styles.detailRowLast,
                  ]}
                >
                  <View style={[styles.detailIconWrap, highlight && styles.detailIconWrapHighlight]}>
                    <Ionicons
                      name={icon as any}
                      size={15}
                      color={highlight ? colors.primary : colors.textMuted}
                    />
                  </View>
                  <Text style={[styles.detailLabel, highlight && styles.detailLabelHighlight]}>
                    {label}
                  </Text>
                  <Text style={[
                    styles.detailValue,
                    valueColor ? { color: valueColor } : null,
                    highlight && styles.detailValueHighlight,
                  ]}>
                    {value}
                  </Text>
                </View>
              ))}
            </Card>
          )}

          {/* Security note */}
          <View style={styles.securityNote}>
            <Ionicons name="shield-checkmark-outline" size={13} color={colors.success} />
            <Text style={styles.securityText}>End-to-end encrypted · Secured by RemitX</Text>
          </View>

          {/* Actions */}
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={() => {
              if (!sourceAccount) {
                showAlert('No account', 'You have no active USD account to send from.')
                return
              }
              submitMutation.mutate()
            }}
            disabled={submitMutation.isPending}
            style={styles.confirmBtnWrap}
          >
            <LinearGradient
              colors={submitMutation.isPending ? [colors.primaryDark, colors.primaryDark] : ['#6366F1', '#4F46E5']}
              style={styles.confirmBtn}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
            >
              {submitMutation.isPending ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <>
                  <Ionicons name="lock-closed" size={17} color={colors.white} />
                  <Text style={styles.confirmBtnText}>Confirm & Send</Text>
                </>
              )}
            </LinearGradient>
          </TouchableOpacity>

          <Button label="Cancel" variant="ghost" onPress={onClose} style={styles.cancelBtn} />
        </ScrollView>
      </SafeAreaView>
    )
  }

  // ─── Step: Done ──────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.doneContainer}>
        <View style={styles.doneIcon}>
          <Ionicons name="checkmark-circle" size={56} color={colors.success} />
        </View>
        <Text style={styles.doneTitle}>Payment submitted!</Text>
        <Text style={styles.doneSub}>
          Your payment to {selectedBene?.name} is being processed.
        </Text>
        <Button label="Done" onPress={onClose} style={styles.actionBtn} />
      </View>
    </SafeAreaView>
  )
}

const createBarStyles = (c: Colors) => StyleSheet.create({
  wrap: { flexDirection: 'row', gap: 4, paddingHorizontal: spacing.base, paddingBottom: spacing.sm },
  seg: { flex: 1, height: 3, borderRadius: 2, backgroundColor: c.border },
  segActive: { backgroundColor: c.primary },
})

const createStyles = (c: Colors) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  scroll: { padding: spacing.xl, gap: spacing.base, paddingBottom: spacing['3xl'] },
  loader: { marginTop: spacing['2xl'] },

  beneRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: c.card, borderRadius: radius.md,
    borderWidth: 1, borderColor: c.border, padding: spacing.base, marginBottom: spacing.sm,
  },
  beneAvatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: c.primaryFaded, alignItems: 'center', justifyContent: 'center',
  },
  beneAvatarText: { fontSize: fontSize.lg, fontWeight: '700', color: c.primary },
  beneMeta: { flex: 1 },
  beneName: { fontSize: fontSize.base, fontWeight: '600', color: c.textPrimary },
  beneInfo: { fontSize: fontSize.sm, color: c.textMuted, marginTop: 2 },

  // Empty state
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  emptyIconWrap: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  emptyTitle: { fontSize: fontSize.lg, fontWeight: '800', color: c.textPrimary },
  emptySubtitle: { fontSize: fontSize.sm, color: c.textMuted, textAlign: 'center', lineHeight: 20, paddingHorizontal: spacing.xl },
  emptyCtaWrap: { borderRadius: radius.full, overflow: 'hidden', marginTop: spacing.sm },
  emptyCta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md, paddingHorizontal: spacing.xl },
  emptyCtaText: { fontSize: fontSize.base, fontWeight: '700', color: c.white },

  addBeneRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    borderRadius: radius.md, borderWidth: 1.5, borderColor: c.primary + '40',
    borderStyle: 'dashed', padding: spacing.base, marginBottom: spacing.sm,
    backgroundColor: c.primaryFaded,
  },
  addBeneIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.primaryFaded, alignItems: 'center', justifyContent: 'center' },
  addBeneText: { fontSize: fontSize.base, fontWeight: '600', color: c.primary },

  beneCard: { marginBottom: spacing.xs },
  fieldLabel: { fontSize: fontSize.xs, fontWeight: '700', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.xs },

  amountWrap: { gap: spacing.xs },
  amountRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface, borderRadius: radius.md, borderWidth: 1.5, borderColor: c.primary, paddingHorizontal: spacing.base, minHeight: 64 },
  currencySymbol: { fontSize: fontSize['2xl'], fontWeight: '300', color: c.textMuted, marginRight: spacing.sm },
  amountInput: { flex: 1, fontSize: fontSize['3xl'], fontWeight: '700', color: c.textPrimary },

  purposeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  purposeChip: { borderRadius: radius.full, borderWidth: 1, borderColor: c.border, paddingVertical: spacing.xs, paddingHorizontal: spacing.md },
  purposeChipActive: { backgroundColor: c.primary, borderColor: c.primary },
  purposeChipText: { fontSize: fontSize.sm, color: c.textMuted, fontWeight: '500' },
  purposeChipTextActive: { color: c.white },

  // Timer pill
  timerPill: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    alignSelf: 'center',
    backgroundColor: c.warningFaded, borderRadius: radius.full,
    paddingVertical: spacing.xs, paddingHorizontal: spacing.md,
    borderWidth: 1, borderColor: c.warning + '50',
  },
  timerPillUrgent: { backgroundColor: c.dangerFaded, borderColor: c.danger + '50' },
  timerPillText: { fontSize: fontSize.sm, fontWeight: '700', color: c.warning, letterSpacing: 0.3 },
  timerPillTextUrgent: { color: c.danger },
  timerUrgentDot: {
    width: 6, height: 6, borderRadius: 3, backgroundColor: c.danger, marginLeft: 2,
  },

  // Transfer hero card
  heroCard: {
    flexDirection: 'row', alignItems: 'center',
    borderRadius: radius.xl, padding: spacing.xl,
    borderWidth: 1, borderColor: c.borderLight,
    overflow: 'hidden',
  },
  heroSide: { flex: 1, alignItems: 'center', gap: spacing.xs },
  heroCenter: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm },
  heroDirectionLabel: { fontSize: fontSize.xs, fontWeight: '600', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.8 },
  heroAmount: { fontSize: fontSize.xl, fontWeight: '800', color: c.textPrimary, textAlign: 'center' },
  heroCurrencyPill: {
    backgroundColor: c.primaryFaded, borderRadius: radius.full,
    paddingVertical: 3, paddingHorizontal: spacing.sm,
  },
  heroCurrencyText: { fontSize: fontSize.xs, fontWeight: '700', color: c.primary, letterSpacing: 0.5 },
  heroArrowCircle: {
    width: 42, height: 42, borderRadius: 21,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: c.primary, shadowOpacity: 0.4, shadowRadius: 8, elevation: 6,
  },
  rateTagWrap: {
    backgroundColor: c.surface, borderRadius: radius.full,
    paddingVertical: 3, paddingHorizontal: spacing.sm,
    borderWidth: 1, borderColor: c.border,
  },
  rateTag: { fontSize: 10, fontWeight: '600', color: c.textMuted, textAlign: 'center' },

  // Recipient card
  sectionCard: { gap: spacing.md },
  sectionLabel: {
    fontSize: fontSize.xs, fontWeight: '700', color: c.textDisabled,
    textTransform: 'uppercase', letterSpacing: 1,
  },
  recipientRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  recipientAvatar: {
    width: 46, height: 46, borderRadius: 23,
    alignItems: 'center', justifyContent: 'center',
  },
  recipientAvatarText: { fontSize: fontSize.lg, fontWeight: '800' },
  recipientMeta: { flex: 1 },
  recipientName: { fontSize: fontSize.base, fontWeight: '700', color: c.textPrimary },
  recipientSub: { fontSize: fontSize.sm, color: c.textMuted, marginTop: 2 },
  recipientBadge: {},

  // Detail rows
  detailRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: c.border,
  },
  detailRowHighlight: {
    backgroundColor: c.primaryFaded, borderRadius: radius.md,
    paddingHorizontal: spacing.sm, borderBottomWidth: 0, marginTop: spacing.xs,
  },
  detailRowLast: { borderBottomWidth: 0 },
  detailIconWrap: {
    width: 30, height: 30, borderRadius: radius.sm,
    backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center',
  },
  detailIconWrapHighlight: { backgroundColor: c.primaryFaded },
  detailLabel: { flex: 1, fontSize: fontSize.sm, color: c.textMuted },
  detailLabelHighlight: { fontWeight: '700', color: c.textPrimary },
  detailValue: { fontSize: fontSize.sm, fontWeight: '600', color: c.textPrimary, textAlign: 'right' },
  detailValueHighlight: { fontSize: fontSize.base, fontWeight: '800', color: c.primary },

  // Security note
  securityNote: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: spacing.xs,
  },
  securityText: { fontSize: fontSize.xs, color: c.textDisabled },

  // Confirm button
  confirmBtnWrap: { borderRadius: radius.xl, overflow: 'hidden' },
  confirmBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: spacing.sm, height: 56, borderRadius: radius.xl,
  },
  confirmBtnText: { fontSize: fontSize.base, fontWeight: '800', color: c.white, letterSpacing: 0.3 },

  actionBtn: { marginTop: spacing.sm },
  cancelBtn: { marginTop: spacing.xs },

  doneContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.base },
  doneIcon: { width: 100, height: 100, borderRadius: 50, backgroundColor: c.successFaded, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  doneTitle: { fontSize: fontSize['2xl'], fontWeight: '800', color: c.textPrimary },
  doneSub: { fontSize: fontSize.md, color: c.textMuted, textAlign: 'center', lineHeight: 22 },
})
