// Uç nokta sarmalayıcıları. Her işlev tek bir Faz 3 rotasına karşılık gelir;
// gövde ve dönüş tipleri `types.ts` içinde tanımlıdır.

import { query, request } from './client'
import type {
  CompareResponse,
  ComparableResponse,
  Explanation,
  Listing,
  ListingDetail,
  ListingWithMeta,
  PredictionResponse,
  PricePreview,
  SavedListing,
  TokenResponse,
  User,
  VehicleInput,
  WhatIfResponse,
} from './types'

// --- Kimlik doğrulama ------------------------------------------------------
export const authApi = {
  register: (body: { email: string; password: string; full_name?: string | null }) =>
    request<TokenResponse>('/auth/register', { method: 'POST', body }),

  login: (body: { email: string; password: string }) =>
    request<TokenResponse>('/auth/login', { method: 'POST', body }),

  google: (idToken: string) =>
    request<TokenResponse>('/auth/google', { method: 'POST', body: { id_token: idToken } }),

  me: () => request<User>('/auth/me', { auth: true }),
}

// --- Değerleme -------------------------------------------------------------
export interface PredictBody extends VehicleInput {
  coverage?: number
}

export const valuationApi = {
  predict: (body: PredictBody, signal?: AbortSignal) =>
    request<PredictionResponse>('/predict', { method: 'POST', body, signal }),

  explain: (body: PredictBody, signal?: AbortSignal) =>
    request<Explanation>('/explain', { method: 'POST', body, signal }),

  whatIf: (
    body: { base: VehicleInput; changes: Record<string, string | number | null> },
    signal?: AbortSignal,
  ) => request<WhatIfResponse>('/predict/what-if', { method: 'POST', body, signal }),

  comparables: (
    params: { brand: string; model: string; model_year: number; km: number; limit?: number },
    signal?: AbortSignal,
  ) => request<ComparableResponse>(`/comparables${query(params)}`, { signal }),
}

// --- İlanlar ---------------------------------------------------------------
// Sorgu parametreleri: `query()` imzasına uyabilmesi için arayüz değil tip
// takma adı olarak tanımlanır (takma adlar örtük indeks imzası kazanır).
export type ListingQuery = {
  deals_only?: boolean
  brand?: string
  model?: string
  min_price?: number
  max_price?: number
  owner_me?: boolean
  include_inactive?: boolean
  limit?: number
  offset?: number
}

export const listingsApi = {
  list: (params: ListingQuery = {}, signal?: AbortSignal) =>
    request<ListingWithMeta[]>(`/listings${query(params)}`, { auth: true, signal }),

  detail: (id: number, signal?: AbortSignal) =>
    request<ListingDetail>(`/listings/${id}`, { auth: true, signal }),

  previewPrice: (
    body: VehicleInput & { asking_price?: number | null },
    signal?: AbortSignal,
  ) => request<PricePreview>('/listings/preview-price', { method: 'POST', body, signal }),

  create: (
    body: VehicleInput & {
      asking_price: number
      title?: string | null
      description?: string | null
      photo_url?: string | null
    },
  ) => request<ListingWithMeta>('/listings', { method: 'POST', body, auth: true }),

  update: (id: number, body: Record<string, unknown>) =>
    request<ListingWithMeta>(`/listings/${id}`, { method: 'PATCH', body, auth: true }),

  remove: (id: number) => request<void>(`/listings/${id}`, { method: 'DELETE', auth: true }),

  compare: (listingIds: number[], signal?: AbortSignal) =>
    request<CompareResponse>('/listings/compare', {
      method: 'POST',
      body: { listing_ids: listingIds },
      signal,
    }),
}

// --- Favoriler -------------------------------------------------------------
export const savedApi = {
  list: (signal?: AbortSignal) =>
    request<SavedListing[]>('/saved-listings', { auth: true, signal }),

  save: (listingId: number) =>
    request<SavedListing>(`/saved-listings/${listingId}`, { method: 'POST', auth: true }),

  remove: (listingId: number) =>
    request<void>(`/saved-listings/${listingId}`, { method: 'DELETE', auth: true }),
}

// --- Sağlık ----------------------------------------------------------------
export interface Health {
  status: string
  environment: string
  model_loaded: boolean
  database_ok: boolean
  listing_count: number
  version: string
}

export const systemApi = {
  health: (signal?: AbortSignal) => request<Health>('/health', { signal }),
}

export type { Listing }
