import { useState, useEffect, useCallback } from 'react';
import { parseStoredValue, type Validator } from '../utils/storage';

export function useLocalStorage<T>(key: string, initialValue: T, validate?: Validator<T>): [T, (value: T | ((prev: T) => T)) => void] {
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = window.localStorage.getItem(key);
      return parseStoredValue(item, initialValue, validate);
    } catch {
      return initialValue;
    }
  });

  const setValue = useCallback(
    (value: T | ((prev: T) => T)) => {
      setStoredValue((prev) => {
        const next = value instanceof Function ? value(prev) : value;
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // ignore storage quota failures
        }
        return next;
      });
    },
    [key]
  );

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) {
        setStoredValue(parseStoredValue(e.newValue, initialValue, validate));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key, initialValue, validate]);

  return [storedValue, setValue];
}
