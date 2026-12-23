import { useMemo } from 'react';
import type { AirQualityData, AqiCategory, AqiScale } from '../types/weather';
import { classifyAqi } from '../utils/weather';

export interface DerivedAirQuality {
  value: number | null;
  category: AqiCategory;
  meterPct: number;
  available: boolean;
  pollutants: Array<{
    key: 'pm25' | 'pm10' | 'ozone' | 'no2';
    label: string;
    formatted: string;
  }>;
}

export function useAirQuality(airQuality: AirQualityData, scale: AqiScale): DerivedAirQuality {
  return useMemo(() => {
    const value = scale === 'us' ? airQuality.usAqi : airQuality.europeanAqi;
    const category = classifyAqi(value, scale);
    const meterPct =
      value !== null
        ? Math.max(4, Math.min(100, scale === 'us' ? (value / 300) * 100 : (value / 100) * 100))
        : 0;

    return {
      value,
      category,
      meterPct,
      available: airQuality.available && value !== null,
      pollutants: [
        {
          key: 'pm25',
          label: 'PM2.5',
          formatted: airQuality.pm25 !== null ? `${airQuality.pm25.toFixed(1)} µg/m³` : '—',
        },
        {
          key: 'pm10',
          label: 'PM10',
          formatted: airQuality.pm10 !== null ? `${airQuality.pm10.toFixed(1)} µg/m³` : '—',
        },
        {
          key: 'ozone',
          label: 'Ozone (O₃)',
          formatted: airQuality.ozone !== null ? `${Math.round(airQuality.ozone)} µg/m³` : '—',
        },
        {
          key: 'no2',
          label: 'NO₂',
          formatted:
            airQuality.nitrogenDioxide !== null
              ? `${airQuality.nitrogenDioxide.toFixed(1)} µg/m³`
              : '—',
        },
      ],
    };
  }, [airQuality, scale]);
}
