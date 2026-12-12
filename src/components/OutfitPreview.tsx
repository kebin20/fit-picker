import type { Outfit, Garment } from '../types'
import { garments as baseGarments } from '../data/wardrobe'
import LookPieces from './LookPieces'
import { outfitPhoto } from '../lib/outfit-photos'
import { outfitSummary } from '../lib/outfit-appearance'
import { useDeferredImage } from '../lib/use-deferred-image'
import { useImageFailure } from '../lib/use-image-failure'

type PhotoLayout = 'card' | 'featured' | 'detail'
function photoSizes(layout: PhotoLayout, aspect: number) {
  // A contained portrait occupies height × aspect, not the full width of its
  // image element. Keep these fixed-height bounds aligned with styles.css.
  if (layout === 'detail') return `min(520px, calc(clamp(220px, 44dvh, 410px) * ${aspect}))`
  if (layout === 'featured') return `(max-width: 700px) min(calc(100vw - 38px), calc(clamp(280px, 85vw, 460px) * ${aspect})), (max-width: 960px) calc((100vw - 126px) * 0.53), (max-width: 1190px) calc((100vw - 240px) * 0.53), min(817px, calc((100vw - 304px) * 0.53))`
  return '(max-width: 700px) calc(100vw - 38px), (max-width: 960px) calc((100vw - 150px) / 2), (max-width: 1190px) calc((100vw - 280px) / 3), (max-width: 1600px) calc((100vw - 350px) / 3), 430px'
}

/** Every new combination can be previewed directly from its exact garment photos. */
export default function OutfitPreview({ outfit, garments = baseGarments, priority = false, layout = 'card', showFallback = true }: { outfit: Outfit; garments?: Garment[]; priority?: boolean; layout?: PhotoLayout; showFallback?: boolean }) {
  const photo = outfitPhoto(outfit, garments)
  const {failed,fail} = useImageFailure(photo?.src)
  const summary = outfitSummary(outfit, garments)
  const { ref, ready } = useDeferredImage(priority ? undefined : photo?.src)
  if (photo && !failed) return <img
    key={photo.src}
    className="outfit-photograph"
    ref={ref}
    src={(priority || ready) ? photo.src : undefined}
    srcSet={(priority || ready) ? photo.srcSet : undefined}
    sizes={photoSizes(layout, photo.width / photo.height)}
    width={photo.width}
    height={photo.height}
    alt={`${outfit.name}: ${summary}. Generated styling illustration.`}
    loading={priority ? 'eager' : 'lazy'}
    fetchPriority={priority && layout === 'featured' ? 'high' : undefined}
    decoding="async"
    onError={fail}
  />
  if (!showFallback) return null
  return <div className="outfit-photo-fallback" role="group" aria-label={`${outfit.name}: ${summary}`}>
    <LookPieces selection={outfit.items} garments={garments}/>
  </div>
}
