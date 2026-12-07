import { useEffect } from 'react';
import { loadSeasonPreference, resolveActiveSeason, subscribeSeason } from '../lib/season';

/**
 * Controlled non-interactive night backdrop shared across routes.
 * Replaces body background-attachment: fixed and syncs data-season tokens
 * from the existing seasonal store without adding animation loops or blur.
 */
export function NightBackdrop() {
  useEffect(() => {
    const syncSeasonAttr = (season: string) => {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.season = season;
      }
    };

    syncSeasonAttr(resolveActiveSeason(loadSeasonPreference()));
    const unsubscribe = subscribeSeason((_pref, active) => {
      syncSeasonAttr(active);
    });

    return () => {
      unsubscribe();
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.season;
      }
    };
  }, []);

  return (
    <div
      className="night-backdrop pointer-events-none fixed inset-0 overflow-hidden"
      aria-hidden="true"
    />
  );
}
