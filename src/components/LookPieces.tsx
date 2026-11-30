import type { Garment, Selection } from '../types'
import GarmentArt from './GarmentArt'

export default function LookPieces({ selection, garments }: { selection: Selection; garments: Garment[] }) {
  const pieces = (['tops', 'layers', 'bottoms', 'shoes'] as const).flatMap(slot => {
    const garment = garments.find(piece => piece.id === selection[slot])
    return garment?.ownership === 'confirmed' ? [garment] : []
  })

  return <div className="flat-look">{pieces.map(piece =>
    <div key={piece.id}><GarmentArt garment={piece}/><small>{piece.name}</small></div>,
  )}</div>
}
