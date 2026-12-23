import { useCallback, useEffect, useRef, useState } from 'react';
import type { SkyQuality } from '../types/weather';

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export interface SkySceneRuntime {
  isDocumentVisibleRef: React.MutableRefObject<boolean>;
  effectiveQuality: 'low' | 'medium' | 'high';
  effectiveQualityRef: React.MutableRefObject<'low' | 'medium' | 'high'>;
  gyroSupported: boolean;
  gyroEnabled: boolean;
  gyroNotice: string | null;
  gyroOffsetRef: React.MutableRefObject<{ yaw: number; pitch: number }>;
  toggleGyro: () => Promise<void>;
  reportFrameTimeMs: (frameMs: number) => void;
}

export function useSkyScene(qualitySetting: SkyQuality): SkySceneRuntime {
  const isDocumentVisibleRef = useRef<boolean>(
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );

  const [autoTier, setAutoTier] = useState<'low' | 'medium' | 'high'>('high');
  const effectiveQuality: 'low' | 'medium' | 'high' =
    qualitySetting === 'low' ? 'low' : qualitySetting === 'high' ? 'high' : autoTier;
  const effectiveQualityRef = useRef<'low' | 'medium' | 'high'>(effectiveQuality);
  effectiveQualityRef.current = effectiveQuality;

  const [gyroSupported, setGyroSupported] = useState(false);
  const [gyroEnabled, setGyroEnabled] = useState(false);
  const [gyroNotice, setGyroNotice] = useState<string | null>(null);
  const gyroOffsetRef = useRef<{ yaw: number; pitch: number }>({ yaw: 0, pitch: 0 });
  const gyroBaselineRef = useRef<{ alpha: number; beta: number } | null>(null);

  const slowFramesRef = useRef<number>(0);
  const fastFramesRef = useRef<number>(0);

  useEffect(() => {
    const onVisibility = () => {
      isDocumentVisibleRef.current = document.visibilityState === 'visible';
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const hasOrientation = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    setGyroSupported(hasOrientation && isCoarsePointer);
  }, []);

  useEffect(() => {
    if (!gyroEnabled) {
      gyroBaselineRef.current = null;
      gyroOffsetRef.current = { yaw: 0, pitch: 0 };
      return;
    }

    const onOrientation = (event: DeviceOrientationEvent) => {
      const alpha = event.alpha;
      const beta = event.beta;
      if (alpha === null || beta === null) return;
      if (!gyroBaselineRef.current) {
        gyroBaselineRef.current = { alpha, beta };
      }
      let dAlpha = alpha - gyroBaselineRef.current.alpha;
      if (dAlpha > 180) dAlpha -= 360;
      if (dAlpha < -180) dAlpha += 360;
      const dBeta = beta - gyroBaselineRef.current.beta;
      gyroOffsetRef.current = {
        yaw: Math.max(-0.55, Math.min(0.55, (dAlpha * Math.PI) / 180)),
        pitch: Math.max(-0.35, Math.min(0.35, (dBeta * Math.PI) / 180)),
      };
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, [gyroEnabled]);

  const toggleGyro = useCallback(async () => {
    if (gyroEnabled) {
      setGyroEnabled(false);
      setGyroNotice(null);
      return;
    }
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setGyroNotice('Gyroscope sensors are unavailable on this device.');
      return;
    }
    const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof ctor.requestPermission === 'function') {
      try {
        const res = await ctor.requestPermission();
        if (res !== 'granted') {
          setGyroNotice('Motion sensor permission was declined.');
          return;
        }
      } catch {
        setGyroNotice('Motion sensor permission could not be requested.');
        return;
      }
    }
    setGyroNotice(null);
    setGyroEnabled(true);
  }, [gyroEnabled]);

  const reportFrameTimeMs = useCallback(
    (frameMs: number) => {
      if (qualitySetting !== 'auto') return;
      if (frameMs > 42) {
        slowFramesRef.current += 1;
        fastFramesRef.current = 0;
        if (slowFramesRef.current >= 45) {
          slowFramesRef.current = 0;
          setAutoTier((prev) => (prev === 'high' ? 'medium' : 'low'));
        }
      } else if (frameMs < 20) {
        fastFramesRef.current += 1;
        slowFramesRef.current = Math.max(0, slowFramesRef.current - 1);
        if (fastFramesRef.current >= 160) {
          fastFramesRef.current = 0;
          setAutoTier((prev) => (prev === 'low' ? 'medium' : 'high'));
        }
      }
    },
    [qualitySetting]
  );

  return {
    isDocumentVisibleRef,
    effectiveQuality,
    effectiveQualityRef,
    gyroSupported,
    gyroEnabled,
    gyroNotice,
    gyroOffsetRef,
    toggleGyro,
    reportFrameTimeMs,
  };
}
