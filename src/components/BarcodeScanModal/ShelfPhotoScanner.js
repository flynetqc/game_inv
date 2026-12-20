'use client';

import { useState, useRef, useMemo, useEffect } from 'react';
import styles from './ShelfPhotoScanner.module.css';

const STATUS_GROUPS = [
  {
    key: 'ready',
    title: 'Prêt à ajouter',
    icon: '✅',
    description: 'Correspondances fiables prêtes à être enregistrées.',
  },
  {
    key: 'ambiguous',
    title: "Ambigu / choisir l'édition",
    icon: '⚠️',
    description: 'Vérifiez ou choisissez le bon jeu / la bonne extension.',
  },
  {
    key: 'duplicate',
    title: 'Doublon / Déjà placé',
    icon: '🔁',
    description:
      'Jeu détecté en double dans cette session ou déjà assigné à un emplacement : décoché par défaut pour éviter un double enregistrement.',
  },
  {
    key: 'not_found',
    title: 'Non trouvé',
    icon: '❓',
    description: 'Aucun jeu sûr trouvé : sélectionnez-le manuellement dans la liste.',
  },
];

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function compressImageToJpeg(file, maxDim = 1280, quality = 0.80) {
  return new Promise((resolve, reject) => {
    const sourceUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        let { naturalWidth: width, naturalHeight: height } = img;
        if (!width || !height) {
          URL.revokeObjectURL(sourceUrl);
          reject(new Error("Dimensions de l'image invalides."));
          return;
        }

        const largestSide = Math.max(width, height);
        if (largestSide > maxDim) {
          const scale = maxDim / largestSide;
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(sourceUrl);
            if (!blob) {
              reject(new Error("Impossible de compresser l'image."));
              return;
            }
            const previewUrl = URL.createObjectURL(blob);
            resolve({
              blob,
              previewUrl,
              width,
              height,
              originalSize: file.size || 0,
              compressedSize: blob.size || 0,
            });
          },
          'image/jpeg',
          quality
        );
      } catch (err) {
        URL.revokeObjectURL(sourceUrl);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(sourceUrl);
      reject(new Error("Impossible de lire le fichier image sélectionné."));
    };

    img.src = sourceUrl;
  });
}

function getItemTypeLabel(game, fallbackIsExpansion) {
  if (game) {
    return game.item_type === 'expansion' ? 'Extension' : 'Jeu de base';
  }
  return fallbackIsExpansion ? 'Extension' : 'Jeu de base';
}

export default function ShelfPhotoScanner({
  allGames = [],
  existingLocations = [],
  onSaveLocations,
  onCreateLocation,
  onClose,
}) {
  const [targetShelf, setTargetShelf] = useState(existingLocations[0] || '');
  const [sessionCreatedLocations, setSessionCreatedLocations] = useState([]);
  const [isAddingTargetShelf, setIsAddingTargetShelf] = useState(false);
  const [newTargetShelfDraft, setNewTargetShelfDraft] = useState('');
  const [batches, setBatches] = useState([]);
  const [sessionItems, setSessionItems] = useState([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [editingShelfUid, setEditingShelfUid] = useState(null);
  const [customShelfDraft, setCustomShelfDraft] = useState('');

  const cameraInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const previewUrlsRef = useRef(new Set());
  const validationRef = useRef(null);

  useEffect(() => {
    const urlsSet = previewUrlsRef.current;
    return () => {
      urlsSet.forEach((url) => URL.revokeObjectURL(url));
      urlsSet.clear();
    };
  }, []);

  const gameById = useMemo(() => {
    const map = new Map();
    allGames.forEach((g) => map.set(Number(g.id), g));
    return map;
  }, [allGames]);

  const sortedAllGames = useMemo(() => {
    return [...allGames].sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  }, [allGames]);

  const allShelfChoices = useMemo(() => {
    return Array.from(
      new Set([
        ...existingLocations,
        ...sessionCreatedLocations,
        ...batches.map((b) => b.shelfLocation).filter(Boolean),
        ...sessionItems.map((it) => it.shelfLocation).filter(Boolean),
      ])
    ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [existingLocations, sessionCreatedLocations, batches, sessionItems]);

  // Analyse dynamique des statuts et doublons inter-étagères
  const enrichedItems = useMemo(() => {
    const idCounts = new Map();
    const idShelvesMap = new Map();

    sessionItems.forEach((item) => {
      if (item.selectedGameId) {
        const numericId = Number(item.selectedGameId);
        idCounts.set(numericId, (idCounts.get(numericId) || 0) + 1);
        const shelves = idShelvesMap.get(numericId) || new Set();
        if (item.shelfLocation) shelves.add(item.shelfLocation.trim());
        idShelvesMap.set(numericId, shelves);
      }
    });

    return sessionItems.map((item) => {
      const selectedGame = item.selectedGameId
        ? gameById.get(Number(item.selectedGameId)) || null
        : null;
      const existingLocation = selectedGame?.location ? selectedGame.location.trim() : null;
      const alreadyOnSameShelf = Boolean(
        existingLocation &&
          item.shelfLocation &&
          existingLocation.toLowerCase() === item.shelfLocation.trim().toLowerCase()
      );
      const alreadyOnOtherShelf = Boolean(existingLocation && !alreadyOnSameShelf);
      const isSessionDup = Boolean(
        selectedGame && (idCounts.get(Number(selectedGame.id)) || 0) > 1
      );
      const dupShelvesList = selectedGame
        ? Array.from(idShelvesMap.get(Number(selectedGame.id)) || [])
        : [];

      let effectiveStatus = 'ready';
      const duplicateNotes = [];

      if (!selectedGame) {
        effectiveStatus = 'not_found';
      } else {
        if (isSessionDup) {
          duplicateNotes.push(
            `Doublon dans la session (présent sur : ${dupShelvesList.join(', ')})`
          );
        }
        if (alreadyOnSameShelf) {
          duplicateNotes.push(`Déjà enregistré sur ${existingLocation}`);
        } else if (alreadyOnOtherShelf) {
          duplicateNotes.push(
            `Déjà sur ${existingLocation} (cocher pour déplacer vers ${item.shelfLocation})`
          );
        }

        if (isSessionDup || Boolean(existingLocation)) {
          effectiveStatus = 'duplicate';
        } else if (item.userConfirmed) {
          effectiveStatus = 'ready';
        } else if (item.baseStatus === 'ambiguous') {
          effectiveStatus = 'ambiguous';
        } else {
          effectiveStatus = 'ready';
        }
      }

      return {
        ...item,
        selectedGame,
        existingLocation,
        alreadyOnSameShelf,
        alreadyOnOtherShelf,
        isSessionDup,
        effectiveStatus,
        duplicateNote: duplicateNotes.join(' · ') || null,
      };
    });
  }, [sessionItems, gameById]);

  const groupedItems = useMemo(() => {
    const groups = {
      ready: [],
      ambiguous: [],
      duplicate: [],
      not_found: [],
    };
    enrichedItems.forEach((item) => {
      groups[item.effectiveStatus].push(item);
    });
    return groups;
  }, [enrichedItems]);

  const selectedCount = useMemo(() => {
    return enrichedItems.filter((item) => item.checked && item.selectedGame).length;
  }, [enrichedItems]);

  const processFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
    if (files.length === 0) return;

    const cleanShelf = targetShelf.trim();
    if (!cleanShelf) {
      setError("Veuillez d'abord indiquer ou sélectionner la tablette cible (ex: A1, A2, C1).");
      return;
    }

    setAnalyzing(true);
    setError(null);
    setFeedback(null);

    try {
      const knownLocations = {};
      allGames.forEach((g) => {
        if (g.location && g.location.trim()) {
          knownLocations[String(g.id)] = g.location.trim();
        }
      });

      let addedItemsTotal = 0;
      const existingSessionGameIds = new Set(
        sessionItems
          .filter((it) => Boolean(it.selectedGameId))
          .map((it) => Number(it.selectedGameId))
      );

      for (const file of files) {
        const compressed = await compressImageToJpeg(file, 1280, 0.80);
        previewUrlsRef.current.add(compressed.previewUrl);

        const formData = new FormData();
        formData.append('file', compressed.blob, `${file.name.replace(/\.[^.]+$/, '') || 'shelf'}.jpg`);
        formData.append('shelfLocation', cleanShelf);
        formData.append('knownLocations', JSON.stringify(knownLocations));

        const res = await fetch('/api/shelf/scan', {
          method: 'POST',
          body: formData,
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          URL.revokeObjectURL(compressed.previewUrl);
          previewUrlsRef.current.delete(compressed.previewUrl);
          throw new Error(
            data.error ||
              data.geminiError?.message ||
              (res.status === 504
                ? "Délai dépassé (HTTP 504) : l'analyse photo a pris trop de temps. Réessayez ou photographiez moins de boîtes à la fois."
                : `Erreur lors de l'analyse (HTTP ${res.status}).`)
          );
        }

        const batchId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const rawResults = Array.isArray(data.results) ? data.results : [];

        const newBatch = {
          id: batchId,
          shelfLocation: cleanShelf,
          previewUrl: compressed.previewUrl,
          fileName: file.name || 'photo-etagere.jpg',
          totalDetected: rawResults.length,
          originalSize: compressed.originalSize,
          compressedSize: compressed.compressedSize,
          dimensions: `${compressed.width}×${compressed.height}`,
        };

        const seenInNewBatch = new Set();
        const newItems = rawResults.map((r, idx) => {
          const suggestionsMap = new Map();
          if (r.matchedGame) suggestionsMap.set(r.matchedGame.id, r.matchedGame);
          (r.alternatives || []).forEach((alt) => {
            if (!suggestionsMap.has(alt.id)) suggestionsMap.set(alt.id, alt);
          });

          const matchedId = r.matchedGame ? Number(r.matchedGame.id) : null;
          const dbGame = matchedId !== null ? gameById.get(matchedId) : null;
          const hasExistingLocation = Boolean(dbGame?.location && dbGame.location.trim());
          const isDup = Boolean(
            matchedId !== null &&
              (existingSessionGameIds.has(matchedId) || seenInNewBatch.has(matchedId))
          );

          if (matchedId !== null) {
            seenInNewBatch.add(matchedId);
            existingSessionGameIds.add(matchedId);
          }

          return {
            uid: `${batchId}-item-${idx}`,
            batchId,
            shelfLocation: cleanShelf,
            detected_title: r.detected_title,
            language: r.language || 'unknown',
            is_expansion: Boolean(r.is_expansion),
            parent_game_hint: r.parent_game_hint || null,
            confidence: r.confidence || 'medium',
            notes: r.notes || null,
            baseStatus: r.status || 'not_found',
            duplicateReason: r.duplicateReason || null,
            selectedGameId: matchedId !== null ? String(matchedId) : '',
            matchScore: r.matchedGame?.matchScore ?? null,
            suggestions: Array.from(suggestionsMap.values()),
            checked:
              r.status === 'ready' &&
              matchedId !== null &&
              !isDup &&
              !hasExistingLocation,
            userConfirmed: false,
          };
        });

        setBatches((prev) => [...prev, newBatch]);
        setSessionItems((prev) => [...prev, ...newItems]);
        addedItemsTotal += newItems.length;
      }

      setFeedback({
        type: 'success',
        message: `✨ Analyse terminée pour la tablette "${cleanShelf}" : ${addedItemsTotal} boîte${addedItemsTotal > 1 ? 's' : ''} détectée${addedItemsTotal > 1 ? 's' : ''}. Vous pouvez scanner une autre tablette ou valider la liste ci-dessous.`,
      });

      setTimeout(() => {
        validationRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 200);
    } catch (err) {
      console.error('Erreur scan photo étagère:', err);
      setError(err.message || "Impossible d'analyser la photo.");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileInputChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveBatch = (batchId) => {
    const batch = batches.find((b) => b.id === batchId);
    if (batch?.previewUrl) {
      URL.revokeObjectURL(batch.previewUrl);
      previewUrlsRef.current.delete(batch.previewUrl);
    }
    setBatches((prev) => prev.filter((b) => b.id !== batchId));
    setSessionItems((prev) => prev.filter((item) => item.batchId !== batchId));
  };

  const handleToggleItem = (uid) => {
    const target = sessionItems.find((item) => item.uid === uid);
    if (!target || !target.selectedGameId) return;

    const willCheck = !target.checked;
    let uncheckedCount = 0;

    setSessionItems((prev) =>
      prev.map((item) => {
        if (item.uid === uid) {
          return { ...item, checked: willCheck };
        }
        // Exclusion mutuelle : un même jeu ne peut pas être coché deux fois dans la session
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
      const gameTitle = gameById.get(Number(target.selectedGameId))?.title || target.detected_title;
      setFeedback({
        type: 'info',
        message: `🔁 Le doublon de « ${gameTitle} » sur l'autre ligne a été décoché automatiquement afin qu'il ne soit enregistré que sur « ${target.shelfLocation} ».`,
      });
    }
  };

  const registerGlobalLocation = (rawName) => {
    const clean = rawName.trim();
    if (!clean) return '';
    setSessionCreatedLocations((prev) =>
      prev.some((l) => l.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
    );
    if (onCreateLocation) {
      onCreateLocation(clean);
    }
    return clean;
  };

  const handleCommitNewTargetShelf = () => {
    const clean = registerGlobalLocation(newTargetShelfDraft);
    if (clean) {
      setTargetShelf(clean);
      setError(null);
      setFeedback({
        type: 'success',
        message: `📍 Nouvel emplacement « ${clean} » créé et ajouté à votre liste globale.`,
      });
    }
    setIsAddingTargetShelf(false);
    setNewTargetShelfDraft('');
  };

  const handleItemShelfChange = (uid, newShelf) => {
    const clean = newShelf.trim();
    if (!clean) return;
    setSessionItems((prev) =>
      prev.map((item) => (item.uid === uid ? { ...item, shelfLocation: clean } : item))
    );
  };

  const handleCommitCustomShelf = (uid) => {
    const clean = registerGlobalLocation(customShelfDraft);
    if (clean) {
      handleItemShelfChange(uid, clean);
      setFeedback({
        type: 'success',
        message: `📍 Nouvel emplacement « ${clean} » créé et ajouté à votre liste globale.`,
      });
    }
    setEditingShelfUid(null);
    setCustomShelfDraft('');
  };

  const handleGameSelectionChange = (uid, newGameId) => {
    const target = sessionItems.find((it) => it.uid === uid);
    const hasDuplicateInSession =
      Boolean(newGameId) &&
      sessionItems.some(
        (it) =>
          it.uid !== uid &&
          it.selectedGameId &&
          Number(it.selectedGameId) === Number(newGameId)
      );
    const dbGame = newGameId ? gameById.get(Number(newGameId)) : null;
    const existingLoc = dbGame?.location ? dbGame.location.trim() : '';
    const alreadyOnSameShelf = Boolean(
      existingLoc &&
        target?.shelfLocation &&
        existingLoc.toLowerCase() === target.shelfLocation.trim().toLowerCase()
    );

    setSessionItems((prev) =>
      prev.map((item) => {
        if (item.uid !== uid) return item;
        const matchedSuggestion = item.suggestions.find((s) => String(s.id) === newGameId);
        return {
          ...item,
          selectedGameId: newGameId,
          matchScore: matchedSuggestion?.matchScore ?? null,
          checked: Boolean(newGameId) && !hasDuplicateInSession && !alreadyOnSameShelf,
          userConfirmed: Boolean(newGameId),
        };
      })
    );

    if (hasDuplicateInSession) {
      setFeedback({
        type: 'info',
        message:
          "🔁 Ce jeu est déjà présent sur une autre ligne de la session : la ligne a été décochée par défaut pour éviter un doublon.",
      });
    }
  };

  const handleGroupToggleAll = (groupKey, value) => {
    const targetUids = new Set(
      groupedItems[groupKey]
        .filter((item) => Boolean(item.selectedGameId))
        .map((item) => item.uid)
    );

    if (!value) {
      setSessionItems((prev) =>
        prev.map((item) => (targetUids.has(item.uid) ? { ...item, checked: false } : item))
      );
      return;
    }

    // Ne jamais cocher deux fois le même game_id
    setSessionItems((prev) => {
      const checkedGameIds = new Set(
        prev
          .filter((item) => !targetUids.has(item.uid) && item.checked && item.selectedGameId)
          .map((item) => Number(item.selectedGameId))
      );
      return prev.map((item) => {
        if (!targetUids.has(item.uid) || !item.selectedGameId) return item;
        const numericId = Number(item.selectedGameId);
        if (checkedGameIds.has(numericId)) {
          return { ...item, checked: false };
        }
        checkedGameIds.add(numericId);
        return { ...item, checked: true };
      });
    });
  };

  const handleSaveInventory = async () => {
    const selectedItems = enrichedItems.filter((item) => item.checked && item.selectedGame);
    if (selectedItems.length === 0) return;

    // Garde finale anti-doublon stricte
    const seenIds = new Map();
    for (const item of selectedItems) {
      const numericId = Number(item.selectedGame.id);
      if (seenIds.has(numericId)) {
        const prevShelf = seenIds.get(numericId);
        setError(
          `Impossible d'enregistrer : « ${item.selectedGame.title} » est coché en double (${prevShelf} et ${item.shelfLocation}). Décochez l'un des deux.`
        );
        return;
      }
      seenIds.set(numericId, item.shelfLocation.trim());
    }

    setSaving(true);
    setError(null);
    setFeedback(null);

    try {
      const updates = selectedItems.map((item) => ({
        gameId: Number(item.selectedGame.id),
        location: item.shelfLocation.trim(),
      }));

      const res = await fetch('/api/inventory/sync', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates, gameIdsToClear: [] }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Impossible d'enregistrer les emplacements.");
      }

      if (onSaveLocations) {
        await onSaveLocations(updates);
      }

      // Nettoyer la session validée
      previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      previewUrlsRef.current.clear();
      setBatches([]);
      setSessionItems([]);

      setFeedback({
        type: 'success',
        message: `✅ ${updates.length} emplacement${updates.length > 1 ? 's' : ''} enregistré${updates.length > 1 ? 's' : ''} avec succès dans votre inventaire (SQLite & Supabase) !`,
      });
    } catch (err) {
      console.error('Erreur sauvegarde inventaire photo:', err);
      setError(err.message || "Erreur lors de l'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.wrapper}>
      {/* Configuration de la tablette cible + capture photo */}
      <div className={styles.setupCard}>
        <div className={styles.targetRow}>
          <label htmlFor="shelf-target-select" className={styles.label}>
            📍 Tablette cible pour la prochaine photo :
          </label>
          <select
            id="shelf-target-select"
            value={targetShelf}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__new__') {
                setIsAddingTargetShelf(true);
                setNewTargetShelfDraft('');
              } else {
                setTargetShelf(val);
              }
            }}
            className={styles.shelfInput}
            disabled={analyzing || saving}
          >
            <option value="">— Choisir une tablette —</option>
            {allShelfChoices.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
            <option value="__new__">+ Nouvel emplacement…</option>
          </select>
          <button
            type="button"
            className={styles.addShelfBtn}
            onClick={() => {
              setIsAddingTargetShelf((prev) => !prev);
              setNewTargetShelfDraft('');
            }}
            disabled={analyzing || saving}
          >
            + Nouvel emplacement
          </button>
        </div>

        {isAddingTargetShelf && (
          <div className={styles.newShelfRow}>
            <input
              type="text"
              value={newTargetShelfDraft}
              onChange={(e) => setNewTargetShelfDraft(e.target.value)}
              placeholder="Nom du nouvel emplacement (ex: A5, Kallax B2...)"
              className={styles.newShelfInput}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitNewTargetShelf();
                }
                if (e.key === 'Escape') {
                  setIsAddingTargetShelf(false);
                  setNewTargetShelfDraft('');
                }
              }}
            />
            <button
              type="button"
              className={styles.customShelfOkBtn}
              onClick={handleCommitNewTargetShelf}
              disabled={!newTargetShelfDraft.trim()}
            >
              Ajouter
            </button>
            <button
              type="button"
              className={styles.customShelfCancelBtn}
              onClick={() => {
                setIsAddingTargetShelf(false);
                setNewTargetShelfDraft('');
              }}
            >
              Annuler
            </button>
          </div>
        )}

        {allShelfChoices.length > 0 && (
          <div className={styles.pillsRow}>
            {allShelfChoices.map((loc) => (
              <button
                key={loc}
                type="button"
                className={`${styles.pill} ${
                  targetShelf.trim().toLowerCase() === loc.toLowerCase()
                    ? styles.pillActive
                    : ''
                }`}
                onClick={() => setTargetShelf(loc)}
                disabled={analyzing || saving}
              >
                📍 {loc}
              </button>
            ))}
          </div>
        )}

        {/* Zone de dépôt / prise de photo */}
        <div
          className={`${styles.dropZone} ${isDragOver ? styles.dropZoneActive : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
        >
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className={styles.hiddenInput}
            onChange={handleFileInputChange}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className={styles.hiddenInput}
            onChange={handleFileInputChange}
          />

          {analyzing ? (
            <div className={styles.analyzingState}>
              <div className={styles.spinner} />
              <strong>Analyse IA Gemini en cours...</strong>
              <span>Lecture des tranches (FR/EN) et rapprochement avec votre collection.</span>
            </div>
          ) : (
            <>
              <div className={styles.dropPrompt}>
                <span className={styles.dropIcon}>📸</span>
                <div>
                  <strong>Prenez en photo ou importez une étagère</strong>
                  <p>
                    Compression auto (max 1280px, JPEG 80%). Enchaînez plusieurs tablettes dans la même session !
                  </p>
                </div>
              </div>
              <div className={styles.captureButtons}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={saving}
                >
                  📷 Prendre une photo
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={saving}
                >
                  🖼️ Importer des images
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Messages d'erreur / succès */}
      {error && <div className={styles.errorBanner}>⚠️ {error}</div>}
      {feedback && (
        <div
          className={`${styles.feedbackBanner} ${
            feedback.type === 'success' ? styles.feedbackSuccess : ''
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Lots scannés dans la session */}
      {batches.length > 0 && (
        <div className={styles.batchesBar}>
          <span className={styles.batchesTitle}>
            📚 Étagères scannées ({batches.length}) :
          </span>
          <div className={styles.batchesList}>
            {batches.map((batch) => (
              <div key={batch.id} className={styles.batchChip}>
                <img
                  src={batch.previewUrl}
                  alt={batch.shelfLocation}
                  className={styles.batchThumb}
                />
                <div className={styles.batchMeta}>
                  <strong>📍 {batch.shelfLocation}</strong>
                  <span>
                    {batch.totalDetected} boîte{batch.totalDetected > 1 ? 's' : ''} ·{' '}
                    {formatBytes(batch.compressedSize)}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.batchRemoveBtn}
                  onClick={() => handleRemoveBatch(batch.id)}
                  title="Retirer cette photo de la session"
                  disabled={saving}
                >
                  &times;
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Écran de validation manuelle groupé par statut */}
      {enrichedItems.length > 0 && (
        <div ref={validationRef} className={styles.validationSection}>
          <div className={styles.validationHeader}>
            <div>
              <h3>Validation avant enregistrement</h3>
              <p>
                {selectedCount} jeu{selectedCount > 1 ? 'x' : ''} sélectionné
                {selectedCount > 1 ? 's' : ''} sur {enrichedItems.length} détecté
                {enrichedItems.length > 1 ? 's' : ''}
              </p>
            </div>
          </div>

          {STATUS_GROUPS.map((group) => {
            const items = groupedItems[group.key];
            if (!items || items.length === 0) return null;

            const selectableCount = items.filter((it) => Boolean(it.selectedGameId)).length;

            return (
              <div key={group.key} className={`${styles.groupBox} ${styles[`group_${group.key}`]}`}>
                <div className={styles.groupHeader}>
                  <div className={styles.groupTitleRow}>
                    <span className={styles.groupIcon}>{group.icon}</span>
                    <div>
                      <span className={styles.groupTitle}>{group.title}</span>
                      <span className={styles.groupCount}>{items.length}</span>
                      <p className={styles.groupDesc}>{group.description}</p>
                    </div>
                  </div>
                  {selectableCount > 0 && (
                    <div className={styles.groupBulkActions}>
                      <button
                        type="button"
                        onClick={() => handleGroupToggleAll(group.key, true)}
                        className={styles.linkBtn}
                      >
                        Tout cocher
                      </button>
                      <span>|</span>
                      <button
                        type="button"
                        onClick={() => handleGroupToggleAll(group.key, false)}
                        className={styles.linkBtn}
                      >
                        Tout décocher
                      </button>
                    </div>
                  )}
                </div>

                <div className={styles.itemsList}>
                  {items.map((item) => {
                    const isExpansion = item.selectedGame
                      ? item.selectedGame.item_type === 'expansion'
                      : item.is_expansion;

                    return (
                      <div
                        key={item.uid}
                        className={`${styles.itemCard} ${
                          item.checked && item.selectedGame ? styles.itemCardChecked : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          className={styles.checkbox}
                          checked={Boolean(item.checked && item.selectedGame)}
                          disabled={!item.selectedGame || saving}
                          onChange={() => handleToggleItem(item.uid)}
                          aria-label={`Inclure ${item.detected_title}`}
                        />

                        <div className={styles.thumbWrapper}>
                          {item.selectedGame?.thumbnail_url || item.selectedGame?.image_url ? (
                            <img
                              src={item.selectedGame.thumbnail_url || item.selectedGame.image_url}
                              alt={item.selectedGame.title}
                              className={styles.thumb}
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <span className={styles.thumbPlaceholder}>🎲</span>
                          )}
                        </div>

                        <div className={styles.itemContent}>
                          <div className={styles.itemTopLine}>
                            <span className={styles.detectedTitle}>
                              Lu : « {item.detected_title} »
                            </span>
                            {editingShelfUid === item.uid ? (
                              <div className={styles.customShelfInline}>
                                <input
                                  type="text"
                                  className={styles.customShelfInput}
                                  value={customShelfDraft}
                                  onChange={(e) => setCustomShelfDraft(e.target.value)}
                                  placeholder="Ex: A3"
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleCommitCustomShelf(item.uid);
                                    }
                                    if (e.key === 'Escape') {
                                      setEditingShelfUid(null);
                                      setCustomShelfDraft('');
                                    }
                                  }}
                                />
                                <button
                                  type="button"
                                  className={styles.customShelfOkBtn}
                                  onClick={() => handleCommitCustomShelf(item.uid)}
                                >
                                  OK
                                </button>
                                <button
                                  type="button"
                                  className={styles.customShelfCancelBtn}
                                  onClick={() => {
                                    setEditingShelfUid(null);
                                    setCustomShelfDraft('');
                                  }}
                                >
                                  Annuler
                                </button>
                              </div>
                            ) : (
                              <div className={styles.shelfAssignControl}>
                                <span aria-hidden="true">📍</span>
                                <select
                                  className={styles.shelfSelect}
                                  value={item.shelfLocation}
                                  disabled={saving}
                                  aria-label={`Emplacement pour ${item.detected_title}`}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === '__custom__') {
                                      setEditingShelfUid(item.uid);
                                      setCustomShelfDraft('');
                                    } else {
                                      handleItemShelfChange(item.uid, val);
                                    }
                                  }}
                                >
                                  {allShelfChoices.map((loc) => (
                                    <option key={loc} value={loc}>
                                      {loc}
                                    </option>
                                  ))}
                                  <option value="__custom__">+ Nouvel emplacement…</option>
                                </select>
                              </div>
                            )}
                          </div>

                          <div className={styles.badgesRow}>
                            <span
                              className={`${styles.typeBadge} ${
                                isExpansion ? styles.expansionBadge : styles.baseBadge
                              }`}
                            >
                              {isExpansion ? '🧩 Extension' : '📦 Jeu de base'}
                            </span>

                            {item.language !== 'unknown' && (
                              <span className={styles.langBadge}>
                                {item.language.toUpperCase()}
                              </span>
                            )}

                            <span
                              className={`${styles.confBadge} ${
                                styles[`conf_${item.confidence}`]
                              }`}
                            >
                              IA :{' '}
                              {item.confidence === 'high'
                                ? 'Élevée'
                                : item.confidence === 'medium'
                                  ? 'Moyenne'
                                  : 'Faible'}
                            </span>

                            {item.matchScore !== null && item.selectedGame && (
                              <span className={styles.scoreBadge}>
                                {item.matchScore}% match
                              </span>
                            )}

                            {item.existingLocation && (
                              <span className={styles.alreadyPlacedBadge}>
                                📍 Déjà sur {item.existingLocation}
                              </span>
                            )}

                            {item.isSessionDup && (
                              <span className={styles.dupBadge}>🔁 Doublon</span>
                            )}
                          </div>

                          {item.parent_game_hint && (
                            <div className={styles.hintText}>
                              Jeu parent probable : <strong>{item.parent_game_hint}</strong>
                            </div>
                          )}

                          {(item.notes || item.duplicateNote) && (
                            <div className={styles.noteText}>
                              {item.duplicateNote ? `${item.duplicateNote}. ` : ''}
                              {item.notes || ''}
                            </div>
                          )}

                          <select
                            className={styles.gameSelect}
                            value={item.selectedGameId}
                            onChange={(e) => handleGameSelectionChange(item.uid, e.target.value)}
                            disabled={saving}
                          >
                            <option value="">— Non associé (ignorer) —</option>
                            {item.suggestions.length > 0 && (
                              <optgroup label="Suggestions IA">
                                {item.suggestions.map((sug) => (
                                  <option key={`sug-${sug.id}`} value={String(sug.id)}>
                                    {sug.title}
                                    {sug.year_published ? ` (${sug.year_published})` : ''} ·{' '}
                                    {getItemTypeLabel(sug, false)}
                                    {sug.matchScore ? ` · ${sug.matchScore}%` : ''}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <optgroup label="Toute la collection">
                              {sortedAllGames.map((g) => (
                                <option key={`all-${g.id}`} value={String(g.id)}>
                                  {g.title}
                                  {g.year_published ? ` (${g.year_published})` : ''} ·{' '}
                                  {getItemTypeLabel(g, false)}
                                </option>
                              ))}
                            </optgroup>
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className={styles.saveBar}>
            <div className={styles.saveSummary}>
              <strong>{selectedCount}</strong> jeu{selectedCount > 1 ? 'x' : ''} prêt
              {selectedCount > 1 ? 's' : ''} à être enregistré
              {selectedCount > 1 ? 's' : ''}
            </div>
            <div className={styles.saveActions}>
              {onClose && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={onClose}
                  disabled={saving}
                >
                  Fermer
                </button>
              )}
              <button
                type="button"
                className={styles.saveBtn}
                onClick={handleSaveInventory}
                disabled={saving || selectedCount === 0}
              >
                {saving
                  ? '⏳ Enregistrement...'
                  : `💾 Valider et enregistrer sur l'inventaire (${selectedCount})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {enrichedItems.length === 0 && onClose && (
        <div className={styles.emptyFooter}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={onClose}
            disabled={analyzing}
          >
            Fermer
          </button>
        </div>
      )}
    </div>
  );
}
