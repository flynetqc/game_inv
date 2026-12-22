'use client';

import { useState, useRef, useMemo } from 'react';
import useLockBodyScroll from '@/hooks/useLockBodyScroll';
import styles from './InventorySyncModal.module.css';

const CSV_TEMPLATE_CONTENT = [
  'Tablette,Nom du jeu,BGG_ID',
  'A1,Wingspan,266192',
  'A1,Les Tribus du Vent,',
  'A2,Clank!: Catacombs,365717',
  'B1,Coimbra,',
].join('\n');

function getDelimiterLabel(delimiter) {
  if (delimiter === ';') return 'point-virgule (;)';
  if (delimiter === '\t') return 'tabulation (TSV)';
  return 'virgule (,)';
}

function getItemTypeLabel(itemType) {
  return itemType === 'expansion' ? 'Extension' : 'Jeu de base';
}

export default function InventorySyncModal({
  allGames = [],
  existingLocations = [],
  onClose,
  onSyncSuccess,
}) {
  useLockBodyScroll();
  const [step, setStep] = useState('upload'); // 'upload' ou 'preview'
  const [file, setFile] = useState(null);
  const [rawText, setRawText] = useState('');
  const [useTextMode, setUseTextMode] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [infoNotice, setInfoNotice] = useState(null);
  const [syncReport, setSyncReport] = useState(null);

  // Étape 2 : Aperçu et validation éditable
  const [activeTab, setActiveTab] = useState('ready'); // 'ready' | 'ambiguous' | 'duplicate' | 'not_found' | 'missing'
  const [previewItems, setPreviewItems] = useState([]);
  const [clearMissingLocations, setClearMissingLocations] = useState(false);

  const fileInputRef = useRef(null);

  const gameById = useMemo(() => {
    const map = new Map();
    allGames.forEach((g) => map.set(Number(g.id), g));
    return map;
  }, [allGames]);

  const sortedAllGames = useMemo(() => {
    return [...allGames].sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  }, [allGames]);

  const newLocationsLowerSet = useMemo(() => {
    const set = new Set();
    (syncReport?.newLocations || []).forEach((loc) => set.add(loc.trim().toLowerCase()));
    return set;
  }, [syncReport]);

  // Analyse dynamique des statuts et doublons dans l'aperçu
  const enrichedItems = useMemo(() => {
    const idCounts = new Map();
    previewItems.forEach((item) => {
      if (item.selectedGameId) {
        const numId = Number(item.selectedGameId);
        idCounts.set(numId, (idCounts.get(numId) || 0) + 1);
      }
    });

    return previewItems.map((item) => {
      const selectedGame = item.selectedGameId
        ? gameById.get(Number(item.selectedGameId)) || item.matchedGame || null
        : null;
      const existingLocation = selectedGame?.location
        ? String(selectedGame.location).trim()
        : null;
      const isDuplicateInCsv = Boolean(
        selectedGame && (idCounts.get(Number(selectedGame.id)) || 0) > 1
      );
      const alreadyOnSameShelf = Boolean(
        existingLocation &&
          item.newLocation &&
          existingLocation.toLowerCase() === item.newLocation.trim().toLowerCase()
      );
      const alreadyOnOtherShelf = Boolean(existingLocation && !alreadyOnSameShelf);

      let effectiveStatus = 'ready';
      if (!selectedGame) {
        effectiveStatus = 'not_found';
      } else if (isDuplicateInCsv || alreadyOnSameShelf || alreadyOnOtherShelf) {
        effectiveStatus = 'duplicate';
      } else if (item.userConfirmed) {
        effectiveStatus = 'ready';
      } else if (item.baseStatus === 'ambiguous') {
        effectiveStatus = 'ambiguous';
      } else {
        effectiveStatus = 'ready';
      }

      return {
        ...item,
        selectedGame,
        existingLocation,
        isDuplicateInCsv,
        alreadyOnSameShelf,
        alreadyOnOtherShelf,
        isNewLocation: Boolean(
          item.newLocation && newLocationsLowerSet.has(item.newLocation.trim().toLowerCase())
        ),
        effectiveStatus,
      };
    });
  }, [previewItems, gameById, newLocationsLowerSet]);

  const grouped = useMemo(() => {
    const groups = {
      ready: [],
      ambiguous: [],
      duplicate: [],
      not_found: [],
    };
    enrichedItems.forEach((it) => {
      groups[it.effectiveStatus].push(it);
    });
    return groups;
  }, [enrichedItems]);

  const selectedUpdatesCount = useMemo(() => {
    return enrichedItems.filter((it) => it.checked && it.selectedGame && it.newLocation).length;
  }, [enrichedItems]);

  const handleDownloadTemplate = () => {
    const blob = new Blob([`\uFEFF${CSV_TEMPLATE_CONTENT}\n`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'geekshelf-inventaire-modele.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setFile(e.dataTransfer.files[0]);
      setError(null);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setError(null);
    }
  };

  // 1. Analyser le fichier / texte collé
  const handleAnalyze = async () => {
    if (!file && !rawText.trim()) {
      setError("Veuillez téléverser un fichier CSV/TSV ou coller les lignes d'inventaire.");
      return;
    }

    setLoading(true);
    setError(null);
    setInfoNotice(null);

    try {
      const knownLocations = {};
      allGames.forEach((g) => {
        if (g.location && g.location.trim()) {
          knownLocations[String(g.id)] = g.location.trim();
        }
      });

      let response;
      if (file && !useTextMode) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('knownLocations', JSON.stringify(knownLocations));
        formData.append('existingLocations', JSON.stringify(existingLocations));
        response = await fetch('/api/inventory/sync', {
          method: 'POST',
          body: formData,
        });
      } else {
        response = await fetch('/api/inventory/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rawText: rawText.trim(),
            knownLocations,
            existingLocations,
          }),
        });
      }

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Erreur lors de l'analyse du fichier.");
      }

      setSyncReport(data);

      const rawItems = Array.isArray(data.items) ? data.items : [];
      const initialized = rawItems.map((item, idx) => {
        const suggestionsMap = new Map();
        if (item.matchedGame) suggestionsMap.set(Number(item.matchedGame.id), item.matchedGame);
        (item.alternatives || []).forEach((alt) => {
          if (!suggestionsMap.has(Number(alt.id))) suggestionsMap.set(Number(alt.id), alt);
        });

        return {
          uid: `csv-row-${idx}`,
          rowIndex: item.rowIndex ?? idx,
          inventoryTitle: item.inventoryTitle,
          bggId: item.bggId || null,
          newLocation: item.newLocation || '',
          matchType: item.matchType || 'none',
          confidence: item.confidence || 0,
          baseStatus: item.status || 'not_found',
          selectedGameId: item.matchedGame ? String(item.matchedGame.id) : '',
          matchedGame: item.matchedGame || null,
          suggestions: Array.from(suggestionsMap.values()),
          checked: item.status === 'ready' && Boolean(item.matchedGame) && Boolean(item.newLocation),
          userConfirmed: false,
        };
      });

      setPreviewItems(initialized);

      // Ouvrir automatiquement le premier onglet non vide
      const countBy = {
        ready: initialized.filter((i) => i.baseStatus === 'ready').length,
        ambiguous: initialized.filter((i) => i.baseStatus === 'ambiguous').length,
        duplicate: initialized.filter((i) => i.baseStatus === 'duplicate').length,
        not_found: initialized.filter((i) => i.baseStatus === 'not_found').length,
      };
      if (countBy.ready > 0) setActiveTab('ready');
      else if (countBy.ambiguous > 0) setActiveTab('ambiguous');
      else if (countBy.duplicate > 0) setActiveTab('duplicate');
      else if (countBy.not_found > 0) setActiveTab('not_found');
      else setActiveTab('missing');

      setStep('preview');
    } catch (err) {
      console.error(err);
      setError(err.message || "Impossible d'analyser l'inventaire.");
    } finally {
      setLoading(false);
    }
  };

  // Cocher / Décocher avec exclusion mutuelle anti-doublon
  const handleToggleItem = (uid) => {
    const target = previewItems.find((it) => it.uid === uid);
    if (!target || !target.selectedGameId || !target.newLocation) return;

    const willCheck = !target.checked;
    let uncheckedCount = 0;

    setPreviewItems((prev) =>
      prev.map((item) => {
        if (item.uid === uid) return { ...item, checked: willCheck };
        if (
          willCheck &&
          item.checked &&
          item.selectedGameId &&
          Number(item.selectedGameId) === Number(target.selectedGameId)
        ) {
          uncheckedCount++;
          return { ...item, checked: false };
        }
        return item;
      })
    );

    if (uncheckedCount > 0) {
      setInfoNotice(
        `🔁 Doublon détecté : l'autre ligne du même jeu a été décochée pour ne l'enregistrer que sur « ${target.newLocation} ».`
      );
    } else {
      setInfoNotice(null);
    }
  };

  // Changer le jeu associé à une ligne (utile pour Ambigu / Non trouvé / Doublon)
  const handleSelectGameForRow = (uid, newGameId) => {
    const target = previewItems.find((it) => it.uid === uid);
    const hasDupInSession =
      Boolean(newGameId) &&
      previewItems.some(
        (it) =>
          it.uid !== uid &&
          it.selectedGameId &&
          Number(it.selectedGameId) === Number(newGameId)
      );
    const dbGame = newGameId ? gameById.get(Number(newGameId)) : null;
    const existingLoc = dbGame?.location ? String(dbGame.location).trim() : '';
    const alreadyOnSameShelf = Boolean(
      existingLoc &&
        target?.newLocation &&
        existingLoc.toLowerCase() === target.newLocation.trim().toLowerCase()
    );

    setPreviewItems((prev) =>
      prev.map((item) => {
        if (item.uid !== uid) return item;
        const matchedSug = item.suggestions.find((s) => String(s.id) === newGameId);
        return {
          ...item,
          selectedGameId: newGameId,
          matchedGame: dbGame || matchedSug || null,
          confidence: matchedSug?.confidence ?? (newGameId ? 100 : 0),
          matchType: newGameId ? 'manual' : 'none',
          checked:
            Boolean(newGameId) &&
            Boolean(item.newLocation) &&
            !hasDupInSession &&
            !alreadyOnSameShelf,
          userConfirmed: Boolean(newGameId),
        };
      })
    );

    if (hasDupInSession) {
      setInfoNotice(
        '🔁 Ce jeu apparaît déjà sur une autre ligne : cette occurrence a été décochée par défaut.'
      );
    } else {
      setInfoNotice(null);
    }
  };

  // Tout cocher / décocher sur un onglet (anti-doublon)
  const handleToggleAllInTab = (tabKey, value) => {
    const targetUids = new Set(
      (grouped[tabKey] || [])
        .filter((it) => Boolean(it.selectedGameId) && Boolean(it.newLocation))
        .map((it) => it.uid)
    );

    if (!value) {
      setPreviewItems((prev) =>
        prev.map((it) => (targetUids.has(it.uid) ? { ...it, checked: false } : it))
      );
      return;
    }

    setPreviewItems((prev) => {
      const checkedIds = new Set(
        prev
          .filter((it) => !targetUids.has(it.uid) && it.checked && it.selectedGameId)
          .map((it) => Number(it.selectedGameId))
      );
      return prev.map((it) => {
        if (!targetUids.has(it.uid) || !it.selectedGameId) return it;
        const numId = Number(it.selectedGameId);
        if (checkedIds.has(numId)) return { ...it, checked: false };
        checkedIds.add(numId);
        return { ...it, checked: true };
      });
    });
  };

  // 2. Enregistrer la synchronisation (SQLite + localStorage + Supabase)
  const handleApplySync = async () => {
    if (!syncReport) return;

    const chosen = enrichedItems.filter(
      (it) => it.checked && it.selectedGame && it.newLocation
    );

    // Garde finale anti-doublon
    const seen = new Map();
    for (const it of chosen) {
      const numId = Number(it.selectedGame.id);
      if (seen.has(numId)) {
        setError(
          `Impossible d'enregistrer : « ${it.selectedGame.title} » est sélectionné deux fois (${seen.get(numId)} et ${it.newLocation}).`
        );
        return;
      }
      seen.set(numId, it.newLocation.trim());
    }

    setSaving(true);
    setError(null);

    try {
      const updates = chosen.map((it) => ({
        gameId: Number(it.selectedGame.id),
        location: it.newLocation.trim(),
      }));

      const gameIdsToClear = clearMissingLocations
        ? (syncReport.missingCatalogGames || []).map((g) => g.id)
        : [];

      const response = await fetch('/api/inventory/sync', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates, gameIdsToClear }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Erreur lors de l'application de la synchronisation.");
      }

      if (onSyncSuccess) {
        await onSyncSuccess(updates, gameIdsToClear);
      }

      onClose();
    } catch (err) {
      console.error(err);
      setError(err.message || "Impossible d'appliquer la synchronisation.");
    } finally {
      setSaving(false);
    }
  };

  const renderItemRow = (item, showSelector) => {
    const typeLabel = item.selectedGame ? getItemTypeLabel(item.selectedGame.item_type) : null;
    const canSelect = Boolean(item.selectedGame && item.newLocation);

    return (
      <div
        key={item.uid}
        className={`${styles.matrixRow} ${
          item.checked && canSelect ? styles.matrixRowChecked : ''
        }`}
      >
        <input
          type="checkbox"
          checked={Boolean(item.checked && canSelect)}
          disabled={!canSelect || saving}
          onChange={() => handleToggleItem(item.uid)}
          className={styles.checkbox}
          aria-label={`Inclure ${item.inventoryTitle}`}
        />

        {item.selectedGame?.thumbnail_url || item.selectedGame?.image_url ? (
          <img
            src={item.selectedGame.thumbnail_url || item.selectedGame.image_url}
            alt=""
            className={styles.rowThumb}
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className={styles.thumbPlaceholder}>🎲</div>
        )}

        <div className={styles.titleInfo}>
          <div className={styles.titleLine}>
            <span className={styles.matchedTitle}>
              {item.selectedGame ? item.selectedGame.title : item.inventoryTitle}
            </span>
            {item.selectedGame?.year_published && (
              <span className={styles.yearText}>({item.selectedGame.year_published})</span>
            )}
          </div>

          <span className={styles.sheetTitle}>
            CSV : « {item.inventoryTitle} »
            {item.bggId ? ` · BGG #${item.bggId}` : ''}
          </span>

          <div className={styles.badgesLine}>
            {item.matchType === 'bgg_id' && (
              <span className={`${styles.confidenceBadge} ${styles.confBgg}`}>
                🆔 BGG_ID exact
              </span>
            )}
            {item.matchType === 'fuzzy' && item.confidence > 0 && (
              <span
                className={`${styles.confidenceBadge} ${
                  item.confidence >= 85
                    ? styles.confHigh
                    : item.confidence >= 70
                      ? styles.confMedium
                      : styles.confLow
                }`}
              >
                {item.confidence}% match
              </span>
            )}
            {item.matchType === 'manual' && item.selectedGame && (
              <span className={`${styles.confidenceBadge} ${styles.confHigh}`}>
                ✓ Sélection manuelle
              </span>
            )}
            {typeLabel && (
              <span
                className={`${styles.typeBadge} ${
                  item.selectedGame?.item_type === 'expansion'
                    ? styles.expansionBadge
                    : styles.baseBadge
                }`}
              >
                {item.selectedGame?.item_type === 'expansion' ? '🧩' : '📦'} {typeLabel}
              </span>
            )}
            {item.existingLocation && (
              <span className={styles.alreadyPlacedBadge}>
                📍 Déjà sur {item.existingLocation}
              </span>
            )}
            {item.isDuplicateInCsv && (
              <span className={styles.dupBadge}>🔁 Doublon CSV</span>
            )}
            {item.isNewLocation && (
              <span className={styles.newLocBadge}>🆕 Nouvel emplacement</span>
            )}
          </div>

          {showSelector && (
            <select
              className={styles.gameSelect}
              value={item.selectedGameId}
              onChange={(e) => handleSelectGameForRow(item.uid, e.target.value)}
              disabled={saving}
            >
              <option value="">— Non associé (ignorer) —</option>
              {item.suggestions.length > 0 && (
                <optgroup label="Suggestions">
                  {item.suggestions.map((sug) => (
                    <option key={`sug-${sug.id}`} value={String(sug.id)}>
                      {sug.title}
                      {sug.year_published ? ` (${sug.year_published})` : ''} ·{' '}
                      {getItemTypeLabel(sug.item_type)}
                      {sug.confidence ? ` · ${sug.confidence}%` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Toute la collection">
                {sortedAllGames.map((g) => (
                  <option key={`all-${g.id}`} value={String(g.id)}>
                    {g.title}
                    {g.year_published ? ` (${g.year_published})` : ''} ·{' '}
                    {getItemTypeLabel(g.item_type)}
                  </option>
                ))}
              </optgroup>
            </select>
          )}
        </div>

        <span className={styles.locationTag}>
          📍 {item.newLocation || 'Non défini'}
        </span>
      </div>
    );
  };

  return (
    <div className="modal-backdrop" onClick={!loading && !saving ? onClose : undefined}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className={styles.header}>
          <h2>📋 Import & Synchronisation d&apos;Inventaire CSV</h2>
          {!loading && !saving && (
            <button className={styles.closeButton} onClick={onClose} aria-label="Fermer">
              &times;
            </button>
          )}
        </div>

        {/* Étape 1 : Upload / Collage */}
        {step === 'upload' && (
          <>
            <div className={styles.body}>
              <div className={styles.templateBar}>
                <p className={styles.instructions}>
                  Importez un fichier <strong>.csv / .tsv</strong> (séparateur détecté automatiquement : virgule, point-virgule ou tabulation). En-têtes reconnus : <em>Tablette / Emplacement / Location</em>, <em>Nom du jeu / Jeu / Title</em> et <em>BGG_ID</em> (optionnel, prioritaire pour un match exact).
                </p>
                <button
                  type="button"
                  className={styles.templateBtn}
                  onClick={handleDownloadTemplate}
                >
                  📥 Télécharger un modèle CSV
                </button>
              </div>

              {!useTextMode ? (
                <div
                  className={`${styles.dropZone} ${isDragOver ? styles.dragOver : ''}`}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    className={styles.hiddenInput}
                    accept=".csv,.tsv,.txt"
                    onChange={handleFileChange}
                  />
                  <span className={styles.uploadIcon}>{file ? '📄' : '📤'}</span>
                  <div>
                    {file ? (
                      <strong>
                        {file.name} ({(file.size / 1024).toFixed(1)} Ko)
                      </strong>
                    ) : (
                      <strong>Glissez-déposez votre CSV / TSV ici ou cliquez pour parcourir</strong>
                    )}
                  </div>
                  <button
                    type="button"
                    className={styles.pasteToggleBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      setUseTextMode(true);
                    }}
                  >
                    Ou coller directement le texte de la feuille ➔
                  </button>
                </div>
              ) : (
                <div>
                  <textarea
                    placeholder="Collez ici les lignes sélectionnées (avec en-têtes : Tablette,Nom du jeu,BGG_ID ou séparées par ; / tabulation)..."
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    className={styles.textarea}
                  />
                  <button
                    type="button"
                    className={styles.pasteToggleBtn}
                    onClick={() => setUseTextMode(false)}
                  >
                    ← Préférer le téléversement de fichier
                  </button>
                </div>
              )}

              {error && <div className={styles.error}>{error}</div>}
            </div>

            <div className={styles.actions}>
              <button className={styles.cancelBtn} onClick={onClose} disabled={loading}>
                Annuler
              </button>
              <button
                className={styles.submitBtn}
                disabled={loading || (!file && !rawText.trim())}
                onClick={handleAnalyze}
              >
                {loading ? 'Analyse & Rapprochement...' : '⚡ Comparer & Prévisualiser'}
              </button>
            </div>
          </>
        )}

        {/* Étape 2 : Prévisualisation & Validation */}
        {step === 'preview' && syncReport && (
          <>
            <div className={styles.body}>
              {/* Résumé analyse */}
              <div className={styles.metaBanner}>
                <span>
                  📄 <strong>{syncReport.totalParsedRows}</strong> ligne
                  {syncReport.totalParsedRows > 1 ? 's' : ''} analysée
                  {syncReport.totalParsedRows > 1 ? 's' : ''} · Séparateur détecté :{' '}
                  <strong>{getDelimiterLabel(syncReport.detectedDelimiter)}</strong>
                </span>
                <span>
                  Sélectionnés pour import : <strong>{selectedUpdatesCount}</strong>
                </span>
              </div>

              {Array.isArray(syncReport.newLocations) && syncReport.newLocations.length > 0 && (
                <div className={styles.newLocationsBanner}>
                  🆕 <strong>Nouveaux emplacements créés automatiquement :</strong>{' '}
                  {syncReport.newLocations.join(', ')}
                </div>
              )}

              {infoNotice && <div className={styles.infoNotice}>{infoNotice}</div>}

              {/* Onglets par statut */}
              <div className={styles.tabsNav}>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'ready' ? styles.activeTab : ''}`}
                  onClick={() => setActiveTab('ready')}
                >
                  ✅ Prêt
                  <span className={styles.badgeCount}>{grouped.ready.length}</span>
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'ambiguous' ? styles.activeTab : ''}`}
                  onClick={() => setActiveTab('ambiguous')}
                >
                  ⚠️ Ambigu
                  <span className={styles.badgeCount}>{grouped.ambiguous.length}</span>
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'duplicate' ? styles.activeTab : ''}`}
                  onClick={() => setActiveTab('duplicate')}
                >
                  🔁 Déjà placé / Doublon
                  <span className={styles.badgeCount}>{grouped.duplicate.length}</span>
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'not_found' ? styles.activeTab : ''}`}
                  onClick={() => setActiveTab('not_found')}
                >
                  ❓ Non trouvé
                  <span className={styles.badgeCount}>{grouped.not_found.length}</span>
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'missing' ? styles.activeTab : ''}`}
                  onClick={() => setActiveTab('missing')}
                >
                  📋 Absents
                  <span className={styles.badgeCount}>
                    {(syncReport.missingCatalogGames || []).length}
                  </span>
                </button>
              </div>

              {/* Contenu des 4 onglets d'items */}
              {activeTab !== 'missing' && (
                <>
                  {grouped[activeTab].length > 0 && (
                    <div className={styles.bulkBar}>
                      <span>
                        {grouped[activeTab].filter((it) => it.checked && it.selectedGame).length} /{' '}
                        {grouped[activeTab].length} coché
                        {grouped[activeTab].filter((it) => it.checked && it.selectedGame).length > 1
                          ? 's'
                          : ''}
                      </span>
                      <div className={styles.bulkActions}>
                        <button
                          type="button"
                          onClick={() => handleToggleAllInTab(activeTab, true)}
                          className={styles.bulkLink}
                        >
                          Tout cocher
                        </button>
                        <span>|</span>
                        <button
                          type="button"
                          onClick={() => handleToggleAllInTab(activeTab, false)}
                          className={styles.bulkLinkMuted}
                        >
                          Tout décocher
                        </button>
                      </div>
                    </div>
                  )}

                  <div className={styles.matrixList}>
                    {grouped[activeTab].length > 0 ? (
                      grouped[activeTab].map((item) =>
                        renderItemRow(
                          item,
                          activeTab === 'ambiguous' ||
                            activeTab === 'not_found' ||
                            activeTab === 'duplicate'
                        )
                      )
                    ) : (
                      <p className={styles.emptyTabMsg}>
                        {activeTab === 'ready'
                          ? 'Aucune ligne prête automatiquement dans ce fichier.'
                          : activeTab === 'ambiguous'
                            ? 'Aucune correspondance ambiguë.'
                            : activeTab === 'duplicate'
                              ? 'Aucun doublon ni jeu déjà placé.'
                              : 'Tous les titres du CSV ont été reconnus !'}
                      </p>
                    )}
                  </div>
                </>
              )}

              {/* Onglet Absents du CSV */}
              {activeTab === 'missing' && (
                <>
                  <div className={styles.clearMissingBox}>
                    <input
                      type="checkbox"
                      id="clearMissingCheck"
                      checked={clearMissingLocations}
                      onChange={(e) => setClearMissingLocations(e.target.checked)}
                      className={styles.checkbox}
                    />
                    <label htmlFor="clearMissingCheck" className={styles.clearMissingLabel}>
                      Vider la localisation des {(syncReport.missingCatalogGames || []).length} jeux
                      absents du CSV (marquer comme « Non placé »)
                    </label>
                  </div>

                  <div className={styles.matrixList}>
                    {(syncReport.missingCatalogGames || []).map((game, idx) => (
                      <div key={`missing-${game.id}-${idx}`} className={styles.matrixRow}>
                        <span style={{ fontSize: '1.15rem' }}>❓</span>
                        <div className={styles.titleInfo}>
                          <span className={styles.matchedTitle}>{game.title}</span>
                          <span className={styles.sheetTitle}>
                            Emplacement actuel : {game.location || 'Aucun'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {error && <div className={styles.error}>{error}</div>}
            </div>

            <div className={styles.actions}>
              <button
                className={styles.cancelBtn}
                onClick={() => setStep('upload')}
                disabled={saving}
              >
                ← Changer de fichier
              </button>
              <button
                className={styles.submitBtn}
                disabled={saving || (selectedUpdatesCount === 0 && !clearMissingLocations)}
                onClick={handleApplySync}
              >
                {saving
                  ? 'Enregistrement...'
                  : `🚀 Appliquer (${selectedUpdatesCount} emplacement${
                      selectedUpdatesCount > 1 ? 's' : ''
                    })`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
