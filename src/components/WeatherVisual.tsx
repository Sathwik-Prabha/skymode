import React from 'react';
import type { WeatherConditionInfo } from '../types/weather';

interface WeatherVisualProps {
  iconType: WeatherConditionInfo['iconType'];
  size?: 'sm' | 'md' | 'hero';
  className?: string;
}

const PETAL_ANGLES = [0, 36, 72, 108, 144, 180, 216, 252, 288, 324];

export const WeatherVisual: React.FC<WeatherVisualProps> = ({
  iconType,
  size = 'md',
  className = '',
}) => {
  const dim = size === 'hero' ? 200 : size === 'md' ? 36 : 24;
  const uid = React.useId().replace(/:/g, '');
  const isHero = size === 'hero';

  return (
    <svg
      width={dim}
      height={dim}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 overflow-visible ${className}`}
    >
      <defs>
        {/* Glossy 3D Gold Sun Core */}
        <radialGradient id={`sunCore-${uid}`} cx="38%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#FFFBE6" />
          <stop offset="32%" stopColor="#FFE082" />
          <stop offset="72%" stopColor="#FFBC52" />
          <stop offset="100%" stopColor="#F59436" />
        </radialGradient>
        <linearGradient id={`sunPetal-${uid}`} x1="60" y1="6" x2="60" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF5CC" stopOpacity="0.96" />
          <stop offset="55%" stopColor="#FFD270" stopOpacity="0.82" />
          <stop offset="100%" stopColor="#F5A642" stopOpacity="0.68" />
        </linearGradient>
        <radialGradient id={`sunGlow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="22%" stopColor="#FFF0B0" stopOpacity="0.68" />
          <stop offset="52%" stopColor="#FFC85E" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FFB84D" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`sunHaloOuter-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFF6D2" stopOpacity="0.46" />
          <stop offset="45%" stopColor="#FFD27A" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#FFE6A8" stopOpacity="0" />
        </radialGradient>
        <filter id={`sunBloom-${uid}`} x="-60%" y="-60%" width="220%" height="220%">
          <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="#FFE082" floodOpacity="0.72" />
          <feDropShadow dx="0" dy="2" stdDeviation="12" floodColor="#FFB74D" floodOpacity="0.42" />
        </filter>
        <linearGradient id={`sunSpec-${uid}`} x1="42" y1="36" x2="72" y2="66" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.94" />
          <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        {/* Warm Evening Backlit Orb */}
        <radialGradient id={`duskSun-${uid}`} cx="42%" cy="34%" r="66%">
          <stop offset="0%" stopColor="#FFF4CC" />
          <stop offset="45%" stopColor="#FFD27D" />
          <stop offset="82%" stopColor="#F59E5E" />
          <stop offset="100%" stopColor="#E67A4B" />
        </radialGradient>

        {/* Iridescent Crystal Crescent Moon */}
        <linearGradient id={`moon-${uid}`} x1="24" y1="14" x2="88" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F4E8FF" />
          <stop offset="30%" stopColor="#C4D8FF" />
          <stop offset="68%" stopColor="#8FD4F8" />
          <stop offset="100%" stopColor="#C3A8FF" />
        </linearGradient>
        <radialGradient id={`moonRimGlow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#86C8FF" stopOpacity="0.34" />
          <stop offset="55%" stopColor="#9B87F5" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#6366F1" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`moonEdge-${uid}`} x1="30" y1="20" x2="86" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="50%" stopColor="#B4E4FF" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#E0B8FF" stopOpacity="0.82" />
        </linearGradient>

        {/* Glossy 3D Glassmorphic Clouds */}
        <linearGradient id={`cloudLight-${uid}`} x1="22" y1="22" x2="94" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
          <stop offset="38%" stopColor="#E4EFFC" stopOpacity="0.92" />
          <stop offset="76%" stopColor="#B8CEE6" stopOpacity="0.86" />
          <stop offset="100%" stopColor="#8DA8C9" stopOpacity="0.84" />
        </linearGradient>
        <linearGradient id={`cloudWarm-${uid}`} x1="20" y1="36" x2="96" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF2E8" stopOpacity="0.94" />
          <stop offset="50%" stopColor="#E0C3BC" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#9A7E87" stopOpacity="0.84" />
        </linearGradient>
        <linearGradient id={`cloudDark-${uid}`} x1="20" y1="22" x2="98" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D2E0F2" stopOpacity="0.94" />
          <stop offset="38%" stopColor="#869EBD" stopOpacity="0.92" />
          <stop offset="78%" stopColor="#4F6382" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#33435E" stopOpacity="0.97" />
        </linearGradient>
        <linearGradient id={`cloudSpec-${uid}`} x1="34" y1="34" x2="72" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.72" />
          <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <filter id={`cloudDepth-${uid}`} x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#183058" floodOpacity="0.30" />
          <feDropShadow dx="0" dy="0" stdDeviation="8" floodColor="#B8D8FF" floodOpacity="0.22" />
        </filter>
        <linearGradient id={`rainDrop-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#C4F3FF" stopOpacity="0.45" />
          <stop offset="50%" stopColor="#60C8FF" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#2E9CE6" stopOpacity="0.98" />
        </linearGradient>
        <radialGradient id={`snowOrb-${uid}`} cx="35%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="65%" stopColor="#D2ECFF" />
          <stop offset="100%" stopColor="#8AC4F2" />
        </radialGradient>
        <linearGradient id={`bolt-${uid}`} x1="55" y1="62" x2="64" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFBE0" />
          <stop offset="45%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <filter id={`stormGlow-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
          <feDropShadow dx="0" dy="0" stdDeviation="4.5" floodColor="#FDE047" floodOpacity="0.65" />
        </filter>
      </defs>

      {iconType === 'clear-day' && (
        <g>
          {isHero ? (
            <>
              {/* Soft concentric white-gold outer corona */}
              <circle cx="60" cy="60" r="68" fill={`url(#sunHaloOuter-${uid})`} className="anim-pulse-soft" />
              <circle cx="60" cy="60" r="56" fill={`url(#sunGlow-${uid})`} className="anim-pulse-soft" />

              {/* Faint translucent bokeh lens flare circles angled toward center */}
              <circle cx="24" cy="84" r="10.5" fill="rgba(255, 244, 210, 0.16)" stroke="rgba(255,255,255,0.28)" strokeWidth="0.8" />
              <circle cx="38" cy="76" r="5.2" fill="rgba(182, 232, 255, 0.22)" />
              <circle cx="8" cy="96" r="14" fill="rgba(164, 224, 255, 0.12)" stroke="rgba(255,255,255,0.20)" strokeWidth="0.7" />
              <circle cx="96" cy="24" r="6.5" fill="rgba(255, 252, 230, 0.26)" />

              {/* Sculpted translucent 3D glass rays with golden bloom */}
              <g filter={`url(#sunBloom-${uid})`}>
                <g className="anim-spin-slow">
                  {PETAL_ANGLES.map((angle) => (
                    <path
                      key={angle}
                      d="M52 30 C53.8 17.5 57.2 8.5 60 6.5 C62.8 8.5 66.2 17.5 68 30 Z"
                      fill={`url(#sunPetal-${uid})`}
                      stroke="rgba(255,252,238,0.88)"
                      strokeWidth="1"
                      strokeLinejoin="round"
                      transform={`rotate(${angle} 60 60)`}
                    />
                  ))}
                </g>

                {/* Glossy beveled glass halo ring */}
                <circle
                  cx="60"
                  cy="60"
                  r="32"
                  fill="rgba(255,248,224,0.34)"
                  stroke="rgba(255,255,255,0.88)"
                  strokeWidth="1.5"
                />
                {/* Main luminous 3D sun sphere */}
                <circle
                  cx="60"
                  cy="60"
                  r="26.5"
                  fill={`url(#sunCore-${uid})`}
                  stroke="rgba(255,255,255,0.82)"
                  strokeWidth="1.1"
                />
              </g>

              {/* Soft inner white-gold radiance & curved specular glass reflection */}
              <circle cx="60" cy="60" r="19" fill="rgba(255,253,235,0.32)" />
              <ellipse
                cx="50"
                cy="46"
                rx="14.5"
                ry="8.5"
                transform="rotate(-24 50 46)"
                fill={`url(#sunSpec-${uid})`}
              />
              <circle cx="42.5" cy="54" r="2.4" fill="rgba(255,255,255,0.92)" />
            </>
          ) : (
            <>
              {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
                <line
                  key={angle}
                  x1="60"
                  y1="14"
                  x2="60"
                  y2="25"
                  stroke="#FDBA4D"
                  strokeWidth="7"
                  strokeLinecap="round"
                  transform={`rotate(${angle} 60 60)`}
                />
              ))}
              <circle cx="60" cy="60" r="25" fill={`url(#sunCore-${uid})`} />
            </>
          )}
        </g>
      )}

      {iconType === 'clear-night' && (
        <g>
          {isHero && (
            <>
              <circle cx="60" cy="62" r="56" fill={`url(#moonRimGlow-${uid})`} />
              {/* Concentric crystalline orbital halo rings */}
              <circle
                cx="60"
                cy="62"
                r="49"
                stroke="rgba(182,224,255,0.18)"
                strokeWidth="0.9"
              />
              <path
                d="M19 42 A 46 46 0 0 1 78 18"
                stroke="rgba(196,232,255,0.42)"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
              <path
                d="M28 96 A 42 42 0 0 0 98 78"
                stroke="rgba(186,214,255,0.28)"
                strokeWidth="1"
                strokeLinecap="round"
              />
              {/* Four-point celestial sparkles */}
              <path
                d="M24 22 L25.6 26.8 L30.4 28.4 L25.6 30 L24 34.8 L22.4 30 L17.6 28.4 L22.4 26.8 Z"
                fill="#E8F0FF"
                className="anim-twinkle"
              />
              <path
                d="M96 36 L97.2 39.2 L100.4 40.4 L97.2 41.6 L96 44.8 L94.8 41.6 L91.6 40.4 L94.8 39.2 Z"
                fill="#BCE6FF"
                className="anim-twinkle"
                style={{ animationDelay: '0.9s' }}
              />
              <circle cx="94" cy="76" r="2.2" fill="#A5F3FC" className="anim-twinkle" style={{ animationDelay: '1.5s' }} />
              <circle cx="28" cy="86" r="1.5" fill="#E9D5FF" className="anim-twinkle" style={{ animationDelay: '2.1s' }} />
            </>
          )}
          <g className={isHero ? 'anim-float-slow' : ''}>
            <path
              d="M72.5 22.5C55 26 42.5 41.5 42.5 59.5C42.5 80 59.2 96.5 79.8 96.5C86.2 96.5 92.2 94.8 97.2 91.8C89.5 101.2 77.8 107.2 64.6 107.2C41.2 107.2 22.2 88.2 22.2 64.8C22.2 42.8 39 24.7 60.5 22.6C64.8 22.2 68.8 22.1 72.5 22.5Z"
              fill={`url(#moon-${uid})`}
              stroke={`url(#moonEdge-${uid})`}
              strokeWidth={isHero ? '1.6' : '0.8'}
            />
            {isHero && (
              <>
                {/* Subtle crystalline lunar crater facets */}
                <circle cx="42" cy="74" r="6.5" fill="rgba(116,136,196,0.22)" />
                <circle cx="52" cy="88" r="4.2" fill="rgba(255,255,255,0.24)" />
                <circle cx="33" cy="57" r="4.8" fill="rgba(255,255,255,0.22)" />
                <path
                  d="M52 29 C36 39 28 56 32 76"
                  stroke="rgba(255,255,255,0.52)"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </>
            )}
          </g>
        </g>
      )}

      {iconType === 'partly-cloudy-day' && (
        <g>
          {isHero && (
            <circle cx="68" cy="48" r="42" fill={`url(#sunGlow-${uid})`} className="anim-pulse-soft" />
          )}
          <circle
            cx={isHero ? '68' : '76'}
            cy={isHero ? '46' : '42'}
            r={isHero ? '28' : '21'}
            fill={`url(#duskSun-${uid})`}
            stroke="rgba(255,248,224,0.68)"
            strokeWidth={isHero ? '1.2' : '0'}
          />
          {isHero && (
            <ellipse
              cx="57"
              cy="34"
              rx="12"
              ry="6.5"
              transform="rotate(-24 57 34)"
              fill={`url(#sunSpec-${uid})`}
            />
          )}
          <g className={isHero ? 'anim-float' : ''}>
            <path
              d="M32 88H86C95.4 88 103 80.6 103 71.5C103 63.2 96.8 56.4 88.7 55.2C85.8 44.1 75.7 36 63.7 36C50.1 36 39 46.6 38.1 60C29.5 61.1 23 68.3 23 77C23 83.1 26.8 88 32 88Z"
              fill={isHero ? `url(#cloudLight-${uid})` : `url(#cloudLight-${uid})`}
              stroke="rgba(255,255,255,0.72)"
              strokeWidth={isHero ? '1.2' : '0'}
            />
          </g>
        </g>
      )}

      {iconType === 'partly-cloudy-night' && (
        <g>
          {isHero && <circle cx="76" cy="40" r="34" fill={`url(#moonRimGlow-${uid})`} />}
          <path
            d="M84 22C75 24 68.5 31.8 68.5 41.2C68.5 51.8 77.1 60.4 87.7 60.4C91 60.4 94.2 59.5 96.9 58C92.8 62.9 86.7 66 79.8 66C67.5 66 57.6 56.1 57.6 43.8C57.6 32.3 66.5 22.8 77.8 21.7C80 21.5 82.1 21.6 84 22Z"
            fill={`url(#moon-${uid})`}
            stroke={`url(#moonEdge-${uid})`}
            strokeWidth={isHero ? '1.1' : '0'}
          />
          <g className={isHero ? 'anim-float' : ''}>
            <path
              d="M30 88H82C91.4 88 99 80.6 99 71.5C99 63.2 92.8 56.4 84.7 55.2C81.8 44.1 71.7 36 59.7 36C46.1 36 35 46.6 34.1 60C25.5 61.1 19 68.3 19 77C19 83.1 23.8 88 30 88Z"
              fill={`url(#cloudLight-${uid})`}
              stroke="rgba(255,255,255,0.62)"
              strokeWidth={isHero ? '1' : '0'}
            />
          </g>
        </g>
      )}

      {iconType === 'cloudy' && (
        <g filter={isHero ? `url(#cloudDepth-${uid})` : undefined}>
          <path
            d="M42 72H90C97.7 72 104 65.9 104 58.3C104 51.5 98.9 45.8 92.2 44.8C89.8 35.6 81.5 29 71.6 29C60.4 29 51.2 37.8 50.5 48.8C43.4 49.7 38 55.7 38 62.8C38 67.9 39.8 72 42 72Z"
            fill={`url(#cloudDark-${uid})`}
            stroke="rgba(255,255,255,0.42)"
            strokeWidth={isHero ? '1' : '0'}
            opacity="0.82"
            className={isHero ? 'anim-float-slow' : ''}
          />
          <g className={isHero ? 'anim-float' : ''}>
            <path
              d="M27 89H80C89.4 89 97 81.6 97 72.5C97 64.2 90.8 57.4 82.7 56.2C79.8 45.1 69.7 37 57.7 37C44.1 37 33 47.6 32.1 61C23.5 62.1 17 69.3 17 78C17 84.1 21.5 89 27 89Z"
              fill={`url(#cloudLight-${uid})`}
              stroke="rgba(255,255,255,0.82)"
              strokeWidth={isHero ? '1.3' : '0.4'}
            />
            {isHero && (
              <ellipse cx="52" cy="52" rx="18" ry="8.5" transform="rotate(-14 52 52)" fill={`url(#cloudSpec-${uid})`} />
            )}
          </g>
        </g>
      )}

      {iconType === 'fog' && (
        <g filter={isHero ? `url(#cloudDepth-${uid})` : undefined}>
          <path
            d="M30 68H86C94.3 68 101 61.4 101 53.3C101 45.9 95.5 39.8 88.3 38.7C85.7 28.8 76.7 21.6 66 21.6C53.9 21.6 44 31 43.2 43C35.5 44 29.8 50.4 29.8 58.2C29.8 63.6 29.9 68 30 68Z"
            fill={`url(#cloudLight-${uid})`}
            stroke="rgba(255,255,255,0.78)"
            strokeWidth={isHero ? '1.2' : '0.4'}
            opacity="0.92"
          />
          {isHero && (
            <ellipse cx="60" cy="37" rx="17" ry="7.5" transform="rotate(-12 60 37)" fill={`url(#cloudSpec-${uid})`} />
          )}
          <line x1="22" y1="80" x2="96" y2="80" stroke="rgba(226,238,252,0.84)" strokeWidth="5.5" strokeLinecap="round" className={isHero ? 'anim-float' : ''} />
          <line x1="30" y1="93" x2="88" y2="93" stroke="rgba(186,206,232,0.68)" strokeWidth="5" strokeLinecap="round" className={isHero ? 'anim-float-slow' : ''} />
        </g>
      )}

      {(iconType === 'drizzle' || iconType === 'rain') && (
        <g filter={isHero ? `url(#cloudDepth-${uid})` : undefined}>
          <g className={isHero ? 'anim-float-slow' : ''}>
            <path
              d="M28 72H84C93.4 72 101 64.6 101 55.5C101 47.2 94.8 40.4 86.7 39.2C83.8 28.1 73.7 20 61.7 20C48.1 20 37 30.6 36.1 44C27.5 45.1 21 52.3 21 61C21 67.1 24.1 72 28 72Z"
              fill={`url(#cloudDark-${uid})`}
              stroke="rgba(226,242,255,0.62)"
              strokeWidth={isHero ? '1.3' : '0.4'}
            />
            {isHero && (
              <ellipse cx="56" cy="36" rx="19" ry="8" transform="rotate(-12 56 36)" fill={`url(#cloudSpec-${uid})`} />
            )}
          </g>
          <g>
            {(iconType === 'rain' ? [38, 54, 70, 84] : [44, 62, 78]).map((x, idx) => (
              <line
                key={x}
                x1={x}
                y1="78"
                x2={x - 5}
                y2={iconType === 'rain' ? '98' : '91'}
                stroke={`url(#rainDrop-${uid})`}
                strokeWidth={isHero ? '4.2' : '5.5'}
                strokeLinecap="round"
                className={isHero ? 'anim-rain' : ''}
                style={{ animationDelay: `${idx * 0.28}s` }}
              />
            ))}
          </g>
        </g>
      )}

      {iconType === 'snow' && (
        <g filter={isHero ? `url(#cloudDepth-${uid})` : undefined}>
          <g className={isHero ? 'anim-float-slow' : ''}>
            <path
              d="M28 71H84C93.4 71 101 63.6 101 54.5C101 46.2 94.8 39.4 86.7 38.2C83.8 27.1 73.7 19 61.7 19C48.1 19 37 29.6 36.1 43C27.5 44.1 21 51.3 21 60C21 66.1 24.1 71 28 71Z"
              fill={`url(#cloudLight-${uid})`}
              stroke="rgba(255,255,255,0.84)"
              strokeWidth={isHero ? '1.3' : '0.4'}
            />
            {isHero && (
              <ellipse cx="56" cy="35" rx="19" ry="8" transform="rotate(-12 56 35)" fill={`url(#cloudSpec-${uid})`} />
            )}
          </g>
          {[38, 56, 74, 86].map((x, idx) => (
            <circle
              key={x}
              cx={x}
              cy={idx % 2 === 0 ? 84 : 93}
              r={isHero ? '4.2' : '4.5'}
              fill={`url(#snowOrb-${uid})`}
              stroke="rgba(255,255,255,0.75)"
              strokeWidth={isHero ? '0.7' : '0'}
              className={isHero ? 'anim-snow' : ''}
              style={{ animationDelay: `${idx * 0.45}s` }}
            />
          ))}
        </g>
      )}

      {iconType === 'thunderstorm' && (
        <g filter={isHero ? `url(#cloudDepth-${uid})` : undefined}>
          <path
            d="M28 70H84C93.4 70 101 62.6 101 53.5C101 45.2 94.8 38.4 86.7 37.2C83.8 26.1 73.7 18 61.7 18C48.1 18 37 28.6 36.1 42C27.5 43.1 21 50.3 21 59C21 65.1 24.1 70 28 70Z"
            fill={`url(#cloudDark-${uid})`}
            stroke="rgba(216,228,255,0.56)"
            strokeWidth={isHero ? '1.3' : '0.4'}
          />
          {isHero && (
            <ellipse cx="56" cy="34" rx="19" ry="8" transform="rotate(-12 56 34)" fill={`url(#cloudSpec-${uid})`} />
          )}
          <polygon
            points="62,65 49,88 60,88 54,107 75,80 63,80 71,65"
            fill={`url(#bolt-${uid})`}
            filter={isHero ? `url(#stormGlow-${uid})` : undefined}
            className={isHero ? 'anim-lightning' : ''}
          />
          <line
            x1="38"
            y1="78"
            x2="34"
            y2="93"
            stroke={`url(#rainDrop-${uid})`}
            strokeWidth={isHero ? '3.8' : '5'}
            strokeLinecap="round"
            className={isHero ? 'anim-rain' : ''}
          />
          <line
            x1="82"
            y1="78"
            x2="78"
            y2="93"
            stroke={`url(#rainDrop-${uid})`}
            strokeWidth={isHero ? '3.8' : '5'}
            strokeLinecap="round"
            className={isHero ? 'anim-rain' : ''}
            style={{ animationDelay: '0.5s' }}
          />
        </g>
      )}
    </svg>
  );
};
