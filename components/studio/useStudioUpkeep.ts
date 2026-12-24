'use client';

/**
 * What the studio puts right on its own as the design, the catalogue and the kept versions
 * arrive: the calculation's picks go in, everything that is bought gets its product (doors and
 * windows, radiators, fittings, equipment, made-to-measure kitchens), the versions are fetched
 * and the flat as the studio found it is kept as version 01.
 */

import { useEffect } from 'react';
import { useT } from '@/lib/i18n/client';
import { openingProductKind } from '@/lib/design/plan/openings';
import { equipmentSignature } from '@/lib/design/technical/equipment';
import { kitchenMaterialSignature } from '@/lib/design/layout/kitchen';
import { loadDesignVersions } from '@/store/saveDesign';
import { useDesignStore, type DesignActions, type DesignStore } from '@/store/designStore';
import type { useProjectId } from '@/components/projects/ProjectGate';
import type { CatalogProduct } from '@/lib/design/products/matcher';

type Upkeep = Pick<DesignStore, 'plan' | 'items' | 'electrical' | 'pendingPicks'> & { projectId: ReturnType<typeof useProjectId>; products: CatalogProduct[]; store: DesignActions };

export function useStudioUpkeep({ plan, items, electrical, pendingPicks, projectId, products, store }: Upkeep) {
  const t = useT();

  // Calculator picks that arrived for an existing design go into it once the catalogue is here.
  useEffect(() => {
    if (pendingPicks && products.length > 0) store.applyPendingPicks(products);
  }, [pendingPicks, products, store]);

  // Every door and window is a product where the catalogue has one — also in a design
  // saved before doors and windows were products, and one dropped on the 2D board, which
  // knows nothing of the catalogue.
  const openingsWithoutProduct = plan?.rooms.reduce((n, r) => n + r.openings.filter((o) => !!openingProductKind(o) && !o.product).length, 0) ?? 0;
  useEffect(() => {
    if (products.length > 0 && openingsWithoutProduct > 0) store.ensureOpeningProducts(products);
  }, [products, openingsWithoutProduct, store]);

  // Every radiator is a product too, its sections counted from its room — also in a design
  // saved before radiators were products, and after a room was resized under one.
  const radiatorSignature = plan ? (plan.technical?.points ?? []).filter((p) => p.kind === 'radiator').map((p) => `${p.id}:${p.product?.productId ?? ''}:${p.product?.qty ?? ''}:${p.sections ?? ''}`).join('|') + `#${plan.rooms.map((r) => r.areaM2).join(',')}` : '';
  useEffect(() => {
    if (products.length > 0 && radiatorSignature.includes(':')) store.ensureRadiatorProducts(products);
  }, [products, radiatorSignature, store]);

  // And every socket, switch and light: a fitting placed before its kind was sold — a TV or a
  // data socket — is bought as the catalogue's best of its kind once there is one.
  const fittingsWithoutProduct = electrical.filter((p) => !p.product).length;
  useEffect(() => {
    if (products.length > 0 && fittingsWithoutProduct > 0) store.ensureFixtureProducts(products);
  }, [products, fittingsWithoutProduct, store]);

  // So is the equipment — the panel, the boiler, the air conditioners, a hood in the kitchen
  // and a fan in the bathroom, the drains — each the right kind for the room it is in.
  const equipmentKey = equipmentSignature(plan);
  useEffect(() => {
    if (products.length > 0 && equipmentKey) store.ensureEquipmentProducts(products);
  }, [products, equipmentKey, store]);

  // A made-to-measure kitchen is made in one of the kitchen maker's materials, bought by the façade it has.
  const kitchenKey = kitchenMaterialSignature(items);
  useEffect(() => {
    if (products.length > 0 && kitchenKey) store.ensureKitchenMaterials(products);
  }, [products, kitchenKey, store]);

  // The kept versions arrive on their own (they are left out of the page and the browser's copy).
  const versionsLoaded = useDesignStore((s) => s.versionsLoaded);
  useEffect(() => {
    if (!versionsLoaded) void loadDesignVersions(projectId).catch(() => undefined);
  }, [versionsLoaded, projectId]);

  // The existing house is kept the first time the studio opens on a plan — once the versions
  // are here, so a baseline already kept is found rather than taken again.
  useEffect(() => {
    if (versionsLoaded && plan && plan.rooms.length > 0) store.ensureExistingVersion(t.build.versionStart);
    // Once per plan identity is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.rooms.length, versionsLoaded]);
}
