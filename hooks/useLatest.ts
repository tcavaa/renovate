'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * The latest value of something that changes between renders, for handlers and effects that
 * outlive one and must not run again when it changes (a parent's callbacks, the plan the camera
 * frames). Written once the render is on the page — never while rendering, which React may throw
 * away — and before any `useEffect`, or any layout effect declared after it, reads it. The ref is
 * the same object for the component's life, so naming it as a dependency changes nothing.
 */
export function useLatest<T>(value: T): RefObject<T> {
  const latestRef = useRef(value);
  useLayoutEffect(() => {
    latestRef.current = value;
  });
  return latestRef;
}
