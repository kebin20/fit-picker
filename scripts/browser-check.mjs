import { chromium, expect } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'
import { capturePage } from './lib/capture-page.mjs'

const screenshotDirectory = process.env.FIT_PICKER_REPORT_DIR || 'test-results/showcase'
const baseURL = process.env.FIT_PICKER_URL || 'http://127.0.0.1:5173/'
await mkdir(screenshotDirectory, { recursive: true })
const browser = await chromium.launch()
const errors = []
const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } })
page.setDefaultTimeout(30000)
page.on('pageerror', error => errors.push(error.message))
const cards = page.locator('.recommendation-section .outfit-card')
const photos = page.locator('.recommendation-section .outfit-photograph')
const seasonFilter = page.getByRole('combobox', { name: 'Season', exact: true })
const selectOccasion = name => page.getByRole('group', { name: 'Outfit recommendation filters' }).getByRole('button', { name, exact: true }).click()
const resultCount = async () => Number.parseInt(await page.locator('.result-count').innerText(), 10)
try {
  await page.goto(baseURL)
  await expect(page.locator('.featured-outfit .outfit-photograph')).toBeVisible()
  await expect(page.locator('.studio-grid, .rendered-mannequin, canvas')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /Right for the occasion/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /Your seasonal Top 10/ })).toBeVisible()
  await expect(page.locator('.recommendation-section>.context-bar')).toHaveCount(1)
  expect(await page.locator('main').evaluate(main => main.querySelector('.top-picks-page').offsetTop < main.querySelector('.context-bar').offsetTop)).toBe(true)
  await seasonFilter.selectOption('Winter')
  await selectOccasion('Outdoors')
  const winterIdeas = await resultCount()
  expect(winterIdeas, 'Winter outdoors should still offer a choice').toBeGreaterThanOrEqual(2)
  expect(winterIdeas, 'The curated winter outdoor edit should be smaller than the previous 24+ results').toBeLessThan(24)
  await expect(cards).toHaveCount(Math.min(winterIdeas, 6))
  await page.locator('.featured-outfit').getByRole('button', { name: 'View outfit' }).click()
  await page.getByRole('button', { name: 'Save look', exact: true }).click()
  await page.getByRole('textbox', { name: 'Look name' }).fill('Browser check outfit')
  await page.getByRole('button', { name: 'Save this look', exact: true }).click()
  await page.getByRole('button', { name: /Saved looks/ }).first().click()
  await expect(page.getByRole('heading', { name: 'Browser check outfit', exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Saved looks/ }).first().click()
  await expect(page.getByRole('heading', { name: 'Browser check outfit', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Delete Browser check outfit' }).click()
  await expect(page.getByRole('heading', { name: 'Your favourites belong here.' })).toBeVisible()

  await page.getByRole('button', { name: 'My wardrobe', exact: true }).first().click()
  await page.getByRole('button', { name: 'Tops', exact: true }).click()
  await page.getByRole('textbox', { name: 'Search wardrobe' }).fill('rust')
  await expect(page.locator('.wardrobe-item')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Rust tee', exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Search wardrobe' }).fill('')
  await expect(page.getByRole('heading', { name: 'Grey sweatshirt', exact: true })).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Show suggested pieces' }).check()
  await expect(page.getByRole('heading', { name: 'Grey sweatshirt', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View style guides', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('.source-guides a')).toHaveCount(3)
  const guideImages = await page.locator('.source-guides img').evaluateAll(async images => Promise.all(images.map(async image => {
    await image.decode()
    return { width: image.naturalWidth, height: image.naturalHeight }
  })))
  if (guideImages.some(image => image.width < 600 || image.height < 400)) throw new Error('A source guide preview did not decode')
  for (const href of await page.locator('.source-guides a').evaluateAll(links => links.map(link => link.href))) {
    const original = await page.request.get(href)
    if (!original.ok() || !original.headers()['content-type']?.includes('image/png')) throw new Error('A full-size original guide link is broken')
  }
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()

  await page.getByRole('button', { name: 'Outfits', exact: true }).first().click()
  await seasonFilter.selectOption('Summer')
  await selectOccasion('Dinner')
  const dinnerLook = cards.first()
  const dinnerName = await dinnerLook.getByRole('heading').innerText()
  await dinnerLook.getByRole('button', { name: 'View outfit', exact: true }).click()
  await expect(page.getByRole('dialog', { name: dinnerName })).toBeVisible()
  await page.keyboard.press('Escape')

  for (const season of ['Autumn', 'Winter', 'Spring', 'Summer']) {
    await seasonFilter.selectOption(season)
    for (const occasion of ['Dinner', 'Date night', 'With friends', 'Outdoors', 'Everyday']) {
      await selectOccasion(occasion)
      const total = await resultCount()
      expect(total, `${season} / ${occasion} should have curated recommendations`).toBeGreaterThan(0)
      await expect(cards).toHaveCount(Math.min(total, 6))
    }
    const total = await resultCount()
    const more = page.getByRole('button', { name: /Show \d+ more looks/ })
    for (let count = 6; count < total; count += 6) {
      await more.click()
      await expect(cards).toHaveCount(Math.min(total, count + 6))
    }
    await expect(more).toHaveCount(0)
    await expect(photos).toHaveCount(total)
    for (const photo of await photos.all()) {
      await photo.scrollIntoViewIfNeeded()
      await expect(photo).toHaveAttribute('src', /outfits/)
    }
    const decoded = await photos.evaluateAll(async images => Promise.all(images.map(async image => {
      image.loading = 'eager'
      await image.decode()
      return { src: image.currentSrc, width: image.naturalWidth, height: image.naturalHeight }
    })))
    if (decoded.some(image => image.width < 300 || image.height < 450)) throw new Error(`Small or broken styling image in ${season}`)
    console.log(`${season}: curated occasion coverage and available styling images verified`)
  }
  await page.getByRole('button', { name: /^From your guides\b/ }).click()
  await expect(photos.first()).toBeVisible()
  await expect(photos).toHaveCount(Math.min(await resultCount(), 6))
  await cards.first().getByRole('button', { name: 'View outfit', exact: true }).click()
  await expect(page.getByRole('dialog').locator('.flat-look')).toBeVisible()
  await page.keyboard.press('Escape')

  const garmentBriefs = JSON.parse(await readFile('docs/artwork/garments/catalogue-briefs.json', 'utf8'))
  const imageSizes = JSON.parse(await readFile('docs/artwork/garments/image-sizes.json', 'utf8'))
  const garmentIds = garmentBriefs.atlases.flatMap(atlas => atlas.cells.filter(cell => cell.id).map(cell => ({id:cell.id,src:imageSizes.find(image=>image.id===cell.id)?.file || `/garments/${cell.id}.webp`})))
  const garmentSizes = await page.evaluate(async ids => Promise.all(ids.map(async ({id,src}) => {
    const image = new Image()
    image.src = src
    await image.decode()
    return { id, width: image.naturalWidth, height: image.naturalHeight }
  })), garmentIds)
  if (garmentSizes.length !== 51 || garmentSizes.some(image => image.width < 100 || image.height < 100)) throw new Error('Missing or low-resolution garment photo')
  console.log('All 51 photographic garment assets decoded')

  // Restore the clean default for comparable, reproducible mockups.
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.locator('.featured-outfit')).toBeVisible()
  for (const [name, width, height] of [['desktop', 1440, 1080], ['tablet', 820, 1180], ['mobile', 390, 844]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.waitForTimeout(350)
    for (const photo of await page.locator('.outfit-photograph').all()) {
      await photo.scrollIntoViewIfNeeded()
      await expect(photo).toHaveAttribute('src', /outfits/)
      await photo.evaluate(image => image.decode())
    }
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    if (overflow) throw new Error(`Horizontal overflow at ${width}px`)
    await capturePage(page, `${screenshotDirectory}/${name}.png`)
    console.log(`${name}: ${width}×${height}, no horizontal overflow, mockup captured`)
  }
  for (const width of [360, 700, 701, 768, 960, 1024, 1920]) {
    await page.setViewportSize({ width, height: 1000 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    if (overflow) throw new Error(`Horizontal overflow at breakpoint ${width}px`)
  }
  await page.setViewportSize({ width: 833, height: 900 })
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'My wardrobe', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Search wardrobe' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Outfits', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'My wardrobe', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Search wardrobe' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Outfits', exact: true }).click()
  await expect(page.locator('.featured-outfit')).toBeVisible()

  if (errors.length) throw new Error(`Browser errors: ${errors.join('; ')}`)
  console.log('PASS: photo showcase, curated recommendations, saved looks, wardrobe search, source guides and responsive layouts.')
} catch (error) {
  await mkdir('test-results', { recursive: true })
  for (const [index, openPage] of browser.contexts().flatMap(context => context.pages()).entries()) {
    await openPage.screenshot({ path: `test-results/browser-failure-${index}.png`, fullPage: true }).catch(() => {})
  }
  throw error
} finally { await browser.close() }
