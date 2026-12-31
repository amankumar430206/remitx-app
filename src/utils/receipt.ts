import { type Payment } from '@/api/payments'
import { statusLabel } from '@/utils/format'

export interface ReceiptBrand {
  name: string
  tagline?: string
}

const DEFAULT_BRAND: ReceiptBrand = { name: 'RemitX', tagline: 'International Payment Platform' }

function fmt(amount: string | number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency,
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(typeof amount === 'string' ? parseFloat(amount) : amount)
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

function statusColor(s: string): string {
  switch (s) {
    case 'completed': case 'approved': return '#10B981'
    case 'processing':                 return '#3B82F6'
    case 'pending_approval':
    case 'pending_compliance':
    case 'pending_manual_processing':  return '#F59E0B'
    case 'rejected': case 'failed':    return '#EF4444'
    default:                           return '#9CA3AF'
  }
}

export function buildReceiptHtml(p: Payment, brand: ReceiptBrand = DEFAULT_BRAND): string {
  const sc = statusColor(p.status)
  const hasFee = parseFloat(p.fee_amount) > 0
  const totalDebit = parseFloat(p.source_amount) + parseFloat(p.fee_amount)
  const rate = parseFloat(p.exchange_rate).toFixed(4)
  const now = new Date().toLocaleString('en-US', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

  const rows = [
    { label: 'Status',           value: statusLabel(p.status),                         color: sc },
    { label: 'Recipient',        value: p.beneficiary_name ?? '—' },
    { label: 'Country',          value: p.beneficiary_country_code ?? '—' },
    null, // divider
    { label: 'Transfer amount',  value: fmt(p.source_amount, p.source_currency) },
    ...(hasFee
      ? [{ label: 'Transfer fee', value: fmt(p.fee_amount, p.source_currency) }]
      : [{ label: 'Transfer fee', value: fmt('0', p.source_currency) }]),
    ...(hasFee
      ? [{ label: 'Total debit', value: fmt(String(totalDebit), p.source_currency), bold: true }]
      : []),
    { label: 'Exchange rate',    value: `1 ${p.source_currency} = ${rate} ${p.dest_currency}` },
    { label: 'They receive',     value: fmt(p.dest_amount, p.dest_currency), bold: true },
    null,
    { label: 'Purpose',          value: p.purpose_code },
    ...(p.reference ? [{ label: 'Reference', value: p.reference, mono: true }] : []),
    { label: 'Submitted',        value: fmtDate(p.created_at) },
    ...(p.completed_at ? [{ label: 'Completed', value: fmtDate(p.completed_at) }] : []),
    null,
    { label: 'Payment ID',       value: p.id, mono: true, small: true },
  ] as Array<{ label: string; value: string; color?: string; bold?: boolean; mono?: boolean; small?: boolean } | null>

  const rowsHtml = rows.map(r => {
    if (r === null) return '<tr><td colspan="2" class="divider"></td></tr>'
    return `
      <tr>
        <td class="label">${r.label}</td>
        <td class="value${r.bold ? ' bold' : ''}${r.mono ? ' mono' : ''}${r.small ? ' small' : ''}"
            ${r.color ? `style="color:${r.color}"` : ''}>
          ${r.value}
        </td>
      </tr>`
  }).join('')

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${brand.name} Payment Receipt</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif;
    background: #f8fafc;
    color: #1e293b;
    padding: 32px 24px;
    max-width: 520px;
    margin: 0 auto;
  }

  .header {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 28px;
    padding-bottom: 20px;
    border-bottom: 1px solid #e2e8f0;
  }

  .logo {
    width: 40px; height: 40px;
    background: linear-gradient(135deg, #6366f1, #818cf8);
    border-radius: 12px;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }

  .logo-arrow {
    color: white;
    font-size: 20px;
    font-weight: 900;
  }

  .brand { flex: 1; }
  .brand-name { font-size: 18px; font-weight: 800; color: #1e293b; letter-spacing: -0.3px; }
  .brand-sub  { font-size: 11px; color: #94a3b8; margin-top: 1px; }
  .receipt-label { font-size: 11px; font-weight: 700; color: #6366f1; letter-spacing: 0.8px; text-transform: uppercase; }

  .hero {
    background: linear-gradient(135deg, #1a1040 0%, #0f1a3a 100%);
    border-radius: 16px;
    padding: 28px 24px;
    text-align: center;
    margin-bottom: 20px;
    position: relative;
    overflow: hidden;
  }

  .hero::before {
    content: '';
    position: absolute;
    top: -40px; right: -40px;
    width: 140px; height: 140px;
    border-radius: 50%;
    background: rgba(99,102,241,0.15);
  }

  .hero-label { font-size: 11px; color: rgba(255,255,255,0.45); letter-spacing: 1px; text-transform: uppercase; margin-bottom: 10px; }
  .hero-amount { font-size: 38px; font-weight: 800; color: #f1f5f9; letter-spacing: -1.5px; line-height: 1; margin-bottom: 8px; }
  .hero-route {
    display: flex; align-items: center; justify-content: center;
    gap: 8px; margin-bottom: 14px;
  }
  .hero-ccy {
    background: rgba(255,255,255,0.08);
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 8px;
    padding: 6px 12px;
    font-size: 12px; font-weight: 700; color: rgba(255,255,255,0.6);
  }
  .hero-arrow { color: rgba(255,255,255,0.3); font-size: 14px; }
  .hero-dest-amt { font-size: 13px; font-weight: 700; color: #34d399; }
  .status-badge {
    display: inline-flex; align-items: center; gap: 6px;
    background: ${sc}22; border: 1px solid ${sc}44;
    border-radius: 100px; padding: 4px 12px;
    font-size: 12px; font-weight: 700; color: ${sc};
  }
  .status-dot { width: 6px; height: 6px; border-radius: 50%; background: ${sc}; }

  .card {
    background: #ffffff;
    border-radius: 12px;
    border: 1px solid #e2e8f0;
    overflow: hidden;
    margin-bottom: 20px;
  }

  table { width: 100%; border-collapse: collapse; }
  td { padding: 11px 16px; font-size: 13px; vertical-align: top; }
  td.label { color: #64748b; width: 42%; }
  td.value { color: #1e293b; font-weight: 600; text-align: right; }
  td.value.bold { font-weight: 800; color: #0f172a; }
  td.value.mono { font-family: 'Courier New', monospace; font-size: 11px; color: #475569; word-break: break-all; }
  td.value.small { font-size: 10px; }
  tr { border-bottom: 1px solid #f1f5f9; }
  tr:last-child { border-bottom: none; }
  td.divider { padding: 0; height: 1px; background: #e2e8f0; }

  .footer {
    text-align: center;
    margin-top: 24px;
    padding-top: 20px;
    border-top: 1px solid #e2e8f0;
  }
  .footer p { font-size: 11px; color: #94a3b8; line-height: 1.6; }
  .footer strong { color: #64748b; }
  .generated { font-size: 10px; color: #cbd5e1; margin-top: 8px; }
</style>
</head>
<body>

  <div class="header">
    <div class="logo"><span class="logo-arrow">⇄</span></div>
    <div class="brand">
      <div class="brand-name">${brand.name}</div>
      <div class="brand-sub">${brand.tagline ?? 'International Payment Platform'}</div>
    </div>
    <div class="receipt-label">Receipt</div>
  </div>

  <div class="hero">
    <div class="hero-label">You sent</div>
    <div class="hero-amount">${fmt(p.source_amount, p.source_currency)}</div>
    <div class="hero-route">
      <div class="hero-ccy">${p.source_currency}</div>
      <span class="hero-arrow">→</span>
      <div class="hero-ccy">${p.dest_currency}</div>
      <div class="hero-dest-amt">${fmt(p.dest_amount, p.dest_currency)}</div>
    </div>
    <div class="status-badge">
      <div class="status-dot"></div>
      ${statusLabel(p.status)}
    </div>
  </div>

  <div class="card">
    <table>
      ${rowsHtml}
    </table>
  </div>

  <div class="footer">
    <p>This is an official payment receipt issued by <strong>${brand.name}</strong>.<br/>
    Please retain for your records.</p>
    <div class="generated">Generated on ${now}</div>
  </div>

</body>
</html>`
}
