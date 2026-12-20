import { NextResponse } from 'next/server';
import Papa from 'papaparse';
import { getGames, updateGameLocation, getSetting, setSetting } from '@/lib/db';
import { matchInventoryToCatalog } from '@/lib/fuzzyMatch';

export const dynamic = 'force-dynamic';

const CUSTOM_LOCATIONS_KEY = 'custom_locations';

function stripBom(text) {
  if (!text) return '';
  return text.replace(/^\uFEFF/, '');
}

function detectDelimiter(rawText) {
  const clean = stripBom(rawText);
  const firstLine = clean
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);

  if (!firstLine) return ',';

  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && Object.prototype.hasOwnProperty.call(counts, ch)) {
      counts[ch]++;
    }
  }

  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : '';
}

function normalizeHeader(header) {
  if (!header) return '';
  return String(header)
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function detectColumnKeys(headers) {
  const normalized = headers.map((raw) => ({ raw, norm: normalizeHeader(raw) }));

  const exactLocation = new Set([
    'tablette',
    'tablettes',
    'emplacement',
    'emplacements',
    'location',
    'locations',
    'etagere',
    'etageres',
    'shelf',
    'shelves',
    'rang',
    'rangement',
    'invlocation',
    'zone',
    'casier',
  ]);
  const exactName = new Set([
    'nomdujeu',
    'nomjeu',
    'nom',
    'jeu',
    'jeux',
    'titre',
    'title',
    'name',
    'gamename',
    'objectname',
    'boardgame',
  ]);
  const exactBggId = new Set(['bggid', 'objectid', 'gameid', 'idbgg', 'id']);

  const locationKey =
    normalized.find((h) => exactLocation.has(h.norm))?.raw ||
    normalized.find(
      (h) =>
        h.norm.includes('tablette') ||
        h.norm.includes('emplacement') ||
        h.norm.includes('location') ||
        h.norm.includes('etagere') ||
        h.norm.includes('shelf')
    )?.raw ||
    null;

  const bggIdKey =
    normalized.find((h) => exactBggId.has(h.norm))?.raw ||
    normalized.find(
      (h) =>
        h.norm.includes('bggid') ||
        h.norm.includes('objectid') ||
        h.norm.includes('idbgg')
    )?.raw ||
    null;

  const nameKey =
    normalized.find((h) => exactName.has(h.norm) && h.raw !== locationKey && h.raw !== bggIdKey)
      ?.raw ||
    normalized.find(
      (h) =>
        h.raw !== locationKey &&
        h.raw !== bggIdKey &&
        (h.norm.includes('nom') ||
          h.norm.includes('jeu') ||
          h.norm.includes('title') ||
          h.norm.includes('titre') ||
          h.norm.includes('name'))
    )?.raw ||
    null;

  return { locationKey, nameKey, bggIdKey };
}

function parseDelimitedText(text) {
  const clean = stripBom(text);
  const guessed = detectDelimiter(clean);
  const parseResult = Papa.parse(clean, {
    header: true,
    skipEmptyLines: 'greedy',
    delimiter: guessed || '',
    delimitersToGuess: [',', ';', '\t'],
    transformHeader: (h) => stripBom(h).trim(),
  });

  return {
    rows: parseResult.data || [],
    delimiter: parseResult.meta?.delimiter || guessed || ',',
  };
}

function persistNewLocationsInSqlite(newLocations) {
  const cleanNew = Array.from(
    new Set(
      (Array.isArray(newLocations) ? newLocations : [])
        .map((l) => (typeof l === 'string' ? l.trim() : ''))
        .filter(Boolean)
    )
  );
  if (cleanNew.length === 0) return [];

  let current = [];
  try {
    const raw = getSetting(CUSTOM_LOCATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        current = parsed.filter((l) => typeof l === 'string' && l.trim()).map((l) => l.trim());
      }
    }
  } catch {
    current = [];
  }

  const existingLower = new Set(current.map((l) => l.toLowerCase()));
  const merged = [...current];
  for (const loc of cleanNew) {
    if (!existingLower.has(loc.toLowerCase())) {
      existingLower.add(loc.toLowerCase());
      merged.push(loc);
    }
  }

  setSetting(CUSTOM_LOCATIONS_KEY, JSON.stringify(merged));
  return merged;
}

/**
 * POST /api/inventory/sync
 * Analyse un fichier CSV/TSV ou un texte collé (séparateur auto: , ; ou tabulation),
 * effectue un match exact BGG_ID en priorité puis fuzzyMatch FR/EN,
 * et renvoie un rapport structuré par statut + nouveaux emplacements détectés.
 */
export async function POST(request) {
  try {
    const contentType = request.headers.get('content-type') || '';
    let rowsData = [];
    let detectedDelimiter = ',';
    let knownLocations = {};
    let existingLocations = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      const rawText = formData.get('rawText');
      const rawKnown = formData.get('knownLocations');
      const rawExisting = formData.get('existingLocations');

      if (rawKnown && typeof rawKnown === 'string') {
        try {
          const parsed = JSON.parse(rawKnown);
          if (parsed && typeof parsed === 'object') knownLocations = parsed;
        } catch {}
      }
      if (rawExisting && typeof rawExisting === 'string') {
        try {
          const parsed = JSON.parse(rawExisting);
          if (Array.isArray(parsed)) existingLocations = parsed;
        } catch {}
      }

      if (file && typeof file.text === 'function') {
        const text = await file.text();
        const parsed = parseDelimitedText(text);
        rowsData = parsed.rows;
        detectedDelimiter = parsed.delimiter;
      } else if (rawText) {
        const parsed = parseDelimitedText(String(rawText));
        rowsData = parsed.rows;
        detectedDelimiter = parsed.delimiter;
      }
    } else if (contentType.includes('application/json')) {
      const body = await request.json();
      const { rawText, rows } = body;

      if (body.knownLocations && typeof body.knownLocations === 'object') {
        knownLocations = body.knownLocations;
      }
      if (Array.isArray(body.existingLocations)) {
        existingLocations = body.existingLocations;
      }

      if (Array.isArray(rows)) {
        rowsData = rows;
      } else if (rawText) {
        const parsed = parseDelimitedText(String(rawText));
        rowsData = parsed.rows;
        detectedDelimiter = parsed.delimiter;
      }
    }

    if (!rowsData || rowsData.length === 0) {
      return NextResponse.json(
        {
          error:
            "Aucune donnée valide trouvée. Assurez-vous d'importer un fichier CSV/TSV ou de coller des lignes comportant des en-têtes (ex: 'Tablette,Nom du jeu,BGG_ID').",
        },
        { status: 400 }
      );
    }

    const keys = Object.keys(rowsData[0]);
    const { locationKey, nameKey, bggIdKey } = detectColumnKeys(keys);

    if (!nameKey && !bggIdKey) {
      return NextResponse.json(
        {
          error:
            "Impossible d'identifier la colonne du jeu ('Nom du jeu', 'Jeu', 'Title' ou 'BGG_ID').",
          availableHeaders: keys,
        },
        { status: 400 }
      );
    }

    const inventoryRows = [];
    for (const row of rowsData) {
      const rawTitle = nameKey ? String(row[nameKey] ?? '').trim() : '';
      const location = locationKey ? String(row[locationKey] ?? '').trim() : '';
      const bggId = bggIdKey ? String(row[bggIdKey] ?? '').trim() : '';
      if (rawTitle || bggId) {
        inventoryRows.push({ rawTitle, location, bggId });
      }
    }

    if (inventoryRows.length === 0) {
      return NextResponse.json(
        { error: 'Aucune ligne de jeu exploitable trouvée dans le fichier.' },
        { status: 400 }
      );
    }

    const catalogGames = getGames() || [];
    const matchReport = matchInventoryToCatalog(inventoryRows, catalogGames, {
      knownLocations,
      existingLocations,
    });

    return NextResponse.json({
      success: true,
      detectedDelimiter,
      detectedHeaders: { locationKey, nameKey, bggIdKey },
      totalParsedRows: inventoryRows.length,
      items: matchReport.items,
      matched: matchReport.matched,
      unmatchedInventory: matchReport.unmatchedInventory,
      missingCatalogGames: matchReport.missingCatalogGames,
      newLocations: matchReport.newLocations,
    });
  } catch (error) {
    console.error('Erreur dans POST /api/inventory/sync:', error);
    return NextResponse.json(
      {
        error: "Une erreur est survenue lors de l'analyse de l'inventaire.",
        details: error.message,
      },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/inventory/sync
 * Applique la synchronisation validée par l'utilisateur :
 * - Mettre à jour les emplacements physiques
 * - Créer automatiquement les nouveaux emplacements dans settings.custom_locations (SQLite)
 * - Optionnellement vider les emplacements des jeux absents du CSV
 */
export async function PATCH(request) {
  try {
    const { updates, gameIdsToClear } = await request.json();

    let updatedCount = 0;
    let clearedCount = 0;
    const usedLocations = [];

    if (Array.isArray(updates)) {
      for (const update of updates) {
        if (update.gameId && typeof update.location === 'string') {
          const cleanLoc = update.location.trim();
          updateGameLocation(parseInt(update.gameId, 10), cleanLoc || null);
          if (cleanLoc) usedLocations.push(cleanLoc);
          updatedCount++;
        }
      }
    }

    const customLocations = persistNewLocationsInSqlite(usedLocations);

    if (Array.isArray(gameIdsToClear)) {
      for (const id of gameIdsToClear) {
        updateGameLocation(parseInt(id, 10), null);
        clearedCount++;
      }
    }

    return NextResponse.json({
      success: true,
      message: `${updatedCount} localisations mises à jour en base de données.`,
      updatedCount,
      clearedCount,
      customLocations,
    });
  } catch (error) {
    console.error('Erreur dans PATCH /api/inventory/sync:', error);
    return NextResponse.json(
      {
        error: "Une erreur est survenue lors de l'enregistrement en base de données.",
        details: error.message,
      },
      { status: 500 }
    );
  }
}
