/* Where the 360° pictures are served from. Set NEXT_PUBLIC_MEGABLEND_URL to move them to file hosting (which must allow CORS). */
export const MEDIA_URL = (process.env.NEXT_PUBLIC_MEGABLEND_URL ?? "/projects/megablend/media").replace(/\/$/, "")

export type PlaceCard = { id: string; name: string; country: string; points: number; looks: string[] }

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

/** The real 3D model of a place, files in PLACE/3d. A name ending in _s is the smaller version for phones. */
export type Model = {
  pages: number
  /** rows of cells in the picture of the far trees */
  treeRows: number
  /** half the width in metres of the square with open water at z = 0, where there is some */
  river?: number
  /** where the 360° picture of hills and sky was taken from */
  center: [number, number, number]
  /** yaw: from which side the camera looks, degrees clockwise from north; pitch: from how far above */
  start: { target: [number, number, number]; yaw: number; pitch: number; dist: number }
  limits: {
    /** the point looked at stays in here */
    box: [[number, number, number], [number, number, number]]
    /** sides the building is finished on */
    sides: [number, number]
    dist: [number, number]
    /** lowest height of the camera */
    low: number
  }
  fly: { start: [number, number, number]; yaw: number }
  /** cells a flying camera may enter, one bit each in free.bin */
  free: { origin: [number, number, number]; cell: number; size: [number, number, number] }
  /** bytes */
  files: Record<string, number>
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
  model?: Model
}

export const thumbUrl = (id: string) => `${MEDIA_URL}/${id}/thumb.webp`
