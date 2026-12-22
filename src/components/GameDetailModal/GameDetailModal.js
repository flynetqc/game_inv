'use client';

import { useState } from 'react';
import useLockBodyScroll from '@/hooks/useLockBodyScroll';
import LocationBadge from '../LocationBadge/LocationBadge';
import styles from './GameDetailModal.module.css';

function normalizeList(val) {
  if (Array.isArray(val)) {
    return val.map((item) => String(item || '').trim()).filter(Boolean);
  }
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(/[,;\n]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

const MECHANICS_PREVIEW_LIMIT = 7;

export default function GameDetailModal({
  game,
  allCustomTags = [],
  existingLocations = [],
  parentGame = null,
  attachedExpansions = [],
  onSelectGame,
  onLocationCreated,
  onClose,
  onUpdateGame,
}) {
  useLockBodyScroll();
  const [location, setLocation] = useState(game.location || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  
  const [customTags, setCustomTags] = useState(game.customTags || []);
  const [newTag, setNewTag] = useState('');
  const [tagError, setTagError] = useState(null);
  const [showAllMechanics, setShowAllMechanics] = useState(false);

  const handleAddTag = async (e) => {
    e.preventDefault();
    const cleanTag = newTag.trim();
    if (!cleanTag) return;
    if (customTags.includes(cleanTag)) {
      setNewTag('');
      return;
    }

    try {
      const response = await fetch('/api/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId: game.id, tagName: cleanTag })
      });

      if (!response.ok) throw new Error("Erreur");

      const updatedTags = [...customTags, cleanTag];
      setCustomTags(updatedTags);
      onUpdateGame(game.id, { location: location.trim(), customTags: updatedTags });
      setTagError(null);
    } catch (err) {
      setTagError("Impossible d'ajouter le mot-clé.");
    } finally {
      setNewTag('');
    }
  };

  const handleQuickAddTag = async (tagName) => {
    if (customTags.includes(tagName)) return;
    try {
      const response = await fetch('/api/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId: game.id, tagName })
      });

      if (!response.ok) throw new Error("Erreur");

      const updatedTags = [...customTags, tagName];
      setCustomTags(updatedTags);
      onUpdateGame(game.id, { location: location.trim(), customTags: updatedTags });
      setTagError(null);
    } catch (err) {
      setTagError("Impossible d'ajouter le mot-clé.");
    }
  };

  const handleRemoveTag = async (tagName) => {
    try {
      const response = await fetch(`/api/tags?gameId=${game.id}&tagName=${encodeURIComponent(tagName)}`, {
        method: 'DELETE'
      });

      if (!response.ok) throw new Error("Erreur");

      const updatedTags = customTags.filter(t => t !== tagName);
      setCustomTags(updatedTags);
      onUpdateGame(game.id, { location: location.trim(), customTags: updatedTags });
      setTagError(null);
    } catch (err) {
      setTagError("Impossible de supprimer le mot-clé.");
    }
  };

  const handleRemoveBarcode = async () => {
    if (confirm(`Dissocier et supprimer le code-barres (${game.barcode}) de ce jeu ?`)) {
      try {
        fetch('/api/games/update', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: game.id, barcode: null })
        }).catch(e => console.warn(e));

        onUpdateGame(game.id, { barcode: null });
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const cleanLocation = location.trim();

    try {
      const response = await fetch('/api/games/update', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: game.id,
          location: cleanLocation,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Une erreur est survenue lors de l'enregistrement.");
      }

      if (
        cleanLocation &&
        onLocationCreated &&
        !existingLocations.some((loc) => loc.toLowerCase() === cleanLocation.toLowerCase())
      ) {
        onLocationCreated(cleanLocation);
      }

      onUpdateGame(game.id, { location: cleanLocation, customTags });
      onClose();
    } catch (err) {
      console.error(err);
      setError(err.message || "Erreur de connexion avec le serveur.");
    } finally {
      setSaving(false);
    }
  };

  const handleReturnToParentBox = async () => {
    setSaving(true);
    setError(null);

    try {
      const response = await fetch('/api/games/update', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: game.id,
          location: null,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Impossible de remettre l'extension dans la boîte.");
      }

      setLocation('');
      onUpdateGame(game.id, { location: null, customTags });
    } catch (err) {
      console.error(err);
      setError(err.message || "Erreur de connexion avec le serveur.");
    } finally {
      setSaving(false);
    }
  };

  // Convertir le texte de description en paragraphes
  const renderDescription = (text) => {
    if (!text) return <p>Aucune description disponible.</p>;
    
    // Remplacer les retours à la ligne répétés pour obtenir des paragraphes propres
    return text
      .split('\n')
      .filter(p => p.trim() !== '')
      .map((paragraph, index) => (
        <p key={index} className={styles.paragraph}>
          {paragraph}
        </p>
      ));
  };

  const trimmedParentLoc = parentGame?.location ? String(parentGame.location).trim() : '';
  const trimmedGameLoc = game.location ? String(game.location).trim() : '';
  const themesList = normalizeList(game.themes);
  const mechanicsList = normalizeList(game.mechanics);
  const visibleMechanics = showAllMechanics
    ? mechanicsList
    : mechanicsList.slice(0, MECHANICS_PREVIEW_LIMIT);
  const hiddenMechanicsCount = Math.max(0, mechanicsList.length - MECHANICS_PREVIEW_LIMIT);

  let playersStr = '';
  if (game.min_players && game.max_players) {
    playersStr =
      game.min_players === game.max_players
        ? `${game.min_players} ${game.min_players > 1 ? 'joueurs' : 'joueur'}`
        : `${game.min_players}–${game.max_players} joueurs`;
  } else if (game.min_players || game.max_players) {
    const count = game.min_players || game.max_players;
    playersStr = `${count} ${count > 1 ? 'joueurs' : 'joueur'}`;
  } else {
    playersStr = 'N/A';
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.container}>
          {/* Section Pochette & Édition Localisation */}
          <div className={styles.sidebar}>
            <div className={styles.imageWrapper}>
              {game.image_url || game.thumbnail_url ? (
                <img 
                  src={game.image_url || game.thumbnail_url} 
                  alt={game.title} 
                  className={styles.image}
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className={styles.imagePlaceholder}>
                  <span>🎲</span>
                </div>
              )}
            </div>

            <form onSubmit={handleSave} className={styles.locationForm}>
              <label htmlFor="locationInput" className={styles.label}>
                <LocationBadge location={location.trim() || 'A1'} size="sm" iconOnly />{' '}
                Localisation dans la bibliothèque
              </label>

              {game.item_type === 'expansion' && (parentGame || game.parent_name) && (
                <div className={styles.parentInfoBox}>
                  <span className={styles.parentInfoLabel}>Jeu de base :</span>
                  {parentGame && onSelectGame ? (
                    <button
                      type="button"
                      className={styles.parentLinkBtn}
                      onClick={() => onSelectGame(parentGame)}
                    >
                      {parentGame.title} ↗
                    </button>
                  ) : (
                    <span className={styles.parentInfoName}>{game.parent_name}</span>
                  )}
                </div>
              )}

              {game.item_type === 'expansion' && !location.trim() && (trimmedParentLoc || parentGame || game.parent_name) && (
                <div className={styles.inheritedStatusBadge}>
                  📦 Dans la boîte ({trimmedParentLoc || parentGame?.title || game.parent_name})
                </div>
              )}

              <input
                id="locationInput"
                type="text"
                placeholder="Ex: Étagère A, Niveau 2"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className={styles.input}
                disabled={saving}
              />

              {existingLocations.length > 0 && (
                <div className={styles.locationSuggestions}>
                  <span className={styles.locationSuggestionsLabel}>Emplacements existants :</span>
                  <div className={styles.locationSuggestionsList}>
                    {existingLocations.map((loc) => {
                      const isActive = location.trim().toLowerCase() === loc.toLowerCase();
                      return (
                        <button
                          type="button"
                          key={loc}
                          className={styles.locationSuggestionPill}
                          onClick={() => setLocation(loc)}
                          disabled={saving}
                        >
                          <LocationBadge location={loc} size="sm" active={isActive} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {error && <div className={styles.error}>{error}</div>}
              
              <div className={styles.formActions}>
                <button
                  type="button"
                  onClick={onClose}
                  className={styles.cancelButton}
                  disabled={saving}
                >
                  Fermer
                </button>
                <button
                  type="submit"
                  className={styles.saveButton}
                  disabled={saving}
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>

              {game.item_type === 'expansion' &&
                (trimmedGameLoc || location.trim()) && (
                  <button
                    type="button"
                    onClick={handleReturnToParentBox}
                    className={styles.returnToBoxBtn}
                    disabled={saving}
                  >
                    📦 Remettre dans la boîte du jeu de base
                  </button>
                )}
            </form>

            {/* Section Code-barres (UPC) */}
            {game.barcode && (
              <div className={styles.barcodeBox}>
                <div className={styles.barcodeHeader}>
                  <span>📷</span>
                  <span className={styles.barcodeLabel}>Code-barres (UPC/EAN)</span>
                </div>
                <div className={styles.barcodeRow}>
                  <code className={styles.barcodeCode}>{game.barcode}</code>
                  <button
                    type="button"
                    onClick={handleRemoveBarcode}
                    className={styles.barcodeDeleteBtn}
                    title="Supprimer ce code-barres"
                  >
                    🗑️ Dissocier
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Section Détails & Métadonnées */}
          <div className={styles.mainContent}>
            {/* Bandeau supérieur coloré */}
            <div className={styles.headerBanner}>
              <button
                type="button"
                className={styles.closeButton}
                onClick={onClose}
                aria-label="Fermer"
              >
                &times;
              </button>
              <h1 className={styles.title}>{game.title}</h1>
              <div className={styles.metaRow}>
                {game.year_published && (
                  <span className={styles.year}>{game.year_published}</span>
                )}
                {game.rating && (
                  <span className={styles.ratingBadge}>⭐ {game.rating.toFixed(1)} / 10</span>
                )}
                {game.num_plays > 0 && (
                  <span className={styles.playsBadge}>
                    🎲 {game.num_plays} {game.num_plays > 1 ? 'parties' : 'partie'}
                  </span>
                )}
                {game.item_type === 'expansion' && (
                  <span className={styles.expansionBadge}>Extension</span>
                )}
              </div>
            </div>

            {/* Barre de métadonnées horizontale */}
            <div className={styles.metaBar}>
              <div className={styles.metaBarItem}>
                <span className={styles.metaIcon} aria-hidden="true">👤</span>
                <span className={styles.metaValue}>{playersStr}</span>
              </div>
              <div className={styles.metaBarItem}>
                <span className={styles.metaIcon} aria-hidden="true">⏳</span>
                <span className={styles.metaValue}>
                  {game.playing_time ? `${game.playing_time} min` : 'N/A'}
                </span>
              </div>
              <div className={styles.metaBarItem}>
                <a
                  href={`https://boardgamegeek.com/boardgame/${game.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.bggLink}
                >
                  <span className={styles.bggPill}>BGG</span>
                  <span>#{game.id} ↗</span>
                </a>
              </div>
            </div>

            <div className={styles.contentBody}>
              {/* Thématiques et Mécaniques en 2 colonnes */}
              {(themesList.length > 0 || mechanicsList.length > 0) && (
                <div className={styles.taxonomyGrid}>
                  <div className={styles.taxonomyCol}>
                    <h3 className={styles.sectionTitle}>Thématiques</h3>
                    {themesList.length > 0 ? (
                      <ul className={styles.bulletList}>
                        {themesList.map((theme) => (
                          <li key={theme} className={styles.bulletItem}>
                            <span className={styles.bulletDot} aria-hidden="true" />
                            <span>{theme}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className={styles.emptyTaxonomy}>Aucune thématique</span>
                    )}
                  </div>

                  <div className={styles.taxonomyCol}>
                    <h3 className={styles.sectionTitle}>Mécaniques</h3>
                    {mechanicsList.length > 0 ? (
                      <ul className={styles.bulletList}>
                        {visibleMechanics.map((mechanic) => (
                          <li key={mechanic} className={styles.bulletItem}>
                            <span className={styles.bulletDot} aria-hidden="true" />
                            <span>{mechanic}</span>
                          </li>
                        ))}
                        {hiddenMechanicsCount > 0 && (
                          <li className={styles.bulletItem}>
                            <span className={styles.bulletDot} aria-hidden="true" />
                            <button
                              type="button"
                              className={styles.moreToggleBtn}
                              onClick={() => setShowAllMechanics((prev) => !prev)}
                            >
                              {showAllMechanics
                                ? 'Réduire'
                                : `+${hiddenMechanicsCount} autres`}
                            </button>
                          </li>
                        )}
                      </ul>
                    ) : (
                      <span className={styles.emptyTaxonomy}>Aucune mécanique</span>
                    )}
                  </div>
                </div>
              )}

              {/* Mots-clés personnalisés (Tags) */}
              <div className={styles.tagSection}>
                <h3 className={styles.sectionTitle}>Mes Mots-clés</h3>
                <div className={styles.tagsContainer}>
                  {customTags.length > 0 ? (
                    customTags.map((tag) => (
                      <span key={tag} className={styles.customTagPill}>
                        {tag}
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          className={styles.removeTagBtn}
                          title="Supprimer ce tag"
                        >
                          &times;
                        </button>
                      </span>
                    ))
                  ) : (
                    <span className={styles.noTags}>Aucun mot-clé personnalisé.</span>
                  )}
                </div>

                <form onSubmit={handleAddTag} className={styles.addTagForm}>
                  <input
                    type="text"
                    list={`existing-tags-${game.id}`}
                    placeholder="Ajouter un mot-clé..."
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    className={styles.tagInput}
                  />
                  <datalist id={`existing-tags-${game.id}`}>
                    {allCustomTags.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                  <button type="submit" className={styles.addTagBtn}>
                    Ajouter
                  </button>
                </form>

                {allCustomTags.filter((t) => !customTags.includes(t)).length > 0 && (
                  <div className={styles.existingTagsBar}>
                    <span className={styles.existingTagsLabel}>
                      🏷️ Mots-clés existants (cliquer pour ajouter) :
                    </span>
                    <div className={styles.existingTagsList}>
                      {allCustomTags
                        .filter((t) => !customTags.includes(t))
                        .map((tag) => (
                          <button
                            type="button"
                            key={tag}
                            onClick={() => handleQuickAddTag(tag)}
                            className={styles.existingTagBtn}
                            title={`Ajouter "${tag}"`}
                          >
                            + {tag}
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {tagError && <div className={styles.error}>{tagError}</div>}
              </div>

              {/* Extensions rattachées (pour un jeu de base) */}
              {game.item_type !== 'expansion' && attachedExpansions.length > 0 && (
                <div className={styles.tagSection}>
                  <h3 className={styles.sectionTitle}>
                    Extensions rattachées ({attachedExpansions.length})
                  </h3>
                  <div className={styles.attachedList}>
                    {attachedExpansions.map((exp) => {
                      const explicitLoc = exp.location ? String(exp.location).trim() : '';
                      return (
                        <button
                          type="button"
                          key={exp.id}
                          className={styles.attachedItem}
                          onClick={() => onSelectGame && onSelectGame(exp)}
                        >
                          <div className={styles.attachedThumbWrapper}>
                            {exp.thumbnail_url || exp.image_url ? (
                              <img
                                src={exp.thumbnail_url || exp.image_url}
                                alt={exp.title}
                                className={styles.attachedThumb}
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <span>🧩</span>
                            )}
                          </div>
                          <div className={styles.attachedInfo}>
                            <span className={styles.attachedTitle}>{exp.title}</span>
                            {exp.year_published && (
                              <span className={styles.attachedYear}>({exp.year_published})</span>
                            )}
                          </div>
                          {explicitLoc ? (
                            <LocationBadge location={explicitLoc} size="sm" />
                          ) : (
                            <span
                              className={`${styles.attachedBadge} ${styles.attachedBadgeBox}`}
                            >
                              {trimmedGameLoc
                                ? `📦 Dans la boîte (${trimmedGameLoc})`
                                : '📦 Dans la boîte'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Description */}
              <div className={styles.descriptionSection}>
                <h3 className={styles.sectionTitle}>Description</h3>
                <div className={styles.descriptionText}>
                  {renderDescription(game.description)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
