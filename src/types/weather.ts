export type TemperatureUnit = 'C' | 'F';
export type WindUnit = 'kmh' | 'mph';
export type PressureUnit = 'hPa' | 'inHg';
export type DistanceUnit = 'km' | 'mi';
export type AqiScale = 'us' | 'eu';
export type ThemeMode = 'dark' | 'light';
export type MotionPref = 'system' | 'reduced';
export type ActiveView = 'forecast' | 'sky3d' | 'compare' | 'saved';
export type ClockFormat = '12h' | '24h';
export type SkyQuality = 'auto' | 'low' | 'high';
export type SkyScene = 'morning' | 'afternoon' | 'evening' | 'night';
export type WeatherConditionKey =
  | 'clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'storm';
export type WeatherIntensity = 'light' | 'moderate' | 'heavy';
export type ContrastMode = 'dark-text' | 'light-text';

export type WeatherAtmosphere =
  | 'sunny'
  | 'clear-night'
  | 'cloudy'
  | 'rainy'
  | 'thunderstorm'
  | 'snow';

export interface GeoLocation {
  id: string;
  name: string;
  admin1?: string;
  admin2?: string;
  population?: number;
  elevation?: number;
  placeRank?: number;
  osmAttribution?: boolean;
  country: string;
  countryCode?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
  featureCode?: string;
  isCurrentLocation?: boolean;
  locationAccuracyMeters?: number;
}

export interface UserPreferences {
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  pressureUnit: PressureUnit;
  distanceUnit: DistanceUnit;
  aqiScale: AqiScale;
  theme: ThemeMode;
  motion: MotionPref;
  defaultView: ActiveView;
  clockFormat: ClockFormat;
  skyQuality: SkyQuality;
  skySceneOverride?: SkyScene | null;
  weatherConditionOverride?: WeatherConditionKey | null;
}

export interface CurrentWeatherData {
  time: string;
  temperatureC: number;
  apparentTemperatureC: number;
  relativeHumidity: number | null;
  weatherCode: number;
  isDay: boolean;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  windGustsKmh: number | null;
  pressureMslHpa: number | null;
  precipitationMm: number | null;
  cloudCoverPct: number | null;
  // Derived from matching current hour in hourly forecast
  visibilityMeters: number | null;
  uvIndex: number | null;
  precipitationProbability: number | null;
}

export interface HourlyPoint {
  time: string;
  temperatureC: number;
  apparentTemperatureC: number | null;
  relativeHumidity: number | null;
  precipitationProbability: number | null;
  precipitationMm: number | null;
  weatherCode: number;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  uvIndex: number | null;
  visibilityMeters: number | null;
  pressureMslHpa: number | null;
  cloudCoverPct?: number | null;
  isDay: boolean;
}

export interface DailyPoint {
  date: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  apparentMaxC: number | null;
  apparentMinC: number | null;
  sunrise: string | null;
  sunset: string | null;
  uvIndexMax: number | null;
  precipitationProbabilityMax: number | null;
  precipitationSumMm: number | null;
  windSpeedMaxKmh: number | null;
}

export interface AirQualityData {
  time: string | null;
  usAqi: number | null;
  europeanAqi: number | null;
  pm25: number | null;
  pm10: number | null;
  ozone: number | null;
  nitrogenDioxide: number | null;
  available: boolean;
}

export interface WeatherBundle {
  location: GeoLocation;
  timezone: string;
  utcOffsetSeconds: number;
  current: CurrentWeatherData;
  hourly: HourlyPoint[];
  daily: DailyPoint[];
  airQuality: AirQualityData;
  fetchedAt: number; // epoch ms
  fromCache?: boolean;
}

export interface WeatherConditionInfo {
  code: number;
  label: string;
  shortLabel: string;
  atmosphere: WeatherAtmosphere;
  iconType:
    | 'clear-day'
    | 'clear-night'
    | 'partly-cloudy-day'
    | 'partly-cloudy-night'
    | 'cloudy'
    | 'fog'
    | 'drizzle'
    | 'rain'
    | 'snow'
    | 'thunderstorm';
}

export interface VibeResult {
  headline: string;
  subline: string;
  toneLabel: string;
}

export interface OutfitRecommendation {
  headline: string;
  items: Array<{
    category: string;
    suggestion: string;
    reason: string;
  }>;
  disclaimer: string;
}

export interface BestOutdoorWindow {
  available: boolean;
  startTime: string | null;
  endTime: string | null;
  summary: string;
  avgTempC: number | null;
  maxRainProb: number | null;
  avgWindKmh: number | null;
  maxUv: number | null;
  criteria: string[];
  disclaimer: string;
}

export interface AqiCategory {
  label: string;
  guidance: string;
  level: 'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'very-unhealthy' | 'hazardous' | 'unknown';
  scaleName: string;
  scaleRange: string;
}

export type MoonPhaseKey =
  | 'new-moon'
  | 'waxing-crescent'
  | 'first-quarter'
  | 'waxing-gibbous'
  | 'full-moon'
  | 'waning-gibbous'
  | 'last-quarter'
  | 'waning-crescent';

export interface MoonPhaseInfo {
  phase: number; // 0 (New) -> 0.5 (Full) -> 1 (New)
  ageDays: number;
  illuminationPct: number;
  phaseKey: MoonPhaseKey;
  name: string;
  description: string;
}

export type AlertSeverity = 'extreme' | 'severe' | 'moderate' | 'minor';
export type AlertSource = 'nws' | 'open-meteo-derived';

export interface WeatherAlert {
  id: string;
  event: string;
  severity: AlertSeverity;
  urgency: string;
  headline: string;
  description: string;
  instruction: string | null;
  areaDesc: string | null;
  senderName: string;
  issued?: string | null;
  ends?: string | null;
  effective: string | null;
  expires: string | null;
  windowLabel?: string | null;
  source: AlertSource;
  hazardKey?: string;
}

export interface AlertFeedStatus {
  officialFeedStatus: 'live' | 'unsupported-region' | 'error';
  officialProvider: string | null;
  note: string;
  checkedAt: number;
  alerts: WeatherAlert[];
}

export interface RadarBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface RadarGridCoord {
  row: number;
  col: number;
  latitude: number;
  longitude: number;
}

export interface RadarGridSpec {
  centerLat: number;
  centerLon: number;
  rows: number;
  cols: number;
  spanLatDeg: number;
  spanLonDeg: number;
  radiusKm: number;
  bounds: RadarBounds;
  coords: RadarGridCoord[];
}

export interface RadarCellSample {
  precipMm: number | null;
  precipProb: number | null;
  weatherCode: number | null;
  windSpeedKmh: number | null;
  windDirDeg: number | null;
}

export interface RadarFrame {
  time: string;
  offsetHours: number;
  cells: RadarCellSample[];
  centerPrecipMm: number | null;
  centerPrecipProb: number | null;
  maxPrecipMm: number | null;
  maxPrecipProb: number | null;
  meanWindSpeedKmh: number | null;
  meanWindDirDeg: number | null;
  movementHeadingDeg: number | null;
  movementLabel: string;
  intensityLabel: 'Unavailable' | 'No modeled precipitation' | 'Dry' | 'Chance' | 'Light rain' | 'Moderate rain' | 'Heavy rain';
}

export interface RadarTimeline {
  gridSpec: RadarGridSpec;
  timezone: string;
  frames: RadarFrame[];
  hasAnyPrecipitation: boolean;
  nextWetFrameIndex: number | null;
  peakPrecipMm: number | null;
  peakPrecipProb: number | null;
  fetchedAt: number;
}

export interface NextSixHourTimelineItem {
  time: string;
  timeLabel: string;
  isCurrent: boolean;
  temperatureC: number;
  tempDisplay: string;
  tempDeltaDisplay: string | null;
  conditionLabel: string;
  fullConditionLabel: string;
  iconType: WeatherConditionInfo['iconType'];
  atmosphere: WeatherConditionInfo['atmosphere'];
  precipitationProbability: number | null;
  isConditionChange: boolean;
  changeNote: string | null;
  isDay: boolean;
}

export interface NextSixHourTimelineSummary {
  items: NextSixHourTimelineItem[];
  tempRangeLabel: string | null;
  headlineNote: string;
  changeCount: number;
  minTempC: number | null;
  maxTempC: number | null;
}

export interface ClimateNormalBaseline {
  baselinePeriod: string;
  centerMonthDay: string;
  windowDays: number;
  sampleCount: number;
  yearsCovered: number;
  normalMeanC: number;
  normalHighC: number | null;
  normalLowC: number | null;
  tempP10C: number;
  tempP90C: number;
  normalDailyPrecipMm: number | null;
  normal7DayPrecipMm: number | null;
  wetDayFrequencyPct: number | null;
  fetchedAt: number;
}

export type TemperatureAnomalyTier =
  | 'much-colder'
  | 'colder'
  | 'near-normal'
  | 'warmer'
  | 'much-warmer';

export type PrecipAnomalyTier =
  | 'much-drier'
  | 'drier'
  | 'near-normal'
  | 'wetter'
  | 'much-wetter';

export interface ClimateAnomalyReport {
  baseline: ClimateNormalBaseline;
  observedTempC: number;
  todayMeanC: number;
  todayHighC: number | null;
  todayLowC: number | null;
  tempAnomalyC: number;
  currentVsNormalMeanC: number;
  tempTier: TemperatureAnomalyTier;
  tempTierLabel: string;
  tempGaugePct: number;
  todayPrecipMm: number | null;
  todayPrecipDeltaMm: number | null;
  todayPrecipPctDiff: number | null;
  todayPrecipTier: PrecipAnomalyTier | null;
  todayPrecipTierLabel: string | null;
  todayPrecipGaugePct: number | null;
  precipDays: number;
  sevenDayPrecipMm: number | null;
  sevenDayPrecipDeltaMm: number | null;
  sevenDayPrecipPctDiff: number | null;
  sevenDayPrecipTier: PrecipAnomalyTier | null;
  sevenDayPrecipTierLabel: string | null;
  sevenDayPrecipGaugePct: number | null;
  summary: string;
}

export type OutfitLayerSlot = 'base' | 'mid' | 'outer' | 'accessories';
export type OutfitLayerTiming = 'wear-now' | 'pack-later' | 'optional';

export interface OutfitLayerItem {
  slot: OutfitLayerSlot;
  slotLabel: string;
  suggestion: string;
  timing: OutfitLayerTiming;
  timingLabel: string;
  reason: string;
}

export interface OutfitHourlyPoint {
  time: string;
  hourLabel: string;
  temperatureC: number;
  feelsLikeC: number;
  precipProb: number | null;
  precipMm: number | null;
  windSpeedKmh: number | null;
  weatherCode: number;
  isDay: boolean;
}

export interface OutfitTimeBlock {
  id: string;
  label: string;
  shortLabel: string;
  startIndex: number;
  endIndex: number; // inclusive
  minFeelsC: number;
  maxFeelsC: number;
  avgFeelsC: number;
  maxPrecipProb: number | null;
  totalPrecipMm: number | null;
  maxWindKmh: number | null;
  hasRain: boolean;
  hasSnow: boolean;
  headline: string;
  summary: string;
  layers: OutfitLayerItem[];
}

export interface TwelveHourOutfitPlan {
  available: boolean;
  headline: string;
  trendSummary: string;
  precipSummary: string;
  hours: OutfitHourlyPoint[];
  minFeelsC: number;
  maxFeelsC: number;
  tempSwingC: number;
  maxPrecipProb: number | null;
  wetStartLabel: string | null;
  blocks: OutfitTimeBlock[];
  fullDayLayers: OutfitLayerItem[];
  disclaimer: string;
}

export type GardenPlantingRating = 'ideal' | 'good' | 'fair' | 'hold';
export type GardenWateringAction =
  | 'skip-rain'
  | 'wait-rain'
  | 'check-soil'
  | 'water-am'
  | 'deep-water'
  | 'frost-hold';
export type GardenWateringStatus = 'skip' | 'light' | 'moderate' | 'heavy' | 'unavailable';
export type GardenCropTier = 'warm-season' | 'cool-season' | 'hardy-bulbs' | 'indoor-only';

export interface GardenDayPlan {
  date: string;
  dayName: string;
  dateShort: string;
  tempMaxC: number;
  tempMinC: number;
  precipMm: number | null;
  precipProb: number | null;
  windMaxKmh: number | null;
  plantingScore: number;
  plantingRating: GardenPlantingRating;
  plantingLabel: string;
  isOptimalDay: boolean;
  wateringAction: GardenWateringAction;
  wateringLabel: string;
  dayGuidance: string;
}

export interface SevenDayGardenPlan {
  available: boolean;
  optimalWindowLabel: string;
  optimalDayIndex: number;
  plantingHeadline: string;
  cropTier: GardenCropTier;
  cropGuidance: string;
  frostNightsCount: number;
  minWeekLowC: number | null;
  maxWeekHighC: number | null;
  weeklyRainMm: number | null;
  weeklyTargetMm: number;
  supplementalWaterMm: number | null;
  moistureCoveragePct: number | null;
  wateringStatus: GardenWateringStatus;
  wateringHeadline: string;
  wateringSummary: string;
  days: GardenDayPlan[];
  disclaimer: string;
}

export type PushDeliveryMode = 'off' | 'service-worker' | 'web-push';

export interface AlertNotificationSettings {
  enabled: boolean;
  minSeverity: AlertSeverity;
  disabledCityIds: string[];
}

export interface AlertNotificationPayload {
  alertId: string;
  cityId: string;
  cityName: string;
  severity: AlertSeverity;
  title: string;
  body: string;
  tag: string;
  icon: string;
  badge: string;
  url: string;
  requireInteraction: boolean;
  timestamp: number;
  source: AlertSource | 'test';
}

export interface DeliveredAlertRecord {
  id: string;
  alertId: string;
  cityId: string;
  cityName: string;
  severity: AlertSeverity;
  title: string;
  body: string;
  deliveredAt: number;
  channel: 'web-push' | 'service-worker';
}

export type WeatherChatMode = 'balanced' | 'fast';
export type WeatherChatRole = 'user' | 'model';

export interface WeatherChatMessage {
  id: string;
  role: WeatherChatRole;
  text: string;
  createdAt: number;
  mode?: WeatherChatMode;
  error?: boolean;
}
