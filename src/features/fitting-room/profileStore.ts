// Height + body type → a full measurement profile (the photo-less path in the
// Fitting Room).
import type { AvatarProfile, Build } from './types'

export function manualProfile(heightCm: number, build: Build, skinTone: string): AvatarProfile {
  const widthAdj = { slim: 0.92, regular: 1.0, athletic: 1.05, broad: 1.14 }[build]
  const shoulderCm = Math.round(heightCm * 0.247 * widthAdj)
  const chestCm = Math.round(shoulderCm * 2.35)
  const waistCm = Math.round(chestCm * (build === 'broad' ? 0.95 : build === 'slim' ? 0.78 : 0.85))
  const hipCm = Math.round(waistCm * 1.06)
  return {
    heightCm,
    shoulderCm,
    chestCm,
    waistCm,
    hipCm,
    inseamCm: Math.round(heightCm * 0.45),
    torsoCm: Math.round(heightCm * 0.32),
    sleeveCm: Math.round(heightCm * 0.34),
    appearance: { skinTone, build },
    confidence: 0.6,
    notes: ['Built from your height and body type — upload a full-body photo for a closer match.'],
    source: 'manual',
  }
}
