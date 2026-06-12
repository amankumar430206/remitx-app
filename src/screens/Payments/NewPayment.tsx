import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, ActivityIndicator, Modal, FlatList,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import beneficiariesApi, { type Beneficiary } from '@/api/beneficiaries'
import fxApi, { type FxQuote } from '@/api/fx'
import paymentsApi, { type FeePreview } from '@/api/payments'
import accountsApi from '@/api/accounts'
import { useAuthStore } from '@/stores/authStore'
import { useColors, type Colors } from '@/hooks/useColors'
import { spacing, fontSize, radius } from '@/theme/spacing'
import { formatMoney, generateIdempotencyKey, currencyColor } from '@/utils/format'
import { useNetworkStatus } from '@/hooks/useNetworkStatus'
import { getApiError } from '@/utils/apiError'
import { useAlert } from '@/hooks/useAlert'
import { Button } from '@/components/ui/Button'
import { ScreenHeader } from '@/components/ui/ScreenHeader'
import { Card } from '@/components/ui/Card'
import { BeneficiaryNew } from '@/screens/Beneficiaries/BeneficiaryNew'

// ─── Constants ────────────────────────────────────────────────────────────────

type Step = 'beneficiary' | 'amount' | 'details' | 'confirm' | 'done'

interface Props { onClose: () => void }

const CURRENCIES = ['USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'INR', 'NGN', 'KES']

const PURPOSE_OPTIONS = [
  { value: 'TRADE',      label: 'Trade / Goods' },
  { value: 'SUPPLIER',   label: 'Supplier Payment' },
  { value: 'SALARY',     label: 'Salary / Wages' },
  { value: 'SERVICES',   label: 'Services' },
  { value: 'CONTRACTOR', label: 'Contractor' },
  { value: 'OTHER',      label: 'Other' },
]

const STEP_LABELS = ['Recipient', 'Amount', 'Details', 'Confirm']
const LOCK_OPTIONS = [5, 15, 30, 60]

// ─── StepBar ──────────────────────────────────────────────────────────────────

function StepBar({ current, colors }: { current: number; colors: Colors }) {
  const s = useMemo(() => createBarStyles(colors), [colors])
  return (
    <View style={s.wrap}>
      {STEP_LABELS.map((label, i) => {
        const done = i < current
        const active = i === current
        return (
          <React.Fragment key={label}>
            <View style={s.dotWrap}>
              <View style={[s.dot, done && s.dotDone, active && s.dotActive]}>
                {done
                  ? <Ionicons name="checkmark" size={9} color={colors.white} />
                  : <Text style={[s.dotNum, active && s.dotNumActive]}>{i + 1}</Text>
                }
              </View>
              <Text style={[s.dotLabel, active && s.dotLabelActive, done && s.dotLabelDone]}>
                {label}
              </Text>
            </View>
            {i < STEP_LABELS.length - 1 && (
              <View style={[s.line, done && s.lineDone]} />
            )}
          </React.Fragment>
        )
      })}
    </View>
  )
}

// ─── CurrencyPicker ───────────────────────────────────────────────────────────

function CurrencyPicker({
  visible, value, onSelect, onClose, colors,
}: { visible: boolean; value: string; onSelect: (v: string) => void; onClose: () => void; colors: Colors }) {
  const s = useMemo(() => createPickerStyles(colors), [colors])
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={s.overlay} onPress={onClose} activeOpacity={1} />
      <View style={s.sheet}>
        <View style={s.sheetHandle} />
        <Text style={s.sheetTitle}>Select currency</Text>
        <FlatList
          data={CURRENCIES}
          keyExtractor={c => c}
          renderItem={({ item }) => {
            const selected = item === value
            const cc = currencyColor(item)
            return (
              <TouchableOpacity
                style={[s.currencyRow, selected && s.currencyRowActive]}
                onPress={() => { onSelect(item); onClose() }}
                activeOpacity={0.75}
              >
                <View style={[s.currencyDot, { backgroundColor: cc + '30' }]}>
                  <Text style={[s.currencyDotText, { color: cc }]}>{item[0]}</Text>
                </View>
                <Text style={[s.currencyLabel, selected && s.currencyLabelActive]}>{item}</Text>
                {selected && <Ionicons name="checkmark-circle" size={18} color={colors.primary} />}
              </TouchableOpacity>
            )
          }}
        />
      </View>
    </Modal>
  )
}

// ─── PreflightBanner ──────────────────────────────────────────────────────────

interface PreflightItem { icon: string; label: string; sub: string }

function PreflightBanner({ items, colors }: { items: PreflightItem[]; colors: Colors }) {
  const s = useMemo(() => createPreflightStyles(colors), [colors])
  if (items.length === 0) return null
  return (
    <View style={s.banner}>
      <View style={s.bannerHeader}>
        <Ionicons name="warning-outline" size={14} color={colors.warning} />
        <Text style={s.bannerTitle}>Complete before sending</Text>
      </View>
      {items.map(item => (
        <View key={item.label} style={s.bannerRow}>
          <View style={s.bannerIconWrap}>
            <Ionicons name={item.icon as any} size={15} color={colors.warning} />
          </View>
          <View style={s.bannerMeta}>
            <Text style={s.bannerLabel}>{item.label}</Text>
            <Text style={s.bannerSub}>{item.sub}</Text>
          </View>
        </View>
      ))}
    </View>
  )
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export function NewPayment({ onClose }: Props) {
  const { showAlert } = useAlert()
  const colors = useColors()
  const styles = useMemo(() => createStyles(colors), [colors])
  const { isOnline } = useNetworkStatus()
  const qc = useQueryClient()
  const user = useAuthStore(s => s.user)
  const idempotencyKey = useRef(generateIdempotencyKey())

  // ── State ──
  const [step, setStep] = useState<Step>('beneficiary')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [selectedBene, setSelectedBene] = useState<Beneficiary | null>(null)
  const [sourceCurrency, setSourceCurrency] = useState('USD')
  const [destCurrency, setDestCurrency] = useState('GBP')
  const [amount, setAmount] = useState('')
  const [balanceVisible, setBalanceVisible] = useState(true)
  const [lockMins, setLockMins] = useState(5)
  const lockMinsRef = useRef(5)
  const [quote, setQuote] = useState<FxQuote | null>(null)
  const [feePreview, setFeePreview] = useState<FeePreview | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState('')
  const [purposeCode, setPurposeCode] = useState('TRADE')
  const [note, setNote] = useState('')
  const [countdown, setCountdown] = useState(0)
  const [showAddBene, setShowAddBene] = useState(false)
  const [showSrcPicker, setShowSrcPicker] = useState(false)
  const [showDstPicker, setShowDstPicker] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // ── Queries ──
  const { data: benePage, isLoading: loadingBenes } = useQuery({
    queryKey: ['beneficiaries', debouncedSearch],
    queryFn: () => beneficiariesApi.list({ limit: 50, search: debouncedSearch || undefined }).then(r => r.data.data),
  })

  const { data: accountsList } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.list().then(r => r.data.data),
  })

  const benes = benePage ?? []
  const activeBenes = benes.filter(b => b.is_active)

  const matchingAccount = accountsList?.find(a => a.currency === sourceCurrency && a.status === 'active')
  const accountBalance = matchingAccount ? parseFloat(matchingAccount.balance) : null
  const parsedAmount = parseFloat(amount) || 0
  const exceedsBalance = accountBalance !== null && parsedAmount > 0 && parsedAmount > accountBalance

  // ── Preflight ──
  const kycOk = user?.kyc_status === 'approved'
  const hasAccounts = (accountsList?.length ?? 0) > 0
  const hasBenes = activeBenes.length > 0
  const accountsResolved = accountsList !== undefined
  const benesResolved = benePage !== undefined

  const preflightItems: PreflightItem[] = [
    !kycOk ? { icon: 'shield-checkmark-outline', label: 'Complete identity verification', sub: 'KYC must be approved before payments can be processed.' } : null,
    accountsResolved && !hasAccounts ? { icon: 'card-outline', label: 'No payment account found', sub: 'Provision at least one active account to send from.' } : null,
    benesResolved && !hasBenes ? { icon: 'person-outline', label: 'No beneficiaries added', sub: 'Add a recipient before you can send a payment.' } : null,
  ].filter(Boolean) as PreflightItem[]

  // ── Search debounce ──
  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => setDebouncedSearch(search), 400)
    return () => { if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current) }
  }, [search])

  // ── Auto-fetch quote ──
  const fetchQuote = useCallback(async (amt: string, from: string, to: string, lockMinsVal: number) => {
    if (!amt || parseFloat(amt) <= 0 || from === to) { setQuote(null); setFeePreview(null); return }
    setQuoteLoading(true)
    setQuoteError('')
    try {
      const quoteRes = await fxApi.quote(from, to, amt)
      const q = quoteRes.data.data
      const adjusted: FxQuote = { ...q, expiresAt: new Date(Date.now() + lockMinsVal * 60 * 1000).toISOString() }
      setQuote(adjusted)
      try {
        const feeRes = await paymentsApi.feePreview(from, to, q.fromAmount)
        setFeePreview(feeRes.data.data)
      } catch {
        setFeePreview(null)
      }
    } catch (err) {
      setQuoteError(getApiError(err, 'Failed to get rate. Please try again.'))
      setQuote(null)
      setFeePreview(null)
    } finally {
      setQuoteLoading(false)
    }
  }, [])

  useEffect(() => {
    if (step !== 'amount') return
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => fetchQuote(amount, sourceCurrency, destCurrency, lockMinsRef.current), 600)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [amount, sourceCurrency, destCurrency, step, fetchQuote])

  const handleLockChange = useCallback((mins: number) => {
    setLockMins(mins)
    lockMinsRef.current = mins
    setQuote(prev => prev
      ? { ...prev, expiresAt: new Date(Date.now() + mins * 60 * 1000).toISOString() }
      : prev
    )
  }, [])

  // ── Confirm countdown ──
  useEffect(() => {
    if (step !== 'confirm' || !quote) return
    const tick = () => {
      const remaining = Math.max(0, Math.floor((new Date(quote.expiresAt).getTime() - Date.now()) / 1000))
      setCountdown(remaining)
      if (remaining === 0) {
        clearInterval(timerRef.current!)
        showAlert('Rate expired', 'The FX rate has expired. Please get a new quote.', [
          { text: 'Back', onPress: () => { setStep('amount'); setQuote(null); setFeePreview(null) } },
        ])
      }
    }
    tick()
    timerRef.current = setInterval(tick, 1000)
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [step, quote]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Submit ──
  const submitMutation = useMutation({
    mutationFn: () => {
      const sourceAccount = accountsList?.find(a => a.currency === sourceCurrency && a.status === 'active')
        ?? accountsList?.[0]
      if (!sourceAccount) return Promise.reject(new Error('No source account found'))
      return paymentsApi.submit({
        beneficiaryId: selectedBene!.id,
        accountId: sourceAccount.id,
        quoteId: quote!.quoteId,
        purposeCode,
        note: note || undefined,
      }, idempotencyKey.current).then(r => r.data.data)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['payments'] })
      setStep('done')
    },
    onError: (err) => showAlert('Error', getApiError(err, 'Payment submission failed. Please try again.')),
  })

  const feeLabel = (() => {
    if (!feePreview) return null
    if (!feePreview.configured) return 'No fee configured'
    const amt = parseFloat(feePreview.feeAmount)
    return amt === 0 ? 'Free' : formatMoney(feePreview.feeAmount, sourceCurrency)
  })()

  const totalDebit = (() => {
    if (!quote || !feePreview?.configured) return null
    const feeAmt = parseFloat(feePreview.feeAmount)
    if (feeAmt === 0) return null
    return formatMoney(String(parseFloat(quote.fromAmount) + feeAmt), sourceCurrency)
  })()

  const fmt = (n: string | number, decimals = 2) =>
    parseFloat(String(n)).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

  // ─────────────────────────────────────────────────────────────────────────────
  // Step: Beneficiary
  // ─────────────────────────────────────────────────────────────────────────────

  if (step === 'beneficiary') {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenHeader title="Send payment" subtitle="Step 1 — Select recipient" onBack={onClose} />
        <StepBar current={0} colors={colors} />
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <PreflightBanner items={preflightItems} colors={colors} />

          {/* Search */}
          <View style={styles.searchWrap}>
            <Ionicons name="search-outline" size={16} color={colors.textMuted} style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name or account…"
              placeholderTextColor={colors.textDisabled}
              autoCapitalize="none"
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          {loadingBenes ? (
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          ) : activeBenes.length === 0 ? (
            <View style={styles.emptyWrap}>
              <LinearGradient colors={['#6366F115', '#6366F108']} style={styles.emptyIconWrap} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
                <Ionicons name="people-outline" size={36} color={colors.primary + '80'} />
              </LinearGradient>
              <Text style={styles.emptyTitle}>{search ? 'No results found' : 'No recipients yet'}</Text>
              <Text style={styles.emptySubtitle}>
                {search ? 'Try a different name or clear the search.' : 'Add a beneficiary to start sending payments.'}
              </Text>
              {!search && (
                <TouchableOpacity style={styles.emptyCtaWrap} onPress={() => setShowAddBene(true)} activeOpacity={0.85}>
                  <LinearGradient colors={['#6366F1', '#4F46E5']} style={styles.emptyCta} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                    <Ionicons name="person-add-outline" size={18} color={colors.white} />
                    <Text style={styles.emptyCtaText}>Add beneficiary</Text>
                  </LinearGradient>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <>
              {activeBenes.map(b => {
                const initials = b.name.slice(0, 2).toUpperCase()
                const cc = currencyColor(b.currency)
                const subLine = [b.bank_name, b.account_number ?? b.iban, b.country_code].filter(Boolean).join(' · ')
                return (
                  <TouchableOpacity
                    key={b.id}
                    style={styles.beneRow}
                    onPress={() => { setSelectedBene(b); setDestCurrency(b.currency); setStep('amount') }}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.beneAvatar, { backgroundColor: cc + '22' }]}>
                      <Text style={[styles.beneAvatarText, { color: cc }]}>{initials}</Text>
                    </View>
                    <View style={styles.beneMeta}>
                      <Text style={styles.beneName}>{b.name}</Text>
                      <Text style={styles.beneInfo} numberOfLines={1}>{subLine}</Text>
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
            </>
          )}
        </ScrollView>

        <Modal visible={showAddBene} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setShowAddBene(false)}>
          <BeneficiaryNew onClose={() => { setShowAddBene(false); qc.invalidateQueries({ queryKey: ['beneficiaries'] }) }} />
        </Modal>
      </SafeAreaView>
    )
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Step: Amount + FX
  // ─────────────────────────────────────────────────────────────────────────────

  if (step === 'amount') {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenHeader title="Send payment" subtitle="Step 2 — Amount" onBack={() => setStep('beneficiary')} />
        <StepBar current={1} colors={colors} />
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

          {/* Sending to */}
          <View style={styles.toRow}>
            <Text style={styles.toLabel}>Sending to</Text>
            <Text style={styles.toName}>{selectedBene?.name}</Text>
          </View>

          {/* Amount corridor */}
          <View style={styles.corridorWrap}>
            {/* You send */}
            <View style={styles.corridorSide}>
              <Text style={styles.corridorCaption}>YOU SEND</Text>
              <View style={styles.corridorInputRow}>
                <TextInput
                  style={styles.corridorInput}
                  value={amount}
                  onChangeText={setAmount}
                  placeholder="0.00"
                  placeholderTextColor={colors.textDisabled + '50'}
                  keyboardType="decimal-pad"
                  autoFocus
                />
                <TouchableOpacity style={styles.currencyBtn} onPress={() => setShowSrcPicker(true)} activeOpacity={0.75}>
                  <Text style={styles.currencyBtnText}>{sourceCurrency}</Text>
                  <Ionicons name="chevron-down" size={12} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              {/* Balance pill */}
              {accountsList !== undefined && (
                <View style={styles.balanceRow}>
                  {matchingAccount ? (
                    <TouchableOpacity
                      style={[styles.balancePill, exceedsBalance && styles.balancePillDanger]}
                      onPress={() => setBalanceVisible(v => !v)}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.balancePillLabel, exceedsBalance && styles.balancePillLabelDanger]}>
                        Available:
                      </Text>
                      {balanceVisible ? (
                        <Text style={[styles.balancePillValue, exceedsBalance && styles.balancePillValueDanger]}>
                          {fmt(matchingAccount.balance)} {sourceCurrency}
                        </Text>
                      ) : (
                        <Text style={[styles.balancePillValue, styles.balancePillMask]}>••••••</Text>
                      )}
                      <Ionicons
                        name={balanceVisible ? 'eye-outline' : 'eye-off-outline'}
                        size={12}
                        color={exceedsBalance ? colors.danger : colors.textMuted}
                      />
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.noAccountPill}>
                      <Ionicons name="warning-outline" size={12} color={colors.warning} />
                      <Text style={styles.noAccountText}>No {sourceCurrency} account</Text>
                    </View>
                  )}
                  {exceedsBalance && balanceVisible && (
                    <View style={styles.exceedsPill}>
                      <Ionicons name="alert-circle" size={11} color={colors.danger} />
                      <Text style={styles.exceedsText}>Exceeds balance</Text>
                    </View>
                  )}
                </View>
              )}
            </View>

            {/* Rate strip */}
            <View style={styles.rateStrip}>
              <View style={styles.rateStripLeft}>
                <View style={styles.rateArrowCircle}>
                  <Ionicons name="arrow-down" size={12} color={colors.primary} />
                </View>
                {quoteLoading ? (
                  <View style={styles.rateLoadingRow}>
                    <ActivityIndicator size="small" color={colors.textMuted} />
                    <Text style={styles.rateText}>Fetching rate…</Text>
                  </View>
                ) : quote ? (
                  <Text style={styles.rateText}>
                    1 {quote.from} = <Text style={styles.rateValue}>{parseFloat(quote.rate).toFixed(4)}</Text> {quote.to}
                  </Text>
                ) : (
                  <Text style={styles.rateText}>Enter amount to see rate</Text>
                )}
              </View>

              {quote && !quoteLoading && (() => {
                const remaining = Math.max(0, Math.floor((new Date(quote.expiresAt).getTime() - Date.now()) / 1000))
                const mins = Math.floor(remaining / 60)
                const secs = remaining % 60
                const urgent = remaining > 0 && remaining <= 30
                return (
                  <View style={[styles.lockPill, urgent && styles.lockPillUrgent]}>
                    <Ionicons name="lock-closed-outline" size={11} color={urgent ? colors.warning : colors.success} />
                    <Text style={[styles.lockPillText, urgent && styles.lockPillTextUrgent]}>
                      {mins}:{String(secs).padStart(2, '0')}
                    </Text>
                  </View>
                )
              })()}
            </View>

            {/* Lock duration */}
            {quote && !quoteLoading && (
              <View style={styles.lockRow}>
                <Text style={styles.lockRowLabel}>Lock for</Text>
                {LOCK_OPTIONS.map(m => (
                  <TouchableOpacity
                    key={m}
                    style={[styles.lockChip, lockMins === m && styles.lockChipActive]}
                    onPress={() => handleLockChange(m)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.lockChipText, lockMins === m && styles.lockChipTextActive]}>{m}m</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* They receive */}
            <View style={styles.corridorSide}>
              <Text style={styles.corridorCaption}>THEY RECEIVE</Text>
              <View style={styles.corridorInputRow}>
                {quoteLoading ? (
                  <ActivityIndicator color={colors.textMuted} style={{ flex: 1 }} />
                ) : quote ? (
                  <Text style={styles.corridorReceiveAmt}>{fmt(quote.toAmount)}</Text>
                ) : (
                  <Text style={styles.corridorReceivePlaceholder}>—</Text>
                )}
                <TouchableOpacity style={styles.currencyBtn} onPress={() => setShowDstPicker(true)} activeOpacity={0.75}>
                  <Text style={styles.currencyBtnText}>{destCurrency}</Text>
                  <Ionicons name="chevron-down" size={12} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Fee breakdown */}
          {quote && !quoteLoading && (
            <View style={styles.feeCard}>
              <View style={styles.feeRow}>
                <Ionicons name="cash-outline" size={14} color={colors.textMuted} />
                <Text style={styles.feeLabel}>Transfer fee</Text>
                {feePreview == null ? (
                  <Text style={styles.feeDash}>—</Text>
                ) : !feePreview.configured ? (
                  <View style={styles.feeFreePill}><Text style={styles.feeFreeText}>No fee</Text></View>
                ) : parseFloat(feePreview.feeAmount) === 0 ? (
                  <View style={styles.feeFreePill}><Text style={styles.feeFreeText}>Free</Text></View>
                ) : (
                  <Text style={styles.feeValue}>{feeLabel}</Text>
                )}
              </View>
              {totalDebit && (
                <View style={[styles.feeRow, styles.feeRowTotal]}>
                  <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
                  <Text style={styles.feeLabel}>Total debit</Text>
                  <Text style={styles.feeTotalValue}>{totalDebit}</Text>
                </View>
              )}
            </View>
          )}

          {/* Quote error */}
          {quoteError !== '' && (
            <View style={styles.errorCard}>
              <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
              <Text style={styles.errorText}>{quoteError}</Text>
            </View>
          )}

          <View style={styles.actionRow}>
            <Button label="Back" variant="outline" onPress={() => setStep('beneficiary')} style={styles.backBtn} />
            <Button
              label="Continue"
              onPress={() => {
                if (!quote) { showAlert('No rate', 'Please wait for the exchange rate to load.'); return }
                if (!matchingAccount && !accountsList?.[0]) {
                  showAlert('No account', `No ${sourceCurrency} account found.`)
                  return
                }
                if (!isOnline) { showAlert('Offline', 'Please check your connection.'); return }
                setStep('details')
              }}
              disabled={!quote || quoteLoading}
              style={styles.continueBtn}
            />
          </View>
        </ScrollView>

        <CurrencyPicker visible={showSrcPicker} value={sourceCurrency} onSelect={setSourceCurrency} onClose={() => setShowSrcPicker(false)} colors={colors} />
        <CurrencyPicker visible={showDstPicker} value={destCurrency} onSelect={setDestCurrency} onClose={() => setShowDstPicker(false)} colors={colors} />
      </SafeAreaView>
    )
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Step: Details
  // ─────────────────────────────────────────────────────────────────────────────

  if (step === 'details') {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenHeader title="Send payment" subtitle="Step 3 — Payment details" onBack={() => setStep('amount')} />
        <StepBar current={2} colors={colors} />
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

          {/* Quote mini summary */}
          {quote && (
            <LinearGradient colors={['#6366F112', '#6366F106']} style={styles.quoteSummary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
              <View style={styles.quoteSummaryRow}>
                <View>
                  <Text style={styles.quoteSummaryCaption}>You send</Text>
                  <Text style={styles.quoteSummaryAmt}>
                    {fmt(quote.fromAmount)} <Text style={styles.quoteSummaryCurrency}>{quote.from}</Text>
                  </Text>
                </View>
                <View style={styles.quoteSummaryArrow}>
                  <Ionicons name="arrow-forward" size={16} color={colors.primary} />
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.quoteSummaryCaption}>They receive</Text>
                  <Text style={styles.quoteSummaryAmt}>
                    {fmt(quote.toAmount)} <Text style={styles.quoteSummaryCurrency}>{quote.to}</Text>
                  </Text>
                </View>
              </View>
              <View style={styles.quoteSummaryFooter}>
                <Text style={styles.quoteSummaryTo}>To: <Text style={styles.quoteSummaryToName}>{selectedBene?.name}</Text></Text>
                <Text style={styles.quoteSummaryRate}>1 {quote.from} = {parseFloat(quote.rate).toFixed(4)} {quote.to}</Text>
              </View>
            </LinearGradient>
          )}

          {/* Purpose */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Purpose of payment <Text style={styles.required}>*</Text></Text>
            <View style={styles.purposeGrid}>
              {PURPOSE_OPTIONS.map(p => (
                <TouchableOpacity
                  key={p.value}
                  style={[styles.purposeChip, purposeCode === p.value && styles.purposeChipActive]}
                  onPress={() => setPurposeCode(p.value)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.purposeChipText, purposeCode === p.value && styles.purposeChipTextActive]}>
                    {p.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Note */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Note to recipient <Text style={styles.optional}>(optional)</Text></Text>
            <TextInput
              style={styles.noteInput}
              value={note}
              onChangeText={setNote}
              placeholder="Invoice #, order reference, or message…"
              placeholderTextColor={colors.textDisabled}
              multiline
              maxLength={1024}
              textAlignVertical="top"
            />
          </View>

          <View style={styles.actionRow}>
            <Button label="Back" variant="outline" onPress={() => setStep('amount')} style={styles.backBtn} />
            <Button label="Review payment" onPress={() => setStep('confirm')} style={styles.continueBtn} />
          </View>
        </ScrollView>
      </SafeAreaView>
    )
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Step: Confirm
  // ─────────────────────────────────────────────────────────────────────────────

  if (step === 'confirm' && quote) {
    const mins = Math.floor(countdown / 60)
    const secs = countdown % 60
    const urgentTimer = countdown > 0 && countdown <= 30
    const beneInitials = (selectedBene?.name ?? '?').slice(0, 2).toUpperCase()
    const beneColor = currencyColor(selectedBene?.currency ?? 'USD')
    const feeAmt = feePreview ? parseFloat(feePreview.feeAmount) : 0
    const hasFee = (feePreview?.configured ?? false) && feeAmt > 0
    const totalDebitNum = parseFloat(quote.fromAmount) + feeAmt

    return (
      <SafeAreaView style={styles.safe}>
        <ScreenHeader title="Send payment" subtitle="Step 4 — Confirm" onBack={() => { setStep('details'); if (timerRef.current) clearInterval(timerRef.current) }} />
        <StepBar current={3} colors={colors} />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

          {/* Rate lock countdown */}
          <View style={[styles.timerPill, urgentTimer && styles.timerPillUrgent]}>
            <Ionicons name="time-outline" size={13} color={urgentTimer ? colors.danger : colors.success} />
            <Text style={[styles.timerPillText, urgentTimer && styles.timerPillTextUrgent]}>
              {countdown === 0 ? 'Rate expired' : `Rate locked · ${mins}:${String(secs).padStart(2, '0')}`}
            </Text>
          </View>

          {/* Transfer hero */}
          <LinearGradient colors={['#1a1d3a', '#111827']} style={styles.heroCard} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
            <View style={styles.heroSide}>
              <Text style={styles.heroCaption}>You send</Text>
              <Text style={styles.heroAmt}>{fmt(quote.fromAmount)}</Text>
              <View style={styles.heroCurrencyPill}>
                <Text style={styles.heroCurrencyText}>{quote.from}</Text>
              </View>
            </View>
            <View style={styles.heroCenter}>
              <LinearGradient colors={[colors.primary, colors.primaryDark]} style={styles.heroArrowCircle} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
                <Ionicons name="arrow-forward" size={20} color={colors.white} />
              </LinearGradient>
              <View style={styles.rateTagWrap}>
                <Text style={styles.rateTagText}>1 {quote.from} = {parseFloat(quote.rate).toFixed(4)} {quote.to}</Text>
              </View>
            </View>
            <View style={styles.heroSide}>
              <Text style={[styles.heroCaption, { color: colors.success + '80' }]}>They receive</Text>
              <Text style={[styles.heroAmt, { color: colors.success }]}>{fmt(quote.toAmount)}</Text>
              <View style={[styles.heroCurrencyPill, { backgroundColor: colors.successFaded }]}>
                <Text style={[styles.heroCurrencyText, { color: colors.success }]}>{quote.to}</Text>
              </View>
            </View>

            {hasFee && (
              <View style={styles.heroFeeFooter}>
                <Text style={styles.heroFeeLabel}>Total debit (incl. fee)</Text>
                <Text style={styles.heroFeeValue}>{fmt(totalDebitNum)} {quote.from}</Text>
              </View>
            )}
          </LinearGradient>

          {/* Recipient */}
          <Card style={styles.sectionCard}>
            <Text style={styles.detailSectionLabel}>RECIPIENT</Text>
            <View style={styles.recipientRow}>
              <View style={[styles.recipientAvatar, { backgroundColor: beneColor + '22' }]}>
                <Text style={[styles.recipientAvatarText, { color: beneColor }]}>{beneInitials}</Text>
              </View>
              <View style={styles.recipientMeta}>
                <Text style={styles.recipientName}>{selectedBene?.name}</Text>
                <Text style={styles.recipientSub}>
                  {[selectedBene?.bank_name ?? selectedBene?.country_code, selectedBene?.currency].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Ionicons name="checkmark-circle" size={20} color={colors.success} />
            </View>
          </Card>

          {/* Transfer details */}
          <Card style={styles.sectionCard}>
            <Text style={styles.detailSectionLabel}>TRANSFER DETAILS</Text>
            {feePreview && (
              <View style={styles.detailRow}>
                <View style={styles.detailIconWrap}>
                  <Ionicons name="receipt-outline" size={14} color={colors.textMuted} />
                </View>
                <Text style={styles.detailLabel}>Transfer fee</Text>
                <Text style={[styles.detailValue, feeAmt === 0 && { color: colors.success }]}>{feeLabel ?? '—'}</Text>
              </View>
            )}
            <View style={styles.detailRow}>
              <View style={styles.detailIconWrap}>
                <Ionicons name="swap-horizontal-outline" size={14} color={colors.textMuted} />
              </View>
              <Text style={styles.detailLabel}>Exchange rate</Text>
              <Text style={styles.detailValue}>1 {quote.from} = {parseFloat(quote.rate).toFixed(4)} {quote.to}</Text>
            </View>
            <View style={styles.detailRow}>
              <View style={styles.detailIconWrap}>
                <Ionicons name="briefcase-outline" size={14} color={colors.textMuted} />
              </View>
              <Text style={styles.detailLabel}>Purpose</Text>
              <Text style={styles.detailValue}>
                {PURPOSE_OPTIONS.find(p => p.value === purposeCode)?.label ?? purposeCode}
              </Text>
            </View>
            {note !== '' && (
              <View style={[styles.detailRow, styles.detailRowLast]}>
                <View style={styles.detailIconWrap}>
                  <Ionicons name="document-text-outline" size={14} color={colors.textMuted} />
                </View>
                <Text style={styles.detailLabel}>Note</Text>
                <Text style={[styles.detailValue, styles.detailValueNote]}>{note}</Text>
              </View>
            )}
          </Card>

          {/* KYC warning */}
          {!kycOk && (
            <View style={styles.warningCard}>
              <View style={styles.warningIconWrap}>
                <Ionicons name="shield-checkmark-outline" size={16} color={colors.warning} />
              </View>
              <View style={styles.warningMeta}>
                <Text style={styles.warningTitle}>Complete identity verification</Text>
                <Text style={styles.warningSub}>KYC documents must be verified before this payment can be processed.</Text>
              </View>
            </View>
          )}

          {/* Authorization disclaimer */}
          <View style={styles.disclaimerCard}>
            <View style={styles.disclaimerIconWrap}>
              <Ionicons name="lock-closed-outline" size={15} color={colors.primary} />
            </View>
            <Text style={styles.disclaimerText}>
              By confirming, you authorise this payment. It will be reviewed before processing and{' '}
              <Text style={styles.disclaimerBold}>cannot be reversed</Text> once approved.
            </Text>
          </View>

          {/* Submit */}
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={() => {
              if (!isOnline) { showAlert('Offline', 'Please check your connection.'); return }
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

  // ─────────────────────────────────────────────────────────────────────────────
  // Step: Done
  // ─────────────────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.doneContainer}>
        <View style={styles.doneIcon}>
          <Ionicons name="checkmark-circle" size={56} color={colors.success} />
        </View>
        <Text style={styles.doneTitle}>Payment submitted!</Text>
        <Text style={styles.doneSub}>
          Your payment to <Text style={{ fontWeight: '700', color: colors.textPrimary }}>{selectedBene?.name}</Text> is pending review.
        </Text>
        <Button label="Done" onPress={onClose} style={styles.actionBtn} />
      </View>
    </SafeAreaView>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const createBarStyles = (c: Colors) => StyleSheet.create({
  wrap: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: spacing.xl, paddingBottom: spacing.base,
    gap: 0,
  },
  dotWrap: { alignItems: 'center', gap: 4 },
  dot: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: c.border, alignItems: 'center', justifyContent: 'center',
  },
  dotActive: { backgroundColor: c.primary },
  dotDone: { backgroundColor: c.primary },
  dotNum: { fontSize: 10, fontWeight: '700', color: c.textMuted },
  dotNumActive: { color: c.white },
  dotLabel: { fontSize: 9, fontWeight: '600', color: c.textDisabled, textTransform: 'uppercase', letterSpacing: 0.5 },
  dotLabelActive: { color: c.primary },
  dotLabelDone: { color: c.primary + '80' },
  line: { flex: 1, height: 2, backgroundColor: c.border, marginBottom: 12 },
  lineDone: { backgroundColor: c.primary },
})

const createPickerStyles = (c: Colors) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    backgroundColor: c.card, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'], maxHeight: '60%',
  },
  sheetHandle: {
    width: 36, height: 4, borderRadius: 2, backgroundColor: c.border,
    alignSelf: 'center', marginTop: spacing.sm, marginBottom: spacing.base,
  },
  sheetTitle: { fontSize: fontSize.base, fontWeight: '700', color: c.textPrimary, marginBottom: spacing.sm },
  currencyRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  currencyRowActive: { backgroundColor: c.primaryFaded },
  currencyDot: {
    width: 34, height: 34, borderRadius: 17,
    alignItems: 'center', justifyContent: 'center',
  },
  currencyDotText: { fontSize: fontSize.sm, fontWeight: '700' },
  currencyLabel: { flex: 1, fontSize: fontSize.base, fontWeight: '600', color: c.textPrimary },
  currencyLabelActive: { color: c.primary },
})

const createPreflightStyles = (c: Colors) => StyleSheet.create({
  banner: {
    borderRadius: radius.lg, borderWidth: 1, borderColor: c.warning + '60',
    backgroundColor: c.warningFaded, padding: spacing.base, gap: spacing.md,
    marginBottom: spacing.base,
  },
  bannerHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  bannerTitle: { fontSize: fontSize.xs, fontWeight: '700', color: c.warning, textTransform: 'uppercase', letterSpacing: 0.8 },
  bannerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  bannerIconWrap: {
    width: 28, height: 28, borderRadius: radius.sm,
    backgroundColor: c.warning + '20', alignItems: 'center', justifyContent: 'center',
  },
  bannerMeta: { flex: 1 },
  bannerLabel: { fontSize: fontSize.sm, fontWeight: '600', color: c.textPrimary },
  bannerSub: { fontSize: fontSize.xs, color: c.textMuted, marginTop: 2 },
})

const createStyles = (c: Colors) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  scroll: { padding: spacing.xl, gap: spacing.base, paddingBottom: spacing['3xl'] },
  loader: { marginTop: spacing['2xl'] },

  // Search
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: c.surface, borderRadius: radius.md,
    borderWidth: 1, borderColor: c.border,
    paddingHorizontal: spacing.base, height: 44,
  },
  searchIcon: {},
  searchInput: { flex: 1, fontSize: fontSize.base, color: c.textPrimary },

  // Beneficiary list
  beneRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: c.card, borderRadius: radius.md,
    borderWidth: 1, borderColor: c.border, padding: spacing.base,
  },
  beneAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  beneAvatarText: { fontSize: fontSize.sm, fontWeight: '700' },
  beneMeta: { flex: 1 },
  beneName: { fontSize: fontSize.base, fontWeight: '600', color: c.textPrimary },
  beneInfo: { fontSize: fontSize.sm, color: c.textMuted, marginTop: 2 },

  // Empty state
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing['3xl'], gap: spacing.md },
  emptyIconWrap: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: fontSize.lg, fontWeight: '800', color: c.textPrimary },
  emptySubtitle: { fontSize: fontSize.sm, color: c.textMuted, textAlign: 'center', lineHeight: 20, paddingHorizontal: spacing.xl },
  emptyCtaWrap: { borderRadius: radius.full, overflow: 'hidden', marginTop: spacing.sm },
  emptyCta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md, paddingHorizontal: spacing.xl },
  emptyCtaText: { fontSize: fontSize.base, fontWeight: '700', color: c.white },

  addBeneRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    borderRadius: radius.md, borderWidth: 1.5, borderColor: c.primary + '40',
    borderStyle: 'dashed', padding: spacing.base, backgroundColor: c.primaryFaded,
  },
  addBeneIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.primaryFaded, alignItems: 'center', justifyContent: 'center' },
  addBeneText: { fontSize: fontSize.base, fontWeight: '600', color: c.primary },

  // Amount step
  toRow: { backgroundColor: c.card, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, padding: spacing.md, gap: 2 },
  toLabel: { fontSize: fontSize.xs, fontWeight: '600', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.6 },
  toName: { fontSize: fontSize.base, fontWeight: '700', color: c.textPrimary },

  corridorWrap: { borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
  corridorSide: { backgroundColor: c.surface, padding: spacing.base, gap: spacing.xs },
  corridorCaption: { fontSize: 10, fontWeight: '700', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 1 },
  corridorInputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  corridorInput: { flex: 1, fontSize: fontSize['3xl'], fontWeight: '700', color: c.textPrimary },
  corridorReceiveAmt: { flex: 1, fontSize: fontSize['3xl'], fontWeight: '700', color: c.textPrimary },
  corridorReceivePlaceholder: { flex: 1, fontSize: fontSize['3xl'], fontWeight: '700', color: c.textDisabled },

  currencyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: c.card, borderRadius: radius.md,
    borderWidth: 1, borderColor: c.border,
    paddingVertical: spacing.xs, paddingHorizontal: spacing.sm, height: 36,
  },
  currencyBtnText: { fontSize: fontSize.sm, fontWeight: '700', color: c.textPrimary },

  balanceRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
  balancePill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: radius.full, borderWidth: 1, borderColor: c.border,
    backgroundColor: c.card, paddingVertical: 3, paddingHorizontal: spacing.sm,
  },
  balancePillDanger: { borderColor: c.danger + '50', backgroundColor: c.dangerFaded },
  balancePillLabel: { fontSize: 11, color: c.textMuted },
  balancePillLabelDanger: { color: c.danger },
  balancePillValue: { fontSize: 11, fontWeight: '700', color: c.textPrimary },
  balancePillValueDanger: { color: c.danger },
  balancePillMask: { letterSpacing: 2 },
  noAccountPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: radius.full, borderWidth: 1, borderColor: c.warning + '50',
    backgroundColor: c.warningFaded, paddingVertical: 3, paddingHorizontal: spacing.sm,
  },
  noAccountText: { fontSize: 11, fontWeight: '600', color: c.warning },
  exceedsPill: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    borderRadius: radius.full, borderWidth: 1, borderColor: c.danger + '40',
    backgroundColor: c.dangerFaded, paddingVertical: 3, paddingHorizontal: spacing.sm,
  },
  exceedsText: { fontSize: 11, fontWeight: '700', color: c.danger },

  rateStrip: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: c.card, paddingHorizontal: spacing.base, paddingVertical: spacing.sm,
    borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.border, gap: spacing.sm,
  },
  rateStripLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  rateArrowCircle: {
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: c.primaryFaded, alignItems: 'center', justifyContent: 'center',
  },
  rateLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rateText: { fontSize: fontSize.sm, color: c.textMuted },
  rateValue: { fontWeight: '700', color: c.textPrimary },
  lockPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: radius.full, borderWidth: 1, borderColor: c.success + '40',
    backgroundColor: c.successFaded, paddingVertical: 3, paddingHorizontal: spacing.sm,
  },
  lockPillUrgent: { borderColor: c.warning + '50', backgroundColor: c.warningFaded },
  lockPillText: { fontSize: 11, fontWeight: '700', color: c.success },
  lockPillTextUrgent: { color: c.warning },

  lockRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    backgroundColor: c.card, paddingHorizontal: spacing.base, paddingBottom: spacing.sm,
  },
  lockRowLabel: { fontSize: 11, color: c.textMuted, marginRight: 2 },
  lockChip: {
    borderRadius: radius.full, borderWidth: 1, borderColor: c.border,
    paddingVertical: 3, paddingHorizontal: spacing.sm,
  },
  lockChipActive: { backgroundColor: c.primary, borderColor: c.primary },
  lockChipText: { fontSize: 11, fontWeight: '600', color: c.textMuted },
  lockChipTextActive: { color: c.white },

  feeCard: {
    borderRadius: radius.md, borderWidth: 1, borderColor: c.border,
    backgroundColor: c.card, overflow: 'hidden',
  },
  feeRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.base, paddingVertical: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: c.border,
  },
  feeRowTotal: { borderBottomWidth: 0, backgroundColor: c.surface },
  feeLabel: { flex: 1, fontSize: fontSize.sm, color: c.textMuted },
  feeValue: { fontSize: fontSize.sm, fontWeight: '600', color: c.textPrimary },
  feeTotalValue: { fontSize: fontSize.sm, fontWeight: '700', color: c.textPrimary },
  feeDash: { fontSize: fontSize.sm, color: c.textDisabled },
  feeFreePill: {
    borderRadius: radius.full, borderWidth: 1, borderColor: c.success + '40',
    backgroundColor: c.successFaded, paddingVertical: 2, paddingHorizontal: spacing.sm,
  },
  feeFreeText: { fontSize: 11, fontWeight: '700', color: c.success },

  errorCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: c.danger + '40',
    backgroundColor: c.dangerFaded, padding: spacing.base,
  },
  errorText: { flex: 1, fontSize: fontSize.sm, color: c.danger, lineHeight: 18 },

  // Details step
  section: { gap: spacing.sm },
  sectionTitle: { fontSize: fontSize.sm, fontWeight: '600', color: c.textPrimary },
  required: { color: c.danger },
  optional: { fontWeight: '400', color: c.textMuted },
  purposeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  purposeChip: {
    borderRadius: radius.full, borderWidth: 1, borderColor: c.border,
    paddingVertical: spacing.xs, paddingHorizontal: spacing.md,
    backgroundColor: c.card,
  },
  purposeChipActive: { backgroundColor: c.primary, borderColor: c.primary },
  purposeChipText: { fontSize: fontSize.sm, color: c.textMuted, fontWeight: '500' },
  purposeChipTextActive: { color: c.white, fontWeight: '700' },
  noteInput: {
    backgroundColor: c.surface, borderRadius: radius.md, borderWidth: 1, borderColor: c.border,
    paddingHorizontal: spacing.base, paddingVertical: spacing.sm,
    fontSize: fontSize.base, color: c.textPrimary, minHeight: 80,
  },

  quoteSummary: {
    borderRadius: radius.lg, borderWidth: 1, borderColor: c.primary + '20',
    padding: spacing.base, gap: spacing.sm,
  },
  quoteSummaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  quoteSummaryCaption: { fontSize: 10, fontWeight: '600', color: c.primary + '80', textTransform: 'uppercase', letterSpacing: 0.8 },
  quoteSummaryAmt: { fontSize: fontSize.xl, fontWeight: '700', color: c.textPrimary },
  quoteSummaryCurrency: { fontSize: fontSize.sm, fontWeight: '500', color: c.textMuted },
  quoteSummaryArrow: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: c.primaryFaded, alignItems: 'center', justifyContent: 'center',
  },
  quoteSummaryFooter: {
    flexDirection: 'row', justifyContent: 'space-between',
    borderTopWidth: 1, borderTopColor: c.primary + '15', paddingTop: spacing.sm,
  },
  quoteSummaryTo: { fontSize: fontSize.xs, color: c.textMuted },
  quoteSummaryToName: { fontWeight: '600', color: c.textPrimary },
  quoteSummaryRate: { fontSize: fontSize.xs, fontFamily: 'monospace', color: c.textMuted },

  // Confirm step
  timerPill: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    alignSelf: 'center', backgroundColor: c.successFaded, borderRadius: radius.full,
    paddingVertical: spacing.xs, paddingHorizontal: spacing.md,
    borderWidth: 1, borderColor: c.success + '40',
  },
  timerPillUrgent: { backgroundColor: c.dangerFaded, borderColor: c.danger + '40' },
  timerPillText: { fontSize: fontSize.sm, fontWeight: '700', color: c.success },
  timerPillTextUrgent: { color: c.danger },

  heroCard: {
    borderRadius: radius.xl, overflow: 'hidden',
    borderWidth: 1, borderColor: '#ffffff12',
  },
  heroSide: { flex: 1, alignItems: 'center', gap: spacing.xs, padding: spacing.xl },
  heroCenter: {
    alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl,
    paddingHorizontal: spacing.sm, borderLeftWidth: 1, borderRightWidth: 1, borderColor: '#ffffff10',
  },
  heroCaption: { fontSize: 10, fontWeight: '600', color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase', letterSpacing: 0.8 },
  heroAmt: { fontSize: fontSize['2xl'], fontWeight: '800', color: '#F9FAFB', textAlign: 'center' },
  heroCurrencyPill: {
    backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.full,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
    paddingVertical: 3, paddingHorizontal: spacing.sm,
  },
  heroCurrencyText: { fontSize: fontSize.xs, fontWeight: '700', color: 'rgba(255,255,255,0.5)' },
  heroArrowCircle: {
    width: 42, height: 42, borderRadius: 21,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: c.primary, shadowOpacity: 0.4, shadowRadius: 8, elevation: 6,
  },
  rateTagWrap: {
    backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: radius.full,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)',
    paddingVertical: 3, paddingHorizontal: spacing.sm,
  },
  rateTagText: { fontSize: 10, fontWeight: '600', color: 'rgba(255,255,255,0.3)', textAlign: 'center' },
  heroFeeFooter: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.07)',
    backgroundColor: 'rgba(255,255,255,0.02)', paddingHorizontal: spacing.xl, paddingVertical: spacing.sm,
  },
  heroFeeLabel: { fontSize: fontSize.xs, color: 'rgba(255,255,255,0.3)' },
  heroFeeValue: { fontSize: fontSize.sm, fontWeight: '700', color: '#F9FAFB' },

  sectionCard: { gap: spacing.md },
  detailSectionLabel: {
    fontSize: fontSize.xs, fontWeight: '700', color: c.textDisabled,
    textTransform: 'uppercase', letterSpacing: 1,
  },
  recipientRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  recipientAvatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  recipientAvatarText: { fontSize: fontSize.lg, fontWeight: '800' },
  recipientMeta: { flex: 1 },
  recipientName: { fontSize: fontSize.base, fontWeight: '700', color: c.textPrimary },
  recipientSub: { fontSize: fontSize.sm, color: c.textMuted, marginTop: 2 },

  detailRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1, borderBottomColor: c.border,
  },
  detailRowLast: { borderBottomWidth: 0 },
  detailIconWrap: {
    width: 28, height: 28, borderRadius: radius.sm,
    backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center',
  },
  detailLabel: { flex: 1, fontSize: fontSize.sm, color: c.textMuted },
  detailValue: { fontSize: fontSize.sm, fontWeight: '600', color: c.textPrimary, textAlign: 'right', maxWidth: '55%' },
  detailValueNote: { lineHeight: 18 },

  warningCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: c.warning + '50',
    backgroundColor: c.warningFaded, padding: spacing.base,
  },
  warningIconWrap: {
    width: 30, height: 30, borderRadius: radius.sm,
    backgroundColor: c.warning + '20', alignItems: 'center', justifyContent: 'center',
  },
  warningMeta: { flex: 1, gap: 2 },
  warningTitle: { fontSize: fontSize.sm, fontWeight: '700', color: c.textPrimary },
  warningSub: { fontSize: fontSize.xs, color: c.textMuted, lineHeight: 16 },

  disclaimerCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: c.border,
    backgroundColor: c.surface, padding: spacing.base,
  },
  disclaimerIconWrap: {
    width: 30, height: 30, borderRadius: radius.sm,
    backgroundColor: c.primaryFaded, alignItems: 'center', justifyContent: 'center',
  },
  disclaimerText: { flex: 1, fontSize: fontSize.xs, color: c.textMuted, lineHeight: 16 },
  disclaimerBold: { fontWeight: '700', color: c.textPrimary },

  confirmBtnWrap: { borderRadius: radius.xl, overflow: 'hidden' },
  confirmBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: spacing.sm, height: 56, borderRadius: radius.xl,
  },
  confirmBtnText: { fontSize: fontSize.base, fontWeight: '800', color: c.white, letterSpacing: 0.3 },
  cancelBtn: { marginTop: spacing.xs },

  // Shared action row
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  backBtn: { flex: 0, minWidth: 80 },
  continueBtn: { flex: 1 },

  actionBtn: { marginTop: spacing.sm },

  // Done
  doneContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.base },
  doneIcon: { width: 100, height: 100, borderRadius: 50, backgroundColor: c.successFaded, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  doneTitle: { fontSize: fontSize['2xl'], fontWeight: '800', color: c.textPrimary },
  doneSub: { fontSize: fontSize.md, color: c.textMuted, textAlign: 'center', lineHeight: 22 },
})
