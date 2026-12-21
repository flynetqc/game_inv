'use client';

import { useState, useRef } from 'react';
import styles from './FixTypesModal.module.css';

const BATCH_SIZE = 20;
const BATCH_DELAY_MS = 1100;

export default function FixTypesModal({ games = [], onTypesUpdated, onClose }) {
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState(null);

  const [currentBatch, setCurrentBatch] = useState(0);
  const [totalBatches, setTotalBatches] = useState(Math.ceil(games.length / BATCH_SIZE));
  const [processedCount, setProcessedCount] = useState(0);
  const [toExpansionCount, setToExpansionCount] = useState(0);
  const [toStandaloneCount, setToStandaloneCount] = useState(0);
  const [parentLinkedCount, setParentLinkedCount] = useState(0);
  const [unchangedCount, setUnchangedCount] = useState(0);
  const [notFoundCount, setNotFoundCount] = useState(0);
  const [batchErrors, setBatchErrors] = useState(0);
  const [reclassified, setReclassified] = useState([]);

  const cancelRef = useRef(false);

  const totalGames = games.length;
  const percent =
    totalGames > 0 ? Math.min(100, Math.round((processedCount / totalGames) * 100)) : 0;

  const currentBaseCount = games.filter((g) => g.item_type !== 'expansion').length;
  const currentExpCount = games.filter((g) => g.item_type === 'expansion').length;

  const handleStart = async () => {
    if (games.length === 0) return;

    cancelRef.current = false;
    setRunning(true);
    setFinished(false);
    setStopped(false);
    setError(null);
    setCurrentBatch(0);
    setProcessedCount(0);
    setToExpansionCount(0);
    setToStandaloneCount(0);
    setParentLinkedCount(0);
    setUnchangedCount(0);
    setNotFoundCount(0);
    setBatchErrors(0);
    setReclassified([]);

    const batches = [];
    for (let i = 0; i < games.length; i += BATCH_SIZE) {
      batches.push(games.slice(i, i + BATCH_SIZE));
    }
    setTotalBatches(batches.length);

    let stoppedByUser = false;
    let fatalError = null;

    for (let i = 0; i < batches.length; i++) {
      if (cancelRef.current) {
        stoppedByUser = true;
        break;
      }

      const batch = batches[i];
      setCurrentBatch(i + 1);

      const ids = batch.map((g) => g.id);
      const currentTypes = {};
      batch.forEach((g) => {
        currentTypes[String(g.id)] = g.item_type || 'standalone';
      });

      try {
        const res = await fetch('/api/bgg/fix-types', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids, currentTypes }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          // Erreur de configuration (ex: clé BGG manquante) : arrêt immédiat
          if (res.status === 400 || res.status === 401 || res.status === 403) {
            fatalError = data.error || `Erreur HTTP ${res.status}`;
            break;
          }
          setBatchErrors((prev) => prev + 1);
          setError(data.error || `Erreur sur le lot ${i + 1} (HTTP ${res.status}).`);
        } else {
          setToExpansionCount((prev) => prev + (data.toExpansionCount || 0));
          setToStandaloneCount((prev) => prev + (data.toStandaloneCount || 0));
          setParentLinkedCount((prev) => prev + (data.parentLinkedCount || 0));
          setUnchangedCount((prev) => prev + (data.unchangedCount || 0));
          setNotFoundCount((prev) => prev + (data.notFoundCount || 0));

          if (Array.isArray(data.updated) && data.updated.length > 0) {
            setReclassified((prev) => [...data.updated, ...prev]);
          }
          const allChanges =
            Array.isArray(data.parentUpdates) && data.parentUpdates.length > 0
              ? data.parentUpdates
              : Array.isArray(data.updated)
                ? data.updated
                : [];
          if (allChanges.length > 0 && onTypesUpdated) {
            onTypesUpdated(allChanges);
          }
        }
      } catch (err) {
        setBatchErrors((prev) => prev + 1);
        setError(err.message || `Erreur réseau sur le lot ${i + 1}.`);
      }

      setProcessedCount((prev) => Math.min(totalGames, prev + batch.length));

      if (i < batches.length - 1 && !cancelRef.current) {
        await new Promise((resolve) => setTimeout(resolve, BATCH_DELAY_MS));
      }
    }

    if (fatalError) {
      setError(fatalError);
    }

    setRunning(false);
    setStopped(stoppedByUser);
    setFinished(!fatalError);
  };

  const handleStop = () => {
    cancelRef.current = true;
  };

  return (
    <div className="modal-backdrop" onClick={!running ? onClose : undefined}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <span className={styles.headerIcon}>🧩</span>
            <div>
              <h2 className={styles.title}>Resynchroniser les types (Base / Extension)</h2>
              <p className={styles.subtitle}>
                Vérifie le type BGG et rattache chaque extension à son jeu de base (`parent_bgg_id`) par lots de 20
              </p>
            </div>
          </div>
          {!running && (
            <button className={styles.closeButton} onClick={onClose} aria-label="Fermer">
              &times;
            </button>
          )}
        </div>

        <div className={styles.body}>
          <div className={styles.safetyBanner}>
            <span>🛡️</span>
            <span>
              <strong>Aucune perte de données :</strong> cet outil met à jour{' '}
              <strong>uniquement</strong> le type (Jeu de base / Extension) dans SQLite. Vos
              emplacements, codes-barres, mots-clés et overrides Supabase restent intacts.
            </span>
          </div>

          <div className={styles.statsRow}>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>Total</span>
              <strong className={styles.statValue}>{totalGames}</strong>
            </div>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>Jeux de base</span>
              <strong className={styles.statValue}>{currentBaseCount}</strong>
            </div>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>Extensions</span>
              <strong className={styles.statValue}>{currentExpCount}</strong>
            </div>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>Lots de 20</span>
              <strong className={styles.statValue}>{totalBatches}</strong>
            </div>
          </div>

          {(running || finished || processedCount > 0) && (
            <div className={styles.progressSection}>
              <div className={styles.progressHeader}>
                <span>
                  {running
                    ? `Lot ${currentBatch} / ${totalBatches} en cours…`
                    : stopped
                      ? `Interrompu au lot ${currentBatch} / ${totalBatches}`
                      : `Terminé (${currentBatch} / ${totalBatches} lots)`}
                </span>
                <strong>
                  {processedCount} / {totalGames} ({percent}%)
                </strong>
              </div>
              <div className={styles.progressTrack}>
                <div className={styles.progressFill} style={{ width: `${percent}%` }} />
              </div>

              <div className={styles.resultCounters}>
                <span className={`${styles.counterPill} ${styles.pillExp}`}>
                  🧩 +{toExpansionCount} en Extension
                </span>
                <span className={`${styles.counterPill} ${styles.pillBase}`}>
                  📦 +{toStandaloneCount} en Jeu de base
                </span>
                {parentLinkedCount > 0 && (
                  <span className={`${styles.counterPill} ${styles.pillExp}`}>
                    🔗 {parentLinkedCount} lien(s) parent
                  </span>
                )}
                <span className={styles.counterPill}>
                  ✓ {unchangedCount} inchangés
                </span>
                {notFoundCount > 0 && (
                  <span className={styles.counterPill}>
                    ? {notFoundCount} ignorés
                  </span>
                )}
                {batchErrors > 0 && (
                  <span className={`${styles.counterPill} ${styles.pillErr}`}>
                    ⚠️ {batchErrors} erreur(s) de lot
                  </span>
                )}
              </div>
            </div>
          )}

          {finished && !error && (
            <div className={styles.successBanner}>
              ✅ {stopped ? 'Analyse interrompue.' : 'Resynchronisation terminée !'}{' '}
              <strong>{toExpansionCount}</strong> jeu{toExpansionCount > 1 ? 'x' : ''} reclassé
              {toExpansionCount > 1 ? 's' : ''} en Extension,{' '}
              <strong>{toStandaloneCount}</strong> en Jeu de base ({unchangedCount} inchangés).
            </div>
          )}

          {error && <div className={styles.errorBanner}>⚠️ {error}</div>}

          {reclassified.length > 0 && (
            <div className={styles.listSection}>
              <h3 className={styles.listTitle}>
                Jeux reclassés ({reclassified.length})
              </h3>
              <div className={styles.reclassifiedList}>
                {reclassified.map((item) => (
                  <div key={item.id} className={styles.reclassifiedRow}>
                    <span className={styles.gameTitle}>{item.title}</span>
                    <span className={styles.typeTransition}>
                      {item.oldType === 'expansion' ? 'Extension' : 'Jeu de base'} →{' '}
                      <strong
                        className={
                          item.newType === 'expansion' ? styles.textExp : styles.textBase
                        }
                      >
                        {item.newType === 'expansion' ? '🧩 Extension' : '📦 Jeu de base'}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className={styles.footer}>
          {running ? (
            <button type="button" className={styles.stopBtn} onClick={handleStop}>
              ⏹️ Arrêter
            </button>
          ) : (
            <>
              <button type="button" className={styles.cancelBtn} onClick={onClose}>
                Fermer
              </button>
              <button
                type="button"
                className={styles.startBtn}
                onClick={handleStart}
                disabled={totalGames === 0}
              >
                {processedCount > 0
                  ? '🔄 Relancer la resynchronisation'
                  : '🚀 Lancer la resynchronisation'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
