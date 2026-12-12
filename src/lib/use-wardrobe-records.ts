import { useEffect, useRef, useState } from 'react'
import { parsePersonal, personalKey, type Personal } from './personal'
import type { SavedLook } from './saved-looks'
import { parseSavedLooks, readWardrobeSnapshot, replaceWardrobe, savedLooksKey, sameWardrobeSnapshot, withWardrobeLock, type WardrobeSnapshot } from './wardrobe-storage'

function readSaved(stored: string | null): { saved: SavedLook[]; unreadable: boolean } {
  try { return { saved: parseSavedLooks(stored), unreadable: false } }
  catch { return { saved: [], unreadable: true } }
}

function readRecords(raw: WardrobeSnapshot) {
  return { raw, preferences: parsePersonal(raw.personal), looks: readSaved(raw.saved) }
}

function initialRecords() {
  try { return readRecords(readWardrobeSnapshot()) }
  catch { return readRecords({ personal: null, saved: null }) }
}

export function useWardrobeRecords() {
  const [records, setRecords] = useState(initialRecords)
  const latest = useRef(records)
  const [pendingFilters, setPendingFilters] = useState<((current: Personal) => Personal)[]>([])

  function publish(next: typeof records) {
    latest.current = next
    setRecords(next)
  }

  function refresh(raw: WardrobeSnapshot) {
    const current = latest.current
    if (sameWardrobeSnapshot(current.raw, raw)) return current
    const next = {
      raw,
      preferences: raw.personal === current.raw.personal ? current.preferences : parsePersonal(raw.personal),
      looks: raw.saved === current.raw.saved ? current.looks : readSaved(raw.saved),
    }
    publish(next)
    return next
  }

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || (event.key && event.key !== savedLooksKey && event.key !== personalKey)) return
      // A restore writes both keys inside the lock. Read the pair after it finishes.
      void withWardrobeLock(() => refresh(readWardrobeSnapshot())).catch(() => {})
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function changePersonal(change: (current: Personal) => Personal, temporary = false) {
    return withWardrobeLock(() => {
      const current = refresh(readWardrobeSnapshot())
      const preferences = current.preferences
      if (preferences.unreadable) {
        if (!temporary) throw Error('Restore your wardrobe settings before saving changes.')
        publish({ ...current, preferences: { ...preferences, personal: change(preferences.personal) } })
        return false
      }

      const personal = change(preferences.personal)
      const stored = JSON.stringify(personal)
      if (stored !== current.raw.personal) {
        localStorage.setItem(personalKey, stored)
        publish({ ...current, raw: { ...current.raw, personal: stored }, preferences: { personal, unreadable: false } })
      }
      return true
    })
  }

  // Controlled inputs must update during the input event, even while another
  // tab holds the lock. Reapply only pending filter edits over the latest data.
  async function changeFilters(change: (current: Personal) => Personal) {
    setPendingFilters(queue => [...queue, change])
    try {
      await changePersonal(change, true)
    } finally {
      setPendingFilters(queue => queue.filter(update => update !== change))
    }
  }

  function changeSaved(change: (current: SavedLook[]) => SavedLook[]) {
    return withWardrobeLock(() => {
      const current = refresh(readWardrobeSnapshot())
      if (current.looks.unreadable) throw Error('Restore your saved looks before saving changes.')
      const saved = change(current.looks.saved)
      const stored = JSON.stringify(saved)
      if (stored !== current.raw.saved) {
        localStorage.setItem(savedLooksKey, stored)
        publish({ ...current, raw: { ...current.raw, saved: stored }, looks: { saved, unreadable: false } })
      }
    })
  }

  function restore(expected: WardrobeSnapshot, next: WardrobeSnapshot) {
    return withWardrobeLock(() => {
      const current = readWardrobeSnapshot()
      refresh(current)
      if (!sameWardrobeSnapshot(current, expected)) return false
      replaceWardrobe(current, next)
      refresh(next)
      return true
    })
  }

  const personal = pendingFilters.reduce((value, update) => update(value), records.preferences.personal)
  return { ...records, preferences: { ...records.preferences, personal }, changeFilters, changePersonal, changeSaved, restore }
}
