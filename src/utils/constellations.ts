export interface ConstellationStar {
  name: string;
  /** Right Ascension in J2000 hours (0..24) */
  raHours: number;
  /** Declination in J2000 degrees (-90..+90) */
  decDeg: number;
  /** Apparent visual magnitude (lower = brighter) */
  mag: number;
  /** Spectral color hex tint */
  color: string;
}

export interface ConstellationDef {
  id: string;
  name: string;
  abbr: string;
  season: string;
  brightestStar: string;
  description: string;
  stars: ConstellationStar[];
  edges: Array<[number, number]>;
}

export interface ProjectedStar3D {
  name: string;
  mag: number;
  color: string;
  altitudeDeg: number;
  azimuthDeg: number;
  x: number;
  y: number;
  z: number;
}

export interface ProjectedConstellation {
  def: ConstellationDef;
  stars: ProjectedStar3D[];
  edges: Array<[number, number]>;
  /** Unit direction vector of the constellation visual centroid in 3D world space */
  centroidDir: { x: number; y: number; z: number };
  /** Angular radius (radians) covering all stars from centroid */
  angularRadiusRad: number;
  /** Average altitude above horizon in degrees */
  altitudeDeg: number;
  /** Compass azimuth in degrees (0 = N, 90 = E, 180 = S, 270 = W) */
  azimuthDeg: number;
  /** Horizon atmospheric visibility factor (0 = below horizon, 1 = high sky) */
  horizonVisibility: number;
}

export const CONSTELLATION_SHELL_RADIUS = 184;

/**
 * Curated J2000 astronomical catalog of 14 prominent northern, equatorial, and southern constellations
 * so every city on Earth has recognizable constellations visible above the horizon.
 */
export const CONSTELLATION_CATALOG: ConstellationDef[] = [
  {
    id: 'orion',
    name: 'Orion',
    abbr: 'ORI',
    season: 'Winter',
    brightestStar: 'Rigel',
    description: 'The Hunter — anchored by blue supergiant Rigel, red Betelgeuse, and its iconic three-star belt.',
    stars: [
      { name: 'Betelgeuse', raHours: 5.919, decDeg: 7.407, mag: 0.45, color: '#ffbe8a' },
      { name: 'Bellatrix', raHours: 5.419, decDeg: 6.35, mag: 1.64, color: '#c4dcff' },
      { name: 'Mintaka', raHours: 5.533, decDeg: -0.299, mag: 2.25, color: '#bdd6ff' },
      { name: 'Alnilam', raHours: 5.603, decDeg: -1.202, mag: 1.69, color: '#bfd8ff' },
      { name: 'Alnitak', raHours: 5.679, decDeg: -1.943, mag: 1.74, color: '#bdd6ff' },
      { name: 'Saiph', raHours: 5.796, decDeg: -9.67, mag: 2.07, color: '#c8deff' },
      { name: 'Rigel', raHours: 5.242, decDeg: -8.202, mag: 0.18, color: '#b8d4ff' },
      { name: 'Meissa', raHours: 5.585, decDeg: 9.934, mag: 3.39, color: '#c4dcff' },
    ],
    edges: [
      [0, 7],
      [7, 1],
      [0, 1],
      [1, 2],
      [0, 4],
      [2, 3],
      [3, 4],
      [2, 6],
      [4, 5],
      [6, 5],
    ],
  },
  {
    id: 'ursa-major',
    name: 'Ursa Major',
    abbr: 'UMA',
    season: 'Circumpolar',
    brightestStar: 'Alioth',
    description: 'Home to the Big Dipper asterism whose front pointer stars align directly toward Polaris.',
    stars: [
      { name: 'Dubhe', raHours: 11.062, decDeg: 61.751, mag: 1.81, color: '#ffd9a8' },
      { name: 'Merak', raHours: 11.031, decDeg: 56.382, mag: 2.34, color: '#eef4ff' },
      { name: 'Phecda', raHours: 11.897, decDeg: 53.695, mag: 2.41, color: '#e6f0ff' },
      { name: 'Megrez', raHours: 12.257, decDeg: 57.033, mag: 3.32, color: '#edf4ff' },
      { name: 'Alioth', raHours: 12.900, decDeg: 55.960, mag: 1.76, color: '#eef4ff' },
      { name: 'Mizar', raHours: 13.399, decDeg: 54.925, mag: 2.23, color: '#e6f0ff' },
      { name: 'Alkaid', raHours: 13.792, decDeg: 49.313, mag: 1.85, color: '#c4dcff' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [3, 4],
      [4, 5],
      [5, 6],
    ],
  },
  {
    id: 'cassiopeia',
    name: 'Cassiopeia',
    abbr: 'CAS',
    season: 'Circumpolar',
    brightestStar: 'Schedar',
    description: 'Distinctive W-shaped northern asterism embedded directly along the bright band of the Milky Way.',
    stars: [
      { name: 'Caph', raHours: 0.153, decDeg: 59.15, mag: 2.28, color: '#fff2d8' },
      { name: 'Schedar', raHours: 0.675, decDeg: 56.537, mag: 2.24, color: '#ffd29d' },
      { name: 'Gamma Cas', raHours: 0.945, decDeg: 60.717, mag: 2.15, color: '#bfd8ff' },
      { name: 'Ruchbah', raHours: 1.430, decDeg: 60.235, mag: 2.66, color: '#e6f0ff' },
      { name: 'Segin', raHours: 1.906, decDeg: 63.67, mag: 3.35, color: '#c8deff' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
    ],
  },
  {
    id: 'cygnus',
    name: 'Cygnus',
    abbr: 'CYG',
    season: 'Summer',
    brightestStar: 'Deneb',
    description: 'The Swan — flying across the Milky Way with luminous supergiant Deneb marking its tail.',
    stars: [
      { name: 'Deneb', raHours: 20.690, decDeg: 45.280, mag: 1.25, color: '#eaf2ff' },
      { name: 'Sadr', raHours: 20.370, decDeg: 40.257, mag: 2.23, color: '#fff3d6' },
      { name: 'Gienah', raHours: 20.770, decDeg: 33.970, mag: 2.48, color: '#ffd9aa' },
      { name: 'Fawaris', raHours: 19.749, decDeg: 45.131, mag: 2.86, color: '#dcebff' },
      { name: 'Albireo', raHours: 19.512, decDeg: 27.960, mag: 3.05, color: '#ffd29d' },
    ],
    edges: [
      [0, 1],
      [1, 4],
      [3, 1],
      [1, 2],
    ],
  },
  {
    id: 'lyra',
    name: 'Lyra',
    abbr: 'LYR',
    season: 'Summer',
    brightestStar: 'Vega',
    description: 'Compact northern harp led by Vega, the fifth-brightest star in Earth’s night sky.',
    stars: [
      { name: 'Vega', raHours: 18.616, decDeg: 38.784, mag: 0.03, color: '#d8eaff' },
      { name: 'Epsilon Lyr', raHours: 18.739, decDeg: 39.613, mag: 3.85, color: '#e6f0ff' },
      { name: 'Zeta Lyr', raHours: 18.746, decDeg: 37.605, mag: 4.34, color: '#eef4ff' },
      { name: 'Delta Lyr', raHours: 18.908, decDeg: 36.899, mag: 4.22, color: '#ffcca0' },
      { name: 'Sulafat', raHours: 18.982, decDeg: 32.690, mag: 3.25, color: '#d4e6ff' },
      { name: 'Sheliak', raHours: 18.835, decDeg: 33.363, mag: 3.52, color: '#d8eaff' },
    ],
    edges: [
      [0, 1],
      [0, 2],
      [1, 2],
      [2, 5],
      [5, 4],
      [4, 3],
      [3, 2],
    ],
  },
  {
    id: 'taurus',
    name: 'Taurus',
    abbr: 'TAU',
    season: 'Winter',
    brightestStar: 'Aldebaran',
    description: 'Golden-eyed Bull featuring the V-shaped Hyades cluster and the sapphire Pleiades.',
    stars: [
      { name: 'Aldebaran', raHours: 4.599, decDeg: 16.509, mag: 0.87, color: '#ffbe82' },
      { name: 'Ain', raHours: 4.477, decDeg: 19.18, mag: 3.53, color: '#ffd9aa' },
      { name: 'Hyadum I', raHours: 4.330, decDeg: 15.628, mag: 3.65, color: '#ffdcae' },
      { name: 'Elnath', raHours: 5.438, decDeg: 28.607, mag: 1.65, color: '#c8deff' },
      { name: 'Tianguan', raHours: 5.627, decDeg: 21.143, mag: 2.97, color: '#c4dcff' },
      { name: 'Alcyone', raHours: 3.791, decDeg: 24.105, mag: 2.85, color: '#bed8ff' },
    ],
    edges: [
      [3, 1],
      [1, 2],
      [2, 0],
      [0, 4],
      [1, 5],
    ],
  },
  {
    id: 'gemini',
    name: 'Gemini',
    abbr: 'GEM',
    season: 'Winter',
    brightestStar: 'Pollux',
    description: 'The Twins — twin bright beacons Pollux and Castor crowning two parallel star chains.',
    stars: [
      { name: 'Castor', raHours: 7.577, decDeg: 31.888, mag: 1.58, color: '#e6f0ff' },
      { name: 'Pollux', raHours: 7.755, decDeg: 28.026, mag: 1.16, color: '#ffd6a3' },
      { name: 'Wasat', raHours: 7.335, decDeg: 21.982, mag: 3.50, color: '#fff3db' },
      { name: 'Alhena', raHours: 6.629, decDeg: 16.399, mag: 1.93, color: '#eaf2ff' },
      { name: 'Mebsuta', raHours: 6.732, decDeg: 25.131, mag: 3.06, color: '#ffddb2' },
      { name: 'Tejat', raHours: 6.383, decDeg: 22.514, mag: 2.87, color: '#ffc28e' },
    ],
    edges: [
      [0, 1],
      [0, 4],
      [4, 5],
      [1, 2],
      [2, 3],
    ],
  },
  {
    id: 'canis-major',
    name: 'Canis Major',
    abbr: 'CMA',
    season: 'Winter',
    brightestStar: 'Sirius',
    description: 'Anchored by Sirius — the brightest star visible from anywhere on Earth.',
    stars: [
      { name: 'Sirius', raHours: 6.752, decDeg: -16.716, mag: -1.46, color: '#d8ecff' },
      { name: 'Mirzam', raHours: 6.378, decDeg: -17.956, mag: 1.98, color: '#bdd6ff' },
      { name: 'Muliphein', raHours: 7.063, decDeg: -15.633, mag: 4.11, color: '#c4dcff' },
      { name: 'Wezen', raHours: 7.140, decDeg: -26.393, mag: 1.83, color: '#fff2d2' },
      { name: 'Adhara', raHours: 6.977, decDeg: -28.972, mag: 1.50, color: '#bdd6ff' },
      { name: 'Aludra', raHours: 7.402, decDeg: -29.303, mag: 2.45, color: '#c4dcff' },
    ],
    edges: [
      [1, 0],
      [0, 2],
      [0, 3],
      [3, 4],
      [3, 5],
    ],
  },
  {
    id: 'leo',
    name: 'Leo',
    abbr: 'LEO',
    season: 'Spring',
    brightestStar: 'Regulus',
    description: 'Recognizable by the curving Sickle mane rising from blue-white Regulus to Denebola.',
    stars: [
      { name: 'Regulus', raHours: 10.139, decDeg: 11.967, mag: 1.36, color: '#c8deff' },
      { name: 'Eta Leo', raHours: 10.122, decDeg: 16.763, mag: 3.48, color: '#e6f0ff' },
      { name: 'Algieba', raHours: 10.333, decDeg: 19.842, mag: 2.01, color: '#ffd6a3' },
      { name: 'Adhafera', raHours: 10.278, decDeg: 23.417, mag: 3.44, color: '#fff2d8' },
      { name: 'Zosma', raHours: 11.235, decDeg: 20.524, mag: 2.56, color: '#eef4ff' },
      { name: 'Chertan', raHours: 11.237, decDeg: 15.43, mag: 3.33, color: '#eef4ff' },
      { name: 'Denebola', raHours: 11.818, decDeg: 14.572, mag: 2.14, color: '#eaf2ff' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [2, 4],
      [4, 6],
      [6, 5],
      [5, 0],
      [4, 5],
    ],
  },
  {
    id: 'scorpius',
    name: 'Scorpius',
    abbr: 'SCO',
    season: 'Summer',
    brightestStar: 'Antares',
    description: 'Sweeping southern fishhook centered on glowing red supergiant Antares.',
    stars: [
      { name: 'Graffias', raHours: 16.091, decDeg: -19.805, mag: 2.56, color: '#bdd6ff' },
      { name: 'Dschubba', raHours: 16.006, decDeg: -22.622, mag: 2.29, color: '#bdd6ff' },
      { name: 'Antares', raHours: 16.490, decDeg: -26.432, mag: 1.06, color: '#ffaa72' },
      { name: 'Larawag', raHours: 16.836, decDeg: -34.293, mag: 2.29, color: '#ffd09c' },
      { name: 'Sargas', raHours: 17.622, decDeg: -42.998, mag: 1.86, color: '#fff2d6' },
      { name: 'Shaula', raHours: 17.560, decDeg: -37.104, mag: 1.62, color: '#bdd6ff' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
    ],
  },
  {
    id: 'aquila',
    name: 'Aquila',
    abbr: 'AQL',
    season: 'Summer',
    brightestStar: 'Altair',
    description: 'The Eagle — soaring along the galactic equator with Altair flanked by Tarazed and Alshain.',
    stars: [
      { name: 'Altair', raHours: 19.846, decDeg: 8.868, mag: 0.76, color: '#edf4ff' },
      { name: 'Tarazed', raHours: 19.771, decDeg: 10.613, mag: 2.72, color: '#ffd29d' },
      { name: 'Alshain', raHours: 19.922, decDeg: 6.407, mag: 3.71, color: '#ffe5be' },
      { name: 'Okab', raHours: 19.090, decDeg: 13.863, mag: 2.99, color: '#e6f0ff' },
      { name: 'Theta Aql', raHours: 20.188, decDeg: -0.821, mag: 3.24, color: '#d4e6ff' },
      { name: 'Delta Aql', raHours: 19.425, decDeg: 3.115, mag: 3.36, color: '#fff3db' },
    ],
    edges: [
      [1, 0],
      [0, 2],
      [1, 3],
      [0, 5],
      [5, 4],
      [2, 4],
    ],
  },
  {
    id: 'pegasus',
    name: 'Pegasus',
    abbr: 'PEG',
    season: 'Autumn',
    brightestStar: 'Enif',
    description: 'Anchored by the wide Great Square of autumn stars high over northern horizons.',
    stars: [
      { name: 'Markab', raHours: 23.079, decDeg: 15.205, mag: 2.49, color: '#dcebff' },
      { name: 'Scheat', raHours: 23.063, decDeg: 28.083, mag: 2.44, color: '#ffbe8a' },
      { name: 'Algenib', raHours: 0.220, decDeg: 15.184, mag: 2.83, color: '#c4dcff' },
      { name: 'Alpheratz', raHours: 0.140, decDeg: 29.091, mag: 2.07, color: '#d4e6ff' },
      { name: 'Enif', raHours: 21.736, decDeg: 9.875, mag: 2.38, color: '#ffcca0' },
    ],
    edges: [
      [0, 1],
      [1, 3],
      [3, 2],
      [2, 0],
      [0, 4],
    ],
  },
  {
    id: 'perseus',
    name: 'Perseus',
    abbr: 'PER',
    season: 'Autumn',
    brightestStar: 'Mirfak',
    description: 'Arcing along the northern Milky Way with yellow supergiant Mirfak and eclipsing binary Algol.',
    stars: [
      { name: 'Mirfak', raHours: 3.405, decDeg: 49.861, mag: 1.79, color: '#fff1d2' },
      { name: 'Algol', raHours: 3.136, decDeg: 40.956, mag: 2.12, color: '#d4e6ff' },
      { name: 'Delta Per', raHours: 3.715, decDeg: 47.788, mag: 3.01, color: '#c8deff' },
      { name: 'Epsilon Per', raHours: 3.964, decDeg: 40.010, mag: 2.90, color: '#bdd6ff' },
      { name: 'Atik', raHours: 3.902, decDeg: 31.884, mag: 2.85, color: '#c4dcff' },
      { name: 'Gamma Per', raHours: 3.080, decDeg: 53.506, mag: 2.91, color: '#ffe8c2' },
    ],
    edges: [
      [5, 0],
      [0, 1],
      [0, 2],
      [2, 3],
      [3, 4],
    ],
  },
  {
    id: 'cepheus',
    name: 'Cepheus',
    abbr: 'CEP',
    season: 'Circumpolar',
    brightestStar: 'Alderamin',
    description: 'Steeple-shaped northern constellation circling close to Polaris beside Cassiopeia.',
    stars: [
      { name: 'Alderamin', raHours: 21.310, decDeg: 62.586, mag: 2.45, color: '#edf4ff' },
      { name: 'Alfirk', raHours: 21.478, decDeg: 70.561, mag: 3.23, color: '#bdd6ff' },
      { name: 'Errai', raHours: 23.656, decDeg: 77.632, mag: 3.21, color: '#ffd6a3' },
      { name: 'Zeta Cep', raHours: 22.181, decDeg: 58.201, mag: 3.39, color: '#ffbe8a' },
      { name: 'Iota Cep', raHours: 22.828, decDeg: 66.200, mag: 3.50, color: '#ffd9a8' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 4],
      [4, 3],
      [3, 0],
      [1, 4],
    ],
  },
  {
    id: 'auriga',
    name: 'Auriga',
    abbr: 'AUR',
    season: 'Winter',
    brightestStar: 'Capella',
    description: 'Pentagonal winter charioteer crowned by golden giant Capella high in the northern sky.',
    stars: [
      { name: 'Capella', raHours: 5.278, decDeg: 45.998, mag: 0.08, color: '#fff0c4' },
      { name: 'Menkalinan', raHours: 5.992, decDeg: 44.947, mag: 1.90, color: '#e6f0ff' },
      { name: 'Mahasim', raHours: 5.995, decDeg: 37.213, mag: 2.65, color: '#dcebff' },
      { name: 'Hassaleh', raHours: 4.950, decDeg: 33.166, mag: 2.69, color: '#ffca94' },
      { name: 'Almaaz', raHours: 5.033, decDeg: 43.823, mag: 3.03, color: '#fff3d6' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 0],
    ],
  },
  {
    id: 'draco',
    name: 'Draco',
    abbr: 'DRA',
    season: 'Circumpolar',
    brightestStar: 'Eltanin',
    description: 'Winding northern dragon coiling between Ursa Major and Polaris with diamond head led by Eltanin.',
    stars: [
      { name: 'Eltanin', raHours: 17.943, decDeg: 51.489, mag: 2.24, color: '#ffb980' },
      { name: 'Rastaban', raHours: 17.507, decDeg: 52.301, mag: 2.79, color: '#ffe0ad' },
      { name: 'Kuma', raHours: 17.537, decDeg: 55.184, mag: 4.10, color: '#eef4ff' },
      { name: 'Athebyne', raHours: 16.399, decDeg: 61.514, mag: 2.73, color: '#ffdcac' },
      { name: 'Thuban', raHours: 14.073, decDeg: 64.376, mag: 3.67, color: '#e6f0ff' },
      { name: 'Giausar', raHours: 11.523, decDeg: 69.331, mag: 3.85, color: '#ffbe8a' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 0],
      [2, 3],
      [3, 4],
      [4, 5],
    ],
  },
  {
    id: 'crux',
    name: 'Crux',
    abbr: 'CRU',
    season: 'Southern',
    brightestStar: 'Acrux',
    description: 'The Southern Cross — iconic navigation beacon pointing toward the South Celestial Pole.',
    stars: [
      { name: 'Acrux', raHours: 12.443, decDeg: -63.099, mag: 0.77, color: '#b8d4ff' },
      { name: 'Gacrux', raHours: 12.519, decDeg: -57.113, mag: 1.59, color: '#ffbe8a' },
      { name: 'Mimosa', raHours: 12.795, decDeg: -59.689, mag: 1.25, color: '#bdd6ff' },
      { name: 'Imai', raHours: 12.252, decDeg: -58.749, mag: 2.79, color: '#c4dcff' },
    ],
    edges: [
      [0, 1],
      [2, 3],
    ],
  },
];

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Parses an Open-Meteo local ISO timestamp + utcOffsetSeconds into a UTC Date.
 */
export function localIsoToUtcDate(localIso: string, utcOffsetSeconds: number): Date {
  const safeIso = localIso && localIso.includes('T') ? localIso : '2026-06-15T22:00';
  const normalized = safeIso.length === 16 ? `${safeIso}:00Z` : safeIso.endsWith('Z') ? safeIso : `${safeIso}Z`;
  const asUtcMs = Date.parse(normalized);
  if (!Number.isFinite(asUtcMs)) {
    return new Date('2026-06-15T22:00:00Z');
  }
  return new Date(asUtcMs - utcOffsetSeconds * 1000);
}

/**
 * Computes Local Sidereal Time (in degrees, 0..360) for a given UTC Date and geographic longitude.
 * Uses the standard IAU GMST linear approximation accurate to <0.1° across the century.
 */
export function computeLocalSiderealTimeDeg(utcDate: Date, longitudeDeg: number): number {
  const jd = utcDate.getTime() / 86400000 + 2440587.5;
  const d = jd - 2451545.0;
  const gmstDeg = 280.46061837 + 360.98564736629 * d;
  return (((gmstDeg + longitudeDeg) % 360) + 360) % 360;
}

/**
 * Converts J2000 equatorial coordinates (RA hours, Dec degrees) into observer horizontal
 * altitude/azimuth and 3D unit vector in our sky dome frame (-Z = North, +X = East, +Y = Zenith).
 */
export function equatorialToHorizontal(
  raHours: number,
  decDeg: number,
  latitudeDeg: number,
  lstDeg: number
): { altitudeDeg: number; azimuthDeg: number; dir: { x: number; y: number; z: number } } {
  const raDeg = raHours * 15;
  const haRad = degToRad(lstDeg - raDeg);
  const decRad = degToRad(decDeg);
  const latRad = degToRad(latitudeDeg);

  const sinAlt = Math.sin(decRad) * Math.sin(latRad) + Math.cos(decRad) * Math.cos(latRad) * Math.cos(haRad);
  const clampedSinAlt = Math.max(-1, Math.min(1, sinAlt));
  const altRad = Math.asin(clampedSinAlt);

  const yAz = -Math.sin(haRad) * Math.cos(decRad);
  const xAz = Math.sin(decRad) * Math.cos(latRad) - Math.cos(decRad) * Math.sin(latRad) * Math.cos(haRad);
  const azRad = Math.atan2(yAz, xAz);
  const azimuthDeg = ((radToDeg(azRad) % 360) + 360) % 360;
  const altitudeDeg = radToDeg(altRad);

  const cosAlt = Math.cos(altRad);
  // World frame convention: North = -Z, East = +X, Zenith = +Y
  const dir = {
    x: cosAlt * Math.sin(azRad),
    y: clampedSinAlt,
    z: -cosAlt * Math.cos(azRad),
  };

  return { altitudeDeg, azimuthDeg, dir };
}

/**
 * Computes all constellations currently above the observer's horizon for the given city coordinates and local time.
 * When `forceNightSkyWindow` is true (e.g. Night preview mode during midday), shifts the sidereal hour by +12h
 * so the observer's authentic nighttime constellations for that date and latitude rise cleanly overhead.
 */
export function computeVisibleConstellations(params: {
  latitude: number;
  longitude: number;
  localIso: string;
  utcOffsetSeconds: number;
  forceNightSkyWindow?: boolean;
  shellRadius?: number;
}): ProjectedConstellation[] {
  const {
    latitude,
    longitude,
    localIso,
    utcOffsetSeconds,
    forceNightSkyWindow = false,
    shellRadius = CONSTELLATION_SHELL_RADIUS,
  } = params;

  const utcDate = localIsoToUtcDate(localIso, utcOffsetSeconds);
  let lstDeg = computeLocalSiderealTimeDeg(utcDate, longitude);

  if (forceNightSkyWindow) {
    // If local time is daytime (07:00..18:59), shift to local midnight (+12h sidereal) so night constellations rise naturally
    const hourStr = localIso.includes('T') ? localIso.split('T')[1].slice(0, 2) : '22';
    const localH = Number(hourStr);
    if (Number.isFinite(localH) && localH >= 6 && localH < 19) {
      lstDeg = (lstDeg + 180) % 360;
    }
  }

  const results: ProjectedConstellation[] = [];

  for (const def of CONSTELLATION_CATALOG) {
    const projectedStars: ProjectedStar3D[] = def.stars.map((star) => {
      const h = equatorialToHorizontal(star.raHours, star.decDeg, latitude, lstDeg);
      return {
        name: star.name,
        mag: star.mag,
        color: star.color,
        altitudeDeg: h.altitudeDeg,
        azimuthDeg: h.azimuthDeg,
        x: h.dir.x * shellRadius,
        y: h.dir.y * shellRadius,
        z: h.dir.z * shellRadius,
      };
    });

    // Only keep constellations with at least half of their stars above the coastal horizon (> 3°)
    const aboveCount = projectedStars.filter((s) => s.altitudeDeg > 3.5).length;
    if (aboveCount < Math.ceil(projectedStars.length * 0.5)) {
      continue;
    }

    // Compute unit centroid direction
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const s of projectedStars) {
      cx += s.x;
      cy += s.y;
      cz += s.z;
    }
    const len = Math.hypot(cx, cy, cz) || 1;
    const centroidDir = { x: cx / len, y: cy / len, z: cz / len };
    const centroidAltDeg = radToDeg(Math.asin(Math.max(-1, Math.min(1, centroidDir.y))));
    const centroidAzDeg = ((radToDeg(Math.atan2(centroidDir.x, -centroidDir.z)) % 360) + 360) % 360;

    if (centroidAltDeg < 5) {
      continue;
    }

    let maxAngle = 0.08;
    for (const s of projectedStars) {
      const slen = Math.hypot(s.x, s.y, s.z) || 1;
      const dot = Math.max(-1, Math.min(1, (s.x / slen) * centroidDir.x + (s.y / slen) * centroidDir.y + (s.z / slen) * centroidDir.z));
      maxAngle = Math.max(maxAngle, Math.acos(dot));
    }

    // Only include edges where both endpoints sit above the waterline (> 1.5° altitude)
    const visibleEdges = def.edges.filter(
      ([a, b]) => projectedStars[a]?.altitudeDeg > 1.5 && projectedStars[b]?.altitudeDeg > 1.5
    );
    if (visibleEdges.length === 0) continue;

    const horizonVisibility = smoothstep(4, 16, centroidAltDeg);

    results.push({
      def,
      stars: projectedStars,
      edges: visibleEdges,
      centroidDir,
      angularRadiusRad: maxAngle,
      altitudeDeg: Math.round(centroidAltDeg),
      azimuthDeg: Math.round(centroidAzDeg),
      horizonVisibility,
    });
  }

  return results;
}

/**
 * Scores how closely a constellation aligns with the user's current camera forward look vector.
 * Returns 0 when outside the camera's forward cone and up to 1.0 when dead-center in view.
 */
export function computeViewAlignmentScore(
  centroidDir: { x: number; y: number; z: number },
  cameraForward: { x: number; y: number; z: number },
  fovCosThreshold = 0.48
): number {
  const fLen = Math.hypot(cameraForward.x, cameraForward.y, cameraForward.z) || 1;
  const dot =
    (centroidDir.x * cameraForward.x +
      centroidDir.y * cameraForward.y +
      centroidDir.z * cameraForward.z) /
    fLen;
  if (dot <= fovCosThreshold) return 0;
  return smoothstep(fovCosThreshold, 0.96, dot);
}
