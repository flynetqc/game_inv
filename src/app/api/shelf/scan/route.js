import { NextResponse } from 'next/server';
import { getGames } from '@/lib/db';
import { calculateTitleSimilarity } from '@/lib/fuzzyMatch';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BASE64_LENGTH = 12 * 1024 * 1024; // ~12 Mo max en base64
const DEFAULT_FLASH_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash-lite',
  'gemini-1.5-flash',
  'gemini-flash-latest',
];
const RETRYABLE_STATUSES = new Set([404, 429, 503, 504]);
const PER_MODEL_TIMEOUT_MS = 12000;
const DISCOVERY_TIMEOUT_MS = 4000;
const TOTAL_BUDGET_MS = 48000;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SYSTEM_INSTRUCTION = `Tu es un expert en jeux de société (BoardGameGeek) chargé d'analyser des photos d'étagères physiques pour inventorier les boîtes visibles.

Consignes strictes :
1. Examine chaque boîte visible sur la photo (rangées horizontales et verticales).
2. Lis les titres sur les tranches, même lorsqu'ils sont tournés à la verticale (90° ou -90°), inclinés ou en lettres stylisées.
3. Reconnais avec précision les titres en français et en anglais. Garde le titre le plus fidèle à ce qui est écrit sur la boîte (sans traduire inutilement).
4. N'invente jamais de jeu pour une boîte illisible ou totalement cachée. Si un titre est partiellement lisible, mets-le quand même avec confidence "low" et explique brièvement dans "notes".
5. Distingue explicitement les jeux de base des extensions :
   - Mets "is_expansion" à true si tu repères des mots-clés comme "Extension", "Expansion", "Big Box" (si indiqué comme extension/boîte d'extensions), "Promo", "Pack", "Scénario", "Scenario", "Upgrade", "Mini-expansion", "Chapitre", "Module", ou clairement un sous-titre d'extension d'un jeu connu.
   - Quand "is_expansion" est true, renseigne "parent_game_hint" avec le nom du jeu de base parent si identifiable, sinon null.
   - Quand c'est un jeu de base, mets "is_expansion" à false et "parent_game_hint" à null.
6. Indique la langue du titre lu : "fr", "en" ou "unknown".
7. Indique le niveau de confiance : "high" (titre parfaitement lisible), "medium" (quelques lettres floues/partielles ou doute sur l'édition), "low" (très partiel, reflets ou petit texte).
8. Renseigne "notes" uniquement si utile (ex: "édition française", "boîte partiellement cachée", "sous-titre illisible", etc.), sinon null.`;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          detected_title: { type: 'STRING' },
          language: { type: 'STRING', enum: ['fr', 'en', 'unknown'] },
          is_expansion: { type: 'BOOLEAN' },
          parent_game_hint: { type: 'STRING', nullable: true },
          confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
          notes: { type: 'STRING', nullable: true },
        },
        required: [
          'detected_title',
          'language',
          'is_expansion',
          'parent_game_hint',
          'confidence',
          'notes',
        ],
      },
    },
  },
  required: ['items'],
};

function scoreGameForItem(item, game) {
  let score = calculateTitleSimilarity(item.detected_title, game.title);

  if (item.is_expansion && item.parent_game_hint) {
    const combinedColon = calculateTitleSimilarity(
      `${item.parent_game_hint}: ${item.detected_title}`,
      game.title
    );
    const combinedSpace = calculateTitleSimilarity(
      `${item.parent_game_hint} ${item.detected_title}`,
      game.title
    );
    score = Math.max(score, combinedColon, combinedSpace);
  }

  // Petit ajustement pour favoriser le bon type (jeu de base vs extension)
  const gameIsExpansion = game.item_type === 'expansion';
  if (Boolean(item.is_expansion) === gameIsExpansion) {
    score = Math.min(1, score + 0.04);
  } else if (score > 0) {
    score = Math.max(0, score - 0.04);
  }

  return score;
}

function serializeGameSummary(game, score, knownLocations) {
  const overrideLoc =
    knownLocations && Object.prototype.hasOwnProperty.call(knownLocations, String(game.id))
      ? knownLocations[String(game.id)]
      : undefined;

  const effectiveLocation =
    overrideLoc !== undefined
      ? overrideLoc && String(overrideLoc).trim()
        ? String(overrideLoc).trim()
        : null
      : game.location && String(game.location).trim()
        ? String(game.location).trim()
        : null;

  return {
    id: game.id,
    title: game.title,
    year_published: game.year_published ?? null,
    item_type: game.item_type || 'standalone',
    location: effectiveLocation,
    thumbnail_url: game.thumbnail_url || null,
    image_url: game.image_url || null,
    matchScore: Math.round(score * 100),
  };
}

function parseDataUrl(raw) {
  const match = raw.match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (match) {
    return { mimeType: match[1].trim(), base64Data: match[2].trim() };
  }
  return { mimeType: 'image/jpeg', base64Data: raw.trim() };
}

function normalizeModelName(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/^models\//i, '');
}

async function callGeminiGenerateContent(
  model,
  apiKey,
  basePayload,
  timeoutMs = PER_MODEL_TIMEOUT_MS
) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  // Désactiver le mode réflexion sur Gemini 2.5 Flash pour accélérer fortement la réponse (évite les 504)
  const payload = /^gemini-2\.5-/i.test(model)
    ? {
        ...basePayload,
        generationConfig: {
          ...basePayload.generationConfig,
          thinkingConfig: { thinkingBudget: 0 },
        },
      }
    : basePayload;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
      const secs = Math.max(1, Math.round(timeoutMs / 1000));
      console.error(`Timeout Gemini API (${secs}s, modèle ${model})`);
      return {
        ok: false,
        status: 504,
        googleErrorStatus: 'DEADLINE_EXCEEDED',
        googleErrorMessage: `Délai dépassé (${secs}s) sans réponse du modèle ${model}.`,
        timedOut: true,
      };
    }

    console.error(`Erreur réseau Gemini API (modèle ${model}):`, err?.message || err);
    return {
      ok: false,
      status: 502,
      googleErrorStatus: 'NETWORK_ERROR',
      googleErrorMessage: err?.message || 'Erreur réseau vers Gemini.',
    };
  } finally {
    clearTimeout(timeoutId);
  }

  if (response.ok) {
    const data = await response.json();
    return { ok: true, status: response.status, data };
  }

  const rawText = await response.text().catch(() => '');
  let errJson = null;
  try {
    errJson = JSON.parse(rawText);
  } catch {
    errJson = null;
  }

  const googleErrorMessage =
    errJson?.error?.message || (rawText ? rawText.slice(0, 500) : null);
  const googleErrorStatus = errJson?.error?.status || null;

  console.error(
    `Erreur Gemini API (${response.status}, modèle ${model}):`,
    googleErrorStatus || '',
    googleErrorMessage || ''
  );

  return {
    ok: false,
    status: response.status,
    googleErrorMessage,
    googleErrorStatus,
  };
}

function rankFlashModel(name) {
  const lower = name.toLowerCase();
  if (lower === 'gemini-flash-latest') return 1000;
  let score = 0;
  const verMatch = lower.match(/^gemini-(\d+(?:\.\d+)?)-flash/);
  if (verMatch) {
    score += Math.round(parseFloat(verMatch[1]) * 100);
  } else {
    score += 50;
  }
  if (!lower.includes('preview') && !lower.includes('exp')) score += 40;
  if (!lower.includes('lite')) score += 20;
  if (!/-\d{3}$|-\d{2}-\d{4}$/.test(lower)) score += 10;
  return score;
}

async function discoverActiveFlashModel(apiKey, excludedModels = new Set()) {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models : [];

    const candidates = models
      .filter((m) => {
        const methods = m?.supportedGenerationMethods || [];
        if (!methods.includes('generateContent')) return false;
        const id = normalizeModelName(m?.name);
        if (!id || excludedModels.has(id)) return false;
        const lower = id.toLowerCase();
        if (!lower.includes('flash')) return false;
        if (/(tts|audio|image|live|embedding|computer-use)/i.test(lower)) return false;
        return true;
      })
      .map((m) => normalizeModelName(m.name))
      .sort((a, b) => rankFlashModel(b) - rankFlashModel(a));

    return candidates[0] || null;
  } catch (err) {
    console.error('Erreur découverte modèles Gemini:', err.message);
    return null;
  }
}

export async function POST(request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "Clé API GEMINI_API_KEY manquante côté serveur. Ajoutez-la dans .env.local (ou dans les variables d'environnement Vercel).",
        },
        { status: 500 }
      );
    }

    const contentType = request.headers.get('content-type') || '';
    let base64Data = '';
    let mimeType = 'image/jpeg';
    let shelfLocation = '';
    let knownLocations = {};

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file') || formData.get('image');
      shelfLocation = String(formData.get('shelfLocation') || '').trim();

      const rawKnown = formData.get('knownLocations');
      if (rawKnown && typeof rawKnown === 'string') {
        try {
          const parsedKnown = JSON.parse(rawKnown);
          if (parsedKnown && typeof parsedKnown === 'object') {
            knownLocations = parsedKnown;
          }
        } catch {
          knownLocations = {};
        }
      }

      if (!file || typeof file.arrayBuffer !== 'function') {
        return NextResponse.json(
          { error: 'Aucune image fournie.' },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      base64Data = buffer.toString('base64');
      mimeType = file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg';
    } else if (contentType.includes('application/json')) {
      const body = await request.json();
      shelfLocation = String(body.shelfLocation || '').trim();

      if (body.knownLocations && typeof body.knownLocations === 'object') {
        knownLocations = body.knownLocations;
      }

      const rawImage = body.imageBase64 || body.image;
      if (!rawImage || typeof rawImage !== 'string') {
        return NextResponse.json(
          { error: 'Aucune image base64 fournie.' },
          { status: 400 }
        );
      }

      const parsed = parseDataUrl(rawImage);
      base64Data = parsed.base64Data;
      mimeType =
        body.mimeType && body.mimeType.startsWith('image/')
          ? body.mimeType
          : parsed.mimeType;
    } else {
      return NextResponse.json(
        { error: 'Format de requête non supporté. Utilisez FormData ou JSON.' },
        { status: 400 }
      );
    }

    if (!base64Data) {
      return NextResponse.json({ error: 'Image vide.' }, { status: 400 });
    }

    if (base64Data.length > MAX_BASE64_LENGTH) {
      return NextResponse.json(
        {
          error:
            "L'image est trop volumineuse. Réduisez sa taille avant de l'envoyer (max ~9 Mo).",
        },
        { status: 413 }
      );
    }

    const configuredModel = normalizeModelName(process.env.GEMINI_MODEL);
    const modelsToTry = Array.from(
      new Set(
        configuredModel
          ? [configuredModel, ...DEFAULT_FLASH_MODELS]
          : DEFAULT_FLASH_MODELS
      )
    );

    const userPrompt = shelfLocation
      ? `Analyse cette photo de la tablette "${shelfLocation}" et liste toutes les boîtes de jeux de société visibles avec leurs métadonnées exactes.`
      : 'Analyse cette photo d’étagère et liste toutes les boîtes de jeux de société visibles avec leurs métadonnées exactes.';

    const payload = {
      systemInstruction: {
        parts: [{ text: SYSTEM_INSTRUCTION }],
      },
      contents: [
        {
          role: 'user',
          parts: [
            { text: userPrompt },
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    };

    const startedAt = Date.now();
    const triedModels = new Set();
    const attemptErrors = [];
    let geminiData = null;
    let successfulModel = null;
    let stoppedOnFatalError = false;
    let budgetExceeded = false;

    for (let i = 0; i < modelsToTry.length; i++) {
      const remainingMs = TOTAL_BUDGET_MS - (Date.now() - startedAt);
      if (remainingMs < 3000) {
        budgetExceeded = true;
        break;
      }

      const model = modelsToTry[i];
      triedModels.add(model);

      const attemptTimeoutMs = Math.min(PER_MODEL_TIMEOUT_MS, remainingMs);
      const result = await callGeminiGenerateContent(model, apiKey, payload, attemptTimeoutMs);
      if (result.ok) {
        geminiData = result.data;
        successfulModel = model;
        break;
      }

      attemptErrors.push({
        model,
        status: result.status,
        code: result.googleErrorStatus || null,
        message: result.googleErrorMessage || null,
      });

      if (!RETRYABLE_STATUSES.has(result.status)) {
        stoppedOnFatalError = true;
        break;
      }

      const afterAttemptRemainingMs = TOTAL_BUDGET_MS - (Date.now() - startedAt);
      if (
        i < modelsToTry.length - 1 &&
        (result.status === 503 || result.status === 429) &&
        afterAttemptRemainingMs > 5000
      ) {
        await delay(800);
      }
    }

    // Dernier recours : découvrir un modèle Flash actif non encore essayé si budget restant suffisant
    const remainingBeforeDiscoveryMs = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (!geminiData && !stoppedOnFatalError && !budgetExceeded && remainingBeforeDiscoveryMs >= 8000) {
      const discoveredModel = await discoverActiveFlashModel(apiKey, triedModels);
      const remainingAfterDiscoveryMs = TOTAL_BUDGET_MS - (Date.now() - startedAt);
      if (discoveredModel && remainingAfterDiscoveryMs >= 3000) {
        triedModels.add(discoveredModel);
        const result = await callGeminiGenerateContent(
          discoveredModel,
          apiKey,
          payload,
          Math.min(PER_MODEL_TIMEOUT_MS, remainingAfterDiscoveryMs)
        );
        if (result.ok) {
          geminiData = result.data;
          successfulModel = discoveredModel;
        } else {
          attemptErrors.push({
            model: discoveredModel,
            status: result.status,
            code: result.googleErrorStatus || null,
            message: result.googleErrorMessage || null,
          });
        }
      }
    }

    if (!geminiData) {
      const last = attemptErrors[attemptErrors.length - 1] || {
        model: modelsToTry[0],
        status: budgetExceeded ? 504 : 502,
        code: budgetExceeded ? 'DEADLINE_EXCEEDED' : null,
        message: budgetExceeded
          ? "Délai global dépassé avant qu'un modèle Gemini ne réponde."
          : null,
      };
      const attemptsSummary = attemptErrors
        .map((a) => `${a.model}: HTTP ${a.status}`)
        .join(', ');

      const hasTimeout =
        budgetExceeded || last.status === 504 || attemptErrors.some((a) => a.status === 504);

      const errorMessage =
        hasTimeout && !stoppedOnFatalError
          ? `Délai dépassé (HTTP 504) : aucun modèle Gemini n'a répondu à temps${attemptsSummary ? ` (${attemptsSummary})` : ''}. Réessayez ou photographiez moins de boîtes à la fois.`
          : attemptErrors.length > 1
            ? `Erreur Gemini : tous les modèles ont échoué (${attemptsSummary}). Dernier message (${last.model})${last.message ? ` : ${last.message}` : '.'}`
            : last.message
              ? `Erreur Gemini (HTTP ${last.status}, modèle ${last.model}) : ${last.message}`
              : `Erreur Gemini (HTTP ${last.status}, modèle ${last.model}).`;

      const responseStatus =
        hasTimeout && !stoppedOnFatalError
          ? 504
          : last.status >= 400 && last.status < 500
            ? last.status
            : 502;

      return NextResponse.json(
        {
          error: errorMessage,
          geminiError: {
            status: responseStatus,
            model: last.model,
            code: last.code,
            message: last.message,
            attempts: attemptErrors,
          },
        },
        { status: responseStatus }
      );
    }
    const rawJsonText =
      geminiData?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '';

    if (!rawJsonText) {
      return NextResponse.json(
        {
          error:
            "Gemini n'a retourné aucun contenu exploitable pour cette image. Essayez une photo plus nette ou mieux éclairée.",
        },
        { status: 502 }
      );
    }

    let parsedOutput;
    try {
      parsedOutput = JSON.parse(rawJsonText);
    } catch (parseErr) {
      console.error('JSON Gemini invalide:', rawJsonText.slice(0, 400));
      return NextResponse.json(
        { error: "La réponse structurée de Gemini n'a pas pu être interprétée." },
        { status: 502 }
      );
    }

    const items = Array.isArray(parsedOutput?.items) ? parsedOutput.items : [];
    const catalogGames = getGames() || [];
    const seenGameIds = new Set();

    const results = items
      .filter((it) => it && typeof it.detected_title === 'string' && it.detected_title.trim())
      .map((rawItem) => {
        const item = {
          detected_title: rawItem.detected_title.trim(),
          language: ['fr', 'en', 'unknown'].includes(rawItem.language)
            ? rawItem.language
            : 'unknown',
          is_expansion: Boolean(rawItem.is_expansion),
          parent_game_hint: rawItem.parent_game_hint
            ? String(rawItem.parent_game_hint).trim()
            : null,
          confidence: ['high', 'medium', 'low'].includes(rawItem.confidence)
            ? rawItem.confidence
            : 'medium',
          notes: rawItem.notes ? String(rawItem.notes).trim() : null,
        };

        const scored = catalogGames
          .map((game) => ({ game, score: scoreGameForItem(item, game) }))
          .filter((entry) => entry.score >= 0.32)
          .sort((a, b) => b.score - a.score);

        const best = scored[0] || null;
        const matchedEntry = best && best.score >= 0.5 ? best : null;

        const alternativeEntries = matchedEntry
          ? scored.slice(1, 4).filter((entry) => entry.score >= 0.4)
          : scored.slice(0, 3);

        const matchedGame = matchedEntry
          ? serializeGameSummary(matchedEntry.game, matchedEntry.score, knownLocations)
          : null;

        const alternatives = alternativeEntries.map((entry) =>
          serializeGameSummary(entry.game, entry.score, knownLocations)
        );

        const isDuplicateInScan = Boolean(matchedGame && seenGameIds.has(matchedGame.id));
        if (matchedGame) {
          seenGameIds.add(matchedGame.id);
        }

        const alreadyOnTargetShelf = Boolean(
          shelfLocation &&
            matchedGame?.location &&
            matchedGame.location.trim().toLowerCase() === shelfLocation.toLowerCase()
        );

        const typeMismatch = Boolean(
          matchedGame &&
            item.is_expansion !== (matchedGame.item_type === 'expansion')
        );

        const closeAlternative = Boolean(
          matchedEntry &&
            alternativeEntries.length > 0 &&
            matchedEntry.score - alternativeEntries[0].score <= 0.12
        );

        const isAmbiguous = Boolean(
          matchedEntry &&
            (matchedEntry.score < 0.78 ||
              closeAlternative ||
              item.confidence === 'low' ||
              typeMismatch)
        );

        let status = 'ready';
        let duplicateReason = null;

        if (!matchedGame) {
          status = 'not_found';
        } else if (isDuplicateInScan) {
          status = 'duplicate';
          duplicateReason = 'same_scan';
        } else if (alreadyOnTargetShelf) {
          status = 'duplicate';
          duplicateReason = 'already_on_shelf';
        } else if (isAmbiguous) {
          status = 'ambiguous';
        }

        return {
          ...item,
          status,
          duplicateReason,
          isDuplicateInScan,
          alreadyOnTargetShelf,
          typeMismatch,
          matchedGame,
          alternatives,
        };
      });

    return NextResponse.json({
      success: true,
      modelUsed: successfulModel,
      shelfLocation,
      totalDetected: results.length,
      results,
    });
  } catch (error) {
    console.error('Erreur dans POST /api/shelf/scan:', error);
    return NextResponse.json(
      {
        error: "Une erreur est survenue lors de l'analyse photo de l'étagère.",
        details: error.message,
      },
      { status: 500 }
    );
  }
}
