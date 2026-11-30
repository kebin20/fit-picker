import { chromium, expect, webkit } from '@playwright/test'

const url = process.env.FIT_PICKER_URL || 'http://127.0.0.1:5175/'
const firstOutfit = {
  Autumn: 'styled-autumn-edit02-06',
  Winter: 'styled-winter-03',
  Spring: 'styled-spring-03',
  Summer: 'styled-summer-edit02-01',
}

for (const [engine, width, height] of [[webkit, 320, 568], [webkit, 390, 844], [chromium, 545, 738], [chromium, 820, 1180], [chromium, 1280, 800]]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url)
    const mobile = width <= 700
    const nav = page.getByRole('navigation', { name: mobile ? 'Mobile navigation' : 'Main navigation' })
    const tab = nav.getByRole('button', { name: 'Outfits', exact: true })
    const cards = page.locator('.top-picks-page .outfit-card')
    const seasons = page.getByRole('group', { name: 'Top 10 season' })

    // Studio filters do not narrow the seasonal selection.
    const studioSeason = page.getByRole('combobox', { name: 'Season', exact: true })
    await studioSeason.selectOption('Autumn')
    await page.getByRole('combobox', { name: 'First piece', exact: true }).selectOption('navy-bomber')
    await page.getByLabel('Temperature °C').fill('0')
    await nav.getByRole('button', { name: 'My wardrobe', exact: true }).click()
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
    await expect(nav.getByRole('button')).toHaveCount(3)
    if (mobile) {
      const targets = await nav.getByRole('button').evaluateAll(buttons => buttons.map(button => {
        const box = button.getBoundingClientRect()
        const label = button.querySelector('span').getBoundingClientRect()
        return label.height <= parseFloat(getComputedStyle(button).lineHeight) + 1 && box.width >= 44 && box.height >= 44 && label.left >= box.left - 1 && label.right <= box.right + 1 && box.right <= innerWidth
      }))
      expect(targets.every(Boolean), 'navigation labels and tap targets').toBe(true)
    }
    for (const [season, first] of Object.entries(firstOutfit)) {
      const button = seasons.getByRole('button', { name: season, exact: true })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      if (season === 'Autumn') {
        await expect(cards).toHaveCount(1)
        await page.getByRole('button', { name: 'See 9 more Autumn picks' }).click()
      }
      await expect(cards).toHaveCount(10)
      await expect(cards.first()).toHaveAttribute('data-outfit-id', first)
      await expect(cards.locator('.outfit-reason')).toHaveCount(10)
      await expect(cards.locator('.look-number')).toHaveText(['01','02','03','04','05','06','07','08','09','10'])
      await cards.first().locator('img').scrollIntoViewIfNeeded()
      await expect(cards.first().locator('img')).toHaveAttribute('src', /\/outfits\//)
      await cards.first().locator('img').evaluate(image => image.decode())
    }

    // At the end of the list, the footer and the last card are reachable
    // above the fixed phone navigation.
    await page.locator('.footer').scrollIntoViewIfNeeded()
    if (mobile) {
      expect(await page.evaluate(() => document.querySelector('.footer button').getBoundingClientRect().bottom <= document.querySelector('.mobile-nav').getBoundingClientRect().top)).toBe(true)
    }
    const lastOutfit = await cards.last().getAttribute('data-outfit-id')
    await cards.last().getByRole('button', { name: 'Hide suggestion' }).click()
    await expect(cards).toHaveCount(10)
    await expect(cards.last()).not.toHaveAttribute('data-outfit-id', lastOutfit)
    await page.getByRole('button', { name: 'Restore hidden suggestions (1)' }).click()
    const winner = cards.first()
    const title = await winner.locator('h3').innerText()
    await winner.getByRole('button', { name: 'View outfit' }).click()
    const dialog = page.getByRole('dialog', { name: title })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.look-detail-photo img')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(studioSeason).toHaveValue('Autumn')
    await expect(page.getByLabel('Temperature °C')).toHaveValue('0')
    await expect(page.getByRole('combobox', { name: 'First piece', exact: true })).toHaveValue('navy-bomber')

    await nav.getByRole('button', { name: 'My wardrobe', exact: true }).click()
    await page.locator('.wardrobe-item[data-garment-id="navy-shirt"]').getByRole('button', { name: 'In laundry / unavailable' }).click()
    await tab.click()
    await expect(seasons.getByRole('button', { name: 'Summer' })).toHaveAttribute('aria-pressed', 'true')
    await expect(cards).toHaveCount(10)
    await expect(cards.locator('[title="Navy short-sleeve shirt"]')).toHaveCount(0)
    const hidden = await cards.first().getAttribute('data-outfit-id')
    await cards.first().getByRole('button', { name: 'Hide suggestion' }).click()
    await expect(page.locator(`.top-picks-page [data-outfit-id="${hidden}"]`)).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(errors).toEqual([])
    console.log(`PASS Top 10 on ${engine.name()} ${width}×${height}: four seasons, photo, rank, try-on, independent filters, hide, laundry and navigation.`)
  } finally {
    await browser.close()
  }
}
