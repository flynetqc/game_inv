/**
 * Utilitaire de rapprochement flou (fuzzy matching) pour les titres de jeux de société.
 * Permet d'associer un fichier d'inventaire physique (ex: Google Sheet)
 * à la base de données BoardGameGeek locale.
 */

/**
 * Normalise un titre de jeu :
 * 1. Extrait et retire les parenthèses (ex: "Ra (Pharaoh Edition)" -> "Ra")
 * 2. Normalise les caractères Unicode et retire les accents ("À" -> "A")
 * 3. Traduit les termes ultra-courants Fr -> En pour favoriser le rapprochement BGG
 * 4. Enlève la ponctuation et les espaces superflus
 * 5. Met en minuscules
 */
export function normalizeTitle(str) {
  if (!str) return '';
  
  let clean = str
    // Retirer le texte entre parenthèses
    .replace(/\([^)]*\)/g, ' ')
    // Retirer les crochets
    .replace(/\[[^\]]*\]/g, ' ')
    // Décomposer la chaîne Unicode (supprime les accents)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Retirer les codes SKU alphanumériques contenant OBLIGATOIREMENT à la fois des lettres et des chiffres (ex: "MBGTB001EN")
  clean = clean.replace(/\b(?=[A-Za-z0-9]{5,20}\b)(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]+\b/g, ' ');

  clean = clean.toLowerCase();

  // Équivalences Fr <-> En courantes dans les titres BGG
  clean = clean
    .replace(/l'ile des trains/g, 'isle of trains')
    .replace(/ile des trains/g, 'isle of trains')
    .replace(/tous a bord/g, 'all aboard')
    .replace(/le seigneur des anneaux/g, 'the lord of the rings')
    .replace(/duel pour la terre du milieu/g, 'duel for middle earth')
    .replace(/duel pour le/g, 'duel for')
    .replace(/terre du milieu/g, 'middle earth')
    .replace(/recherche d'intelligence extraterrestre/g, 'search for extraterrestrial intelligence')
    .replace(/recherche d'/g, 'search for ')
    .replace(/recherche de/g, 'search for ')
    .replace(/extraterrestre/g, 'extraterrestrial')
    .replace(/les tribus du vent/g, 'tribes of the wind')
    .replace(/tribus du vent/g, 'tribes of the wind')
    .replace(/tribus/g, 'tribes')
    .replace(/du vent/g, 'of the wind')
    .replace(/catacombes/g, 'catacombs')
    .replace(/le roi est mort/g, 'the king is dead')
    .replace(/a la recherche de la planete x/g, 'the search for planet x')
    .replace(/gardiens de la galaxie/g, 'guardians of the galaxy')
    .replace(/terre et l'eau/g, 'earth water')
    .replace(/terre et eau/g, 'earth water')
    .replace(/fantastiques fabriques/g, 'fantastic factories')
    .replace(/les cites perdues/g, 'lost cities')
    .replace(/oceanie/g, 'oceania')
    .replace(/europeenne/g, 'european')
    .replace(/extension/g, 'expansion');

  // Retirer les termes génériques fréquents sur les fiches de code-barres
  clean = clean
    .replace(/\bboard\s*game\b/g, ' ')
    .replace(/\bcard\s*game\b/g, ' ')
    .replace(/\btabletop\s*game\b/g, ' ')
    .replace(/\bjeu\s*de\s*societe\b/g, ' ')
    .replace(/\bjeu\s*de\s*cartes\b/g, ' ')
    .replace(/\bjeu\s*de\s*plateau\b/g, ' ');

  return clean
    // Remplacer les caractères de ponctuation par des espaces
    .replace(/[:\-,\.'!\?&/]/g, ' ')
    // Réduire les espaces consécutifs
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Calcule la distance de Levenshtein entre deux chaînes.
 */
export function levenshteinDistance(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix = [];

  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }

  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // suppression
        );
      }
    }
  }

  return matrix[b.length][a.length];
}

/**
 * Calcule la similarité de Jaccard entre les mots-clés de deux titres.
 */
export function tokenSimilarity(strA, strB) {
  const tokensA = new Set(strA.split(/\s+/).filter(t => t.length >= 2));
  const tokensB = new Set(strB.split(/\s+/).filter(t => t.length >= 2));

  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      intersection++;
    }
  }

  const union = new Set([...tokensA, ...tokensB]).size;
  return intersection / union;
}

/**
 * Calcule le score global de similarité entre deux titres (de 0 à 1).
 */
export function calculateTitleSimilarity(titleA, titleB) {
  const normA = normalizeTitle(titleA);
  const normB = normalizeTitle(titleB);

  if (!normA || !normB || normA.length === 0 || normB.length === 0) return 0;
  if (normA === normB) return 1.0;

  // Reconnaissance des titres avec préfixe principal identique (ex: "SETI", "Clank!", "Nippon")
  const prefixA = normalizeTitle(titleA.split(/[:–—]/)[0]);
  const prefixB = normalizeTitle(titleB.split(/[:–—]/)[0]);
  const prefixMatch = prefixA && prefixB && prefixA === prefixB && prefixA.length >= 3;

  const minLen = Math.min(normA.length, normB.length);
  const maxLen = Math.max(normA.length, normB.length);
  const ratio = minLen / maxLen;

  // 2. Vérification de sous-chaîne avec frontière de mot
  // Un bonus n'est accordé que si la sous-chaîne représente une part majeure du titre (ratio >= 0.70)
  // pour éviter qu'un mot court (ex: "Earth", "Trains") ne vole la correspondance d'un titre long.
  const escapedA = normA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedB = normB.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patternA = new RegExp(`\\b${escapedA}\\b`);
  const patternB = new RegExp(`\\b${escapedB}\\b`);

  if ((patternA.test(normB) || patternB.test(normA)) && ratio >= 0.70) {
    return 0.85 + (ratio * 0.15);
  }

  // 3. Score fondé sur Levenshtein
  const levDistance = levenshteinDistance(normA, normB);
  const levScore = 1 - (levDistance / maxLen);

  // 4. Score des mots-clés (tokens)
  const tokScore = tokenSimilarity(normA, normB);

  // Score combiné pondéré (donnant plus d'importance aux mots-clés distinctifs)
  let combinedScore = (levScore * 0.35) + (tokScore * 0.65);
  if (prefixMatch) {
    combinedScore = Math.max(combinedScore, 0.70 + (combinedScore * 0.30));
  }

  return Math.max(0, Math.min(1, combinedScore));
}

/**
 * Analyse une liste de lignes d'inventaire contre la collection de jeux enregistrés.
 *
 * @param {Array<{ rawTitle?: string, location?: string, bggId?: string|number }>} inventoryRows
 * @param {Array<{ id: number, title: string, location?: string, image_url?: string, thumbnail_url?: string, year_published?: number, item_type?: string }>} catalogGames
 * @param {{ knownLocations?: Record<string, string>, existingLocations?: string[] }} options
 */
export function matchInventoryToCatalog(inventoryRows, catalogGames, options = {}) {
  const { knownLocations = {}, existingLocations = [] } = options || {};

  const catalogById = new Map(catalogGames.map((g) => [Number(g.id), g]));

  const getEffectiveLocation = (game) => {
    if (!game) return null;
    if (Object.prototype.hasOwnProperty.call(knownLocations, String(game.id))) {
      const override = knownLocations[String(game.id)];
      return override && String(override).trim() ? String(override).trim() : null;
    }
    return game.location && String(game.location).trim() ? String(game.location).trim() : null;
  };

  const serializeCandidate = (game, score) => ({
    id: game.id,
    title: game.title,
    year_published: game.year_published ?? null,
    item_type: game.item_type || 'standalone',
    location: getEffectiveLocation(game),
    thumbnail_url: game.thumbnail_url || null,
    image_url: game.image_url || null,
    confidence: Math.round(score * 100),
  });

  const knownLocationSet = new Set();
  (Array.isArray(existingLocations) ? existingLocations : []).forEach((loc) => {
    if (loc && String(loc).trim()) knownLocationSet.add(String(loc).trim().toLowerCase());
  });
  catalogGames.forEach((g) => {
    const loc = getEffectiveLocation(g);
    if (loc) knownLocationSet.add(loc.toLowerCase());
  });

  const items = [];
  const matched = [];
  const unmatchedInventory = [];
  const matchedCatalogGameIds = new Set();
  const seenGameIds = new Set();
  const newLocationsMap = new Map();

  for (let i = 0; i < inventoryRows.length; i++) {
    const row = inventoryRows[i];
    const rawTitle = row.rawTitle ? String(row.rawTitle).trim() : '';
    const newLocation = row.location ? String(row.location).trim() : '';
    const rawBggId = row.bggId !== undefined && row.bggId !== null ? String(row.bggId).trim() : '';
    const parsedBggId = rawBggId && /^\d+$/.test(rawBggId) ? parseInt(rawBggId, 10) : null;

    if (!rawTitle && !parsedBggId) continue;

    if (newLocation && !knownLocationSet.has(newLocation.toLowerCase())) {
      const lowerLoc = newLocation.toLowerCase();
      if (!newLocationsMap.has(lowerLoc)) {
        newLocationsMap.set(lowerLoc, newLocation);
      }
    }

    let matchedGame = null;
    let confidence = 0;
    let matchType = 'none';
    let alternatives = [];
    let isAmbiguous = false;

    // 1. Priorité absolue : match exact par BGG_ID
    if (parsedBggId && catalogById.has(parsedBggId)) {
      const exactGame = catalogById.get(parsedBggId);
      matchedGame = serializeCandidate(exactGame, 1);
      confidence = 100;
      matchType = 'bgg_id';
      alternatives = [];
      isAmbiguous = false;
    } else if (rawTitle) {
      // 2. Fallback : fuzzy matching FR/EN
      const scored = catalogGames
        .map((game) => ({ game, score: calculateTitleSimilarity(rawTitle, game.title) }))
        .filter((entry) => entry.score >= 0.35)
        .sort((a, b) => b.score - a.score);

      const best = scored[0] || null;
      if (best && best.score >= 0.55) {
        matchedGame = serializeCandidate(best.game, best.score);
        confidence = Math.round(best.score * 100);
        matchType = 'fuzzy';
        const altEntries = scored.slice(1, 4).filter((entry) => entry.score >= 0.42);
        alternatives = altEntries.map((entry) => serializeCandidate(entry.game, entry.score));
        const closeAlternative =
          altEntries.length > 0 && best.score - altEntries[0].score <= 0.1;
        isAmbiguous = best.score < 0.82 || closeAlternative;
      } else {
        alternatives = scored
          .slice(0, 3)
          .map((entry) => serializeCandidate(entry.game, entry.score));
      }
    }

    const isDuplicateInCsv = Boolean(matchedGame && seenGameIds.has(matchedGame.id));
    if (matchedGame) {
      seenGameIds.add(matchedGame.id);
      matchedCatalogGameIds.add(matchedGame.id);
    }

    const existingLocation = matchedGame ? matchedGame.location : null;
    const alreadyOnSameShelf = Boolean(
      existingLocation &&
        newLocation &&
        existingLocation.toLowerCase() === newLocation.toLowerCase()
    );
    const alreadyOnOtherShelf = Boolean(existingLocation && !alreadyOnSameShelf);

    let status = 'ready';
    if (!matchedGame) {
      status = 'not_found';
    } else if (isDuplicateInCsv || alreadyOnSameShelf || alreadyOnOtherShelf) {
      status = 'duplicate';
    } else if (isAmbiguous) {
      status = 'ambiguous';
    }

    const itemRecord = {
      rowIndex: i,
      inventoryTitle: rawTitle || (matchedGame ? matchedGame.title : `BGG #${parsedBggId}`),
      bggId: parsedBggId,
      newLocation,
      matchType,
      confidence,
      status,
      isDuplicateInCsv,
      existingLocation,
      alreadyOnSameShelf,
      alreadyOnOtherShelf,
      isNewLocation: Boolean(newLocation && newLocationsMap.has(newLocation.toLowerCase())),
      matchedGame,
      alternatives,
    };

    items.push(itemRecord);

    if (matchedGame) {
      matched.push({
        inventoryTitle: itemRecord.inventoryTitle,
        newLocation,
        matchedGame,
        confidence,
        matchType,
        status: newLocation === (existingLocation || '') ? 'unchanged' : 'updated',
      });
    } else {
      unmatchedInventory.push({
        rawTitle: itemRecord.inventoryTitle,
        bggId: parsedBggId,
        location: newLocation,
        alternatives,
      });
    }
  }

  // Identifier les jeux du catalogue non présents dans la feuille d'inventaire
  const missingCatalogGames = catalogGames
    .filter((g) => !matchedCatalogGameIds.has(g.id))
    .map((g) => ({
      id: g.id,
      title: g.title,
      location: getEffectiveLocation(g),
      year_published: g.year_published ?? null,
      item_type: g.item_type || 'standalone',
    }));

  const newLocations = Array.from(newLocationsMap.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );

  return {
    items,
    matched,
    unmatchedInventory,
    missingCatalogGames,
    newLocations,
  };
}

/**
 * Trouve le meilleur jeu correspondant pour une chaîne de texte donnée.
 * @param {string} text 
 * @param {Array} catalogGames 
 * @param {number} minThreshold 
 * @returns {{ game: Object, similarity: number } | null}
 */
export function findBestGameMatch(text, catalogGames, minThreshold = 0.5) {
  if (!text || !catalogGames || catalogGames.length === 0) return null;

  let bestMatch = null;
  let highestScore = 0;

  for (const game of catalogGames) {
    const score = calculateTitleSimilarity(text, game.title);
    if (score > highestScore) {
      highestScore = score;
      bestMatch = game;
    }
  }

  if (bestMatch && highestScore >= minThreshold) {
    return {
      game: bestMatch,
      similarity: highestScore
    };
  }

  return null;
}
