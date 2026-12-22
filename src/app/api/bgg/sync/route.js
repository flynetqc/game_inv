import { NextResponse } from 'next/server';
import { fetchBggUserCollection, fetchBggDetails } from '@/lib/bgg';
import fallbackGames from '@/lib/games_fallback.json';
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
      excludedPrevOwnedIds = [],
      excludedPrevOwnedCount = 0,
    } = await fetchBggUserCollection(username, token);

    if (!Array.isArray(bggGames) || bggGames.length === 0) {
      return NextResponse.json({
        error: `Aucun jeu trouvé pour l'utilisateur "${username}" ou la collection est vide.`
      }, { status: 404 });
    }

    // Récupérer les jeux déjà en base pour compter les nouveaux vs mis à jour et repérer les extensions sans parent
    const existingGames = getGames() || [];
    const existingMap = new Map(existingGames.map(g => [String(g.id), g]));
    const validBggIdSet = new Set(bggGames.map(g => String(g.id)));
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

    // Nettoyage automatique (prune) sécurisé : uniquement car bggGames.length > 0
    // Retire de SQLite les jeux absents de la liste valide own=1 / preordered=1 (Prev. Owned, For Trade, supprimés de BGG)
    const staleExistingIds = existingGames
      .map(g => String(g.id))
      .filter(id => id && !validBggIdSet.has(id));
    const staleFallbackIds = (Array.isArray(fallbackGames) ? fallbackGames : [])
      .map(g => String(g.id))
      .filter(id => id && !validBggIdSet.has(id));
    const explicitExcludedIds = [
      ...excludedForTradeIds.map(String),
      ...excludedPrevOwnedIds.map(String),
    ].filter(id => id && !validBggIdSet.has(id));

    const staleDbIds = Array.from(new Set([...staleExistingIds, ...explicitExcludedIds]));
    const removedFromDbCount = staleDbIds.length > 0 ? deleteGamesByIds(staleDbIds) : 0;

    // Liste complète des IDs exclus (persistée côté client/Supabase pour empêcher la réapparition sur Vercel)
    const excludedBggIds = Array.from(
      new Set([...staleExistingIds, ...staleFallbackIds, ...explicitExcludedIds])
    );
    const removedCount = Math.max(
      new Set([...staleExistingIds, ...staleFallbackIds]).size,
      removedFromDbCount
    );

    console.log(
      `[BGG Sync] Prune terminé : ${removedFromDbCount} jeu(x) supprimé(s) de SQLite, ${excludedBggIds.length} exclu(s) au total (${excludedPrevOwnedCount} Prev. Owned, ${excludedForTradeCount} For Trade).`
    );

    // Récupérer la collection fraîche (filtrée défensivement sur les IDs BGG valides)
    const refreshedGames = (getGames() || []).filter(
      (g) => validBggIdSet.has(String(g.id))
    );

    const prunedSummary =
      removedCount > 0
        ? `${removedCount} jeu${removedCount > 1 ? 'x' : ''} retiré${removedCount > 1 ? 's' : ''} car Prev. Owned / For Trade / absents de BGG`
        : '0 jeu retiré';

    return NextResponse.json({
      success: true,
      message: `Synchronisation BGG réussie ! ${bggGames.length} jeux récupérés (${ownedCount} possédé(s), ${preorderedCount} précommandé(s), ${expansionCount} extension(s), ${prunedSummary}${parentLinkedCount > 0 ? `, ${parentLinkedCount} liée(s) à leur jeu de base` : ''}).`,
      total: bggGames.length,
      newCount,
      updatedCount,
      ownedCount,
      preorderedCount,
      expansionCount,
      standaloneCount,
      parentLinkedCount,
      removedCount,
      removedFromDbCount,
      excludedPrevOwnedCount,
      excludedForTradeCount,
      excludedBggIds,
      excludedForTradeIds,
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
