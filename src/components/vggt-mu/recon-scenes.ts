/** The recorded runs in public/projects/vggt-mu/recon/, kept apart from the player so pages can list them without loading three.js. */
export const RECON_SCENES = [
  { id: 'courtyard', label: 'Courtyard', sub: '38' },
  { id: 'terrace', label: 'Terrace', sub: '23' },
  { id: 'relief', label: 'Relief', sub: '31' },
  { id: 'delivery_area', label: 'Delivery area', sub: '44' },
  { id: 'facade', label: 'Facade', sub: '76' },
  { id: 'kings', label: "King's College", sub: '1,220' },
] as const
export type ReconSceneId = (typeof RECON_SCENES)[number]['id']
