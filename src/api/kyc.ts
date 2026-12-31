import { apiClient } from './client'

export interface KycDocument {
  filename: string
  type?: string | null
  storedAs?: string
  mimetype?: string
  size?: number
  uploadedAt?: string
}

export interface KycApplication {
  id: string
  status: 'pending' | 'submitted' | 'approved' | 'rejected'
  documents: KycDocument[]
  reviewed_at: string | null
  created_at: string
}

export interface KycStatusData {
  kycStatus: string
  application: KycApplication | null
}

const kycApi = {
  status: () =>
    apiClient.get<{ success: boolean; data: KycStatusData }>('/compliance/kyc/status'),

  initiate: () =>
    apiClient.post<{ success: boolean; data: KycApplication }>('/compliance/kyc/initiate'),

  upload: (formData: FormData) =>
    apiClient.post<{ success: boolean; data: KycApplication }>(
      '/compliance/kyc/documents', formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    ),

  /** Returns the authenticated download URL for a KYC document. */
  getDocumentUrl: (storedAs: string) =>
    `${apiClient.defaults.baseURL ?? ''}/compliance/kyc/documents/${encodeURIComponent(storedAs)}`,
}

export default kycApi
