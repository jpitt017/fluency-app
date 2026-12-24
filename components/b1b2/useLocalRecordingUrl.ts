'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { onLearningDataDeleted } from '@/lib/b1b2/learning-data-deleted.mjs';

/**
 * A practice recording the learner only listens back to. Nothing is uploaded.
 * It goes when the learner leaves the page or deletes their data.
 */
export function useLocalRecordingUrl() {
  const [url, setUrl] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  const replace = useCallback((recording: Blob | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = recording ? URL.createObjectURL(recording) : null;
    setUrl(urlRef.current);
  }, []);

  useEffect(() => {
    const stopListening = onLearningDataDeleted(() => replace(null));
    return () => {
      stopListening();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    };
  }, [replace]);

  return { url, keep: replace };
}
