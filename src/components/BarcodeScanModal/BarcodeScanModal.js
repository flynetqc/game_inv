'use client';

import ShelfPhotoScanner from './ShelfPhotoScanner';
import useLockBodyScroll from '@/hooks/useLockBodyScroll';
import styles from './BarcodeScanModal.module.css';

export default function BarcodeScanModal({
  allGames = [],
  existingLocations = [],
  onClose,
  onSaveLocations,
  onLocationCreated,
}) {
  useLockBodyScroll();
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <span className={styles.headerIcon}>📷</span>
            <div>
              <h2 className={styles.title}>Scanner d&apos;Étagère (Photo IA)</h2>
              <p className={styles.subtitle}>
                Photographiez vos étagères pour identifier et ranger vos jeux automatiquement avec Gemini Flash
              </p>
            </div>
          </div>
          <button className={styles.closeButton} onClick={onClose} title="Fermer" aria-label="Fermer">
            &times;
          </button>
        </div>

        <div className={styles.body}>
          <ShelfPhotoScanner
            allGames={allGames}
            existingLocations={existingLocations}
            onSaveLocations={onSaveLocations}
            onCreateLocation={onLocationCreated}
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  );
}
