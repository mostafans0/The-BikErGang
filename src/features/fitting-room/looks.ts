// Ready-made reference outfits for the fitting room ("Ready-made looks").
// Applying one replaces only the slots it defines (gloves / protection stay),
// wears each product in its first colourway unless one is named, and sizes it
// to the avatar. Products missing from the wardrobe are skipped.
import type { Slot } from './types'

export type LookPiece = { slug: string; color?: string }
export type ReadyLook = { id: string; name: string; pieces: Partial<Record<Slot, LookPiece>> }

export const READY_LOOKS: ReadyLook[] = [
  {
    id: 'adventure-olive',
    name: 'Adventure Olive',
    pieces: {
      helmet: { slug: 'klim-apex-adventure-helmet' },
      jacket: { slug: 'hjc-apex-textile-jacket' },
      pants: { slug: 'agv-apex-riding-trouser' },
      boots: { slug: 'sidi-vantage-touring-boot' },
    },
  },
  {
    id: 'black-touring',
    name: 'Black Touring',
    pieces: {
      helmet: { slug: 'shoei-horizon-full-face-helmet' },
      jacket: { slug: 'bell-vector-textile-jacket' },
      pants: { slug: 'klim-horizon-riding-trouser' },
      boots: { slug: 'held-vector-touring-boot' },
    },
  },
  {
    id: 'leather-sport',
    name: 'Leather Sport',
    pieces: {
      helmet: { slug: 'alpinestars-vantage-full-face-helmet' },
      jacket: { slug: 'rev-it-apex-leather-jacket' },
      pants: { slug: 'scorpion-vantage-riding-trouser' },
      boots: { slug: 'puig-horizon-riding-boot' },
    },
  },
  {
    id: 'sand-urban',
    name: 'Sand Urban',
    pieces: {
      helmet: { slug: 'dainese-circuit-full-face-helmet' },
      jacket: { slug: 'rukka-horizon-textile-jacket' },
      pants: { slug: 'bell-nomad-riding-trouser' },
      boots: { slug: 'rukka-circuit-urban-riding-shoe' },
    },
  },
]
