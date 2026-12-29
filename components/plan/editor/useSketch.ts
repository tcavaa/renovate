'use client';

import { useEffect, useRef, useState } from 'react';
import type { SnapGuide } from '@/lib/design/plan/drawing';
import type { PaintTarget } from '@/lib/design/finishes/paint';
import type { Vec2 } from '@/lib/design/types';
import type { EditorTool } from '../PlanEditor';
import type { DraftRailing, DraftRun, Gesture, GhostOpening, Hover, ToolInHand } from './board';

/** What the pointer and the tool in hand are in the middle of — nothing the plan knows about yet. */
export type Sketch = ReturnType<typeof useSketch>;

export function useSketch() {
  const gestureRef = useRef<Gesture | null>(null);
  /** The gesture lives in its ref: a change to it asks for a render, and with it a drawing, through this. */
  const [, setGestureVersion] = useState(0);
  /** The view is being slid by hand — the cursor closes on the sheet. */
  const [grabbing, setGrabbing] = useState(false);
  const [hover, setHover] = useState<Hover>({ kind: null });
  const [pointerWorld, setPointerWorld] = useState<Vec2 | null>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  /** The wall run being drawn. */
  const [draftWall, setDraftWall] = useState<DraftRun | null>(null);
  const [draftBeam, setDraftBeam] = useState<DraftRun | null>(null);
  /** The tile or strip the paint brush is over. */
  const [paintHover, setPaintHover] = useState<PaintTarget | null>(null);
  const [ghostOpening, setGhostOpening] = useState<GhostOpening | null>(null);
  const [draftRailing, setDraftRailing] = useState<DraftRailing | null>(null);
  return {
    gestureRef,
    setGestureVersion,
    grabbing,
    setGrabbing,
    hover,
    setHover,
    pointerWorld,
    setPointerWorld,
    guides,
    setGuides,
    draftWall,
    setDraftWall,
    draftBeam,
    setDraftBeam,
    paintHover,
    setPaintHover,
    ghostOpening,
    setGhostOpening,
    draftRailing,
    setDraftRailing,
  };
}

/** A new tool drops whatever the old one was in the middle of. */
export function useDropSketchOnToolChange(sketch: Sketch, tool: EditorTool, paintScope: ToolInHand['paintScope']): void {
  const { gestureRef, setDraftWall, setDraftBeam, setDraftRailing, setGhostOpening, setPaintHover, setGuides } = sketch;
  useEffect(() => {
    setDraftWall(null);
    setDraftBeam(null);
    setDraftRailing(null);
    setGhostOpening(null);
    setPaintHover(null);
    setGuides([]);
    gestureRef.current = null;
  }, [tool, paintScope, gestureRef, setDraftWall, setDraftBeam, setDraftRailing, setGhostOpening, setPaintHover, setGuides]);
}
