'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import {
  parseBgStatsChallenges,
  pickDefaultChallengeUuid,
} from '@/lib/bgStatsParser';
import styles from './ChallengesView.module.css';

function formatDateRange(startDate, endDate) {
  if (startDate && endDate) return `${startDate} → ${endDate}`;
  if (startDate) return `Depuis le ${startDate}`;
  if (endDate) return `Jusqu'au ${endDate}`;
  return 'Sans limite de date';
}

export default function ChallengesView({
  challengesData = null,
  allGames = [],
  onImportChallenges,
  onSelectGame,
}) {
  const challenges = useMemo(
    () => (Array.isArray(challengesData?.challenges) ? challengesData.challenges : []),
    [challengesData]
  );

  const [selectedUuid, setSelectedUuid] = useState(() =>
    pickDefaultChallengeUuid(challenges)
  );
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'in_progress' | 'completed'
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const fileInputRef = useRef(null);

  useEffect(() => {
    if (challenges.length === 0) {
      setSelectedUuid('');
      return;
    }
    const stillExists = challenges.some((ch) => ch.uuid === selectedUuid);
    if (!stillExists) {
      setSelectedUuid(pickDefaultChallengeUuid(challenges));
    }
  }, [challenges, selectedUuid]);

  const geekShelfById = useMemo(() => {
    const map = new Map();
    allGames.forEach((g) => map.set(Number(g.id), g));
    return map;
  }, [allGames]);

  const activeChallenge = useMemo(() => {
    if (challenges.length === 0) return null;
    return challenges.find((ch) => ch.uuid === selectedUuid) || challenges[0];
  }, [challenges, selectedUuid]);

  const enrichedGames = useMemo(() => {
    if (!activeChallenge) return [];
    const targetPlays = activeChallenge.value2 || 1;
    return (activeChallenge.games || []).map((item) => {
      const gsGame = item.bggId ? geekShelfById.get(Number(item.bggId)) || null : null;
      const isComplete = item.playsCount >= targetPlays;
      const coverUrl =
        gsGame?.image_url || gsGame?.thumbnail_url || item.urlThumb || null;

      return {
        ...item,
        gsGame,
        isComplete,
        coverUrl,
        location: gsGame?.location ? gsGame.location.trim() : null,
      };
    });
  }, [activeChallenge, geekShelfById]);

  const completedCount = useMemo(
    () => enrichedGames.filter((g) => g.isComplete).length,
    [enrichedGames]
  );
  const inProgressCount = enrichedGames.length - completedCount;

  const filteredGames = useMemo(() => {
    if (statusFilter === 'completed') return enrichedGames.filter((g) => g.isComplete);
    if (statusFilter === 'in_progress') return enrichedGames.filter((g) => !g.isComplete);
    return enrichedGames;
  }, [enrichedGames, statusFilter]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    setError(null);
    setFeedback(null);

    try {
      const text = await file.text();
      const parsedChallenges = parseBgStatsChallenges(text);

      if (parsedChallenges.length === 0) {
        throw new Error('Aucun défi trouvé dans ce fichier BG Stats.');
      }

      const payload = {
        importedAt: new Date().toISOString(),
        fileName: file.name,
        challenges: parsedChallenges,
      };

      if (onImportChallenges) {
        await onImportChallenges(payload);
      }

      const defaultUuid = pickDefaultChallengeUuid(parsedChallenges);
      setSelectedUuid(defaultUuid);
      setStatusFilter('all');
      setFeedback(
        `✅ ${parsedChallenges.length} défi${parsedChallenges.length > 1 ? 's' : ''} importé${parsedChallenges.length > 1 ? 's' : ''} avec succès depuis « ${file.name} » !`
      );
    } catch (err) {
      console.error('Erreur import BG Stats:', err);
      setError(err.message || "Impossible d'analyser le fichier JSON BG Stats.");
    } finally {
      setImporting(false);
    }
  };

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const hiddenInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".json,application/json"
      className={styles.hiddenInput}
      onChange={handleFileChange}
    />
  );

  // État vide : aucun export importé
  if (challenges.length === 0) {
    return (
      <div className={styles.emptyCard}>
        {hiddenInput}
        <div className={styles.emptyIcon}>🏆</div>
        <h3>Mes Défis (Board Game Stats)</h3>
        <p>
          Importez votre fichier d&apos;export <strong>.json</strong> de Board Game Stats pour
          suivre vos défis (10X10, 20X5, etc.) avec vos pochettes et vos emplacements de
          tablettes GeekShelf. Le fichier est analysé entièrement dans votre navigateur sans
          rien envoyer ni modifier dans votre collection BGG.
        </p>
        {error && <div className={styles.errorBanner}>⚠️ {error}</div>}
        <button
          type="button"
          className={styles.importBtn}
          onClick={triggerFilePicker}
          disabled={importing}
        >
          {importing
            ? '⏳ Analyse du fichier JSON…'
            : '📥 Importer mes défis BG Stats (.json)'}
        </button>
      </div>
    );
  }

  const targetGames = activeChallenge?.value1 || enrichedGames.length;
  const targetPlays = activeChallenge?.value2 || 1;
  const totalTargetPlays = activeChallenge?.totalTargetPlays || targetGames * targetPlays;
  const totalCappedPlays = activeChallenge?.totalCappedPlays || 0;
  const progressPercent =
    totalTargetPlays > 0
      ? Math.min(100, Math.round((totalCappedPlays / totalTargetPlays) * 100))
      : 0;
  const isChallengeFullyDone =
    activeChallenge?.completed ||
    (targetGames > 0 && completedCount >= targetGames);

  return (
    <div className={styles.container}>
      {hiddenInput}

      {/* Barre supérieure : sélecteur de défi + import */}
      <div className={styles.topBar}>
        <div className={styles.selectorGroup}>
          <label htmlFor="bgstats-challenge-select" className={styles.selectLabel}>
            🏆 Défi affiché
          </label>
          <select
            id="bgstats-challenge-select"
            value={activeChallenge?.uuid || ''}
            onChange={(e) => {
              setSelectedUuid(e.target.value);
              setStatusFilter('all');
            }}
            className={styles.challengeSelect}
          >
            {challenges.map((ch) => (
              <option key={ch.uuid} value={ch.uuid}>
                {ch.completed ? '✅ ' : '🎯 '}
                {ch.name} ({ch.completedGamesCount}/{ch.value1})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          className={styles.reimportBtn}
          onClick={triggerFilePicker}
          disabled={importing}
        >
          {importing
            ? '⏳ Analyse…'
            : '📥 Importer mes défis BG Stats (.json)'}
        </button>
      </div>

      {error && <div className={styles.errorBanner}>⚠️ {error}</div>}
      {feedback && <div className={styles.successBanner}>{feedback}</div>}

      {/* Résumé global du défi actif */}
      {activeChallenge && (
        <div className={styles.summaryCard}>
          <div className={styles.summaryTop}>
            <div>
              <div className={styles.summaryTitleRow}>
                <h3 className={styles.challengeTitle}>{activeChallenge.name}</h3>
                <span
                  className={`${styles.statusBadge} ${
                    isChallengeFullyDone ? styles.statusDone : styles.statusActive
                  }`}
                >
                  {isChallengeFullyDone ? '✓ Complété' : 'En cours'}
                </span>
              </div>
              <span className={styles.dateRange}>
                📅 {formatDateRange(activeChallenge.startDate, activeChallenge.endDate)}
                {challengesData?.importedAt && (
                  <>
                    {' · '}Synchro :{' '}
                    {new Date(challengesData.importedAt).toLocaleDateString('fr-CA')}
                  </>
                )}
              </span>
            </div>

            <div className={styles.kpiRow}>
              <div className={styles.kpiBox}>
                <span className={styles.kpiValue}>
                  {completedCount} / {targetGames}
                </span>
                <span className={styles.kpiLabel}>jeux complétés</span>
              </div>
              <div className={styles.kpiBox}>
                <span className={styles.kpiValue}>
                  {totalCappedPlays} / {totalTargetPlays}
                </span>
                <span className={styles.kpiLabel}>parties ({progressPercent}%)</span>
              </div>
            </div>
          </div>

          <div className={styles.progressTrack}>
            <div
              className={`${styles.progressFill} ${
                isChallengeFullyDone ? styles.progressFillDone : ''
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* Filtres rapides */}
      <div className={styles.filterRow}>
        <button
          type="button"
          className={`${styles.filterPill} ${statusFilter === 'all' ? styles.filterPillActive : ''}`}
          onClick={() => setStatusFilter('all')}
        >
          Tous ({enrichedGames.length})
        </button>
        <button
          type="button"
          className={`${styles.filterPill} ${
            statusFilter === 'in_progress' ? styles.filterPillActive : ''
          }`}
          onClick={() => setStatusFilter('in_progress')}
        >
          En cours ({inProgressCount})
        </button>
        <button
          type="button"
          className={`${styles.filterPill} ${
            statusFilter === 'completed' ? styles.filterPillActive : ''
          }`}
          onClick={() => setStatusFilter('completed')}
        >
          Complétés ({completedCount})
        </button>
      </div>

      {/* Grille des jeux du défi */}
      {filteredGames.length > 0 ? (
        <div className={styles.gamesGrid}>
          {filteredGames.map((item) => {
            const dotCount = targetPlays;
            const capped = Math.min(item.playsCount, targetPlays);
            const itemPct =
              targetPlays > 0 ? Math.min(100, Math.round((capped / targetPlays) * 100)) : 0;

            return (
              <div
                key={`${activeChallenge.uuid}-${item.gameRefId}`}
                className={`${styles.gameCard} ${
                  item.isComplete ? styles.gameCardDone : ''
                } ${item.gsGame ? styles.gameCardClickable : ''}`}
                onClick={() => {
                  if (item.gsGame && onSelectGame) {
                    onSelectGame(item.gsGame);
                  }
                }}
              >
                <div className={styles.coverWrapper}>
                  {item.coverUrl ? (
                    <img
                      src={item.coverUrl}
                      alt={item.name}
                      className={styles.coverImg}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className={styles.coverPlaceholder}>🎲</div>
                  )}

                  {item.isComplete && (
                    <span className={styles.doneBadge} title="Objectif atteint">
                      ✓
                    </span>
                  )}

                  {item.location && (
                    <button
                      type="button"
                      className={styles.locationBadge}
                      title="Ouvrir la fiche du jeu"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (item.gsGame && onSelectGame) {
                          onSelectGame(item.gsGame);
                        }
                      }}
                    >
                      📍 {item.location}
                    </button>
                  )}
                </div>

                <div className={styles.cardBody}>
                  <h4 className={styles.gameTitle} title={item.name}>
                    {item.name}
                  </h4>

                  {!item.gsGame && (
                    <span className={styles.notInCollectionPill}>
                      Hors collection GeekShelf
                    </span>
                  )}

                  <div className={styles.progressMeta}>
                    <span
                      className={`${styles.playCounter} ${
                        item.isComplete ? styles.playCounterDone : ''
                      }`}
                    >
                      {item.playsCount} / {targetPlays}{' '}
                      {item.playsCount > 1 ? 'parties' : 'partie'}
                    </span>
                    {item.lastPlayDate && (
                      <span className={styles.lastPlay}>{item.lastPlayDate}</span>
                    )}
                  </div>

                  {dotCount <= 12 ? (
                    <div className={styles.dotsRow} aria-label={`${item.playsCount} sur ${targetPlays}`}>
                      {Array.from({ length: dotCount }).map((_, idx) => {
                        const filled = idx < item.playsCount;
                        return (
                          <span
                            key={idx}
                            className={`${styles.dot} ${
                              filled
                                ? item.isComplete
                                  ? styles.dotDone
                                  : styles.dotFilled
                                : ''
                            }`}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <div className={styles.miniProgressTrack}>
                      <div
                        className={`${styles.miniProgressFill} ${
                          item.isComplete ? styles.progressFillDone : ''
                        }`}
                        style={{ width: `${itemPct}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className={styles.emptyFilterState}>
          <p>Aucun jeu ne correspond à ce filtre pour ce défi.</p>
        </div>
      )}
    </div>
  );
}
