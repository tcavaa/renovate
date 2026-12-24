'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The studio's full screen. `setWorkspace` is the workspace's ref callback; `workspaceEl` is the
 * element itself, for what is portalled into it (the tour).
 */
export function useWorkspaceFullscreen() {
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [workspaceEl, setWorkspaceEl] = useState<HTMLDivElement | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  // The workspace itself goes full screen (not the page), so the header and step strip drop
  // away and the canvas gets every pixel; the floating chrome stays with it.
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === workspaceRef.current && !!workspaceRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void workspaceRef.current?.requestFullscreen?.();
  }, []);
  const setWorkspace = useCallback((el: HTMLDivElement | null) => {
    workspaceRef.current = el;
    setWorkspaceEl(el);
  }, []);

  return { workspaceEl, setWorkspace, fullscreen, toggleFullscreen };
}
