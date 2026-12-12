import { personalKey, validDay, validSelection } from './personal'
import type { SavedLook } from './saved-looks'

export const savedLooksKey = 'fit-picker:saved:v1'
export type WardrobeSnapshot = { personal: string | null; saved: string | null }

export function readWardrobeSnapshot(): WardrobeSnapshot {
  return { personal: localStorage.getItem(personalKey), saved: localStorage.getItem(savedLooksKey) }
}

export function sameWardrobeSnapshot(a: WardrobeSnapshot, b: WardrobeSnapshot) {
  return a.personal === b.personal && a.saved === b.saved
}

export function parseSavedLooks(stored: string | null): SavedLook[] {
  if (stored === null) return []
  const entries: unknown = JSON.parse(stored)
  if (!Array.isArray(entries) || entries.some(look =>
    !look || typeof look.id !== 'string' || !look.id.trim() || typeof look.name !== 'string' ||
    !validSelection(look.items) || (look.rotationWeek !== undefined && !validDay(look.rotationWeek))
  ) || new Set(entries.map(look => look.id)).size !== entries.length) {
    throw Error('Stored saved looks could not be read.')
  }
  return entries as SavedLook[]
}

/** Cooperating tabs read and write inside the same origin-wide lock. */
export async function withWardrobeLock<T>(operation: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request('fit-picker:wardrobe', operation) : operation()
}

export function replaceWardrobe(before: WardrobeSnapshot, after: WardrobeSnapshot) {
  const write = (key: string, value: string | null) => {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  }
  write(personalKey, after.personal)
  try {
    write(savedLooksKey, after.saved)
  } catch (error) {
    write(personalKey, before.personal)
    throw error
  }
}
