import { useQuery } from '@tanstack/react-query'
import tenants from '@/api/tenants'
import { useAuthStore } from '@/stores/authStore'

/** A workspace feature that is off until its flag is set. */
export function useFeatureFlag(key: string): boolean {
  // Keyed by workspace so that one account's flags never show for the next
  const tenantId = useAuthStore((s) => s.user?.tenant_id)
  const { data } = useQuery({
    queryKey: ['feature-flags', tenantId],
    queryFn: () => tenants.featureFlags().then((r) => r.data.data),
    enabled: !!tenantId,
  })
  return data?.[key] === true
}
