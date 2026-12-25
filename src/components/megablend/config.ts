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

export type Light = {
  id: string
  name: string
  /** colour of fog in this light, 0 to 255 */
  fog: [number, number, number]
}

export type Place = {
  id: string
  name: string
  country: string
  lights: Light[]
  /** depth: 1024 wide, for the meshes and the pointer. fine: 2048 wide, for depth colours and fog, loaded when those are on. */
  files: { picture: string; small: string; depth: string; fine: string }
  /** depth in metres = depthScale / (16-bit value / 65535), 0 is sky */
  depthScale: number
  /** ends of the depth palette, metres */
  depthRange: [number, number]
  start: number
  points: Point[]
}

export const thumbUrl = (id: string) => `${MEDIA_URL}/${id}/thumb.webp`
