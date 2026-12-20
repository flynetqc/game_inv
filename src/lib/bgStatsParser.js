/**
 * Parseur client pour les exports JSON de Board Game Stats (BG Stats).
 * Extrait uniquement les données légères nécessaires au suivi des défis
 * (sans conserver les parties brutes ni la base complète).
 */

function toYmd(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const match = dateStr.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function parseMetaData(rawMeta) {
  if (!rawMeta) return {};
  if (typeof rawMeta === 'object' && !Array.isArray(rawMeta)) return rawMeta;
  if (typeof rawMeta === 'string') {
    try {
      const parsed = JSON.parse(rawMeta);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function parseAllowedPlayerCounts(metaData) {
  const raw = metaData?.PlayerCounts;
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((v) => parseInt(v, 10)).filter((n) => !isNaN(n) && n > 0);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/[,;\s]+/)
      .map((v) => parseInt(v, 10))
      .filter((n) => !isNaN(n) && n > 0);
  }
  return [];
}

function isTruthyFlag(val) {
  return val === true || val === 1 || val === 'true' || val === '1';
}

function isFalsyFlag(val) {
  return val === false || val === 0 || val === 'false' || val === '0';
}

/**
 * Analyse un export JSON BG Stats et retourne uniquement la liste compacte des défis.
 * @param {string|Object} rawInput Contenu JSON brut ou objet déjà parsé
 * @returns {Array<Object>} Liste des défis résumés triés du plus récent au plus ancien
 */
export function parseBgStatsChallenges(rawInput) {
  let raw = rawInput;
  if (typeof rawInput === 'string') {
    try {
      raw = JSON.parse(rawInput);
    } catch {
      throw new Error(
        'Le fichier JSON est invalide ou corrompu. Vérifiez qu’il s’agit bien d’un export Board Game Stats (.json).'
      );
    }
  }

  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.challenges)) {
    throw new Error(
      'Structure BG Stats non reconnue : la clé racine "challenges" est absente.'
    );
  }

  const rawGames = Array.isArray(raw.games) ? raw.games : [];
  const rawPlays = Array.isArray(raw.plays) ? raw.plays : [];
  const rawPlayers = Array.isArray(raw.players) ? raw.players : [];

  // Indexation rapide des jeux et joueurs BG Stats
  const gamesById = new Map();
  for (const g of rawGames) {
    if (g && g.id !== undefined && g.id !== null) {
      gamesById.set(g.id, {
        id: g.id,
        name: typeof g.name === 'string' && g.name.trim() ? g.name.trim() : `Jeu #${g.id}`,
        bggId:
          g.bggId !== undefined && g.bggId !== null && Number(g.bggId) > 0
            ? Number(g.bggId)
            : null,
        urlThumb: g.urlThumb || g.urlImage || null,
      });
    }
  }

  const playerIdToUuid = new Map();
  for (const p of rawPlayers) {
    if (p && p.id !== undefined && p.id !== null && p.uuid) {
      playerIdToUuid.set(p.id, String(p.uuid));
    }
  }

  const summaries = raw.challenges.map((ch) => {
    const metaData = parseMetaData(ch.metaData);
    const startDate = toYmd(ch.startDate);
    const endDate = toYmd(ch.endDate);
    const value1 = Number(ch.value1) > 0 ? Math.floor(Number(ch.value1)) : 0;
    const value2 = Number(ch.value2) > 0 ? Math.floor(Number(ch.value2)) : 1;

    const excludedPlayUuids = new Set(
      (Array.isArray(ch.excludedPlayUuids) ? ch.excludedPlayUuids : [])
        .filter(Boolean)
        .map(String)
    );

    const playerUuids = (Array.isArray(ch.playerUuids) ? ch.playerUuids : [])
      .filter(Boolean)
      .map(String);

    const playerAndFilter = isTruthyFlag(metaData.PlayerAndFilter);
    const playerExactFilter = isTruthyFlag(metaData.PlayerExactFilter);
    const allowedPlayerCounts = parseAllowedPlayerCounts(metaData);
    const excludeIncomplete =
      isTruthyFlag(metaData.IgnoreIncomplete) || isFalsyFlag(metaData.IncludeIncomplete);

    // Compter les parties valides par gameRefId
    const playStatsByGameId = new Map();

    for (const play of rawPlays) {
      if (!play || play.ignored === true) continue;
      if (play.uuid && excludedPlayUuids.has(String(play.uuid))) continue;
      if (excludeIncomplete && play.incomplete === true) continue;

      const playDate = toYmd(play.playDate || play.date);
      if (startDate && (!playDate || playDate < startDate)) continue;
      if (endDate && (!playDate || playDate > endDate)) continue;

      const playerScores = Array.isArray(play.playerScores) ? play.playerScores : [];

      if (allowedPlayerCounts.length > 0) {
        if (!allowedPlayerCounts.includes(playerScores.length)) continue;
      }

      if (playerUuids.length > 0) {
        const playPlayerUuids = new Set(
          playerScores
            .map((ps) => playerIdToUuid.get(ps?.playerRefId))
            .filter(Boolean)
        );

        let playersMatch = false;
        if (playerExactFilter) {
          playersMatch =
            playPlayerUuids.size === playerUuids.length &&
            playerUuids.every((u) => playPlayerUuids.has(u));
        } else if (playerAndFilter) {
          playersMatch = playerUuids.every((u) => playPlayerUuids.has(u));
        } else {
          playersMatch = playerUuids.some((u) => playPlayerUuids.has(u));
        }

        if (!playersMatch) continue;
      }

      const gameRefId = play.gameRefId;
      if (gameRefId === undefined || gameRefId === null) continue;

      const qty = Number(play.quantity) > 1 ? Math.floor(Number(play.quantity)) : 1;
      const prev = playStatsByGameId.get(gameRefId) || { playsCount: 0, lastPlayDate: '' };
      playStatsByGameId.set(gameRefId, {
        playsCount: prev.playsCount + qty,
        lastPlayDate:
          playDate && playDate > prev.lastPlayDate ? playDate : prev.lastPlayDate,
      });
    }

    // Construire la liste des jeux du défi (jeux explicites d'abord, puis emplacements ouverts)
    const rawChallengeGames = Array.isArray(ch.games) ? ch.games : [];
    const seenGameRefIds = new Set();
    const challengeGames = [];

    for (const entry of rawChallengeGames) {
      const refId = entry?.gameRefId;
      if (refId === undefined || refId === null || refId === '' || seenGameRefIds.has(refId)) {
        continue;
      }
      seenGameRefIds.add(refId);

      const gameMeta = gamesById.get(refId);
      const stats = playStatsByGameId.get(refId) || { playsCount: 0, lastPlayDate: '' };

      challengeGames.push({
        gameRefId: refId,
        bggId: gameMeta?.bggId ?? null,
        name: gameMeta?.name || `Jeu #${refId}`,
        urlThumb: gameMeta?.urlThumb || null,
        playsCount: stats.playsCount,
        lastPlayDate: stats.lastPlayDate || null,
      });
    }

    // Pour les défis ouverts (sans liste fixe ou avec des emplacements libres)
    const openSlotsCount =
      rawChallengeGames.length === 0
        ? value1 || playStatsByGameId.size
        : Math.max(0, value1 - challengeGames.length);

    if (openSlotsCount > 0) {
      const remainingPlayed = Array.from(playStatsByGameId.entries())
        .filter(([refId]) => !seenGameRefIds.has(refId))
        .sort((a, b) => b[1].playsCount - a[1].playsCount)
        .slice(0, openSlotsCount);

      for (const [refId, stats] of remainingPlayed) {
        seenGameRefIds.add(refId);
        const gameMeta = gamesById.get(refId);
        challengeGames.push({
          gameRefId: refId,
          bggId: gameMeta?.bggId ?? null,
          name: gameMeta?.name || `Jeu #${refId}`,
          urlThumb: gameMeta?.urlThumb || null,
          playsCount: stats.playsCount,
          lastPlayDate: stats.lastPlayDate || null,
        });
      }
    }

    const targetGames = value1 || challengeGames.length;
    const targetPlays = value2 || 1;
    const completedGamesCount = challengeGames.filter((g) => g.playsCount >= targetPlays).length;
    const totalCappedPlays = challengeGames.reduce(
      (sum, g) => sum + Math.min(g.playsCount, targetPlays),
      0
    );
    const totalTargetPlays = targetGames * targetPlays;

    return {
      uuid: String(ch.uuid || `${ch.name || 'challenge'}-${startDate}`),
      name: typeof ch.name === 'string' && ch.name.trim() ? ch.name.trim() : 'Défi sans nom',
      startDate: startDate || null,
      endDate: endDate || null,
      completed: Boolean(ch.completed),
      value1: targetGames,
      value2: targetPlays,
      completedGamesCount,
      totalCappedPlays,
      totalTargetPlays,
      games: challengeGames,
    };
  });

  // Trier du plus récent au plus ancien
  summaries.sort((a, b) => {
    const dateA = a.endDate || a.startDate || '';
    const dateB = b.endDate || b.startDate || '';
    return dateB.localeCompare(dateA);
  });

  return summaries;
}

/**
 * Sélectionne par défaut le défi en cours le plus récent.
 */
export function pickDefaultChallengeUuid(challenges) {
  if (!Array.isArray(challenges) || challenges.length === 0) return '';

  const today = new Date().toISOString().slice(0, 10);

  const activeCurrent = challenges.find(
    (ch) => !ch.completed && (!ch.endDate || ch.endDate >= today)
  );
  if (activeCurrent) return activeCurrent.uuid;

  const anyActive = challenges.find((ch) => !ch.completed);
  if (anyActive) return anyActive.uuid;

  return challenges[0].uuid;
}
