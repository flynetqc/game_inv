'use client';

import { useEffect } from 'react';

let activeLockCount = 0;
let previousBodyOverflow = '';
let previousHtmlOverflow = '';

/**
 * Verrouille le défilement de l'arrière-plan tant qu'au moins une modale est ouverte.
 * Utilise un compteur de référence pour éviter de relâcher le verrou lors de la
 * transition d'une modale à une autre (ex. ouverture d'une extension rattachée).
 */
export default function useLockBodyScroll(active = true) {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;

    if (activeLockCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      previousHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
    }
    activeLockCount += 1;

    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1);
      if (activeLockCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
        document.documentElement.style.overflow = previousHtmlOverflow;
      }
    };
  }, [active]);
}
