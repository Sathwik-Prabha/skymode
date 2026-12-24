import type { GeoLocation } from '../types/weather';

export const DEFAULT_CITIES: GeoLocation[] = [
  {
    id: '5128581',
    name: 'New York',
    admin1: 'New York',
    country: 'United States',
    countryCode: 'US',
    latitude: 40.71427,
    longitude: -74.00597,
    timezone: 'America/New_York',
  },
  {
    id: '1850147',
    name: 'Tokyo',
    admin1: 'Tokyo',
    country: 'Japan',
    countryCode: 'JP',
    latitude: 35.6895,
    longitude: 139.69171,
    timezone: 'Asia/Tokyo',
  },
  {
    id: '2643743',
    name: 'London',
    admin1: 'England',
    country: 'United Kingdom',
    countryCode: 'GB',
    latitude: 51.50853,
    longitude: -0.12574,
    timezone: 'Europe/London',
  },
];

const [newYork, tokyo, london] = DEFAULT_CITIES;
export const mumbai: GeoLocation = {
  id: '1275339', name: 'Mumbai', admin1: 'Maharashtra', country: 'India', countryCode: 'IN',
  latitude: 19.07283, longitude: 72.88261, timezone: 'Asia/Kolkata',
};

export const popularCities: GeoLocation[] = [
  london, newYork, tokyo, mumbai,
  {
    id: '1880252', name: 'Singapore', country: 'Singapore', countryCode: 'SG',
    latitude: 1.28967, longitude: 103.85007, timezone: 'Asia/Singapore',
  },
  {
    id: '292223', name: 'Dubai', admin1: 'Dubai', country: 'United Arab Emirates', countryCode: 'AE',
    latitude: 25.07725, longitude: 55.30927, timezone: 'Asia/Dubai',
  },
];
