/* Where the 360° pictures are served from. Set NEXT_PUBLIC_MEGABLEND_URL to move them to file hosting (which must allow CORS). */
export const MEDIA_URL = (process.env.NEXT_PUBLIC_MEGABLEND_URL ?? "/projects/megablend/media").replace(/\/$/, "")

export type PlaceCard = { id: string; name: string; country: string; points: number; lights: number }

export type Point = {
  id: number
  /** metres, x east, y north, z up */
  pos: [number, number, number]
  /** first look: degrees clockwise from north, degrees up, horizontal field of view */
  yaw: number
  pitch: number
  fov: number
  /** height of the ground under the point */
  floor: number
}

export type Light = { id: string; name: string }

export type Place = {
  id: string
  name: string
  country: string
  lights: Light[]
  files: { picture: string; small: string; depth: string }
  /** depth in metres = depthScale / (16-bit value / 65535), 0 is sky */
  depthScale: number
  start: number
  points: Point[]
}

export const thumbUrl = (id: string) => `${MEDIA_URL}/${id}/thumb.webp`
