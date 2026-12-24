'use client';

/**
 * A socket, a switch or a light armed in the electric tray and placed by a click in the 3D view:
 * the ghost under the pointer, and the click told apart from a drag and from the chrome above.
 */

import { useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n/client';
import type { ElectricalKind } from '@/lib/design/types';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { StudioView } from '@/components/design/StudioControls';
import type { ViewerApi } from '@/components/design/Viewer3D';
import type { DesignActions } from '@/store/designStore';

/**
 * How far the pointer may travel between going down and coming up and still count as a
 * click. Past it the gesture was a drag — of the camera, or of a fitting already on the
 * wall — and a drag must not leave a new fitting where it started.
 */
const CLICK_SLOP_PX = 5;

type Inputs = {
  products: CatalogProduct[];
  view: StudioView;
  viewerApi: ViewerApi | null;
  /** Says over the canvas why something was not placed. */
  setRefused: (reason: string) => void;
  store: DesignActions;
};

export function useFittingPlacement({ products, view, viewerApi, setRefused, store }: Inputs) {
  const t = useT();
  const [electricalKind, setElectricalKind] = useState<ElectricalKind>('socket');
  const [electricalArmed, setElectricalArmed] = useState(false);
  /** The canvas layer alone — the floating chrome above it must not place anything. */
  const canvasLayer = useRef<HTMLDivElement | null>(null);
  /** Where the pointer went down, to tell a click from the end of a drag. */
  const pressAt = useRef<{ x: number; y: number } | null>(null);

  // The fitting riding on the pointer is put away when the tool is, and when the 3D view is left.
  useEffect(() => {
    if (!electricalArmed || view !== '3d') viewerApi?.clearElectricalPreview();
  }, [electricalArmed, view, viewerApi]);

  /**
   * An armed electrical kind lands where the 3D view is clicked — and only there.
   *
   * This listens on the whole workspace in the capture phase, and the workspace holds the
   * floating chrome as well as the canvas, so three things that are not "put a socket here"
   * used to look exactly like it:
   *
   *  - a click on a tray tile or the rail, which sits *over* the canvas: the ray went
   *    straight through the tray and found the wall behind it, so choosing a kind appeared
   *    to place one by itself;
   *  - a drag, whether of the camera or of a fitting already on the wall: the click that
   *    ends it arrives here, so repositioning a socket left a second one where the drag began;
   *  - a click on a fitting already there, which stacked another on top of it instead of
   *    selecting it.
   */
  const onWorkspaceClick = (event: React.MouseEvent) => {
    if (!electricalArmed || view !== '3d' || !viewerApi) return;
    // Only the canvas places; the chrome floating above it is not the room.
    if (!canvasLayer.current?.contains(event.target as Node)) return;
    // A drag is not a click, however the browser reports it.
    const from = pressAt.current;
    pressAt.current = null;
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > CLICK_SLOP_PX) return;
    // One already here: select it rather than stacking another on top.
    const hit = viewerApi.electricalAt(event.clientX, event.clientY);
    if (hit) {
      store.selectElement({ kind: 'electrical', id: hit });
      return;
    }
    const at = viewerApi.fixtureSpotAt(electricalKind, event.clientX, event.clientY);
    if (!at) return;
    const id = store.addElectricalPoint(electricalKind, at.position, at.roomId, products);
    // Refused when another fitting already holds that piece of wall; say so rather than
    // letting the click look like it did nothing.
    if (id) store.selectElement({ kind: 'electrical', id });
    else setRefused(t.build.fittingRefused);
  };

  const onWorkspacePress = (e: React.PointerEvent) => {
    pressAt.current = { x: e.clientX, y: e.clientY };
  };
  const onWorkspaceMove = (e: React.PointerEvent) => {
    // What is on the pointer is the fitting itself, ghosted and snapped to the wall
    // it would go on — the same thing a drag from the tray shows, and the same thing
    // carrying a piece of furniture shows. The armed tile is a tray away from where
    // the person is looking, so without this nothing on screen said what was coming.
    if (electricalArmed && view === '3d' && viewerApi && canvasLayer.current?.contains(e.target as Node)) {
      viewerApi.previewElectricalAt(electricalKind, e.clientX, e.clientY);
    }
  };

  return { electricalKind, setElectricalKind, electricalArmed, setElectricalArmed, canvasLayer, onWorkspaceClick, onWorkspacePress, onWorkspaceMove };
}
