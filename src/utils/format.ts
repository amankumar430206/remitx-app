export function formatMoney(amount: string | number, currency: string): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num)
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatTimeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

export function statusColor(status: string): string {
  switch (status.toLowerCase()) {
    case 'completed': return '#10B981'
    case 'approved': return '#10B981'
    case 'pending_approval':
    case 'pending_compliance':
    case 'pending_manual_processing':
    case 'pending': return '#F59E0B'
    case 'processing': return '#3B82F6'
    case 'rejected':
    case 'failed':
    case 'cancelled': return '#EF4444'
    default: return '#9CA3AF'
  }
}

const STATUS_LABELS: Record<string, string> = {
  pending_compliance: 'Compliance Review',
  pending_manual_processing: 'Manual Processing',
}

export function statusLabel(status: string): string {
  if (STATUS_LABELS[status]) return STATUS_LABELS[status]
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function currencyColor(currency: string): string {
  switch (currency.toUpperCase()) {
    case 'USD': return '#10B981'
    case 'EUR': return '#3B82F6'
    case 'GBP': return '#8B5CF6'
    case 'INR': return '#F59E0B'
    case 'AED': return '#06B6D4'
    case 'JPY': return '#EF4444'
    case 'CAD': return '#F97316'
    case 'AUD': return '#84CC16'
    default:    return '#6366F1'
  }
}

export function generateIdempotencyKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}
