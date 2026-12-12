import {chromium,webkit,expect} from '@playwright/test'
import sharp from 'sharp'

const url=process.env.FIT_PICKER_URL || 'http://127.0.0.1:5174/'
const results=[]
for(const [engine,launch,profiles] of [
  ['Chromium',chromium,[[320,740,2],[390,844,3],[768,1024,2],[834,1194,2],[1024,768,2],[1440,1000,2]]],
  ['WebKit',webkit,[[390,844,3],[834,1194,2]]],
]) {
  const browser=await launch.launch()
  try {
    for(const [width,height,dpr] of profiles) {
      // Fresh contexts prevent a previously downloaded large candidate from
      // hiding a bad size hint when the viewport subsequently becomes smaller.
      const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:dpr,isMobile:width<1024,hasTouch:width<1024})
      try {
        const page=await context.newPage()
        await page.goto(url)
        const hero=page.locator('.featured-outfit .outfit-photograph')
        await expect(hero).toBeVisible()
        await hero.evaluate(image=>image.decode())
        await expect(hero).toHaveAttribute('fetchpriority','high')
        await expect(page.locator('img[fetchpriority="high"]')).toHaveCount(1)
        const measure=async image=>{
          const stage=await image.evaluate(image=>({src:image.currentSrc,width:image.clientWidth,height:image.clientHeight,fit:getComputedStyle(image).objectFit}))
          const source=await page.request.get(stage.src)
          const metadata=await sharp(await source.body()).metadata()
          expect(stage.fit).toBe('contain')
          const paintedWidth=Math.min(stage.width,stage.height*metadata.width/metadata.height)
          // The library tops out at 1024px; never request a lower resolution
          // than the painted portrait needs when a suitable variant exists.
          expect(metadata.width+.5).toBeGreaterThanOrEqual(Math.min(1024,paintedWidth*dpr))
          return {...stage,sourceWidth:metadata.width,paintedWidth:Math.round(paintedWidth),bytes:(await source.body()).length}
        }
        const featured=await measure(hero)
        if((width===390&&dpr===3)||(width===834&&dpr===2))expect(featured.sourceWidth).toBe(800)
        await page.locator('.featured-outfit').getByRole('button',{name:'View outfit',exact:true}).click()
        const detail=page.locator('.look-detail-photo .outfit-photograph')
        await expect(detail).toBeVisible()
        await detail.evaluate(image=>image.decode())
        expect(await detail.getAttribute('fetchpriority')).not.toBe('high')
        await expect(page.locator('img[fetchpriority="high"]')).toHaveCount(1)
        const dialog=await measure(detail)
        if(width===390&&dpr===3)expect(dialog.sourceWidth).toBe(800)
        results.push({engine,width,height,dpr,featured,dialog})
      } finally {await context.close()}
    }
  } finally {await browser.close()}
}
console.log('PASS contained portrait sizing, high priority limited to featured photo, phone/tablet800px candidates and native-density sharpness:',JSON.stringify(results,null,2))
