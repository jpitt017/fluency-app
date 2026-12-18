'use client';

import { useLayoutEffect } from 'react';
import { clearPageDeletionGeneration, setPageDeletionGeneration } from '@/lib/b1b2/deletion-epoch.mjs';

/**
 * Hand the server-loaded deletion generation to every recorder and saver on
 * this page. Rendered by the page's server component, so a reload or a
 * navigation always replaces it with the value the database holds now.
 */
export default function DeletionEpochSync({ generation, completedAt = null }: { generation: string | null; completedAt?: string | null }) {
  // A layout effect runs before the browser paints, so no record button can be
  // pressed before the value is in place; it re-runs after router.refresh().
  useLayoutEffect(() => {
    const token = setPageDeletionGeneration(generation, completedAt);
    return () => clearPageDeletionGeneration(token);
  }, [generation, completedAt]);
  return null;
}
