// Faz 3 FastAPI servisinin yanıt şemaları (backend/schemas.py karşılığı).

export interface VehicleInput {
  brand: string
  model: string
  model_year: number
  km: number
  engine_cc?: number | null
  engine_power_hp?: number | null
  door_count?: number | null
  equipment?: string | null
  fuel_type?: string | null
  transmission?: string | null
  body_type?: string | null
  color?: string | null
  city?: string | null
  seller_type?: string | null
  drive_type?: string | null
  damage_record: number
  damage_unspecified: number
}

export interface Valuation {
  prediction: number
  lower: number
  upper: number
  coverage: number
  novelty_score: number
  notes: string[]
}

export interface PredictionResponse {
  valuation: Valuation
  vehicle: Record<string, unknown>
}

export interface WhatIfResponse {
  base: Valuation
  scenario: Valuation
  changed_fields: Record<string, unknown>
  delta_tl: number
  delta_pct: number
  summary: string
}

export interface FeatureFactor {
  feature: string
  label: string
  value: string | number | null
  contribution: number
}

export interface Explanation {
  prediction: number
  base_value: number
  factors: FeatureFactor[]
  top_positive: FeatureFactor[]
  top_negative: FeatureFactor[]
  total_positive: number
  total_negative: number
  additivity_error: number
  summary: string
}

export interface Comparable {
  brand: string
  model: string
  model_year: number
  km: number
  price: number
  equipment: string | null
  fuel_type: string | null
  transmission: string | null
  city: string | null
  distance_score: number
}

export interface ComparableSummary {
  count: number
  median_price: number | null
  min_price: number | null
  max_price: number | null
}

export interface ComparableResponse {
  query: { brand: string; model: string; model_year: number; km: number }
  comparables: Comparable[]
  summary: ComparableSummary
}

export interface User {
  id: number
  email: string
  full_name: string | null
  is_active: boolean
  created_at: string
}

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  user: User
}

export interface Listing {
  id: number
  owner_id: number
  brand: string
  model: string
  model_year: number
  km: number
  engine_cc: number | null
  engine_power_hp: number | null
  door_count: number | null
  equipment: string | null
  fuel_type: string | null
  transmission: string | null
  body_type: string | null
  color: string | null
  city: string | null
  seller_type: string | null
  drive_type: string | null
  damage_record: number
  damage_unspecified: number
  title: string | null
  description: string | null
  photo_url: string | null
  asking_price: number
  predicted_price: number
  lower_bound: number
  upper_bound: number
  diff_pct: number
  is_deal: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ListingWithMeta extends Listing {
  is_saved: boolean
  owner_email: string | null
}

export interface ListingDetail extends ListingWithMeta {
  comparison: {
    asking_price: number
    predicted_price: number
    lower_bound: number
    upper_bound: number
    diff_pct: number
    is_deal: boolean
    deal_threshold_pct: number
    comparable_summary: ComparableSummary
  }
  comparables: Comparable[]
  explanation: Explanation
  reason_summary: string
}

export interface PricePreview {
  valuation: Valuation
  diff_pct: number | null
  is_deal: boolean | null
  deal_threshold_pct: number
  summary: string
}

export interface CompareItem {
  listing: Listing
  top_positive: FeatureFactor[]
  top_negative: FeatureFactor[]
  reason_summary: string
}

export interface CompareResponse {
  items: CompareItem[]
  cheapest_listing_id: number | null
  best_deal_listing_id: number | null
  summary: string
}

export interface SavedListing {
  listing: Listing
  created_at: string
}
