import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * Navigates back in history when an in-app navigation entry exists,
 * falling back to `fallbackPath` on direct deep links or fresh tabs.
 */
export function useSafeBack(fallbackPath = '/'): () => void {
  const navigate = useNavigate();
  const location = useLocation();

  return useCallback(() => {
    const historyIdx =
      typeof window !== 'undefined' &&
      window.history.state &&
      typeof (window.history.state as { idx?: unknown }).idx === 'number'
        ? ((window.history.state as { idx: number }).idx)
        : null;

    if (location.key !== 'default' || (historyIdx !== null && historyIdx > 0)) {
      navigate(-1);
      return;
    }

    navigate(fallbackPath, { replace: true });
  }, [fallbackPath, location.key, navigate]);
}
