import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { version as appVersion } from '../package.json'
import brandIcon from './assets/brand-icon.webp?inline'
import { ArrowDown, ArrowRight, Bookmark, Check, ChevronDown, ChevronRight, CircleHelp, Coffee, Flower2, Grid2X2, Shirt as Hanger, Heart, Layers3, Leaf, Search, Snowflake, Sparkles, Sun, Users, Utensils, X } from 'lucide-react'
import type { Category, Garment, Occasion, Outfit, Season, Selection } from './types'
import { garments as baseGarments, outfits } from './data/wardrobe'
import { recommendOutfits } from './lib/recommendations'
import LookPieces from './components/LookPieces'
import OutfitPreview from './components/OutfitPreview'
import WardrobeEditor from './components/WardrobeEditor'
import WardrobePhoto from './components/WardrobePhoto'
import { mergeWardrobe, sameSelection } from './lib/wardrobe'
import { outfitSummary } from './lib/outfit-appearance'
import { validatePersonal, weatherSuitable, localDay, offlineLook, type Personal, type Wear } from './lib/personal'
import SourceGuideCard from './components/SourceGuideCard'
import { sourceGuides as sourceInfo } from './data/source-guides'
import { seasonalOutfits } from './data/seasonal-outfits'
import { guideQuickIdeas } from './data/guide-quick-ideas'
import { curatedOutfitIds, focusGuideIds } from './data/curated-outfits'
import { seasonalTopPicks } from './data/seasonal-top-picks'
import FocusPiecePicker from './components/FocusPiecePicker'
import { adaptFocusOutfits } from './lib/focus-outfits'
import { validateBackup, type Backup } from './lib/backup'
import { rotationWeek, upsertSavedLook, type SavedLook } from './lib/saved-looks'
import { useLocalDay } from './lib/use-local-day'
import { useWardrobeRecords } from './lib/use-wardrobe-records'
import { readWardrobeSnapshot, type WardrobeSnapshot } from './lib/wardrobe-storage'
import { useAppViewport } from './lib/use-app-viewport'
import { rankOutfits } from './lib/rank-outfits'
import { outfitPhoto } from './lib/outfit-photos'

const guideOutfits = [...outfits, ...guideQuickIdeas]
const allOutfits = [...guideQuickIdeas, ...seasonalOutfits, ...outfits]
const outfitsById = new Map(allOutfits.map(outfit => [outfit.id, outfit]))
const curatedOutfits = curatedOutfitIds.flatMap(id => outfitsById.get(id) ?? [])
const composition = (items: Selection) => [items.tops, items.layers, items.bottoms, items.shoes].join('|')
const archivedCompositions = new Set(allOutfits.map(outfit => composition(outfit.items)))
const seasonIcons = { Autumn: Leaf, Winter: Snowflake, Spring: Flower2, Summer: Sun }
const categories: { id: Category; name: string }[] = [
  { id: 'tops', name: 'Tops' }, { id: 'layers', name: 'Outerwear' },
  { id: 'bottoms', name: 'Bottoms' }, { id: 'shoes', name: 'Shoes' },
]
const seasons: Season[] = ['Autumn', 'Winter', 'Spring', 'Summer']
const occasions: Occasion[] = ['Everyday', 'Dinner', 'Date night', 'With friends', 'Outdoors']
const pages = [
  { id: 'studio', name: 'Outfits', shortName: 'Outfits', icon: Hanger },
  { id: 'wardrobe', name: 'My wardrobe', shortName: 'Wardrobe', icon: Grid2X2 },
  { id: 'saved', name: 'Saved looks', shortName: 'Saved', icon: Bookmark },
] as const
type Page = typeof pages[number]['id']
type LookDetail = Pick<SavedLook, 'name' | 'items'> & { outfit?: Outfit }
type RestorePoint = { before: WardrobeSnapshot; after: WardrobeSnapshot }
const savedRecoveryMessage = 'Stored saved looks could not be read. Import a valid backup from Saved looks to restore them.'
const saveLookFailure = 'This browser could not save the look. Check available storage and try again.'
class SavedLookConflict extends Error {
  constructor() { super('This outfit changed in another tab. Reopen it from Saved looks before trying again.') }
}
const wearDateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const personalRecoveryMessage = 'Stored wardrobe settings could not be read. Import a valid backup from Saved looks to restore them.'

export default function App() {
  const records = useWardrobeRecords()
  const { personal, unreadable: personalUnreadable } = records.preferences
  const { saved, unreadable: savedUnreadable } = records.looks
  const today = useLocalDay()
  const week = rotationWeek(today)
  const [showRotation, setShowRotation] = useState(false)
  const rotationCount = saved.filter(look => look.rotationWeek === week).length
  const lastWorn = useMemo(() => {
    const dates = new Map<string, string>()
    for (const wear of personal.history) {
      const key = composition(wear.items)
      if (wear.date > (dates.get(key) ?? '')) dates.set(key, wear.date)
    }
    return dates
  }, [personal.history])
  const garments = useMemo(() => mergeWardrobe(baseGarments, personal.edits), [personal.edits])
  const byId = useMemo(()=>new Map(garments.map(g => [g.id,g])),[garments])
  const [editor,setEditor] = useState<Garment | 'new' | null>(null)
  const [editingLook, setEditingLook] = useState<SavedLook>()
  const [deleted,setDeleted] = useState<SavedLook | null>(null)
  const [pendingImport, setPendingImport] = useState<{ backup: Backup; expected: WardrobeSnapshot } | null>(null)
  const importRevision = useRef(0)
  const [restorePoint, setRestorePoint] = useState<RestorePoint | null>(null)
  const [page, setPage] = useState<Page>('studio')
  const season = personal.season ?? 'Autumn'
  const [topPickSeason, setTopPickSeason] = useState<Season>()
  const featuredSeason = topPickSeason ?? season
  const libraryOccasion = personal.allOccasions ? undefined : personal.occasion ?? 'Everyday'
  const [guideOccasion, setGuideOccasion] = useState<Occasion | ''>('')
  const [recommendationView, setRecommendationView] = useState<'all' | 'styled' | 'guide'>('all')
  const browsingGuides = recommendationView === 'guide'
  const [wardrobeSeason, setWardrobeSeason] = useState<Season | 'All seasons'>('All seasons')
  const [visibleLooks, setVisibleLooks] = useState(6)
  const [category, setCategory] = useState<Category>('tops')
  const [showTopTen, setShowTopTen] = useState(false)
  const [activeLook, setActiveLook] = useState<LookDetail | null>(null)
  const canLogWear = activeLook && activeLook.items.tops && activeLook.items.bottoms && activeLook.items.shoes
    && Object.values(activeLook.items).every(id => byId.get(id)?.ownership === 'confirmed')
  const [search, setSearch] = useState('')
  const [showRecommended, setShowRecommended] = useState(false)
  const [notice, setNotice] = useState('')
  const [modal, setModal] = useState<'look' | 'save' | 'sources' | 'about' | null>(null)
  const [lookName, setLookName] = useState('')
  const [saveError, setSaveError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const mobileNav = useRef<HTMLElement>(null)
  const focusReturn = useRef<HTMLElement | null>(null)
  const skipPageReset = useRef(false)
  const focusRecommendations = useRef(false)
  const recommendationSection = useRef<HTMLElement>(null)
  const initialPage = useRef(true)
  const wasOverlayOpen = useRef(false)
  const overlayOpen = Boolean(modal || editor)
  useAppViewport(mobileNav)
  function setFilters(change: (current: Personal) => Personal) {
    void records.changeFilters(change).catch(() => setNotice('Could not save filters to this browser.'))
  }
  function setPersonal(change: (current: Personal) => Personal, message?: string) {
    void records.changePersonal(change).then(() => {
      if (message) setNotice(message)
    }).catch(error => setNotice(error instanceof DOMException ? 'Could not save changes to this browser. Check available storage.' : (error as Error).message))
  }
  function restoreFocus() {
    const target = focusReturn.current?.isConnected ? focusReturn.current : document.querySelector<HTMLElement>('.page-heading h1')
    target?.focus({preventScroll:true})
  }
  function openModal(next: 'look' | 'save' | 'sources' | 'about') {
    if (!overlayOpen) focusReturn.current = document.activeElement as HTMLElement
    if (next === 'save') setSaveError('')
    setModal(next)
  }
  function openEditor(next: Garment | 'new') {
    if (!overlayOpen) focusReturn.current = document.activeElement as HTMLElement
    setEditor(next)
  }
  function scrollPageTop() {
    window.scrollTo({top:0,left:0,behavior:'instant'})
    document.querySelector<HTMLElement>('.page-heading h1')?.focus({preventScroll:true})
  }
  function navigate(next: Page) {
    setSearch('')
    if (page === next) scrollPageTop()
    else setPage(next)
  }
  useLayoutEffect(() => {
    // Restore focus after React removes the background's inert state, rather
    // than during the previous layout-effect cleanup/mutation phase.
    if (!overlayOpen) {
      if (wasOverlayOpen.current) restoreFocus()
      wasOverlayOpen.current = false
      return
    }
    wasOverlayOpen.current = true
    const x = window.scrollX, y = window.scrollY
    const old = {position:document.body.style.position,top:document.body.style.top,left:document.body.style.left,right:document.body.style.right,overflow:document.body.style.overflow}
    Object.assign(document.body.style,{position:'fixed',top:`-${y}px`,left:'0',right:'0',overflow:'hidden'})
    return () => {
      Object.assign(document.body.style,old)
      window.scrollTo({top:y,left:x,behavior:'instant'})
    }
  },[overlayOpen])
  useLayoutEffect(() => {
    if (modal && dialog.current && !dialog.current.open) dialog.current.showModal()
    if (modal && dialog.current?.open) {
      // React's autoFocus runs while the native dialog is still closed.
      // Focus after showModal so keyboard entry begins in the visible form.
      const target = dialog.current.querySelector<HTMLElement>(modal === 'save' ? 'input' : 'button')
      target?.focus({preventScroll:true})
    }
    if (!modal && dialog.current?.open) { dialog.current.close(); restoreFocus() }
  },[modal])
  useLayoutEffect(() => {
    if (initialPage.current) { initialPage.current = false; return }
    if (skipPageReset.current) { skipPageReset.current = false; return }
    scrollPageTop()
  },[page])
  useLayoutEffect(() => {
    if (modal || page !== 'studio' || !focusRecommendations.current) return
    focusRecommendations.current = false
    recommendationSection.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    recommendationSection.current?.focus({ preventScroll: true })
  }, [modal, page, browsingGuides])
  const focusPieces = useMemo(() => personal.focusPieces.flatMap(id => {
    const piece = byId.get(id)
    return piece?.ownership === 'confirmed' ? [piece] : []
  }), [byId, personal.focusPieces])
  const rainLayers = useMemo(() => garments.filter(piece => piece.ownership === 'confirmed' &&
    (piece.category === 'layers' || piece.wearableAs?.includes('layers')) &&
    (piece.style === 'raincoat' || piece.waterproof)
  ), [garments])
  const suitableLayers = useMemo(() => rainLayers.filter(piece =>
    piece.seasons.includes(season) && !personal.unavailable.includes(piece.id),
  ), [rainLayers, season, personal.unavailable])
  const hasCurrentWeather = personal.weatherDate === today
  const temperature = hasCurrentWeather ? personal.temperature : ''
  const rainRequested = hasCurrentWeather && personal.rain
  const rain = rainRequested && suitableLayers.length > 0
  const occasionFilter = browsingGuides ? guideOccasion : libraryOccasion
  const filterSummary = [season, occasionFilter || 'All occasions', ...focusPieces.map(piece => piece.name),
    ...(temperature === '' ? [] : [`${temperature} °C`]), ...(rain ? ['Rain-suitable outerwear'] : [])]
  const canClearFilters = Boolean(occasionFilter || personal.focusPieces.length || temperature !== '' || rainRequested)
  const { matchingLooks, seasonalLooks, guideLooks } = useMemo(() => {
    const focusIds = focusPieces.map(piece => piece.id)
    const hidden = new Set(personal.hidden)
    const available = garments.filter(piece => !personal.unavailable.includes(piece.id))
    const focusedRecipes = focusIds.flatMap(id => outfitsById.get(focusGuideIds.get(id) ?? '') ?? [])

    function fitsFilters(outfit: Outfit) {
      const ids = Object.values(outfit.items)
      return !hidden.has(outfit.id) && focusIds.every(id => ids.includes(id)) &&
        weatherSuitable(ids.map(id => byId.get(id)!), temperature, rain, outfit.items.layers)
    }
    const guideLooks = rankOutfits(
      recommendOutfits(guideOutfits, available, season, guideOccasion || undefined).filter(fitsFilters),
      personal.pinned,
      personal.history,
    )

    function matchCollection(library: Outfit[]) {
      const recipes = recommendOutfits(library, garments, season, libraryOccasion).filter(outfit => !hidden.has(outfit.id))
      const rainVariations: Outfit[] = (rain ? suitableLayers : []).flatMap(layer => recipes.filter(outfit =>
        outfit.items.layers !== layer.id && outfit.items.tops !== layer.id
      ).map(outfit => ({
        ...outfit,
        id: `${outfit.id}-rain-${layer.id}`,
        name: `${outfit.name} · rain layer`,
        subtitle: `With your ${layer.name}`,
        items: { ...outfit.items, layers: layer.id },
        origin: 'styled',
        image: undefined,
        note: `${layer.name} added for rain.`,
        sourceLabel: 'Personal rain variation',
      })))
      const seen = new Set<string>()
      const exact = recommendOutfits([...recipes, ...rainVariations], available, season, libraryOccasion).filter(outfit => {
        const key = composition(outfit.items)
        if (!fitsFilters(outfit) || seen.has(key)) return false
        seen.add(key)
        return true
      })
      const rankedExact = rankOutfits(exact, personal.pinned, personal.history)
      if (!focusIds.length || exact.length >= 3) return rankedExact

      const adapted = adaptFocusOutfits(recipes, garments, focusIds)
      const alternatives = recommendOutfits(adapted, available, season, libraryOccasion).filter(outfit => {
        const key = composition(outfit.items)
        if (!fitsFilters(outfit) || seen.has(key) || archivedCompositions.has(key)) return false
        seen.add(key)
        return true
      })
      return [...rankedExact, ...rankOutfits(alternatives, personal.pinned, personal.history).slice(0, 3 - exact.length)]
    }
    return {
      matchingLooks: matchCollection([...curatedOutfits, ...focusedRecipes]),
      seasonalLooks: matchCollection(seasonalOutfits),
      guideLooks,
    }
  }, [byId, focusPieces, garments, guideOccasion, libraryOccasion, personal.hidden, personal.history, personal.pinned, temperature, personal.unavailable, rain, suitableLayers, season])
  const topPicks = useMemo(() => {
    if (page !== 'studio') return []
    const reasons = new Map(seasonalTopPicks[featuredSeason])
    const candidates = Array.from(reasons.keys()).flatMap(id => outfitsById.get(id) ?? [])
    const available = garments.filter(piece => !personal.unavailable.includes(piece.id))
    return recommendOutfits(candidates, available, featuredSeason)
      .filter(outfit => !personal.hidden.includes(outfit.id))
      .slice(0, 10)
      .map(outfit => ({ outfit, reason: reasons.get(outfit.id)! }))
  }, [page, featuredSeason, garments, personal.unavailable, personal.hidden])
  const compatible = browsingGuides ? guideLooks
    : recommendationView === 'styled' ? seasonalLooks : matchingLooks
  const garmentList = garments.filter(g => (g.category === category || g.wearableAs?.includes(category)) && (wardrobeSeason === 'All seasons' || g.seasons.includes(wardrobeSeason)) && (g.ownership === 'confirmed' || (showRecommended && g.ownership === 'recommended')) && `${g.name} ${g.colorName}`.toLowerCase().includes(search.toLowerCase()))
  useEffect(() => { if (!notice) return; const id = window.setTimeout(() => setNotice(''), 5000); return () => clearTimeout(id) }, [notice])

  useEffect(() => { const handler=(event:MessageEvent)=>{if(event.data?.type==='LOOK_CACHED')setNotice(event.data.success?'Outfit photos saved for offline use.':'Some photos could not be cached. Reconnect and try again.')};navigator.serviceWorker?.addEventListener('message',handler);return()=>navigator.serviceWorker?.removeEventListener('message',handler)},[])
  function toggle(field: 'unavailable' | 'pinned' | 'hidden', id: string) {
    const add = !personal[field].includes(id)
    setPersonal(current => ({
      ...current,
      [field]: add ? [...new Set([...current[field], id])] : current[field].filter(value => value !== id),
    }))
  }
  function wearToday(items: Selection) {
    const date = localDay()
    setPersonal(current => ({
      ...current,
      history: [{ date, items: { ...items } }, ...current.history.filter(wear => wear.date !== date || !sameSelection(wear.items, items))].slice(0, 2000),
    }), 'Added to your wear history.')
  }
  function removeWear(entry: Wear) {
    setPersonal(current => ({
      ...current,
      history: current.history.filter(wear => wear.date !== entry.date || !sameSelection(wear.items, entry.items)),
    }))
  }
  function exportData() {
    // Preserve the exact stored value in a recovery download when the usual
    // backup would contain temporary defaults in place of those records.
    const recovering = personalUnreadable || savedUnreadable
    const data = recovering ? {
      ...(personalUnreadable ? { unreadablePersonal: records.raw.personal } : { personal }),
      ...(savedUnreadable ? { unreadableSaved: records.raw.saved } : { saved }),
    } : { version: 1, personal, saved }
    const filename = `fit-picker-${recovering ? 'recovery-' : ''}${localDay()}.json`
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function importData(file?: File) {
    if (!file) return
    const revision = ++importRevision.current
    setPendingImport(null)
    setNotice('')
    try {
      if (file.size > 4500000) throw Error('Backup must be under 4.5 MB.')
      const contents = await file.text()
      if (revision !== importRevision.current) return
      setPendingImport({ backup: validateBackup(JSON.parse(contents), baseGarments), expected: readWardrobeSnapshot() })
    } catch (error) {
      if (revision === importRevision.current) setNotice((error as Error).message)
    }
  }
  async function restoreBackup() {
    if (!pendingImport) return
    const { backup, expected } = pendingImport
    const after = { personal: JSON.stringify(backup.personal), saved: JSON.stringify(backup.saved) }
    try {
      if (!await records.restore(expected, after)) {
        setPendingImport(null)
        setNotice('Wardrobe data changed after this preview. Choose the backup again to review it.')
        return
      }
      setRestorePoint({ before: expected, after })
      setDeleted(null)
      setPendingImport(null)
      setNotice('Backup restored.')
    } catch {
      setNotice('Could not restore the backup to browser storage. You can export the current data and try again.')
    }
  }
  async function undoRestore() {
    if (!restorePoint) return
    try {
      if (!await records.restore(restorePoint.after, restorePoint.before)) {
        setRestorePoint(null)
        setNotice('Wardrobe data changed after this restore. The newer changes were kept.')
        return
      }
      setRestorePoint(null)
      setDeleted(null)
      setNotice('Backup restore undone.')
    } catch {
      setNotice('Could not undo the restore. Check available storage and try again.')
    }
  }
  function viewLook(look: LookDetail) {
    setActiveLook(look)
    setNotice('')
    openModal('look')
  }
  function editSavedLook(look: SavedLook) {
    setActiveLook(look)
    setEditingLook(look)
    setLookName(look.name)
    openModal('save')
  }
  function cacheLook(look: LookDetail) {
    if (!('serviceWorker' in navigator)) {
      setNotice('Offline storage is unavailable in this browser.')
      return
    }
    const outfit = look.outfit ?? allOutfits.find(candidate => sameSelection(look.items, candidate.items))
    const photo = outfit && outfitPhoto(outfit, garments)
    const photoUrls = photo ? photo.srcSet.split(', ').map(source => source.split(' ')[0]) : []
    setNotice('Saving outfit photos for offline use…')
    offlineLook(look.items, garments, photoUrls)?.catch(() => setNotice('Offline storage is unavailable. Try again when connected.'))
  }
  function updateWeather(change: Partial<Pick<Personal, 'temperature' | 'rain'>>) {
    const date = localDay()
    setFilters(current => ({
      ...current,
      ...(current.weatherDate === date ? {} : { temperature: '', rain: false }),
      ...change,
      weatherDate: date,
    }))
    setVisibleLooks(6)
  }
  function changeFocus(ids: string[]) {
    setFilters(current => ({ ...current, focusPieces: ids }))
    setVisibleLooks(6)
  }
  function clearFilters() {
    if (browsingGuides) setGuideOccasion('')
    setFilters(current => ({
      ...current,
      ...(browsingGuides ? {} : { allOccasions: true }),
      focusPieces: [],
      temperature: '',
      rain: false,
      weatherDate: undefined,
    }))
    setVisibleLooks(6)
  }
  function browseOutfits() {
    if (page === 'studio' && !modal) {
      recommendationSection.current?.scrollIntoView({ block: 'start' })
      recommendationSection.current?.focus({ preventScroll: true })
      return
    }
    focusRecommendations.current = true
    skipPageReset.current = page !== 'studio'
    setPage('studio')
    setModal(null)
  }
  function browseGuideOutfits() {
    setGuideOccasion('')
    setRecommendationView('guide')
    setVisibleLooks(6)
    browseOutfits()
  }
  function findOutfitsWith(garment: Garment) {
    setFilters(current => ({
      ...current,
      season: garment.seasons.includes(current.season ?? 'Autumn') ? current.season : garment.seasons[0],
      focusPieces: [garment.id],
    }))
    setVisibleLooks(6)
    browseOutfits()
  }
  async function deleteLook(look: SavedLook) {
    let removed: SavedLook | undefined
    try {
      await records.changeSaved(current => {
        removed = current.find(entry => entry.id === look.id)
        if (removed && (removed.name !== look.name || !sameSelection(removed.items, look.items))) throw new SavedLookConflict()
        return current.filter(entry => entry.id !== look.id)
      })
      if (removed) {
        setDeleted(removed)
        setNotice('Saved look removed. Use Undo delete to restore it.')
      }
    } catch (error) { setNotice(error instanceof SavedLookConflict ? error.message : saveLookFailure) }
  }
  async function undoDelete() {
    if (!deleted) return
    try {
      await records.changeSaved(current =>
        current.some(look => look.id === deleted.id || sameSelection(look.items, deleted.items))
          ? current : [deleted, ...current],
      )
      setDeleted(null)
    } catch { setNotice(saveLookFailure) }
  }
  async function toggleRotation(look: SavedLook) {
    const pin = look.rotationWeek !== week
    try {
      await records.changeSaved(current => current.map(entry => entry.id === look.id
        ? { ...entry, rotationWeek: pin ? week : undefined } : entry))
    } catch { setNotice(saveLookFailure) }
  }
  async function saveLook(e: React.FormEvent) {
    e.preventDefault()
    if (!activeLook || !lookName.trim()) return
    try {
      await records.changeSaved(current => {
        const existing = current.find(look => sameSelection(look.items, activeLook.items))
        if (existing?.id !== editingLook?.id || existing?.name !== editingLook?.name) throw new SavedLookConflict()
        return upsertSavedLook(current, activeLook.items, lookName, editingLook?.id)
      })
      setModal(null)
      setEditingLook(undefined)
      setNotice('Look saved to this browser. Find it in Saved looks.')
    } catch (error) {
      setSaveError(error instanceof SavedLookConflict ? error.message : savedUnreadable ? savedRecoveryMessage : saveLookFailure)
    }
  }
  async function saveGarment(garment: Garment) {
    try {
      await records.changePersonal(current => {
        if (editor && editor !== 'new') {
          const latest = mergeWardrobe(baseGarments, current.edits).find(piece => piece.id === editor.id)
          if (JSON.stringify(latest) !== JSON.stringify(editor)) throw Error('This garment changed in another tab. Close the editor and reopen the piece.')
        }
        const edits = [...current.edits.filter(piece => piece.id !== garment.id), garment]
        return validatePersonal({ ...current, edits })
      })
      setCategory(garment.category)
      setSearch('')
      setEditor(null)
      setNotice('Garment saved.')
    } catch (error) {
      return (error as Error).message
    }
  }
  function changeSeason(next: Season) { setFilters(current => ({ ...current, season: next })) }
  useEffect(() => { setVisibleLooks(6) }, [season, libraryOccasion, guideOccasion, recommendationView])
  function renderOutfitCard(outfit: Outfit, index: number, pickReason?: string) {
    const featured = index === 0 && pickReason !== undefined
    const reason = pickReason ?? (outfit.origin === 'styled' ? outfit.note : undefined)
    const label = outfit.origin === 'styled'
      ? `${outfit.seasons[0]} · ${outfit.sourceLabel.split(' · ').at(-1)}`
      : outfit.sourceLabel
    return <article className={featured ? 'outfit-card featured-outfit' : 'outfit-card'} key={outfit.id} data-outfit-id={outfit.id}>
      <div className="outfit-image"><OutfitPreview outfit={outfit} garments={garments} layout={featured ? 'featured' : 'card'} priority={featured}/>{pickReason && <span className="look-number" aria-label={`Rank ${index + 1}`}>{String(index + 1).padStart(2, '0')}</span>}<span className="outfit-vibe">{outfit.vibe}</span></div>
      <div className="outfit-content"><span className="eyebrow">{label}</span><h3>{outfit.name}</h3><p>{outfitSummary(outfit, garments)}</p>{reason && <p className="outfit-reason">{reason}</p>}<div className="look-swatches">{Object.values(outfit.items).map(id => <span key={id} style={{ background: byId.get(id)?.color }} title={byId.get(id)?.name}/>)}</div><button onClick={() => viewLook({ name: outfit.name, items: outfit.items, outfit })}>View outfit <ArrowRight size={15}/></button><div className="look-actions"><button aria-pressed={personal.pinned.includes(outfit.id)} onClick={()=>toggle('pinned',outfit.id)}>Favourite</button><button onClick={()=>toggle('hidden',outfit.id)}>Hide suggestion</button></div></div>
    </article>
  }
  function renderNavigation(compact = false) {
    return pages.map(nav => <button key={nav.id} aria-label={nav.name} title={nav.name} onClick={() => navigate(nav.id)} className={`nav-item ${page === nav.id ? 'active' : ''}`} aria-current={page === nav.id ? 'page' : undefined}><nav.icon size={19}/><span>{compact ? nav.shortName : nav.name}</span>{nav.id === 'saved' && saved.length > 0 && <small>{saved.length}</small>}</button>)
  }

  return <div className="app-shell">
    <aside className="sidebar" inert={overlayOpen}>
      <a className="brand" href="#" onClick={e => { e.preventDefault(); navigate('studio') }}><img src={brandIcon} alt=""/><span>fit picker<span className="brand-dot">.</span></span></a>
      <nav aria-label="Main navigation">{renderNavigation()}</nav>
      <div className="sidebar-inspiration"><button onClick={browseOutfits}><Sparkles size={16}/>Browse outfits<ArrowRight size={13}/></button></div>
      <div className="sidebar-bottom"><button className="source-link" onClick={() => openModal('sources')}><CircleHelp size={16}/> Your wardrobe guides <ArrowRight size={14}/></button><div className="profile"><div className="avatar">K</div><div><strong>Kevin’s wardrobe</strong><small>Your personal edit</small></div><span className="profile-dot"/></div></div>
    </aside>

    <div className="main-shell" inert={overlayOpen}>
      <header className="topbar"><span className="breadcrumb">Your wardrobe <ChevronRight size={13}/> <strong>{pages.find(item => item.id === page)?.name}</strong></span><span className="topbar-note"><span/> A wardrobe, thoughtfully put together</span><button className="mobile-brand" onClick={() => navigate('studio')}><img src={brandIcon} alt=""/>fit picker.</button><button className="help-button" aria-label="About Fit Picker" onClick={() => openModal('about')}><CircleHelp size={19}/></button></header>
      <main>
        {personalUnreadable && <p className="backup-preview" role="alert">{personalRecoveryMessage} Filter changes are temporary during recovery.</p>}
        {savedUnreadable && <p className="backup-preview" role="alert">{savedRecoveryMessage}</p>}
        <div className="page-heading"><div>
          {page !== 'studio' && <div className="eyebrow"><span className="tiny-line"/> YOUR EVERYDAY, WELL DRESSED</div>}
          <h1 tabIndex={-1}>{page === 'studio' ? <>Your seasonal <em>Top 10.</em></> : page === 'wardrobe' ? <>Your wardrobe, <em>considered.</em></> : <>Good looks, <em>on repeat.</em></>}</h1>
          {page === 'wardrobe' && <p>Every piece from your seasonal guides, all in one place.</p>}
          {page === 'saved' && <p>Your favourite combinations, ready for the next time.</p>}
        </div><button className="guide-button" aria-label="View style guides" title="View style guides" onClick={() => openModal('sources')}><Layers3 size={16}/><span>View style guides</span><ArrowRight size={15}/></button></div>



        {page === 'studio' && <>
          <section className="top-picks-page" aria-label="Seasonal Top 10">
            <div className="showcase-controls">
              <div className="category-tabs top-picks-seasons" role="group" aria-label="Top 10 season">
                {seasons.map(option => <button key={option} className={featuredSeason === option ? 'active' : ''} aria-pressed={featuredSeason === option} onClick={() => setTopPickSeason(option)}>{option}</button>)}
              </div>
              <button className="showcase-browse" onClick={browseOutfits}>Browse outfit library <ArrowDown size={15}/></button>
            </div>
            {topPicks.length < 10 && <p className="top-picks-availability" role="status">{topPicks.length
              ? `${topPicks.length} picks available for ${featuredSeason.toLowerCase()}.`
              : `No picks available for ${featuredSeason.toLowerCase()}.`} Hidden looks and outfits with unavailable pieces are skipped.</p>}
            {topPicks.slice(0, 1).map(({ outfit, reason }) => renderOutfitCard(outfit, 0, reason))}
            {topPicks.length > 1 && <>
              <button className="show-more-looks" aria-expanded={showTopTen} aria-controls="seasonal-ranked-looks" onClick={() => setShowTopTen(value => !value)}>
                {showTopTen ? 'Show featured pick only' : `See ${topPicks.length - 1} more ${featuredSeason} picks`} <ChevronDown size={15}/>
              </button>
              <div id="seasonal-ranked-looks" className="outfit-grid showcase-grid" hidden={!showTopTen}>
                {showTopTen && topPicks.slice(1).map(({ outfit, reason }, index) => renderOutfitCard(outfit, index + 1, reason))}
              </div>
            </>}
          </section>

          <section ref={recommendationSection} className="recommendation-section" tabIndex={-1} aria-label="Outfit library">
            <FocusPiecePicker garments={garments} pieces={focusPieces} unavailable={personal.unavailable} onChange={changeFocus}/>
            <div className={browsingGuides ? 'context-bar context-bar--guide' : 'context-bar'} role="group" aria-label="Outfit recommendation filters">
              {browsingGuides
                ? <div className="select-control guide-occasion">
                    <select aria-label="Guide occasion" value={guideOccasion} onChange={event => setGuideOccasion(event.target.value as Occasion | '')}>
                      <option value="">All occasions</option>
                      {occasions.map(option => <option key={option}>{option}</option>)}
                    </select>
                    <ChevronDown size={14} aria-hidden="true"/>
                  </div>
                : <div className="occasion-options" role="group" aria-label="Occasion">
                  <button className={!libraryOccasion ? 'active' : ''} aria-pressed={!libraryOccasion} onClick={() => setFilters(current => ({ ...current, allOccasions: true }))}>All occasions</button>
                  {occasions.map((o, i) => { const Icon = [Coffee, Utensils, Heart, Users, Leaf][i]; return <button className={libraryOccasion === o ? 'active' : ''} onClick={() => setFilters(current => ({ ...current, occasion: o, allOccasions: false }))} key={o} aria-pressed={libraryOccasion === o}><Icon size={15}/>{o}</button> })}</div>}
              <label className="season-select">{(() => { const Icon = seasonIcons[season]; return <Icon size={15}/> })()}<select value={season} onChange={e => changeSeason(e.target.value as Season)} aria-label="Season">{seasons.map(s => <option key={s}>{s}</option>)}</select><ChevronDown size={14}/></label>
            </div>
            <div className="weather-controls">
              <label>Temperature °C<input aria-label="Temperature °C" type="number" min="-30" max="50" placeholder="Any" value={temperature} onChange={event => {
                const value = event.currentTarget.value
                updateWeather({ temperature: value === '' ? '' : String(Math.max(-30, Math.min(50, Number(value)))) })
              }}/></label>
              {temperature !== '' && <button className="clear-temperature" onClick={() => updateWeather({ temperature: '' })}>Show all temperatures</button>}
              <label><input type="checkbox" checked={rain} disabled={!suitableLayers.length} onChange={event => updateWeather({ rain: event.currentTarget.checked })}/>Rain — require rain-suitable outerwear</label>
            </div>
            {!suitableLayers.length && <p className="history-entry">{rainRequested
              ? 'Rain filter paused. No rain-suitable outerwear is available for this season.'
              : rainLayers.length ? 'No rain-suitable outerwear is available for this season.' : 'Add waterproof outerwear to enable the rain filter.'}</p>}
            <div className="active-outfit-filters">
              <p aria-live="polite">{filterSummary.join(' · ')}</p>
              {canClearFilters && <button onClick={clearFilters}>Clear filters</button>}
            </div>
            {personal.hidden.length > 0 && <button onClick={() => setPersonal(current => ({ ...current, hidden: [] }))}>Restore hidden suggestions ({personal.hidden.length})</button>}
            <div className="recommendation-tabs" role="group" aria-label="Outfit collection">
              <button aria-pressed={recommendationView === 'all'} onClick={() => setRecommendationView('all')}>Curated picks<span className="collection-count">{matchingLooks.length}</span></button>
              <button aria-pressed={recommendationView === 'styled'} onClick={() => setRecommendationView('styled')}><Sparkles size={14}/>Seasonal edits<span className="collection-count">{seasonalLooks.length}</span></button>
              <button aria-pressed={browsingGuides} onClick={() => setRecommendationView('guide')}><Layers3 size={14}/>From your guides<span className="collection-count">{guideLooks.length}</span></button>
            </div>
            <span className="result-count" aria-live="polite">{compatible.length} {compatible.length === 1 ? 'look' : 'looks'}</span>
            <div className="outfit-grid">{compatible.slice(0, visibleLooks).map((o, i) => renderOutfitCard(o, i))}</div>
            {compatible.length === 0 && <div className="empty-state"><Leaf/><h3>No matching looks</h3><p>{focusPieces.some(piece => personal.unavailable.includes(piece.id))
              ? 'One of your chosen pieces is unavailable. Choose a different piece or mark it available in My wardrobe.'
              : focusPieces.some(piece => !piece.seasons.includes(season))
                ? 'One of your chosen pieces is outside this season. Choose another season or change the piece.'
                : `Try another occasion or adjust the weather filters${focusPieces.length === 2 ? ', or try one piece at a time' : focusPieces.length ? ', or choose a different piece' : ''}.`}</p>{recommendationView !== 'all' && <button className="primary-button" onClick={() => setRecommendationView('all')}>See curated picks<ArrowRight size={15}/></button>}</div>}
            {compatible.length > visibleLooks && <button className="show-more-looks" onClick={() => setVisibleLooks(count => count + 6)}>Show {Math.min(6, compatible.length - visibleLooks)} more looks <ArrowDown size={14}/><span>({compatible.length - visibleLooks} remaining)</span></button>}
          </section>
        </>}

        {page === 'wardrobe' && <section className="wardrobe-page"><div className="personal-bar"><button onClick={()=>openEditor('new')}>Add garment</button></div><div className="wardrobe-toolbar"><label className="search"><Search size={17}/><input placeholder="Find a piece or colour…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search wardrobe"/></label><label className="wardrobe-season-filter">Season<span className="select-control"><select aria-label="Wardrobe season" value={wardrobeSeason} onChange={e => setWardrobeSeason(e.target.value as Season | 'All seasons')}><option>All seasons</option>{seasons.map(value => <option key={value}>{value}</option>)}</select><ChevronDown size={14} aria-hidden="true"/></span></label><label className="suggested-toggle"><input type="checkbox" checked={showRecommended} onChange={e => setShowRecommended(e.target.checked)}/> Show suggested pieces</label></div><div className="category-tabs">{categories.map(c => <button key={c.id} onClick={() => setCategory(c.id)} aria-pressed={category === c.id} className={category === c.id ? 'active' : ''}>{c.name}</button>)}</div><div className="wardrobe-full-grid">{garmentList.map(g => <article key={g.id} data-garment-id={g.id} className="wardrobe-item"><WardrobePhoto garment={g}/><h3>{g.name}</h3>{g.ownership === 'recommended' && <p className="suggested-piece-note">Suggested · not confirmed</p>}{personal.unavailable.includes(g.id)&&<p className="availability">Unavailable / in laundry</p>}<div className="item-actions"><button onClick={()=>openEditor(g)}>Edit piece</button><button aria-pressed={personal.unavailable.includes(g.id)} onClick={()=>toggle('unavailable',g.id)}>{personal.unavailable.includes(g.id)?'Mark available':'In laundry / unavailable'}</button></div><p>{g.note || `${g.seasons.join(' / ')} · From your style guides`}</p><button disabled={g.ownership === 'recommended'} onClick={() => findOutfitsWith(g)}>{g.ownership === 'recommended' ? 'Suggested in original guide' : 'Find outfits with this piece'}<ArrowRight size={15}/></button></article>)}</div>{!garmentList.length && <div className="empty-state"><Search/><h3>No pieces found.</h3><p>Try a different season, colour or category.</p></div>}</section>}

        {page === 'saved' && <section className="saved-page">
          <div className="personal-bar">
            <button onClick={exportData}>{personalUnreadable || savedUnreadable ? 'Export recovery data' : 'Export backup'}</button>
            <label>Import backup<input aria-label="Import backup" type="file" accept="application/json,.json" onChange={event => {
              void importData(event.currentTarget.files?.[0])
              event.currentTarget.value = ''
            }}/></label>
            {deleted && <button onClick={undoDelete}>Undo delete</button>}
            {restorePoint && <button onClick={undoRestore}>Undo restore</button>}
          </div>
          {pendingImport && <div className="backup-preview" role="status">
            <p>Restore {pendingImport.backup.saved.length} saved looks and {pendingImport.backup.personal.edits.length} garment edits? This replaces the data in this browser.</p>
            <button onClick={restoreBackup}>Replace with this backup</button>
            <button onClick={() => setPendingImport(null)}>Cancel import</button>
          </div>}
          {personal.history.length > 0 && <details>
            <summary>Wear history ({personal.history.length})</summary>
            {personal.history.slice(0, 30).map((entry, index) => <p className="history-entry" key={index}>
              {entry.date} · {Object.values(entry.items).map(id => byId.get(id)?.name).filter(Boolean).join(' + ')}
              <button onClick={() => removeWear(entry)}>Remove entry</button>
            </p>)}
          </details>}
          {saved.length > 0 ? <>
            <div className="category-tabs rotation-tabs" role="group" aria-label="Saved look views">
              <button className={!showRotation ? 'active' : ''} aria-pressed={!showRotation} onClick={() => setShowRotation(false)}>All saved</button>
              <button className={showRotation ? 'active' : ''} aria-pressed={showRotation} onClick={() => setShowRotation(true)}>This week ({rotationCount})</button>
            </div>
            {showRotation && rotationCount === 0 && <p className="saved-explainer">No outfits pinned this week. Pin a look from All saved.</p>}
            <div className="saved-grid">
              {saved.filter(look => !showRotation || look.rotationWeek === week).map(look => {
                const worn = lastWorn.get(composition(look.items))
                const lastWear = worn === today ? 'Today' : worn ? wearDateFormatter.format(new Date(`${worn}T12:00:00`)) : 'Never'
                const missingPiece = Object.values(look.items).some(id => byId.get(id)?.ownership !== 'confirmed')
                return <article className="saved-card" key={look.id}>
                  <LookPieces selection={look.items} garments={garments}/>
                  <div className="saved-card-content">
                    <h3>{look.name}</h3>
                    {missingPiece && <p>A piece in this look is missing from your wardrobe.</p>}
                    <p className="last-worn">Last worn <strong>{lastWear}</strong></p>
                    <div className="look-actions">
                      <button aria-pressed={look.rotationWeek === week} onClick={() => toggleRotation(look)}>
                        {look.rotationWeek === week && <Check aria-hidden="true" size={16}/>}Pin for this week
                      </button>
                      <button onClick={() => editSavedLook(look)}>Edit saved look</button>
                      <button onClick={() => cacheLook(look)}>Keep offline</button>
                    </div>
                    <div>
                      <button onClick={() => viewLook({ ...look, outfit: allOutfits.find(outfit => sameSelection(look.items, outfit.items)) })}>View outfit <ArrowRight size={15}/></button>
                      <button className="delete-look" aria-label={`Delete ${look.name}`} onClick={() => deleteLook(look)}><X size={17}/></button>
                    </div>
                  </div>
                </article>
              })}
            </div>
          </> : <div className="empty-state saved-empty">
            <Bookmark size={32}/><h2>Your favourites belong here.</h2><p>Open an outfit and save it for another day.</p>
            <button className="primary-button" onClick={() => setPage('studio')}>Find your next fit <ArrowRight size={16}/></button>
          </div>}
        </section>}
        <footer className="footer"><span>FIT PICKER</span><span className="app-version" aria-label={`App version ${appVersion}`}>v{appVersion}</span><button onClick={() => openModal('about')}>Made for your everyday <ArrowRight size={13}/></button></footer>
      </main>
    </div>
    <nav ref={mobileNav} className="mobile-nav" aria-label="Mobile navigation" inert={overlayOpen}>{renderNavigation(true)}</nav>
    {editor && <WardrobeEditor garment={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)} onSave={saveGarment}/>}
    {notice && modal !== 'look' && <div role="status" className="toast"><Check size={16}/>{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification"><X size={15}/></button></div>}
    <dialog ref={dialog} aria-labelledby="dialog-title" className={`modal ${modal === 'sources' ? 'sources-modal' : modal === 'look' ? 'look-modal' : ''}`} onCancel={() => setModal(null)} onClick={e => { if (e.target === dialog.current) setModal(null) }}><div className="modal-header"><span className="eyebrow">FIT PICKER / YOUR PERSONAL EDIT</span><button onClick={() => setModal(null)} aria-label="Close dialog"><X size={20}/></button></div>
      {modal === 'look' && activeLook && <>
        <h2 id="dialog-title">{activeLook.name}</h2>
        {activeLook.outfit && <div className="look-detail-photo">
          <OutfitPreview outfit={activeLook.outfit} garments={garments} layout="detail" priority showFallback={false}/>
        </div>}
        <LookPieces selection={activeLook.items} garments={garments}/>
        <div className="look-actions">
          <button className="primary-button" onClick={() => {
            const existing = saved.find(look => sameSelection(look.items, activeLook.items))
            setEditingLook(existing)
            setLookName(existing?.name ?? activeLook.name)
            openModal('save')
          }}>Save look <Bookmark size={16}/></button>
          <button disabled={!canLogWear} onClick={() => wearToday(activeLook.items)}>Wore this today</button>
          <button onClick={() => cacheLook(activeLook)}>Keep outfit offline</button>
        </div>
        {notice && <p role="status">{notice}</p>}
      </>}
      {modal === 'save' && activeLook && <form onSubmit={saveLook}>
        <h2 id="dialog-title">{editingLook ? 'Rename saved look' : 'Save this look'}</h2>
        <label className="form-label">Look name<input autoFocus required maxLength={70} value={lookName} onChange={event => setLookName(event.target.value)}/></label>
        {saveError && <p role="alert">{saveError}</p>}
        <button className="primary-button" type="submit">Save this look <Bookmark size={16}/></button>
      </form>}
      {modal === 'sources' && <>
        <h2 id="dialog-title">Your style guides</h2>
        <p>Browse outfits from all four seasons using pieces you own, or open the original guides at full size.</p>
        <button className="primary-button browse-guide-outfits" onClick={browseGuideOutfits}>Browse guide outfits <ArrowRight size={16}/></button>
        <div className="source-guides">{Object.entries(sourceInfo).map(([key, source]) => <SourceGuideCard key={key} source={source}/>)}</div>
      </>}
      {modal === 'about' && <>
        <h2 id="dialog-title">About Fit Picker</h2>
        <p>Browse your seasonal Top 10 and find outfits using the pieces you own. Model photos illustrate the combinations.</p>
        <p>Saved looks are stored in this browser.</p>
        <button className="primary-button" onClick={() => openModal('sources')}>See the source guides <ArrowRight size={16}/></button>
      </>}
    </dialog>
  </div>
}
