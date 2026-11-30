import type { Outfit, Garment } from '../types'
import { garments as baseGarments } from '../data/wardrobe'
import LookPieces from './LookPieces'
import { outfitPhoto } from '../lib/outfit-photos'
import { outfitSummary } from '../lib/outfit-appearance'
import { useDeferredImage } from '../lib/use-deferred-image'
import { useImageFailure } from '../lib/use-image-failure'

/** Every new combination can be previewed directly from its exact garment photos. */
export default function OutfitPreview({ outfit, garments = baseGarments, priority = false, showFallback = true }: { outfit: Outfit; garments?: Garment[]; priority?: boolean; showFallback?: boolean }) {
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
    sizes={priority ? "(max-width: 700px) calc(100vw - 38px), 520px" : "(max-width: 700px) calc(100vw - 38px), (max-width: 960px) calc((100vw - 150px) / 2), (max-width: 1190px) calc((100vw - 280px) / 3), (max-width: 1600px) calc((100vw - 350px) / 3), 430px"}
    width={photo.width}
    height={photo.height}
    alt={`${outfit.name}: ${summary}. Generated styling illustration.`}
    loading={priority ? 'eager' : 'lazy'}
    decoding="async"
    onError={fail}
  />
  if (!showFallback) return null
  return <div className="outfit-photo-fallback" role="group" aria-label={`${outfit.name}: ${summary}`}>
    <LookPieces selection={outfit.items} garments={garments}/>
  </div>
}
