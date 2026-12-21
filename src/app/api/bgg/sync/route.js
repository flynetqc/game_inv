import { NextResponse } from 'next/server';
import { fetchBggUserCollection, fetchBggDetails } from '@/lib/bgg';
import { 
  insertOrUpdateGame,
  updateGameItemType,
  updateGameTypeAndParent,
  deleteGamesByIds,
  setSetting,
  getSetting,
  getGames
} from '@/lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const username = (body.username || process.env.BGG_USERNAME || 'flynetqc').trim();
    let token = (body.bgg_api_token || process.env.BGG_API_TOKEN || process.env.BGG_API_KEY || getSetting('bgg_api_token') || '').trim();

    if (body.bgg_api_token && body.bgg_api_token.trim()) {
      setSetting('bgg_api_token', body.bgg_api_token.trim());
      token = body.bgg_api_token.trim();
    }

    if (!token) {
      return NextResponse.json({
        error: "Clé API BGG manquante. Veuillez renseigner votre clé API BoardGameGeek."
      }, { status: 400 });
    }

    console.log(`Démarrage de la synchronisation BGG pour ${username}...`);
    const {
      games: bggGames = [],
      excludedForTradeIds = [],
      excludedForTradeCount = 0,
    } = await fetchBggUserCollection(username, token);

    const removedForTradeFromDbCount =
      excludedForTradeIds.length > 0 ? deleteGamesByIds(excludedForTradeIds) : 0;
    const excludedForTradeSet = new Set(excludedForTradeIds.map(String));

    console.log(
      `[BGG Sync] ${excludedForTradeCount} jeu(x) "For Trade" exclu(s) (${removedForTradeFromDbCount} retiré(s) de la base locale).`
    );

    if (!bggGames || bggGames.length === 0) {
      return NextResponse.json({
        error: `Aucun jeu trouvé pour l'utilisateur "${username}" ou la collection est vide.`
      }, { status: 404 });
    }

    // Récupérer les jeux déjà en base pour compter les nouveaux vs mis à jour et repérer les extensions sans parent
    const existingGames = getGames() || [];
    const existingMap = new Map(existingGames.map(g => [String(g.id), g]));
    const collectionIdSet = new Set([
      ...existingGames.map(g => String(g.id)),
      ...bggGames.map(g => String(g.id)),
    ]);

    let newCount = 0;
    let updatedCount = 0;
    let ownedCount = 0;
    let preorderedCount = 0;
    let expansionCount = 0;
    let standaloneCount = 0;
    const expansionsNeedingParent = [];

    for (const game of bggGames) {
      const existing = existingMap.get(String(game.id));
      if (existing) {
        updatedCount++;
      } else {
        newCount++;
      }
      if (game.status?.own) {
        ownedCount++;
      } else if (game.status?.preordered) {
        preorderedCount++;
      }
      insertOrUpdateGame(game);
      if (game.item_type === 'expansion' || game.item_type === 'standalone') {
        updateGameItemType(game.id, game.item_type);
        if (game.item_type === 'expansion') {
          expansionCount++;
          if (!existing?.parent_bgg_id) {
            expansionsNeedingParent.push(game.id);
          }
        } else {
          standaloneCount++;
        }
      }
    }

    // Enrichir parent_bgg_id / parent_name via /thing?id=... (lots de 20, plafonné à 4 lots pour rester sous 60s sur Vercel)
    let parentLinkedCount = 0;
    const batchSize = 20;
    const maxBatches = 4;
    const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const toEnrich = expansionsNeedingParent.slice(0, batchSize * maxBatches);
    const enrichedSet = new Set();

    for (let i = 0; i < toEnrich.length; i += batchSize) {
      if (i > 0) await delay(900);
      const batchIds = toEnrich.slice(i, i + batchSize);
      try {
        const details = await fetchBggDetails(batchIds, token);
        for (const d of details) {
          if (d.item_type === 'expansion') {
            let chosenParentId = d.parent_bgg_id ?? null;
            let chosenParentName = d.parent_name ?? null;
            if (Array.isArray(d.parent_candidates) && d.parent_candidates.length > 0) {
              const matched =
                d.parent_candidates.find(c => collectionIdSet.has(String(c.id))) ||
                d.parent_candidates[0];
              chosenParentId = matched?.id ?? null;
              chosenParentName = matched?.name ?? null;
            }
            if (chosenParentId) {
              updateGameTypeAndParent(d.id, d.item_type, chosenParentId, chosenParentName);
              enrichedSet.add(String(d.id));
              parentLinkedCount++;
            }
          }
        }
      } catch (err) {
        console.warn(`Enrichissement parent_bgg_id ignoré pour le lot [${batchIds.join(', ')}]:`, err.message);
      }
    }

    // Extensions qui n'ont toujours pas de parent_bgg_id après cet appel (le frontend peut chaîner la suite)
    const pendingExpansionIds = expansionsNeedingParent.filter(id => !enrichedSet.has(String(id)));

    // Récupérer la collection fraîche (avec filtre défensif contre les jeux For Trade)
    const refreshedGames = (getGames() || []).filter(
      (g) => !excludedForTradeSet.has(String(g.id))
    );

    const forTradeLabel =
      excludedForTradeCount > 1
        ? `${excludedForTradeCount} jeux « For Trade » exclus`
        : `${excludedForTradeCount} jeu « For Trade » exclu`;

    return NextResponse.json({
      success: true,
      message: `Synchronisation BGG réussie ! ${bggGames.length} jeux récupérés (${ownedCount} possédé(s), ${preorderedCount} précommandé(s), ${expansionCount} extension(s), ${forTradeLabel}${removedForTradeFromDbCount > 0 ? ` dont ${removedForTradeFromDbCount} retiré(s) de la base` : ''}${parentLinkedCount > 0 ? `, ${parentLinkedCount} liée(s) à leur jeu de base` : ''}).`,
      total: bggGames.length,
      newCount,
      updatedCount,
      ownedCount,
      preorderedCount,
      expansionCount,
      standaloneCount,
      parentLinkedCount,
      excludedForTradeCount,
      excludedForTradeIds,
      removedForTradeFromDbCount,
      pendingExpansionIds,
      games: refreshedGames
    });

  } catch (error) {
    console.error("Erreur sync BGG API:", error);
    return NextResponse.json({
      error: error.message || "Erreur lors de la synchronisation avec BoardGameGeek."
    }, { status: 500 });
  }
}
