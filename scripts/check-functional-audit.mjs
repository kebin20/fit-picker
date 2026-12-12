import {chromium, expect} from '@playwright/test'
import {mkdir, writeFile} from 'node:fs/promises'

const url=process.env.FIT_PICKER_URL||'http://127.0.0.1:5174/'
const personalKey='fit-picker:personal:v1', savedKey='fit-picker:saved:v1'
const empty={locks:[],unavailable:[],history:[],pinned:[],hidden:[],edits:[],temperature:'',rain:false}
const custom={id:'custom-audit-top',name:'Audit cotton top',category:'tops',style:'tee',color:'#526149',colorName:'Olive',seasons:['Autumn','Winter','Spring','Summer'],source:'ss',ownership:'confirmed'}
const combinationA={tops:custom.id,bottoms:'grey-slacks',shoes:'adidas-black'}
const combinationB={tops:'white-tee',bottoms:'olive-wide',shoes:'converse-black'}
const saved=(id,name,items)=>({id,name,items,saved:'2026-11-16T00:00:00Z'})
const browser=await chromium.launch(), results=[]
async function check(name,run,seed={personal:{...empty},saved:[]},viewport={width:390,height:844}){
 if(process.env.AUDIT_CASE&&!name.includes(process.env.AUDIT_CASE))return
 const context=await browser.newContext({viewport,reducedMotion:'reduce'})
 const page=await context.newPage(), errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(({personalKey,savedKey,seed})=>{if(!sessionStorage.getItem('audit-seeded')){localStorage.setItem(personalKey,JSON.stringify(seed.personal));localStorage.setItem(savedKey,JSON.stringify(seed.saved));sessionStorage.setItem('audit-seeded','1')}},{personalKey,savedKey,seed})
 const nav=name=>page.getByRole('navigation',{name:viewport.width>=1100?'Main navigation':'Mobile navigation'}).getByRole('button',{name,exact:true}).click()
 try{await page.goto(url);await run({page,nav,context});expect(errors).toEqual([]);results.push({name,passed:true});console.log(`PASS ${name}`)}
 catch(error){await page.screenshot({path:`test-results/functional-${name.replaceAll(' ','-')}.png`,fullPage:true});throw error}
 finally{await context.close()}
}
const read=page=>page.evaluate(({personalKey,savedKey})=>({personal:JSON.parse(localStorage.getItem(personalKey)),saved:JSON.parse(localStorage.getItem(savedKey))}),{personalKey,savedKey})
const uploadBackup=(page,backup)=>page.getByLabel('Import backup',{exact:true}).setInputFiles({name:'audit.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))})
try{
 await check('editor keyboard and focus return',async({page,nav})=>{
  await nav('My wardrobe')
  const opener=page.locator('[data-garment-id="black-tee"]').getByRole('button',{name:'Edit piece',exact:true})
  await opener.click();const editor=page.getByRole('dialog',{name:'Edit garment',exact:true})
  await expect(editor.getByLabel('Name',{exact:true})).toBeFocused()
  expect(await page.locator('.main-shell').evaluate(e=>e.inert)).toBe(true)
  expect(await page.evaluate(()=>document.body.style.position)).toBe('fixed')
  const previousY=await page.evaluate(()=>-Number.parseFloat(document.body.style.top))
  await editor.getByRole('button',{name:'Close garment editor'}).focus();await page.keyboard.press('Shift+Tab')
  await expect(editor.getByRole('button',{name:'Save garment',exact:true})).toBeFocused()
  await page.keyboard.press('Tab');await expect(editor.getByRole('button',{name:'Close garment editor'})).toBeFocused()
  await page.keyboard.press('Escape');await expect(editor).toHaveCount(0);await expect(opener).toBeFocused()
  expect(await page.locator('.main-shell').evaluate(e=>e.inert)).toBe(false)
  expect(await page.evaluate(()=>document.body.style.position)).toBe('')
  expect(Math.abs(await page.evaluate(()=>scrollY)-previousY)).toBeLessThan(2)
  await nav('Saved looks');expect(await page.evaluate(()=>scrollY)).toBe(0);await expect(page.locator('h1')).toBeFocused()
  await page.locator('footer').scrollIntoViewIfNeeded();await nav('Saved looks');expect(await page.evaluate(()=>scrollY)).toBe(0)
 })
 await check('native dialog focus and scroll return',async({page})=>{
  const opener=page.locator('.featured-outfit').getByRole('button',{name:'View outfit',exact:true});await opener.click()
  await page.getByRole('button',{name:'Save look',exact:true}).click()
  await expect(page.getByLabel('Look name',{exact:true})).toBeFocused()
  const y=await page.evaluate(()=>-Number.parseFloat(document.body.style.top))
  await page.getByRole('button',{name:'Close dialog',exact:true}).click()
  await expect(opener).toBeFocused();expect(Math.abs(await page.evaluate(()=>scrollY)-y)).toBeLessThan(2)
 })
 await check('desktop inspiration navigation',async({page,nav})=>{
  await nav('Saved looks');await page.getByRole('button',{name:'Browse outfits',exact:true}).click()
  const library = page.getByRole('region',{name:'Outfit library',exact:true})
  await expect(library).toBeFocused()
  await expect.poll(()=>library.evaluate(e=>Math.abs(e.getBoundingClientRect().top))).toBeLessThan(40)
 },undefined,{width:1176,height:826})
 await check('saved dedup and restore transaction',async({page,nav})=>{
  await nav('Saved looks');const card=name=>page.locator('.saved-card').filter({has:page.getByRole('heading',{name,exact:true})})
  await card('Look A').getByRole('button',{name:'Edit saved look',exact:true}).click()
  await page.getByLabel('Look name',{exact:true}).fill('Look A renamed')
  await page.getByRole('button',{name:'Save this look',exact:true}).click()
  await expect(card('Look A renamed')).toBeVisible()
  let state=await read(page)
  expect(state.saved).toHaveLength(3)
  expect(state.saved.find(s=>s.id==='look-a')).toMatchObject({name:'Look A renamed',items:combinationA})
  await card('Look C').getByRole('button',{name:'Delete Look C',exact:true}).click()
  await expect(page.getByRole('button',{name:'Undo delete',exact:true})).toBeVisible()
  const backup={version:1,personal:{...empty,draft:combinationB},saved:[saved('restored','Restored look',combinationB)]}
  await uploadBackup(page,{...backup,saved:[...backup.saved,...backup.saved]});await expect(page.getByRole('status')).toContainText('Duplicate saved look IDs');expect((await read(page)).saved[0].id).toBe('look-a')
  await uploadBackup(page,backup);await page.getByRole('button',{name:'Replace with this backup',exact:true}).click()
  await expect(page.getByRole('button',{name:'Undo delete',exact:true})).toHaveCount(0);await expect(page.locator('.saved-card')).toHaveCount(1)
  await nav('Outfits')
  await page.locator('.featured-outfit').getByRole('button',{name:'View outfit',exact:true}).click()
  await page.getByRole('button',{name:'Save look',exact:true}).click()
  await page.getByLabel('Look name',{exact:true}).fill('After restore')
  await page.getByRole('button',{name:'Save this look',exact:true}).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  state=await read(page);expect(state.personal.edits).toEqual([]);expect(state.saved).toHaveLength(2);expect(state.saved.some(s=>['look-a','look-b','look-c'].includes(s.id))).toBe(false)
 },{personal:{...empty,edits:[custom],draft:combinationA},saved:[saved('look-a','Look A',combinationA),saved('look-b','Look B',combinationB),saved('look-c','Look C',{tops:custom.id,bottoms:'beige-shorts',shoes:'skechers-taupe'})]})
 await check('failed undo actions allow retry',async({page,nav})=>{
  await nav('Saved looks')
  await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===window.auditFailedKey)throw Error('Storage test quota exceeded');return original.call(this,k,v)}})
  const fail=key=>page.evaluate(key=>{window.auditFailedKey=key},key)
  const undoDelete=page.getByRole('button',{name:'Undo delete',exact:true}),undoRestore=page.getByRole('button',{name:'Undo restore',exact:true})
  await page.getByRole('button',{name:'Delete Original look',exact:true}).click()
  await expect(undoDelete).toBeVisible()
  await fail(savedKey);await undoDelete.click();await expect(page.locator('.toast')).toContainText('could not save the look')
  await expect(undoDelete).toBeVisible();expect((await read(page)).saved).toHaveLength(0)
  await fail(null);await undoDelete.click();await expect(undoDelete).toHaveCount(0);await expect(page.getByRole('heading',{name:'Original look',exact:true})).toBeVisible()
  const backup={version:1,personal:{...empty,draft:{tops:'rust-tee',bottoms:'beige-trousers',shoes:'adidas-striped'}},saved:[saved('replacement','Imported look',{tops:'rust-tee',bottoms:'beige-trousers',shoes:'adidas-striped'})]}
  await uploadBackup(page,backup)
  const replace=page.getByRole('button',{name:'Replace with this backup',exact:true})
  await fail(personalKey);await replace.click();await expect(page.locator('.toast')).toContainText('Could not restore')
  await expect(replace).toBeVisible();await expect(undoRestore).toHaveCount(0);expect((await read(page)).saved[0].id).toBe('original')
  await fail(null);await replace.click();await expect(undoRestore).toBeVisible();expect((await read(page)).saved[0].id).toBe('replacement')
  await fail(savedKey);await undoRestore.click();await expect(page.locator('.toast')).toContainText('Could not undo')
  await expect(undoRestore).toBeVisible();expect((await read(page)).saved[0].id).toBe('replacement');expect((await read(page)).personal.draft.tops).toBe('rust-tee')
  await fail(null);await undoRestore.click();await expect(undoRestore).toHaveCount(0);expect((await read(page)).saved[0].id).toBe('original');expect((await read(page)).personal.draft).toEqual(combinationB)
 },{personal:{...empty,draft:combinationB},saved:[saved('original','Original look',combinationB)]})
 await check('latest backup selection wins',async({page,nav})=>{
  await nav('Saved looks')
  await page.evaluate(()=>{
   const readText = File.prototype.text
   File.prototype.text = async function () {
    const contents = await readText.call(this)
    if (this.name === 'older.json') {
     await new Promise(resolve => { window.finishOlderBackupRead = resolve })
    }
    return contents
   }
  })
  const input = page.getByLabel('Import backup',{exact:true})
  const pickBackup = (name, looks) => input.setInputFiles({
   name, mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({version:1,personal:empty,saved:looks})),
  })
  await pickBackup('older.json',[saved('older','Older look',combinationB)])
  await expect.poll(()=>page.evaluate(()=>typeof window.finishOlderBackupRead)).toBe('function')
  await pickBackup('newer.json',[])
  await expect(page.getByText('Restore 0 saved looks', { exact:false })).toBeVisible()
  await page.evaluate(async ()=>{
   window.finishOlderBackupRead()
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })
  await expect(page.getByText('Restore 0 saved looks', { exact:false })).toBeVisible()
  await expect(page.getByText('Restore 1 saved looks', { exact:false })).toHaveCount(0)
 })
 const unreadable = {...empty,unavailable:['navy-shirt'],history:[{date:'invalid',items:combinationB}],edits:[custom]}
 const recoveryLook = saved('custom-recovery','Custom recovery look',combinationA)
 await check('unreadable settings survive changes and restore undo',async({page,nav})=>{
  const raw = () => page.evaluate(key=>localStorage.getItem(key),personalKey)
  await expect(page.getByRole('alert')).toContainText('Stored wardrobe settings could not be read')
  await page.getByLabel('Season',{exact:true}).selectOption('Winter')
  expect(await raw()).toBe(JSON.stringify(unreadable))
  await nav('Saved looks')
  await expect(page.getByRole('heading',{name:'Custom recovery look',exact:true})).toBeVisible()
  const [download] = await Promise.all([
   page.waitForEvent('download'),
   page.getByRole('button',{name:'Export recovery data',exact:true}).click(),
  ])
  const stream = await download.createReadStream()
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  const recoveryData = JSON.parse(Buffer.concat(chunks).toString())
  expect(recoveryData.unreadablePersonal).toBe(JSON.stringify(unreadable))
  expect(recoveryData.saved).toEqual([recoveryLook])
  await uploadBackup(page,{version:1,personal:{...empty,unavailable:['rust-tee']},saved:[]})
  await page.getByRole('button',{name:'Replace with this backup',exact:true}).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect((await read(page)).personal.unavailable).toEqual(['rust-tee'])
  await page.getByRole('button',{name:'Undo restore',exact:true}).click()
  await expect(page.getByRole('alert')).toContainText('Stored wardrobe settings could not be read')
  expect(await raw()).toBe(JSON.stringify(unreadable))
  expect((await read(page)).saved).toEqual([recoveryLook])
  await page.reload()
  expect(await raw()).toBe(JSON.stringify(unreadable))
  await nav('Saved looks')
  await expect(page.getByRole('heading',{name:'Custom recovery look',exact:true})).toBeVisible()
 },{personal:unreadable,saved:[recoveryLook]})
 await check('photo-less custom pieces never request stock photos',async({page,nav})=>{
  const fakePhoto = `/garments/${custom.id}.webp`
  const requests = []
  await page.route(`**${fakePhoto}`, route => {
   requests.push(route.request().url())
   return route.abort()
  })
  await nav('My wardrobe')
  const item = page.locator(`[data-garment-id="${custom.id}"]`)
  await item.scrollIntoViewIfNeeded()
  await expect(item.getByText('No photo added',{exact:true})).toBeVisible()
  await nav('Saved looks')
  await page.getByRole('button',{name:'Keep offline',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('Outfit photos saved for offline use.')
  expect(requests).toHaveLength(0)
 },{personal:{...empty,edits:[custom]},saved:[recoveryLook]})
 await check('saving a suggested garment confirms it immediately',async({page,nav})=>{
  await nav('My wardrobe')
  await page.getByRole('checkbox',{name:'Show suggested pieces'}).check()
  const piece = page.locator('.wardrobe-item').filter({hasText:'Suggested · not confirmed'}).first()
  const id = await piece.getAttribute('data-garment-id')
  await piece.getByRole('button',{name:'Edit piece'}).click()
  await page.getByRole('button',{name:'Save garment',exact:true}).click()
  await page.getByRole('checkbox',{name:'Show suggested pieces'}).uncheck()
  await expect(page.locator(`[data-garment-id="${id}"]`)).toBeVisible()
  expect((await read(page)).personal.edits.find(edit=>edit.id===id)?.ownership).toBe('confirmed')
 })
 await check('stale tabs preserve unrelated wardrobe and saved changes',async({page,nav,context})=>{
  const second = await context.newPage()
  await second.addInitScript(() => window.addEventListener('storage', event => {
   if (window.skipWardrobeUpdates) event.stopImmediatePropagation()
  }, { capture: true }))
  await second.goto(url)
  await second.evaluate(() => { window.skipWardrobeUpdates = true })
  await nav('My wardrobe')
  const item = page.locator('[data-garment-id="rust-tee"]')
  await item.getByRole('button',{name:'In laundry / unavailable'}).click()
  await expect(item.getByRole('button',{name:'Mark available'})).toBeVisible()
  await second.getByLabel('Season',{exact:true}).selectOption('Winter')
  await expect.poll(async()=> (await read(page)).personal).toMatchObject({season:'Winter',unavailable:['rust-tee']})
  await nav('Outfits')
  await expect(page.getByLabel('Season',{exact:true})).toHaveValue('Winter')

  await nav('Saved looks')
  const secondNav = second.getByRole('navigation',{name:'Mobile navigation'})
  await secondNav.getByRole('button',{name:'Saved looks',exact:true}).click()
  await page.getByRole('button',{name:'Pin for this week',exact:true}).first().click()
  await expect(page.getByRole('button',{name:'Pin for this week',exact:true}).first()).toHaveAttribute('aria-pressed','true')
  await second.getByRole('button',{name:'Edit saved look',exact:true}).first().click()
  await second.getByLabel('Look name',{exact:true}).fill('Renamed from the stale tab')
  await second.getByRole('button',{name:'Save this look',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Renamed from the stale tab'})).toBeVisible()
  const data = await read(page)
  expect(data.saved[0]).toMatchObject({id:'first',name:'Renamed from the stale tab',rotationWeek:expect.any(String)})

  // A stale name is different from an unrelated weekly pin. Keep the new
  // name and let the person in the second tab review the conflict.
  const edit = tab => tab.getByRole('button',{name:'Edit saved look',exact:true}).click()
  const rename = async (tab, name) => {
   await tab.getByLabel('Look name',{exact:true}).fill(name)
   await tab.getByRole('button',{name:'Save this look',exact:true}).click()
  }
  await edit(second)
  await edit(page)
  await rename(page,'Newest name')
  await expect(page.getByRole('heading',{name:'Newest name'})).toBeVisible()
  await rename(second,'Older name')
  await expect(second.getByRole('dialog').getByRole('alert')).toContainText('changed in another tab')
  await second.keyboard.press('Escape')
  expect((await read(page)).saved[0].name).toBe('Newest name')

  const backup = {version:1,personal:empty,saved:[saved('second','Imported look',combinationB)]}
  await uploadBackup(page,backup)
  const replace = page.getByRole('button',{name:'Replace with this backup',exact:true})
  await expect(replace).toBeVisible()
  await second.getByRole('button',{name:'Pin for this week',exact:true}).click()
  await expect.poll(async()=> (await read(page)).saved[0].rotationWeek).toBeUndefined()
  await replace.click()
  await expect(page.locator('.toast')).toContainText('changed after this preview')
  expect((await read(page)).saved[0].name).toBe('Newest name')

  // A later write must survive an undo of a full-store restore.
  await uploadBackup(page,backup)
  await replace.click()
  await expect(page.getByRole('button',{name:'Undo restore',exact:true})).toBeVisible()
  await secondNav.getByRole('button',{name:'Outfits',exact:true}).click()
  await second.getByLabel('Season',{exact:true}).selectOption('Spring')
  await expect.poll(async()=> (await read(page)).personal.season).toBe('Spring')
  await page.getByRole('button',{name:'Undo restore',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('newer changes were kept')
  await expect(page.getByRole('heading',{name:'Imported look'})).toBeVisible()
  expect((await read(page)).personal.season).toBe('Spring')
 },{personal:empty,saved:[saved('first','Original look',combinationB)]})

 await check('fast filter changes work while another write holds the lock',async({page})=>{
  await page.evaluate(()=>new Promise(acquired=>{
   void navigator.locks.request('fit-picker:wardrobe',()=>new Promise(release=>{
    window.releaseTestLock=release
    acquired()
   }))
  }))
  try {
   await page.getByLabel('Season',{exact:true}).selectOption('Winter')
   await page.getByRole('button',{name:'Dinner',exact:true}).click()
   const temperature = page.getByLabel('Temperature °C')
   await temperature.pressSequentially('12')
   await expect(page.locator('.active-outfit-filters p')).toHaveText('Winter · Dinner · 12 °C')
   expect((await read(page)).personal.temperature).toBe('')
  } finally {
   await page.evaluate(()=>window.releaseTestLock())
  }
  await expect.poll(async () => (await read(page)).personal).toMatchObject({season:'Winter',occasion:'Dinner',temperature:'12'})
 })

 const rainShell = { ...custom, id:'custom-test-rain', name:'Test rain shell', category:'layers', style:'raincoat', seasons:['Autumn'] }
 await check('rain pauses when unavailable and active filters clear together',async({page,nav})=>{
  const rain = page.getByRole('checkbox',{name:/Rain — require/})
  await expect(rain).toBeEnabled()
  await rain.check()
  await page.getByLabel('Season',{exact:true}).selectOption('Winter')
  await expect(rain).toBeDisabled()
  await expect(rain).not.toBeChecked()
  await expect(page.getByText(/Rain filter paused/)).toBeVisible()
  await expect(page.locator('.recommendation-section .outfit-card').first()).toBeVisible()
  await page.getByLabel('Season',{exact:true}).selectOption('Autumn')
  await expect(rain).toBeChecked()
  await nav('My wardrobe')
  await page.getByRole('button',{name:'Outerwear',exact:true}).click()
  await page.locator('[data-garment-id="custom-test-rain"]').getByRole('button',{name:'In laundry / unavailable'}).click()
  await nav('Outfits')
  await expect(rain).toBeDisabled()
  await expect(page.getByText(/Rain filter paused/)).toBeVisible()
  await page.getByRole('button',{name:'Dinner',exact:true}).click()
  await page.getByLabel('First piece',{exact:true}).selectOption('navy-bomber')
  await page.getByLabel('Temperature °C').fill('12')
  await expect(page.locator('.active-outfit-filters p')).toContainText('Autumn · Dinner · Navy bomber · 12 °C')
  await page.getByRole('button',{name:'Clear filters',exact:true}).click()
  await expect(page.locator('.active-outfit-filters p')).toHaveText('Autumn · All occasions')
  await expect(page.getByLabel('Temperature °C')).toHaveValue('')
  await expect(page.getByLabel('First piece',{exact:true})).toHaveValue('')
  await expect(page.getByText(/Rain filter paused/)).toHaveCount(0)
  await expect.poll(async () => (await read(page)).personal).toMatchObject({
   rain:false,temperature:'',allOccasions:true,unavailable:['custom-test-rain'],
  })
  await page.reload()
  await expect(page.getByRole('button',{name:'All occasions',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(page.getByRole('group',{name:'Occasion',exact:true}).locator('[aria-pressed="true"]')).toHaveCount(1)
 },{personal:{...empty,edits:[rainShell]},saved:[]})

 await check('weekly rotation and weather roll over while the tab stays open',async({page,nav})=>{
  // Build a Sunday in the browser's local timezone.
  const time = await page.evaluate(()=>new Date(2026,11,6,23,58).getTime())
  await page.clock.install({time})
  await page.reload()
  await page.getByLabel('Temperature °C').fill('12')
  await page.getByRole('checkbox',{name:/Rain — require/}).check()
  await nav('Saved looks')
  const card = page.locator('.saved-card').filter({hasText:'Outfit with history'})
  await expect(card).toContainText('Last worn Today')
  await expect(page.locator('.saved-card').filter({hasText:'Unworn outfit'})).toContainText('Last worn Never')
  await card.getByRole('button',{name:'Pin for this week'}).click()
  await page.getByRole('button',{name:'This week (1)',exact:true}).click()
  await expect(page.locator('.saved-card')).toHaveCount(1)
  await page.reload()
  await nav('Saved looks')
  await page.getByRole('button',{name:'This week (1)',exact:true}).click()
  await expect(page.locator('.saved-card')).toHaveCount(1)
  await page.clock.fastForward(3*60*1000)
  await expect(page.getByText('No outfits pinned this week.',{exact:false})).toBeVisible()
  await page.getByRole('button',{name:'All saved',exact:true}).click()
  await expect(card.getByRole('button',{name:'Pin for this week'})).toHaveAttribute('aria-pressed','false')
  await expect(card).not.toContainText('Last worn Today')
  await nav('Outfits')
  await expect(page.getByLabel('Temperature °C')).toHaveValue('')
  await expect(page.getByRole('checkbox',{name:/Rain — require/})).not.toBeChecked()
 },{personal:{...empty,edits:[rainShell],history:[{date:'2026-12-06',items:combinationB}]},saved:[
  saved('worn','Outfit with history',combinationB),
  saved('unworn','Unworn outfit',{tops:'rust-tee',bottoms:'grey-slacks',shoes:'adidas-black'}),
 ]})
 const today=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 await check('wear history compares slots',async({page})=>{
  await page.locator('.featured-outfit').getByRole('button',{name:'View outfit',exact:true}).click()
  const worn = page.getByRole('button',{name:'Wore this today',exact:true})
  await worn.click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Added to your wear history.')
  await worn.click()
  expect((await read(page)).personal.history).toHaveLength(1)
 },{personal:{...empty,history:[{date:today,items:{shoes:'converse-black',tops:'rust-tee',bottoms:'grey-slacks',layers:'navy-bomber'}}]},saved:[]})
 await check('editor reports storage failure',async({page,nav})=>{
  await nav('My wardrobe');await page.getByRole('button',{name:'Add garment',exact:true}).click();const editor=page.getByRole('dialog',{name:'Add garment',exact:true})
  await editor.getByLabel('Name',{exact:true}).fill('Storage failure test')
  await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.auditStorageFailure&&k==='fit-picker:personal:v1')throw Error('Storage test quota exceeded');return original.call(this,k,v)};window.auditStorageFailure=true})
  await editor.getByRole('button',{name:'Save garment',exact:true}).click();await expect(editor.getByRole('alert')).toHaveText('Storage test quota exceeded');expect((await read(page)).personal.edits).toHaveLength(0)
  await page.evaluate(()=>{window.auditStorageFailure=false});await page.keyboard.press('Escape')
 })
 await check('save dialog reports storage failure',async({page})=>{
  await page.locator('.featured-outfit').getByRole('button',{name:'View outfit',exact:true}).click()
  await page.getByRole('button',{name:'Save look',exact:true}).click()
  await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='fit-picker:saved:v1')throw Error('Storage test quota exceeded');return original.call(this,k,v)}})
  await page.getByRole('button',{name:'Save this look',exact:true}).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('could not save the look')
  expect((await read(page)).saved).toHaveLength(0)
 })
 await check('newest photo wins upload race',async({page,nav})=>{
  await page.evaluate(()=>{const original=window.createImageBitmap.bind(window);let n=0;window.createImageBitmap=async(...args)=>{await new Promise(r=>setTimeout(r,++n===1?700:0));return original(...args)}})
  await nav('My wardrobe');await page.getByRole('button',{name:'Add garment',exact:true}).click()
  const upload=page.getByLabel('Your garment photo');await upload.setInputFiles('public/icon-192.png');await upload.setInputFiles('public/garments/rust-tee.webp')
  await expect.poll(()=>page.locator('.editor-photo').evaluate(img=>img.naturalWidth)).toBe(300)
  const source=await page.locator('.editor-photo').getAttribute('src');await page.waitForTimeout(900)
  await expect(page.locator('.editor-photo')).toHaveAttribute('src',source)
  await upload.setInputFiles('public/icon-192.png');await page.getByRole('button',{name:'Remove photo',exact:true}).click();await page.waitForTimeout(200);await expect(page.locator('.editor-photo')).toHaveCount(0)
 })
 await mkdir('test-results',{recursive:true});await writeFile('test-results/functional-audit.json',JSON.stringify(results,null,2))
 console.log(`PASS ${results.length} isolated functional browser regressions`)
}finally{await browser.close()}
