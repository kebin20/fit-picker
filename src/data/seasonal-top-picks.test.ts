import { describe, expect, it } from 'vitest'
import type { Season } from '../types'
import { guideQuickIdeas } from './guide-quick-ideas'
import { seasonalOutfits } from './seasonal-outfits'
import { seasonalTopPicks } from './seasonal-top-picks'
import { garments, outfits } from './wardrobe'
import { recommendOutfits } from '../lib/recommendations'
import { outfitPhoto } from '../lib/outfit-photos'

const library = new Map([...outfits, ...guideQuickIdeas, ...seasonalOutfits].map(look => [look.id, look]))
const seasons: Season[] = ['Autumn', 'Winter', 'Spring', 'Summer']

describe('seasonal Top 10', () => {
  it('has forty distinct first choices and approved portraits for every pick and reserve', () => {
    const mainLooks = new Set<string>()
    for (const season of seasons) {
      const picks = seasonalTopPicks[season]
      const candidates = picks.flatMap(([id]) => library.get(id) ?? [])
      expect(recommendOutfits(candidates, garments, season)).toEqual(candidates)
      expect(candidates.length).toBe(picks.length)
      const formulas = candidates.map(({ items }) => [items.tops, items.layers, items.bottoms].join('|'))
      expect(new Set(formulas.slice(0, 10)).size, season).toBe(10)
      expect(new Set(formulas).size, season).toBe(picks.length)
      formulas.slice(0, 10).forEach(formula => mainLooks.add(formula))
      for (const [index, look] of candidates.entries()) {
        expect(outfitPhoto(look), look.id).toBeDefined()
        expect(picks[index][1].trim().length, look.id).toBeGreaterThan(0)
      }
    }
    expect(mainLooks.size).toBe(40)
  })

  it('has ten eligible ranked options even when any single garment is in the laundry', () => {
    for (const season of seasons) {
      const candidates = seasonalTopPicks[season].flatMap(([id]) => library.get(id) ?? [])
      for (const piece of garments) {
        const available = garments.filter(g => g.id !== piece.id)
        expect(recommendOutfits(candidates, available, season).length, `${season} without ${piece.name}`).toBeGreaterThanOrEqual(10)
      }
    }
  })
})
