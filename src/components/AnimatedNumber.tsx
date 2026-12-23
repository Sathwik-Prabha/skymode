import React from 'react';
import type { TemperatureUnit } from '../types/weather';
import { convertTempNumber } from '../utils/weather';

interface AnimatedNumberProps {
  value: number;
  durationMs?: number;
  className?: string;
}

/**
 * Odometer-style rolling digits: each digit is a 0-9 column that
 * translates vertically in place when the value changes (e.g. °C -> °F),
 * instead of the number being swapped instantly.
 * Reduced motion is handled in CSS (.sky-odo-strip transition disabled
 * under prefers-reduced-motion and the app's .reduce-motion class).
 */
export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  durationMs = 650,
  className,
}) => {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded)).split('');

  return (
    <span
      className={`sky-odo ${className ?? ''}`}
      role="text"
      aria-label={String(rounded)}
    >
      {sign && (
        <span className="sky-odo-sign" aria-hidden="true">
          {sign}
        </span>
      )}
      {digits.map((d, i) => (
        <span key={digits.length - i} className="sky-odo-digit" aria-hidden="true">
          <span
            className="sky-odo-strip"
            style={{
              transform: `translateY(-${Number(d)}em)`,
              transitionDuration: `${durationMs}ms`,
            }}
          >
            {Array.from({ length: 10 }, (_, n) => (
              <span key={n} className="sky-odo-cell">
                {n}
              </span>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
};

interface AnimatedTempProps {
  celsius: number | null | undefined;
  unit: TemperatureUnit;
  className?: string;
  /** Append the degree sign (default true), e.g. 27° */
  degree?: boolean;
}

/** Temperature that rolls in place when the °C/°F unit toggles. */
export const AnimatedTemp: React.FC<AnimatedTempProps> = ({
  celsius,
  unit,
  className,
  degree = true,
}) => {
  if (celsius === null || celsius === undefined || !Number.isFinite(celsius)) {
    return <span className={className}>—</span>;
  }
  return (
    <span className={className}>
      <AnimatedNumber value={convertTempNumber(celsius, unit)} />
      {degree ? '°' : ''}
    </span>
  );
};
