import { NextResponse } from 'next/server';
import { fetchBggDetails } from '@/lib/bgg';
import { getGames, getGameById, getSetting, updateGameItemType } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const BATCH_SIZE = 20;

function getBggToken() {
  return (
    process.env.BGG_API_TOKEN ||
    process.env.BGG_API_KEY ||
    getSetting('bgg_api_token') ||
    ''
  ).trim();
}

/**
 * GET /api/bgg/fix-types
 * Retourne la liste des jeux à vérifier et le nombre de lots de 20.
 */
export async function GET() {
  try {
    const games = getGames() || [];
    const token = getBggToken();

    return NextResponse.json({
      totalGames: games.length,
      batchSize: BATCH_SIZE,
      batchesCount: Math.ceil(games.length / BATCH_SIZE),
      hasToken: Boolean(token),
      games: games.map((g) => ({
        id: g.id,
        title: g.title,
        item_type: g.item_type || 'standalone',
      })),
    });
  } catch (error) {
    console.error('Erreur dans GET /api/bgg/fix-types:', error);
    return NextResponse.json(
      { error: error.message || 'Impossible de lister les jeux.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/bgg/fix-types
 * Analyse un lot de 20 IDs BGG via /xmlapi2/thing et met à jour UNIQUEMENT
 * la colonne games.item_type (standalone / expansion) sans jamais toucher
 * à location, barcode, custom_tags ni Supabase game_overrides.
 */
export async function POST(request) {
  try {
    const token = getBggToken();
    if (!token) {
      return NextResponse.json(
        {
          error:
            "Clé API BGG_API_TOKEN manquante côté serveur. Configurez-la dans .env.local ou sur Vercel.",
        },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const currentTypes =
      body.currentTypes && typeof body.currentTypes === 'object' ? body.currentTypes : {};

    let batchIds = [];
    if (Array.isArray(body.ids)) {
      batchIds = Array.from(
        new Set(
          body.ids
            .map((v) => parseInt(v, 10))
            .filter((n) => !isNaN(n) && n > 0)
        )
      ).slice(0, BATCH_SIZE);
    } else {
      const offset = Math.max(0, parseInt(body.offset, 10) || 0);
      const limit = Math.min(BATCH_SIZE, Math.max(1, parseInt(body.limit, 10) || BATCH_SIZE));
      const allGames = getGames() || [];
      batchIds = allGames.slice(offset, offset + limit).map((g) => g.id);
    }

    if (batchIds.length === 0) {
      return NextResponse.json({
        success: true,
        processed: 0,
        updated: [],
        toExpansionCount: 0,
        toStandaloneCount: 0,
        unchangedCount: 0,
        notFoundCount: 0,
      });
    }

    const details = await fetchBggDetails(batchIds, token);
    const updated = [];
    let toExpansionCount = 0;
    let toStandaloneCount = 0;
    let unchangedCount = 0;

    for (const detail of details) {
      const newType = detail.item_type === 'expansion' ? 'expansion' : 'standalone';
      const dbGame = getGameById(detail.id);
      const oldType =
        dbGame?.item_type ||
        (currentTypes[String(detail.id)] === 'expansion' ? 'expansion' : 'standalone');

      if (oldType !== newType) {
        updateGameItemType(detail.id, newType);
        updated.push({
          id: detail.id,
          title: dbGame?.title || detail.title,
          oldType,
          newType,
        });
        if (newType === 'expansion') {
          toExpansionCount++;
        } else {
          toStandaloneCount++;
        }
      } else {
        unchangedCount++;
      }
    }

    const notFoundCount = Math.max(0, batchIds.length - details.length);

    return NextResponse.json({
      success: true,
      processed: batchIds.length,
      updated,
      toExpansionCount,
      toStandaloneCount,
      unchangedCount,
      notFoundCount,
    });
  } catch (error) {
    console.error('Erreur dans POST /api/bgg/fix-types:', error);
    return NextResponse.json(
      {
        error:
          error.message ||
          "Erreur lors de la resynchronisation des types auprès de l'API BGG.",
      },
      { status: 500 }
    );
  }
}
