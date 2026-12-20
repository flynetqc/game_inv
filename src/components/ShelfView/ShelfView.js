'use client';

import { useState } from 'react';
import styles from './ShelfView.module.css';

const MAX_BOXES_PER_STACK = 4;

function chunkIntoStacks(gamesList, maxPerStack = MAX_BOXES_PER_STACK) {
  const stacks = [];
  for (let i = 0; i < gamesList.length; i += maxPerStack) {
    stacks.push(gamesList.slice(i, i + maxPerStack));
  }
  return stacks;
}

export default function ShelfView({ games = [], onSelectGame }) {
  const [hoveredGame, setHoveredGame] = useState(null);
  const [popupPos, setPopupPos] = useState(null);

  // Filtrer tous les jeux et extensions qui ont un EMPLACEMENT de rangement
  const placedGames = games.filter((g) => g.location && g.location.trim() !== '');

  // Grouper les jeux par tablette / localisation (ex: "A1", "A2", "B1"...)
  const shelfGroups = placedGames.reduce((acc, game) => {
    const loc = game.location.trim();
    if (!acc[loc]) {
      acc[loc] = [];
    }
    acc[loc].push(game);
    return acc;
  }, {});

  // Trier les étagères par ordre alphabétique/numérique de localisation (A1, A2, B1...)
  const sortedShelfLocations = Object.keys(shelfGroups).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );

  const handleMouseEnter = (e, game) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const isNearTop = rect.top < 250;
    const rawCenter = rect.left + rect.width / 2;
    const clampedLeft =
      typeof window !== 'undefined'
        ? Math.max(145, Math.min(window.innerWidth - 145, rawCenter))
        : rawCenter;

    setPopupPos({
      top: isNearTop ? rect.bottom + 10 : rect.top - 10,
      left: clampedLeft,
      isFlipped: isNearTop,
    });
    setHoveredGame(game);
  };

  const handleMouseLeave = () => {
    setHoveredGame(null);
    setPopupPos(null);
  };

  if (placedGames.length === 0) {
    return (
      <div className={styles.emptyState}>
        <div className={styles.emptyIcon}>📚</div>
        <h3>Aucun jeu rangé sur les tablettes</h3>
        <p>
          Pour voir apparaître vos jeux sur les étagères physiques de la bibliothèque, attribuez un emplacement de rangement (ex: <em>A1</em>, <em>C1</em>) dans leur fiche ou via le bouton <strong>📋 Synchro Sheet</strong>.
        </p>
      </div>
    );
  }

  let playersStr = '';
  if (hoveredGame) {
    if (hoveredGame.min_players && hoveredGame.max_players) {
      playersStr =
        hoveredGame.min_players === hoveredGame.max_players
          ? `${hoveredGame.min_players} j.`
          : `${hoveredGame.min_players}-${hoveredGame.max_players} j.`;
    }
  }

  return (
    <div className={styles.container}>
      {/* En-tête résumé */}
      <div className={styles.summaryHeader}>
        <div className={styles.summaryTitle}>
          <span>📚 Mode Bibliothèque Physique</span>
        </div>
        <span className={styles.summaryCount}>
          {placedGames.length} boîte{placedGames.length > 1 ? 's' : ''} rangée
          {placedGames.length > 1 ? 's' : ''} sur {sortedShelfLocations.length} tablette
          {sortedShelfLocations.length > 1 ? 's' : ''}
        </span>
      </div>

      {/* Rendu des tablettes physiques en grille responsive de piles horizontales */}
      {sortedShelfLocations.map((location) => {
        const shelfGames = shelfGroups[location];
        const stacks = chunkIntoStacks(shelfGames, MAX_BOXES_PER_STACK);

        return (
          <div key={location} className={styles.shelfGroup}>
            {/* Titre de la tablette */}
            <div className={styles.shelfLabelRow}>
              <span className={styles.shelfBadge}>
                <span>📍 Tablette</span> <strong>{location}</strong>
              </span>
              <span className={styles.shelfGameCount}>
                {shelfGames.length} boîte{shelfGames.length > 1 ? 's' : ''}
              </span>
            </div>

            {/* Grille responsive (1 à 5 colonnes) de piles de 4 boîtes max alignées vers le bas */}
            <div className={styles.shelfGrid}>
              {stacks.map((stack, stackIndex) => (
                <div key={`${location}-stack-${stackIndex}`} className={styles.boxStack}>
                  {stack.map((game) => {
                    const coverUrl = game.thumbnail_url || game.image_url || '';
                    const badgeText = game.rating
                      ? `★ ${game.rating.toFixed(1)}`
                      : game.year_published
                        ? `${game.year_published}`
                        : null;

                    return (
                      <div
                        key={game.id}
                        className={styles.gameBox}
                        onMouseEnter={(e) => handleMouseEnter(e, game)}
                        onMouseLeave={handleMouseLeave}
                        onClick={() => onSelectGame(game)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectGame(game);
                          }
                        }}
                      >
                        {coverUrl && (
                          <img
                            src={coverUrl}
                            alt=""
                            aria-hidden="true"
                            className={styles.boxBgImage}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <div className={styles.boxOverlay} aria-hidden="true" />

                        <div className={styles.boxContent}>
                          <div className={styles.boxThumbWrapper}>
                            {coverUrl ? (
                              <img
                                src={coverUrl}
                                alt={game.title}
                                className={styles.boxThumb}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <span className={styles.boxThumbPlaceholder}>🎲</span>
                            )}
                          </div>

                          <span className={styles.boxTitle} title={game.title}>
                            {game.title}
                          </span>

                          {badgeText && (
                            <span
                              className={`${styles.boxBadge} ${
                                game.rating ? styles.boxBadgeRating : ''
                              }`}
                            >
                              {badgeText}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Planche de bois de la tablette */}
            <div className={styles.shelfPlank} />
          </div>
        );
      })}

      {/* Floating Fixed Overlay Popup (Z-Index 99999) */}
      {hoveredGame && popupPos && (
        <div
          className={`${styles.fixedPopup} ${popupPos.isFlipped ? styles.popupFlipped : ''}`}
          style={{
            top: `${popupPos.top}px`,
            left: `${popupPos.left}px`,
          }}
          onMouseEnter={() => {}}
          onMouseLeave={handleMouseLeave}
          onClick={(e) => {
            e.stopPropagation();
            onSelectGame(hoveredGame);
            handleMouseLeave();
          }}
        >
          <div className={styles.popupImageWrapper}>
            {hoveredGame.image_url || hoveredGame.thumbnail_url ? (
              <img
                src={hoveredGame.image_url || hoveredGame.thumbnail_url}
                alt={hoveredGame.title}
                className={styles.popupImage}
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className={styles.popupPlaceholder}>🎲</div>
            )}
          </div>

          <div className={styles.popupContent}>
            <span className={styles.popupTitle}>{hoveredGame.title}</span>

            <div className={styles.popupMeta}>
              {hoveredGame.year_published && <span>({hoveredGame.year_published})</span>}
              {hoveredGame.rating && (
                <span className={styles.popupRating}>⭐ {hoveredGame.rating.toFixed(1)}</span>
              )}
              {playersStr && <span>👤 {playersStr}</span>}
              {hoveredGame.location && (
                <span style={{ color: '#2563eb', fontWeight: '700' }}>
                  📍 {hoveredGame.location}
                </span>
              )}
            </div>
          </div>

          <button
            className={styles.popupBtn}
            onClick={(e) => {
              e.stopPropagation();
              onSelectGame(hoveredGame);
              handleMouseLeave();
            }}
          >
            🔍 Ouvrir la fiche détaillée
          </button>
        </div>
      )}
    </div>
  );
}
