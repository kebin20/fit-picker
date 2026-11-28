import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { version as appVersion } from '../package.json'
import { ArrowDown, ArrowRight, Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Coffee, Flower2, Grid2X2, Shirt as Hanger, Heart, Layers3, Leaf, Minus, Plus, RotateCcw, Search, Shirt, Snowflake, Star, Sparkles, Sun, Users, Utensils, X } from 'lucide-react'
import type { Category, Garment, Occasion, Outfit, Season, Selection } from './types'
import { garments as baseGarments, outfits } from './data/wardrobe'
import { recommendOutfits } from './lib/recommendations'
import GarmentArt from './components/GarmentArt'
import OutfitCanvas from './components/OutfitCanvas'
import StudioPhoto from './components/StudioPhoto'
import OutfitPreview from './components/OutfitPreview'
import WardrobeEditor from './components/WardrobeEditor'
import WardrobePhoto from './components/WardrobePhoto'
import { mergeWardrobe, ownedSelection, sameSelection } from './lib/wardrobe'
import { outfitSummary } from './lib/outfit-appearance'
import { personalKey, readPersonal, validatePersonal, validSelection, weatherSuitable, localDay, offlineLook, type Personal } from './lib/personal'
import SourceGuideCard from './components/SourceGuideCard'
import { sourceGuides as sourceInfo } from './data/source-guides'
import { seasonalOutfits } from './data/seasonal-outfits'
import { guideQuickIdeas } from './data/guide-quick-ideas'
import { curatedOutfitIds, focusGuideIds } from './data/curated-outfits'
import { seasonalTopPicks } from './data/seasonal-top-picks'
import FocusPiecePicker from './components/FocusPiecePicker'
import { adaptFocusOutfits } from './lib/focus-outfits'
import { validateBackup } from './lib/backup'
import { upsertSavedLook, type SavedLook } from './lib/saved-looks'
import { useAppViewport } from './lib/use-app-viewport'
import { rankOutfits } from './lib/rank-outfits'
import { studioPhoto, type PhotoAngle } from './lib/studio-photos'
import { useImageFailure } from './lib/use-image-failure'

const guideOutfits = [...outfits, ...guideQuickIdeas]
const allOutfits = [...guideQuickIdeas, ...seasonalOutfits, ...outfits]
const outfitsById = new Map(allOutfits.map(outfit => [outfit.id, outfit]))
const curatedOutfits = curatedOutfitIds.flatMap(id => outfitsById.get(id) ?? [])
const composition = (items: Selection) => [items.tops, items.layers, items.bottoms, items.shoes].join('|')
const archivedCompositions = new Set(allOutfits.map(outfit => composition(outfit.items)))
const seasonIcons = { Autumn: Leaf, Winter: Snowflake, Spring: Flower2, Summer: Sun }
function UnavailablePreview({onUnavailable}:{onUnavailable?:()=>void}) {useEffect(()=>{onUnavailable?.()},[onUnavailable]);return <></>}
const Mannequin = lazy(() => import('./components/Mannequin').catch(()=>({default:UnavailablePreview})))
const categories: { id: Category; name: string; singular: string }[] = [{ id: 'tops', name: 'Tops', singular: 'Top' }, { id: 'layers', name: 'Outerwear', singular: 'Outerwear' }, { id: 'bottoms', name: 'Bottoms', singular: 'Bottom' }, { id: 'shoes', name: 'Shoes', singular: 'Shoes' }]
const seasons: Season[] = ['Autumn', 'Winter', 'Spring', 'Summer']
const occasions: Occasion[] = ['Everyday', 'Dinner', 'Date night', 'With friends', 'Outdoors']
const pages = [
  { id: 'studio', name: 'Outfit studio', shortName: 'Studio', icon: Hanger },
  { id: 'top', name: 'Top 10', shortName: 'Top 10', icon: Star },
  { id: 'wardrobe', name: 'My wardrobe', shortName: 'Wardrobe', icon: Grid2X2 },
  { id: 'saved', name: 'Saved looks', shortName: 'Saved', icon: Bookmark },
] as const
type Page = typeof pages[number]['id']
const storageKey = 'fit-picker:saved:v1'
function sameOutfit(selection: Selection, outfit: Outfit) { return sameSelection(selection, outfit.items) }
function LookPieces({ selection, garments }: { selection: Selection; garments: Garment[] }) {
  return <div className="flat-look">{categories.map(c => { const g = garments.find(g => g.id === selection[c.id]); return g && g.ownership !== 'not-owned' ? <div key={c.id}><GarmentArt garment={g}/><small>{g.name}</small></div> : null })}</div>
}

export default function App() {
  const [personal,setPersonal] = useState<Personal>(readPersonal)
  const garments = useMemo(() => mergeWardrobe(baseGarments, personal.edits), [personal.edits])
  const byId = useMemo(()=>new Map(garments.map(g => [g.id,g])),[garments])
  const [editor,setEditor] = useState<Garment | 'new' | null>(null)
  const [editingLook,setEditingLook] = useState<string | null>(null)
  const [deleted,setDeleted] = useState<SavedLook | null>(null)
  const [pendingImport,setPendingImport] = useState<{personal:Personal;saved:SavedLook[]} | null>(null)
  const [restorePoint,setRestorePoint] = useState<{personal:Personal;saved:SavedLook[]} | null>(null)
  const [online,setOnline] = useState(navigator.onLine)
  useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}},[])
  const [page, setPage] = useState<Page>('studio')
  const [season, setSeason] = useState<Season>(personal.season || 'Autumn')
  const [topPickSeason, setTopPickSeason] = useState<Season>()
  const featuredSeason = topPickSeason ?? season
  const [occasion, setOccasion] = useState<Occasion>(personal.occasion || 'Everyday')
  const [guideOccasion, setGuideOccasion] = useState<Occasion | ''>('')
  const [recommendationView, setRecommendationView] = useState<'all' | 'styled' | 'guide'>('all')
  const browsingGuides = recommendationView === 'guide'
  const [wardrobeSeason, setWardrobeSeason] = useState<Season | 'All seasons'>('All seasons')
  const [visibleLooks, setVisibleLooks] = useState(6)
  const [category, setCategory] = useState<Category>('tops')
  const [selection, setSelection] = useState<Selection>(() => personal.draft && Object.keys(personal.draft).length ? ownedSelection(personal.draft, garments) : { ...seasonalOutfits[0].items })
  const [previous, setPrevious] = useState<Selection | null>(null)
  const [rotation, setRotation] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [viewRevision, setViewRevision] = useState(0)
  const [outfitSide, setOutfitSide] = useState<'front' | 'back'>('front')
  const [preferredMode, setMode] = useState<'photo' | '3d' | '2d'>('2d')
  const [photoAngle, setPhotoAngle] = useState<PhotoAngle>('front')
  const [webgl, setWebgl] = useState(true)
  const [saved, setSaved] = useState<SavedLook[]>(() => { try { const entries = JSON.parse(localStorage.getItem(storageKey) || '[]'); return Array.isArray(entries) ? entries.filter(v => v && typeof v.id === 'string' && typeof v.name === 'string' && validSelection(v.items) && Object.values(v.items).every(id=>typeof id === 'string' && byId.has(id))) : [] } catch { return [] } })
  const [search, setSearch] = useState('')
  const [showRecommended, setShowRecommended] = useState(false)
  const [notice, setNotice] = useState('')
  const [modal, setModal] = useState<'save' | 'sources' | 'about' | null>(null)
  const [lookName, setLookName] = useState('')
  const [saveError, setSaveError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const mobileNav = useRef<HTMLElement>(null)
  const focusReturn = useRef<HTMLElement | null>(null)
  const skipPageReset = useRef(false)
  const focusGuideHeading = useRef(false)
  const recommendationHeading = useRef<HTMLHeadingElement>(null)
  const initialPage = useRef(true)
  const wasOverlayOpen = useRef(false)
  const overlayOpen = Boolean(modal || editor)
  useAppViewport(mobileNav)
  function restoreFocus() {
    const target = focusReturn.current?.isConnected ? focusReturn.current : document.querySelector<HTMLElement>('.page-heading h1')
    target?.focus({preventScroll:true})
  }
  function openModal(next: 'save' | 'sources' | 'about') {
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
    if (modal || page !== 'studio' || !browsingGuides || !focusGuideHeading.current) return
    focusGuideHeading.current = false
    recommendationHeading.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    recommendationHeading.current?.focus({ preventScroll: true })
  }, [modal, page, browsingGuides])
  const matched = allOutfits.find(o => sameOutfit(selection, o))
  const preparedPhoto = studioPhoto(selection, garments, allOutfits)
  const photoFailure = useImageFailure(preparedPhoto?.src)
  const photo = photoFailure.failed ? undefined : preparedPhoto
  const mode = preferredMode === 'photo' && !photo ? '2d' : preferredMode
  const chosen = categories.flatMap(c => { const g = byId.get(selection[c.id] || ''); return g ? [g] : [] })
  const complete = !!selection.tops && !!selection.bottoms && !!selection.shoes
  const focusPieces = useMemo(() => personal.focusPieces.flatMap(id => {
    const piece = byId.get(id)
    return piece?.ownership === 'confirmed' ? [piece] : []
  }), [byId, personal.focusPieces])
  const rainLayers = useMemo(() => garments.filter(piece => piece.ownership === 'confirmed' &&
    (piece.category === 'layers' || piece.wearableAs?.includes('layers')) &&
    (piece.style === 'raincoat' || piece.waterproof)
  ), [garments])
  const rain = personal.rain && rainLayers.length > 0
  const { matchingLooks, seasonalLooks, guideLooks } = useMemo(() => {
    const focusIds = focusPieces.map(piece => piece.id)
    const hidden = new Set(personal.hidden)
    const available = garments.filter(piece => !personal.unavailable.includes(piece.id))
    const focusedRecipes = focusIds.flatMap(id => outfitsById.get(focusGuideIds.get(id) ?? '') ?? [])
    const suitableLayers = rain ? rainLayers.filter(piece => piece.seasons.includes(season) && !personal.unavailable.includes(piece.id)) : []
    function fitsFilters(outfit: Outfit) {
      const ids = Object.values(outfit.items)
      return !hidden.has(outfit.id) && focusIds.every(id => ids.includes(id)) &&
        weatherSuitable(ids.map(id => byId.get(id)!), personal.temperature, rain, outfit.items.layers)
    }
    const guideLooks = rankOutfits(
      recommendOutfits(guideOutfits, available, season, guideOccasion || undefined).filter(fitsFilters),
      personal.pinned,
      personal.history,
    )

    function matchCollection(library: Outfit[]) {
      const recipes = recommendOutfits(library, garments, season, occasion).filter(outfit => !hidden.has(outfit.id))
      const rainVariations: Outfit[] = suitableLayers.flatMap(layer => recipes.filter(outfit =>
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
      const exact = recommendOutfits([...recipes, ...rainVariations], available, season, occasion).filter(outfit => {
        const key = composition(outfit.items)
        if (!fitsFilters(outfit) || seen.has(key)) return false
        seen.add(key)
        return true
      })
      const rankedExact = rankOutfits(exact, personal.pinned, personal.history)
      if (!focusIds.length || exact.length >= 3) return rankedExact

      const adapted = adaptFocusOutfits(recipes, garments, focusIds)
      const alternatives = recommendOutfits(adapted, available, season, occasion).filter(outfit => {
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
  }, [byId, focusPieces, garments, guideOccasion, occasion, personal.hidden, personal.history, personal.pinned, personal.temperature, personal.unavailable, rain, rainLayers, season])
  const topPicks = useMemo(() => {
    if (page !== 'top') return []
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
  const garmentList = garments.filter(g => (g.category === category || g.wearableAs?.includes(category)) && (page !== 'wardrobe' || wardrobeSeason === 'All seasons' || g.seasons.includes(wardrobeSeason)) && (g.ownership === 'confirmed' || (page === 'wardrobe' && showRecommended && g.ownership === 'recommended')) && `${g.name} ${g.colorName}`.toLowerCase().includes(search.toLowerCase()))
  const outerwear = garments.filter(g => (g.category === 'layers' || g.wearableAs?.includes('layers')) && g.ownership === 'confirmed')
  useEffect(() => { if (!notice) return; const id = window.setTimeout(() => setNotice(''), 5000); return () => clearTimeout(id) }, [notice])

  useEffect(() => {
    try { localStorage.setItem(personalKey,JSON.stringify({...personal,draft:selection,season,occasion})) } catch {setNotice('Storage is full. Export a backup and remove some uploaded photos before adding more.')}
  },[personal,selection,season,occasion])
  useEffect(() => { const handler=(event:MessageEvent)=>{if(event.data?.type==='LOOK_CACHED')setNotice(event.data.success?'Outfit photos saved for offline use.':'Some photos could not be cached. Reconnect and try again.')};navigator.serviceWorker?.addEventListener('message',handler);return()=>navigator.serviceWorker?.removeEventListener('message',handler)},[])
  function toggle(field: 'unavailable'|'pinned'|'hidden',id:string) {setPersonal(p=>({...p,[field]:p[field].includes(id)?p[field].filter(v=>v!==id):[...p[field],id]}))}
  function wearToday() {setPersonal(p=>({...p,history:[{date:localDay(),items:{...selection}},...p.history.filter(h=>!(h.date===localDay()&&sameSelection(h.items,selection)))].slice(0,2000)}));setNotice('Added to your wear history.')}
  function exportData() {const blob=new Blob([JSON.stringify({version:1,personal:{...personal,draft:selection,season,occasion},saved},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`fit-picker-${localDay()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  async function importData(file?:File) {
    if (!file) return
    setPendingImport(null)
    try {
      if (file.size > 4500000) throw Error('Backup must be under 4.5 MB.')
      setPendingImport(validateBackup(JSON.parse(await file.text()),baseGarments))
    } catch (error) { setNotice((error as Error).message) }
  }
  function restore(data:{personal:Personal;saved:SavedLook[]}): boolean {
    const oldPersonal=localStorage.getItem(personalKey),oldSaved=localStorage.getItem(storageKey)
    try {localStorage.setItem(personalKey,JSON.stringify(data.personal));localStorage.setItem(storageKey,JSON.stringify(data.saved))}
    catch {try{if(oldPersonal===null)localStorage.removeItem(personalKey);else localStorage.setItem(personalKey,oldPersonal);if(oldSaved===null)localStorage.removeItem(storageKey);else localStorage.setItem(storageKey,oldSaved)}catch{}setNotice('Not enough storage to restore this backup. Your existing data was retained.');return false}
    setEditingLook(null);setDeleted(null);setPrevious(null)
    setSaved(data.saved);setPersonal(data.personal);setSelection(ownedSelection(data.personal.draft || {...seasonalOutfits[0].items}, mergeWardrobe(baseGarments, data.personal.edits)));setSeason(data.personal.season || 'Autumn');setOccasion(data.personal.occasion || 'Everyday');setPendingImport(null);setNotice('Backup restored.')
    return true
  }
  function editSavedLook(look: SavedLook) {
    const next = ownedSelection(look.items, garments)
    updateSelection(next); setEditingLook(look.id); setLookName(look.name)
    if (!next.tops || !next.bottoms || !next.shoes) {
      setPage('studio'); setModal(null); setNotice('Choose a replacement piece, then update your saved look.')
    } else openModal('save')
  }
  function cacheLook(items:Selection) {if(!('serviceWorker' in navigator)){setNotice('Offline storage is unavailable in this browser.');return}setNotice('Saving outfit photos for offline use…');offlineLook(items,garments,studioPhoto(items,garments,allOutfits)?.src)?.catch(()=>setNotice('Offline storage is unavailable. Try again when connected.'))}
  function updateSelection(next: Selection) { setPrevious(selection); setSelection(ownedSelection(next, garments)) }
  function tryOutfit(outfit: Outfit) { updateSelection({ ...outfit.items }); setEditingLook(null); setPage('studio'); setNotice(`Now trying “${outfit.name}”.`); window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }) }
  function updateWeather(change: Partial<Pick<Personal, 'temperature' | 'rain'>>) {
    const today = localDay()
    setPersonal(current => ({
      ...current,
      ...(current.weatherDate === today ? {} : { temperature: '', rain: false }),
      ...change,
      weatherDate: today,
    }))
    setVisibleLooks(6)
  }
  function changeFocus(ids: string[]) {
    setPersonal(current => ({ ...current, focusPieces: ids }))
    setVisibleLooks(6)
  }
  function browseGuideOutfits() {
    focusGuideHeading.current = true
    skipPageReset.current = page !== 'studio'
    setGuideOccasion('')
    setRecommendationView('guide')
    setVisibleLooks(6)
    setPage('studio')
    setModal(null)
  }
  function jumpToFocusPicker() {
    const picker = document.getElementById('focus-first-piece')
    picker?.scrollIntoView({ block: 'center', behavior: 'instant' })
    picker?.focus({ preventScroll: true })
  }
  function selectGarment(garment: Garment, slot: Category = category) {
    setSearch('')
    const next = { ...selection, [slot]: garment.id }
    // One physical shirt cannot occupy two slots at the same time.
    categories.forEach(c => { if (c.id !== slot && next[c.id] === garment.id) delete next[c.id] })
    updateSelection(next)
    if (page !== 'studio') { setPage('studio'); setNotice(`${garment.name} added to your look.`) }
  }
  function removeOuterwear() { const next = { ...selection }; delete next.layers; updateSelection(next) }
  function persist(next: SavedLook[]) {
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setSaved(next); return true }
    catch { setNotice('This browser could not save the look. Check available storage and try again.'); return false }
  }
  function saveLook(e: React.FormEvent) {
    e.preventDefault()
    if (!complete || !lookName.trim()) return
    const next = upsertSavedLook(saved,selection,lookName,editingLook)
    if (persist(next)) { setModal(null); setEditingLook(null); setNotice('Look saved to this browser. Find it in Saved looks.') }
    else setSaveError('This browser could not save the look. Check available storage and try again.')
  }
  function changeSeason(next: Season) { setSeason(next) }
  useEffect(() => { setVisibleLooks(6) }, [season, occasion, guideOccasion, recommendationView])
  function renderOutfitCard(outfit: Outfit, index: number, pickReason?: string) {
    const reason = pickReason ?? (outfit.origin === 'styled' ? outfit.note : undefined)
    const label = outfit.origin === 'styled'
      ? `${outfit.seasons[0]} · ${outfit.sourceLabel.split(' · ').at(-1)}`
      : outfit.sourceLabel
    return <article className="outfit-card" key={outfit.id} data-outfit-id={outfit.id}>
      <div className="outfit-image"><OutfitPreview outfit={outfit} garments={garments}/><span className="look-number">{String(index + 1).padStart(2, '0')}</span><span className="outfit-vibe">{outfit.vibe}</span></div>
      <div className="outfit-content"><span className="eyebrow">{label}</span><h3>{outfit.name}</h3><p>{outfitSummary(outfit, garments)}</p>{reason && <p className="outfit-reason">{reason}</p>}<div className="look-swatches">{Object.values(outfit.items).map(id => <span key={id} style={{ background: byId.get(id)?.color }} title={byId.get(id)?.name}/>)}</div><button onClick={() => tryOutfit(outfit)}>Try this look <ArrowRight size={15}/></button><div className="look-actions"><button aria-pressed={personal.pinned.includes(outfit.id)} onClick={()=>toggle('pinned',outfit.id)}>Favourite</button><button onClick={()=>toggle('hidden',outfit.id)}>Hide suggestion</button></div></div>
    </article>
  }
  function renderNavigation(compact = false) {
    return pages.map(nav => <button key={nav.id} aria-label={nav.name} title={nav.name} onClick={() => navigate(nav.id)} className={`nav-item ${page === nav.id ? 'active' : ''}`} aria-current={page === nav.id ? 'page' : undefined}><nav.icon size={19}/><span>{compact ? nav.shortName : nav.name}</span>{nav.id === 'saved' && saved.length > 0 && <small>{saved.length}</small>}</button>)
  }

  return <div className="app-shell">
    <aside className="sidebar" inert={overlayOpen}>
      <a className="brand" href="#" onClick={e => { e.preventDefault(); navigate('studio') }}><img src="/icon-192.png" alt=""/><span>fit picker<span className="brand-dot">.</span></span></a>
      <nav aria-label="Main navigation">{renderNavigation()}</nav>
      <div className="sidebar-inspiration"><p className="eyebrow">FIND YOUR NEXT LOOK</p><button onClick={() => { skipPageReset.current = page !== 'studio'; setPage('studio'); requestAnimationFrame(() => document.querySelector('.recommendation-section')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })) }}><Sparkles size={16}/>Outfit inspiration<ArrowRight size={13}/></button></div>
      <div className="sidebar-bottom"><button className="source-link" onClick={() => openModal('sources')}><CircleHelp size={16}/> Your wardrobe guides <ArrowRight size={14}/></button><div className="profile"><div className="avatar">K</div><div><strong>Kevin’s wardrobe</strong><small>Your personal edit</small></div><span className="profile-dot"/></div></div>
    </aside>

    <div className="main-shell" inert={overlayOpen}>
      <header className="topbar"><span className="breadcrumb">Your wardrobe <ChevronRight size={13}/> <strong>{pages.find(item => item.id === page)?.name}</strong></span><span className="topbar-note"><span/> A wardrobe, thoughtfully put together</span><button className="mobile-brand" onClick={() => navigate('studio')}><img src="/icon-192.png" alt=""/>fit picker.</button><button className="help-button" aria-label="About Fit Picker" onClick={() => openModal('about')}><CircleHelp size={19}/></button></header>
      <main>
        <div className="page-heading"><div>
          {page !== 'top' && <div className="eyebrow"><span className="tiny-line"/> YOUR EVERYDAY, WELL DRESSED</div>}
          <h1 tabIndex={-1}>{page === 'studio' ? <>A good day starts<br className="mobile-break"/> with a good <em>fit.</em></> : page === 'wardrobe' ? <>Your wardrobe, <em>considered.</em></> : page === 'top' ? <>Your seasonal <em>Top 10.</em></> : <>Good looks, <em>on repeat.</em></>}</h1>
          {page === 'wardrobe' && <p>Every piece from your seasonal guides, all in one place.</p>}
          {page === 'saved' && <p>Your favourite combinations, ready for the next time.</p>}
        </div><button className="guide-button" aria-label="View style guides" title="View style guides" onClick={() => openModal('sources')}><Layers3 size={16}/><span>View style guides</span><ArrowRight size={15}/></button></div>



        {page === 'studio' && <>
          <section className="studio-grid" aria-label="Outfit builder">
            <div className="preview-panel"><div className="preview-top"><span><span className="live-dot"/> THE FIT ROOM</span><div className="mode-toggle" role="group" aria-label="Outfit preview"><button className={mode === 'photo' ? 'active' : ''} onClick={() => setMode('photo')} disabled={!photo} title={!photo ? 'No model photo prepared for this combination' : undefined} aria-pressed={mode === 'photo'}>Model photos</button><button className={mode === '2d' ? 'active' : ''} onClick={() => setMode('2d')} aria-pressed={mode === '2d'}>2D outfit</button><button className={mode === '3d' ? 'active' : ''} disabled={!webgl || !online} title={!online ? 'Connect to open 3D' : undefined} onClick={() => setMode('3d')} aria-pressed={mode === '3d'}>3D preview</button></div></div>
              {mode === 'photo' && photo && <div className="preview-side-controls" role="group" aria-label="Photo angle"><span>Photo angle</span>{photo.angles.map(angle => <button key={angle} aria-pressed={(photo.angles.includes(photoAngle) ? photoAngle : 'front') === angle} onClick={() => setPhotoAngle(angle)}>{angle[0].toUpperCase() + angle.slice(1)} view</button>)}</div>}
              {(mode === '3d' || mode === '2d') && <div className="preview-side-controls" role="group" aria-label={mode === '3d' ? 'Model view' : 'Outfit view'}><span>{mode === '3d' ? 'Model view' : 'Outfit view'}</span>{(['front', 'back'] as const).map(side => <button key={side} aria-pressed={mode === '2d' ? outfitSide === side : undefined} onClick={() => { setOutfitSide(side); if (mode === '3d') { setRotation(side === 'front' ? 0 : 180); setViewRevision(v => v + 1) } }}>{side === 'front' ? 'Front view' : 'Back view'}</button>)}</div>}
              <div className="mannequin-area">{mode === 'photo' && photo ? <StudioPhoto photo={photo} angle={photoAngle} summary={chosen.map(g => g.name).join(', ')} onError={photoFailure.fail}/> : mode === '3d' && webgl ? <Suspense fallback={<div className="scene-loading"><Hanger size={28}/><span>Opening your fit room…</span></div>}><Mannequin viewRevision={viewRevision} garments={garments} selection={selection} rotation={rotation} zoom={zoom} onUnavailable={() => { setWebgl(false); setMode('2d'); setNotice('The 3D preview could not load. Your 2D outfit is ready.') }}/></Suspense> : <OutfitCanvas selection={selection} garments={garments} side={outfitSide}/>}</div>
              <div className="preview-controls"><span className="drag-hint">{mode === 'photo' ? 'Prepared outfit image. Change pieces to build another look.' : mode === '3d' && webgl ? 'Drag to rotate. Make it yours.' : preferredMode === 'photo' ? (photoFailure.failed ? 'Photo unavailable. Showing your chosen pieces.' : 'No model photo for this combination yet. Showing your chosen pieces.') : 'Your chosen pieces, styled together.'}</span>{mode === '3d' && webgl && <div className="camera-controls"><button aria-label="Rotate left" onClick={() => setRotation(v => v - 30)}><ChevronLeft size={16}/></button><button aria-label="Reset view" onClick={() => { setRotation(0); setZoom(1); setViewRevision(v => v + 1) }}><RotateCcw size={15}/></button><button aria-label="Rotate right" onClick={() => setRotation(v => v + 30)}><ChevronRight size={16}/></button><span/><button aria-label="Zoom out" disabled={zoom <= .8} onClick={() => setZoom(v => Math.max(.8, v - .1))}><Minus size={15}/></button><button aria-label="Zoom in" disabled={zoom >= 1.3} onClick={() => setZoom(v => Math.min(1.3, v + .1))}><Plus size={15}/></button></div>}</div>
              <div className="current-look"><div><span className="eyebrow">YOUR CURRENT OUTFIT</span><h2>{matched?.name || 'Your own combination'}</h2><p>{matched?.origin === 'styled' ? `${matched.seasons[0]} · Styled from your wardrobe` : matched ? `From your ${matched.source === 'ss' ? 'Spring / Summer' : 'Autumn / Winter'} guide` : 'A personal mix of pieces from your wardrobe'}</p></div><button className="save-button" disabled={!complete} onClick={() => { setLookName(editingLook ? saved.find(l=>l.id===editingLook)?.name || lookName : matched?.name || 'My everyday look'); openModal('save') }}><Bookmark size={16}/><span>{editingLook ? 'Update look' : 'Save look'}</span></button></div>
            </div>
            <div className="picker-panel"><div className="panel-heading"><div><span className="eyebrow">MAKE IT YOURS</span><h2>Build your look<span>.</span></h2></div><span className="count-pill">{chosen.length} pieces</span></div>
              <label className="outerwear-control"><span>Outerwear</span><span className="select-control"><select aria-label="Selected outerwear" value={selection.layers || ''} onChange={e => { const garment = byId.get(e.target.value); if (garment) selectGarment(garment, 'layers'); else removeOuterwear() }}><option value="">No outerwear</option>{outerwear.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select><ChevronDown size={15} aria-hidden="true"/></span></label>
              <div className="category-tabs" role="group" aria-label="Clothing category">{categories.map(c => <button key={c.id} onClick={() => { setCategory(c.id); setSearch('') }} className={category === c.id ? 'active' : ''} aria-pressed={category === c.id}>{c.name}{selection[c.id] && <span/>}</button>)}</div>
              <div className="picker-caption"><span>{garmentList.length} {category === 'layers' ? 'outerwear pieces' : category} in your wardrobe</span>{category === 'layers' ? <button onClick={removeOuterwear} disabled={!selection.layers}>Remove outerwear <X size={12}/></button> : <Shirt size={15}/>}</div>
              <div className="garment-grid">{garmentList.map(g => <button key={g.id} data-garment-id={g.id} className={`garment-card ${selection[category] === g.id ? 'selected' : ''}`} onClick={() => selectGarment(g)} aria-pressed={selection[category] === g.id}><div className="garment-picture"><GarmentArt garment={g}/>{selection[category] === g.id && <span className="selected-check"><Check size={12}/></span>}</div><span className="garment-name">{g.name}</span><span className="garment-color"><span style={{ backgroundColor: g.color }}/>{g.colorName}</span></button>)}</div>
              {garmentList.length === 0 && <div className="empty-small">No confirmed pieces in this category. Try another category.</div>}
              <div className="selection-strip"><span className="eyebrow">THE COMBINATION</span><div>{categories.map(c => { const g = byId.get(selection[c.id] || ''); return <span key={c.id} title={g?.name}><span className="selection-color" style={{ background: g?.color || '#e4e4dc' }}/>{g?.name || (c.id === 'layers' ? 'No outerwear' : `Choose ${c.singular.toLowerCase()}`)}</span> })}</div></div>
            </div>
          </section>
          <div className="personal-bar">{editingLook&&<><span>Editing {saved.find(l=>l.id===editingLook)?.name}</span><button onClick={()=>setEditingLook(null)}>Cancel editing</button></>}{!online&&<span className="offline-status">Offline · Your cached outfits are available in 2D.</span>}<button onClick={jumpToFocusPicker}>Build around a piece <ArrowDown size={14} aria-hidden="true"/></button><button onClick={wearToday} disabled={!complete}>Wore this today</button><button onClick={()=>cacheLook(selection)}>Keep outfit offline</button>{personal.history[0]&&<span className="history-entry">Last recorded: {personal.history[0].date}</span>}</div><div className="approximation"><CircleHelp size={13}/><span>Mannequin views illustrate colours and combinations. Garment shapes, fit and unseen details are approximate.</span>{previous && <button onClick={() => { setSelection(previous); setPrevious(null); setNotice('Previous outfit restored.') }}>Undo last change</button>}</div>
          <section className="recommendation-section">
            <div className="section-title"><div><h2 ref={recommendationHeading} tabIndex={-1}>{browsingGuides ? 'Outfits from your guides' : <>Right for the <em>occasion.</em></>}</h2>{!browsingGuides && <p>{recommendationView === 'styled' ? 'Seasonal edits' : 'Curated picks'} for {season.toLowerCase()} · {occasion.toLowerCase()}{personal.temperature !== '' && ` · ${personal.temperature} °C`}.</p>}</div><span className="outlined-count" aria-live="polite">{compatible.length} {compatible.length === 1 ? 'look' : 'looks'}</span></div>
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
                : <div className="occasion-options" aria-label="Occasion">{occasions.map((o, i) => { const Icon = [Coffee, Utensils, Heart, Users, Leaf][i]; return <button className={occasion === o ? 'active' : ''} onClick={() => setOccasion(o)} key={o} aria-pressed={occasion === o}><Icon size={15}/>{o}</button> })}</div>}
              <label className="season-select">{(() => { const Icon = seasonIcons[season]; return <Icon size={15}/> })()}<select value={season} onChange={e => changeSeason(e.target.value as Season)} aria-label="Season">{seasons.map(s => <option key={s}>{s}</option>)}</select><ChevronDown size={14}/></label>
            </div>
            <div className="weather-controls">
              <label>Temperature °C<input aria-label="Temperature °C" type="number" min="-30" max="50" placeholder="Any" value={personal.temperature} onChange={event => {
                const value = event.currentTarget.value
                updateWeather({ temperature: value === '' ? '' : String(Math.max(-30, Math.min(50, Number(value)))) })
              }}/></label>
              {personal.temperature !== '' && <button className="clear-temperature" onClick={() => updateWeather({ temperature: '' })}>Show all temperatures</button>}
              <label><input type="checkbox" checked={rain} disabled={!rainLayers.length} onChange={event => updateWeather({ rain: event.currentTarget.checked })}/>Rain — require rain-suitable outerwear</label>
            </div>
            <p className="history-entry">{rainLayers.length ? 'Weather matching uses your item settings and broad warmth rules.' : 'Add waterproof outerwear to enable the rain filter.'}</p>{!!personal.hidden.length&&<button onClick={()=>setPersonal(p=>({...p,hidden:[]}))}>Restore hidden suggestions ({personal.hidden.length})</button>}
            <div className="recommendation-tabs" role="group" aria-label="Outfit collection">
              <button aria-pressed={recommendationView === 'all'} onClick={() => setRecommendationView('all')}>Curated picks<span className="collection-count">{matchingLooks.length}</span></button>
              <button aria-pressed={recommendationView === 'styled'} onClick={() => setRecommendationView('styled')}><Sparkles size={14}/>Seasonal edits<span className="collection-count">{seasonalLooks.length}</span></button>
              <button aria-pressed={browsingGuides} onClick={() => setRecommendationView('guide')}><Layers3 size={14}/>From your guides<span className="collection-count">{guideLooks.length}</span></button>
            </div>
            <p className="styling-image-note">Model photos illustrate your wardrobe combinations. Exact prints, cuts and fit may vary.</p>
            <div className="outfit-grid">{compatible.slice(0, visibleLooks).map((o, i) => renderOutfitCard(o, i))}</div>
            {compatible.length === 0 && <div className="empty-state"><Leaf/><h3>No matching looks</h3><p>{focusPieces.some(piece => personal.unavailable.includes(piece.id))
              ? 'One of your chosen pieces is unavailable. Choose a different piece or mark it available in My wardrobe.'
              : focusPieces.some(piece => !piece.seasons.includes(season))
                ? 'One of your chosen pieces is outside this season. Choose another season or change the piece.'
                : `Try another occasion or adjust the weather filters${focusPieces.length === 2 ? ', or try one piece at a time' : focusPieces.length ? ', or choose a different piece' : ''}.`}</p>{recommendationView !== 'all' && <button className="primary-button" onClick={() => setRecommendationView('all')}>See curated picks<ArrowRight size={15}/></button>}</div>}
            {compatible.length > visibleLooks && <button className="show-more-looks" onClick={() => setVisibleLooks(count => count + 6)}>Show {Math.min(6, compatible.length - visibleLooks)} more looks <ArrowDown size={14}/><span>({compatible.length - visibleLooks} remaining)</span></button>}
          </section>
        </>}

        {page === 'top' && <section className="top-picks-page" aria-label="Seasonal top outfits">
          <div className="category-tabs top-picks-seasons" role="group" aria-label="Top 10 season">
            {seasons.map(option => <button key={option} className={featuredSeason === option ? 'active' : ''} aria-pressed={featuredSeason === option} onClick={() => setTopPickSeason(option)}>{option}</button>)}
          </div>
          {topPicks.length < 10 && <p className="top-picks-availability" role="status">{topPicks.length
            ? `${topPicks.length} picks available for ${featuredSeason.toLowerCase()}.`
            : `No picks available for ${featuredSeason.toLowerCase()}.`} Hidden looks and outfits with unavailable pieces are skipped.</p>}
          <div className="outfit-grid">{topPicks.map(({ outfit, reason }, index) => renderOutfitCard(outfit, index, reason))}</div>
          {personal.hidden.length > 0 && <div className="personal-bar"><button onClick={() => setPersonal(current => ({ ...current, hidden: [] }))}>Restore hidden suggestions ({personal.hidden.length})</button></div>}
        </section>}

        {page === 'wardrobe' && <section className="wardrobe-page"><div className="personal-bar"><button onClick={()=>openEditor('new')}>Add garment</button></div><div className="wardrobe-toolbar"><label className="search"><Search size={17}/><input placeholder="Find a piece or colour…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search wardrobe"/></label><label className="wardrobe-season-filter">Season<span className="select-control"><select aria-label="Wardrobe season" value={wardrobeSeason} onChange={e => setWardrobeSeason(e.target.value as Season | 'All seasons')}><option>All seasons</option>{seasons.map(value => <option key={value}>{value}</option>)}</select><ChevronDown size={14} aria-hidden="true"/></span></label><label className="suggested-toggle"><input type="checkbox" checked={showRecommended} onChange={e => setShowRecommended(e.target.checked)}/> Show suggested pieces</label></div><div className="category-tabs">{categories.map(c => <button key={c.id} onClick={() => setCategory(c.id)} aria-pressed={category === c.id} className={category === c.id ? 'active' : ''}>{c.name}</button>)}</div><div className="wardrobe-full-grid">{garmentList.map(g => <article key={g.id} data-garment-id={g.id} className="wardrobe-item"><WardrobePhoto garment={g}/><h3>{g.name}</h3>{g.ownership === 'recommended' && <p className="suggested-piece-note">Suggested · not confirmed</p>}{personal.unavailable.includes(g.id)&&<p className="availability">Unavailable / in laundry</p>}<div className="item-actions"><button onClick={()=>openEditor(g)}>Edit piece</button><button aria-pressed={personal.unavailable.includes(g.id)} onClick={()=>toggle('unavailable',g.id)}>{personal.unavailable.includes(g.id)?'Mark available':'In laundry / unavailable'}</button></div><p>{g.note || `${g.seasons.join(' / ')} · From your style guides`}</p><button disabled={g.ownership === 'recommended'} onClick={() => selectGarment(g)}>{g.ownership === 'recommended' ? 'Suggested in original guide' : 'Try in studio'}<ArrowRight size={15}/></button></article>)}</div>{!garmentList.length && <div className="empty-state"><Search/><h3>No pieces found.</h3><p>Try a different season, colour or category.</p></div>}</section>}

        {page === 'saved' && <section className="saved-page"><div className="personal-bar"><button onClick={exportData}>Export backup</button><label>Import backup<input aria-label="Import backup" type="file" accept="application/json,.json" onChange={e=>{importData(e.target.files?.[0]);e.target.value=''}}/></label>{deleted&&<button onClick={()=>{if(persist([deleted,...saved.filter(l=>l.id!==deleted.id)]))setDeleted(null)}}>Undo delete</button>}{restorePoint&&<button onClick={()=>{if(restore(restorePoint))setRestorePoint(null)}}>Undo restore</button>}</div>{pendingImport&&<div className="backup-preview" role="status"><p>Restore {pendingImport.saved.length} saved looks and {pendingImport.personal.edits.length} garment edits? This replaces the data in this browser.</p><button onClick={()=>{const previous={personal:{...personal,draft:selection,season,occasion},saved};if(restore(pendingImport))setRestorePoint(previous)}}>Replace with this backup</button><button onClick={()=>setPendingImport(null)}>Cancel import</button></div>}{!!personal.history.length&&<details><summary>Wear history ({personal.history.length})</summary>{personal.history.slice(0,30).map((h,i)=><p className="history-entry" key={i}>{h.date} · {Object.values(h.items).map(id=>byId.get(id)?.name).filter(Boolean).join(' + ')} <button onClick={()=>setPersonal(p=>({...p,history:p.history.filter((_,n)=>n!==i)}))}>Remove entry</button></p>)}</details>}{saved.length ? <><p className="saved-explainer">Saved on this browser. These looks stay here when you come back.</p><div className="saved-grid">{saved.map(look => <article className="saved-card" key={look.id}><LookPieces selection={look.items} garments={garments}/><div className="saved-card-content"><h3>{look.name}</h3><div className="look-actions"><button onClick={()=>editSavedLook(look)}>Edit saved look</button><button onClick={()=>cacheLook(look.items)}>Keep offline</button></div><p>{Object.values(look.items).some(id => byId.get(id)?.ownership === 'not-owned') ? 'This look has a removed item. Open it in the studio to choose a replacement.' : `${Object.values(look.items).filter(Boolean).length} pieces · Your personal combination`}</p><div><button onClick={() => { setEditingLook(null); updateSelection(look.items); setPage('studio') }}>Wear it again <ArrowRight size={15}/></button><button className="delete-look" aria-label={`Delete ${look.name}`} onClick={() => { if (persist(saved.filter(v => v.id !== look.id))) {setDeleted(look);setNotice('Saved look removed. Use Undo delete to restore it.')} }}><X size={17}/></button></div></div></article>)}</div></> : <div className="empty-state saved-empty"><Bookmark size={32}/><h2>Your favourites belong here.</h2><p>Build a look in the studio, then save it for another day.</p><button className="primary-button" onClick={() => setPage('studio')}>Find your next fit <ArrowRight size={16}/></button></div>}</section>}
        <footer className="footer"><span>FIT PICKER</span><span className="app-version" aria-label={`App version ${appVersion}`}>v{appVersion}</span><button onClick={() => openModal('about')}>Made for your everyday <ArrowRight size={13}/></button></footer>
      </main>
    </div>
    <nav ref={mobileNav} className="mobile-nav" aria-label="Mobile navigation" inert={overlayOpen}>{renderNavigation(true)}</nav>
    {editor&&<WardrobeEditor garment={editor==='new'?undefined:editor} onClose={()=>setEditor(null)} onSave={g=>{try{const next={...personal,edits:[...personal.edits.filter(v=>v.id!==g.id),g]};validatePersonal(next);localStorage.setItem(personalKey,JSON.stringify({...next,draft:selection,season,occasion}));setPersonal(next);setCategory(g.category);setSearch('');setEditor(null);setNotice('Garment saved.')}catch(e){return (e as Error).message}}}/>}
    {notice && <div role="status" className="toast"><Check size={16}/>{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification"><X size={15}/></button></div>}
    <dialog ref={dialog} className={`modal ${modal === 'sources' ? 'sources-modal' : ''}`} onCancel={() => setModal(null)} onClick={e => { if (e.target === dialog.current) setModal(null) }}><div className="modal-header"><span className="eyebrow">FIT PICKER / YOUR PERSONAL EDIT</span><button onClick={() => setModal(null)} aria-label="Close dialog"><X size={20}/></button></div>
      {modal === 'save' && <form onSubmit={saveLook}><h2>A look worth <em>keeping.</em></h2><p>Give this combination a name. It will be saved on this browser.</p><label className="form-label">Look name<input autoFocus required maxLength={70} value={lookName} onChange={e => setLookName(e.target.value)}/></label>{saveError && <p role="alert">{saveError}</p>}<div className="save-preview">{chosen.map(g => <div key={g.id}><GarmentArt garment={g}/><span>{g.name}</span></div>)}</div><button type="button" onClick={()=>{setModal(null);setPage('studio')}}>Change pieces</button><button className="primary-button" type="submit">Save this look <Bookmark size={16}/></button></form>}
      {modal === 'sources' && <>
        <h2>Your style guides</h2>
        <p>Browse outfits from all four seasons using pieces you own, or open the original guides at full size.</p>
        <button className="primary-button browse-guide-outfits" onClick={browseGuideOutfits}>Browse guide outfits <ArrowRight size={16}/></button>
        <div className="source-guides">{Object.entries(sourceInfo).map(([key, source]) => <SourceGuideCard key={key} source={source}/>)}</div>
      </>}
      {modal === 'about' && <><h2>Your clothes.<br/><em>New possibilities.</em></h2><p>Fit Picker is a personal outfit studio built around your three seasonal style guides. Choose an occasion, explore combinations, or make one of your own.</p><p>The 2D outfit uses realistic garment cutouts to show your selected combination. These are generated representations, rather than photographs of your exact items. The 3D fitting preview uses a generic body and fitted garment templates; neither view predicts sizing or fabric fit.</p><p>Saved looks are stored on this device’s browser. The prototype does not sync across devices.</p><button className="primary-button" onClick={() => openModal('sources')}>See the source guides <ArrowRight size={16}/></button></>}
    </dialog>
  </div>
}
