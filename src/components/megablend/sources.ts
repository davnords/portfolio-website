/** What the scenes were built from, credited as their sources ask. */
const OSM = { text: "Plan adapted from © OpenStreetMap contributors, ODbL 1.0", url: "https://www.openstreetmap.org/copyright" }

/** For places whose 3D model can be loaded: the model contains data taken from the map. */
const MODEL = { text: "The 3D model contains plan data from OpenStreetMap, available under the Open Database License (ODbL) 1.0", url: "https://opendatacommons.org/licenses/odbl/1-0/" }
const POLYHAVEN = { text: "Stone, plaster, bark and tree textures and sky: Poly Haven, CC0 1.0", url: "https://polyhaven.com/license" }
const LEAVES = { text: "Leaf textures: ambientCG, CC0 1.0", url: "https://docs.ambientcg.com/license/" }

export const SOURCES: { place: string; credits: { text: string; url?: string }[] }[] = [
  {
    place: "Beiteddine Palace",
    credits: [
      OSM,
      MODEL,
      { text: "Terrain: SRTM, NASA, public domain" },
      POLYHAVEN,
      LEAVES,
    ],
  },
  {
    place: "Painted Mosque, Tetovo",
    credits: [
      OSM,
      MODEL,
      {
        text: "Terrain Tiles: SRTM courtesy of the U.S. Geological Survey; EU-DEM produced using Copernicus data and information funded by the European Union",
        url: "https://registry.opendata.aws/terrain-tiles/",
      },
      POLYHAVEN,
      LEAVES,
    ],
  },
  {
    place: "Great Buddha Hall, Tōdai-ji",
    credits: [
      OSM,
      MODEL,
      { text: "Hills adapted from elevation tiles of the Geospatial Information Authority of Japan, also inside the 3D model", url: "https://maps.gsi.go.jp/development/ichiran.html" },
      POLYHAVEN,
      LEAVES,
    ],
  },
  {
    place: "Vianden Castle",
    credits: [
      OSM,
      { text: "Laser survey, building model and aerial pictures: Administration du cadastre et de la topographie, Grand Duchy of Luxembourg, CC0 1.0, also inside the 3D model", url: "https://data.public.lu/" },
      MODEL,
      { text: "Hills across the border: Terrain Tiles, produced using Copernicus data and information funded by the European Union - EU-DEM layers", url: "https://github.com/tilezen/joerd/blob/master/docs/attribution.md" },
      POLYHAVEN,
      LEAVES,
    ],
  },
  {
    place: "Chapel Bridge, Lucerne",
    credits: [
      { text: "Laser survey, terrain, building models and aerial picture: © swisstopo, also inside the 3D model", url: "https://www.swisstopo.admin.ch/en/free-geodata-ogd" },
      OSM,
      MODEL,
      {
        text: "Mountains: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved",
      },
      POLYHAVEN,
      LEAVES,
    ],
  },
]
