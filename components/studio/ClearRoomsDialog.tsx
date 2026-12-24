'use client';

import { Eraser } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useT } from '@/lib/i18n/client';

/**
 * Emptying the flat is one click away from everything else on the bar, and it cannot be
 * undone by looking for the furniture again — so it asks, and version 01 (the flat as
 * the studio found it) is there to go back to either way.
 */
export function ClearRoomsDialog({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-danger/10 text-danger">
            <Eraser className="h-6 w-6" />
          </div>
          <DialogTitle className="text-center">{t.build.emptyRooms}</DialogTitle>
          <DialogDescription className="text-center">{t.build.emptyRoomsConfirm}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button
            variant="ink"
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
          >
            <Eraser className="h-4 w-4" />
            {t.build.emptyRooms}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
