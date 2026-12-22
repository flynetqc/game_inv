import { XMLParser } from 'fast-xml-parser';
import { getSetting } from './db.js';

/**
 * Service pour interagir avec l'API officielle de BoardGameGeek (XML API2).
 * Permet de récupérer les détails (descriptions, images, catégories, mécaniques)
 * des jeux de société à partir de leurs identifiants.
 */

/**
 * Décode les entités HTML standard et numériques courantes dans l'XML.
 */
function decodeEntities(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#10;/g, '\n')
    .replace(/&#13;/g, '\r')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (match, dec) => String.fromCharCode(dec));
}

function toArray(val) {
  if (Array.isArray(val)) return val;
  return val !== undefined && val !== null ? [val] : [];
}

function getTextValue(node) {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (node && typeof node === 'object' && node['#text'] !== undefined) {
    return String(node['#text']);
  }
  return '';
}

/**
 * Parse la réponse XML brute de BGG XML API2.
 * @param {string} xmlText 
 * @returns {Array} Liste des jeux parsés
 */
export function parseBggXml(xmlText) {
  if (!xmlText || typeof xmlText !== 'string') return [];

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
    parseAttributeValue: false,
    parseTagValue: false,
    processEntities: true,
  });

  const parsed = parser.parse(xmlText);
  const rawItems = toArray(parsed?.items?.item);
  const items = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;

    // Extraction de l'ID BGG et du vrai type (boardgame vs boardgameexpansion)
    const id = parseInt(item['@_id'], 10);
    if (isNaN(id)) continue;

    const bgg_type = item['@_type'] || 'boardgame';
    const item_type = bgg_type === 'boardgameexpansion' ? 'expansion' : 'standalone';

    // Extraction du titre principal
    const nameNodes = toArray(item.name);
    const primaryName =
      nameNodes.find((n) => n && typeof n === 'object' && n['@_type'] === 'primary') ||
      nameNodes[0];
    const rawTitle =
      typeof primaryName === 'object' && primaryName !== null
        ? primaryName['@_value'] ?? primaryName['#text'] ?? ''
        : primaryName || '';
    const title = decodeEntities(rawTitle) || 'Unknown Game';

    // URL de l'image (haute résolution) et de la miniature
    const image_url = getTextValue(item.image).trim();
    const thumbnail_url = getTextValue(item.thumbnail).trim();

    // Description
    const description = decodeEntities(getTextValue(item.description));

    // Année de publication
    const yearRaw = item.yearpublished?.['@_value'] ?? item.yearpublished;
    const yearParsed = yearRaw !== undefined && yearRaw !== null ? parseInt(yearRaw, 10) : NaN;
    const year_published = isNaN(yearParsed) ? null : yearParsed;

    // Joueurs min/max
    const minRaw = item.minplayers?.['@_value'] ?? item.minplayers;
    const minParsed = minRaw !== undefined && minRaw !== null ? parseInt(minRaw, 10) : NaN;
    const min_players = isNaN(minParsed) ? null : minParsed;

    const maxRaw = item.maxplayers?.['@_value'] ?? item.maxplayers;
    const maxParsed = maxRaw !== undefined && maxRaw !== null ? parseInt(maxRaw, 10) : NaN;
    const max_players = isNaN(maxParsed) ? null : maxParsed;

    // Durée de jeu
    const playRaw = item.playingtime?.['@_value'] ?? item.playingtime;
    const playParsed = playRaw !== undefined && playRaw !== null ? parseInt(playRaw, 10) : NaN;
    const playing_time = isNaN(playParsed) ? null : playParsed;

    // Liens (mécaniques, catégories, parents d'extensions)
    const linkNodes = toArray(item.link);
    const mechanics = [];
    const themes = [];
    const expansionParents = [];
    const integrationParents = [];
    const seenExpParentIds = new Set();
    const seenIntParentIds = new Set();

    for (const link of linkNodes) {
      if (!link || typeof link !== 'object') continue;
      const linkType = link['@_type'];
      const linkValue = decodeEntities(String(link['@_value'] || ''));

      if (linkType === 'boardgamemechanic' && linkValue) {
        mechanics.push(linkValue);
      } else if (linkType === 'boardgamecategory' && linkValue) {
        themes.push(linkValue);
      } else if (
        bgg_type === 'boardgameexpansion' &&
        String(link['@_inbound']).toLowerCase() === 'true'
      ) {
        const candidateId = parseInt(link['@_id'], 10);
        if (!isNaN(candidateId) && candidateId > 0) {
          if (linkType === 'boardgameexpansion' && !seenExpParentIds.has(candidateId)) {
            seenExpParentIds.add(candidateId);
            expansionParents.push({ id: candidateId, name: linkValue });
          } else if (linkType === 'boardgameintegration' && !seenIntParentIds.has(candidateId)) {
            seenIntParentIds.add(candidateId);
            integrationParents.push({ id: candidateId, name: linkValue });
          }
        }
      }
    }

    const parent_candidates =
      bgg_type === 'boardgameexpansion'
        ? expansionParents.length > 0
          ? expansionParents
          : integrationParents
        : [];
    const parent_bgg_id = parent_candidates[0]?.id ?? null;
    const parent_name = parent_candidates[0]?.name || null;

    items.push({
      id,
      title,
      bgg_type,
      item_type,
      parent_candidates,
      parent_bgg_id,
      parent_name,
      image_url,
      thumbnail_url,
      description,
      year_published,
      min_players,
      max_players,
      playing_time,
      mechanics,
      themes,
    });
  }

  return items;
}

/**
 * Récupère les détails de plusieurs jeux de société depuis l'API BGG par leurs IDs.
 * Gère automatiquement le code 202 (BGG met la requête en file d'attente) avec des tentatives différées.
 * @param {Array<number>} ids Liste d'identifiants de jeux BGG
 * @param {string} token Jeton d'accès de l'API BGG
 * @returns {Promise<Array>} Liste des détails des jeux
 */
export async function fetchBggDetails(ids, token = '') {
  if (!ids || ids.length === 0) return [];

  const activeToken = token || process.env.BGG_API_TOKEN || process.env.BGG_API_KEY || getSetting('bgg_api_token') || '';
  
  const url = `https://boardgamegeek.com/xmlapi2/thing?id=${ids.join(',')}`;
  let attempts = 0;
  const maxAttempts = 5;
  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  
  const headers = {
    'User-Agent': 'GeekShelf/1.0.0 (Local board game collection manager; client-side/self-hosted)'
  };
  if (activeToken) {
    headers['Authorization'] = `Bearer ${activeToken.trim()}`;
  }
  
  while (attempts < maxAttempts) {
    try {
      const response = await fetch(url, { headers });
      
      if (response.status === 202) {
        attempts++;
        console.log(`BGG API a renvoyé 202 (En attente). Tentative de reconnexion ${attempts}/${maxAttempts}...`);
        await delay(1500 * attempts);
        continue;
      }
      
      if (!response.ok) {
        throw new Error(`L'API BGG a répondu avec le statut ${response.status}`);
      }
      
      const xmlText = await response.text();
      return parseBggXml(xmlText);
    } catch (error) {
      console.error(`Erreur d'accès à l'API BGG (tentative ${attempts + 1}):`, error);
      attempts++;
      if (attempts >= maxAttempts) throw error;
      await delay(2000);
    }
  }
  
  throw new Error("Impossible de récupérer les détails BGG après plusieurs tentatives.");
}

async function fetchCollectionXml(url, headers, activeUser) {
  let attempts = 0;
  const maxAttempts = 10;
  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  while (attempts < maxAttempts) {
    try {
      const response = await fetch(url, { headers });

      if (response.status === 202) {
        attempts++;
        console.log(`BGG API génère la collection de ${activeUser} (202 Accepted). Attente ${attempts}/${maxAttempts}...`);
        await delay(2000);
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error("Clé API BGG non valide ou manquante (Erreur 401/403). Veuillez fournir une clé API BGG valide.");
      }

      if (!response.ok) {
        throw new Error(`L'API BGG a répondu avec le statut ${response.status}`);
      }

      const xmlText = await response.text();
      if (!xmlText || !xmlText.includes('<items')) {
        attempts++;
        await delay(2000);
        continue;
      }

      return xmlText;
    } catch (error) {
      console.error(`Erreur récupération collection BGG (tentative ${attempts + 1}):`, error);
      attempts++;
      if (attempts >= maxAttempts) throw error;
      await delay(2000);
    }
  }

  throw new Error("Impossible de récupérer la collection BGG après plusieurs tentatives.");
}

/**
 * Récupère l'ensemble de la collection possédée OU précommandée (own=1 OR preordered=1, prevowned=0, trade=0)
 * d'un utilisateur BGG via l'API XML2.
 * IMPORTANT : sur l'API XML2 de BGG, combiner own=1&preordered=1 dans une seule requête agit comme un ET logique,
 * et le paramètre d'exclusion pour "For Trade" est trade=0 (l'attribut XML étant fortrade="1").
 * On lance donc des requêtes séparées puis on fusionne/dédoublonne par ID.
 * Interroge aussi subtype=boardgameexpansion pour distinguer fiablement les extensions des jeux de base,
 * trade=1&brief=1 pour exclure les jeux "For Trade" et prevowned=1&brief=1 pour exclure les jeux "Prev. Owned".
 * @param {string} username Nom d'utilisateur BGG (ex: 'flynetqc')
 * @param {string} token Clé d'API Bearer de BGG
 * @returns {Promise<{ games: Array, excludedForTradeIds: Array<number>, excludedForTradeCount: number, excludedPrevOwnedIds: Array<number>, excludedPrevOwnedCount: number }>}
 */
export async function fetchBggUserCollection(username = 'flynetqc', token = '') {
  const activeUser = username || process.env.BGG_USERNAME || 'flynetqc';
  const activeToken = token || process.env.BGG_API_TOKEN || process.env.BGG_API_KEY || getSetting('bgg_api_token') || '';
  const encodedUser = encodeURIComponent(activeUser);
  const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  const ownedUrl = `https://boardgamegeek.com/xmlapi2/collection?username=${encodedUser}&stats=1&own=1&prevowned=0&trade=0`;
  const preorderedUrl = `https://boardgamegeek.com/xmlapi2/collection?username=${encodedUser}&stats=1&preordered=1&prevowned=0&trade=0`;
  const ownedExpUrl = `https://boardgamegeek.com/xmlapi2/collection?username=${encodedUser}&own=1&prevowned=0&trade=0&subtype=boardgameexpansion`;
  const preorderedExpUrl = `https://boardgamegeek.com/xmlapi2/collection?username=${encodedUser}&preordered=1&prevowned=0&trade=0&subtype=boardgameexpansion`;
  const forTradeUrl = `https://boardgamegeek.com/xmlapi2/collection?username=${encodedUser}&trade=1&brief=1`;
  const prevOwnedUrl = `https://boardgamegeek.com/xmlapi2/collection?username=${encodedUser}&prevowned=1&brief=1`;

  const headers = {
    'User-Agent': 'GeekShelf/1.0.0 (Local board game collection manager; client-side/self-hosted)'
  };
  if (activeToken) {
    headers['Authorization'] = `Bearer ${activeToken.trim()}`;
  }

  // 1. Jeux possédés (own=1, prevowned=0, trade=0)
  const ownedXml = await fetchCollectionXml(ownedUrl, headers, activeUser);
  const ownedItems = parseBggCollectionXml(ownedXml);

  // 2. Jeux précommandés (preordered=1, prevowned=0, trade=0)
  let preorderedItems = [];
  try {
    await pause(350);
    const preorderedXml = await fetchCollectionXml(preorderedUrl, headers, activeUser);
    preorderedItems = parseBggCollectionXml(preorderedXml);
  } catch (err) {
    console.warn("Impossible de récupérer les jeux précommandés depuis BGG:", err.message);
  }

  // 2b. Jeux marqués "For Trade" (trade=1&brief=1) pour exclusion explicite et nettoyage local
  const forTradeMap = new Map();
  try {
    await pause(350);
    const forTradeXml = await fetchCollectionXml(forTradeUrl, headers, activeUser);
    const forTradeItems = parseBggCollectionXml(forTradeXml);
    for (const ftItem of forTradeItems) {
      if (!isNaN(ftItem.id) && ftItem.id > 0) {
        forTradeMap.set(ftItem.id, ftItem.title || `#${ftItem.id}`);
      }
    }
  } catch (err) {
    console.warn("Impossible de récupérer la liste For Trade depuis BGG:", err.message);
  }

  // 2c. Jeux marqués "Prev. Owned" (prevowned=1&brief=1) pour exclusion explicite et nettoyage local
  const prevOwnedMap = new Map();
  try {
    await pause(350);
    const prevOwnedXml = await fetchCollectionXml(prevOwnedUrl, headers, activeUser);
    const prevOwnedItems = parseBggCollectionXml(prevOwnedXml);
    for (const poItem of prevOwnedItems) {
      if (!isNaN(poItem.id) && poItem.id > 0) {
        prevOwnedMap.set(poItem.id, poItem.title || `#${poItem.id}`);
      }
    }
  } catch (err) {
    console.warn("Impossible de récupérer la liste Prev. Owned depuis BGG:", err.message);
  }

  // Fusion / dédoublonnage par ID avec filtrage défensif strict sur <status>
  const mergedMap = new Map();
  for (const item of [...ownedItems, ...preorderedItems]) {
    if (item.status?.prevowned || prevOwnedMap.has(item.id)) {
      if (!prevOwnedMap.has(item.id) && !isNaN(item.id) && item.id > 0) {
        prevOwnedMap.set(item.id, item.title || `#${item.id}`);
      }
      continue;
    }
    if (item.status?.fortrade || forTradeMap.has(item.id)) {
      if (!forTradeMap.has(item.id) && !isNaN(item.id) && item.id > 0) {
        forTradeMap.set(item.id, item.title || `#${item.id}`);
      }
      continue;
    }
    if (item.hasStatus && !item.status?.own && !item.status?.preordered) continue;

    const existing = mergedMap.get(item.id);
    if (!existing) {
      mergedMap.set(item.id, {
        ...item,
        status: {
          own: Boolean(item.status?.own),
          preordered: Boolean(item.status?.preordered),
          prevowned: false,
          fortrade: false,
        },
      });
    } else {
      mergedMap.set(item.id, {
        ...existing,
        ...item,
        item_type:
          existing.item_type === 'expansion' || item.item_type === 'expansion'
            ? 'expansion'
            : item.item_type,
        status: {
          own: Boolean(existing.status?.own || item.status?.own),
          preordered: Boolean(existing.status?.preordered || item.status?.preordered),
          prevowned: false,
          fortrade: false,
        },
      });
    }
  }

  const items = Array.from(mergedMap.values());

  // 3. Sous-type boardgameexpansion pour own=1 et preordered=1 (prevowned=0, trade=0)
  // BGG /collection renvoie souvent subtype="boardgame" sur tout sans ce filtre explicite
  let expansionIds = null;
  try {
    await pause(350);
    const ownedExpXml = await fetchCollectionXml(ownedExpUrl, headers, activeUser);
    const ownedExpItems = parseBggCollectionXml(ownedExpXml);
    expansionIds = new Set(ownedExpItems.map((i) => i.id));

    if (preorderedItems.length > 0) {
      try {
        await pause(350);
        const preorderedExpXml = await fetchCollectionXml(preorderedExpUrl, headers, activeUser);
        const preorderedExpItems = parseBggCollectionXml(preorderedExpXml);
        preorderedExpItems.forEach((i) => expansionIds.add(i.id));
      } catch (err) {
        console.warn("Impossible de récupérer les extensions précommandées depuis BGG:", err.message);
      }
    }
  } catch (err) {
    console.warn("Impossible de récupérer le sous-type boardgameexpansion depuis BGG:", err.message);
  }

  const finalItems = items.map((item) => {
    if (expansionIds !== null) {
      const isExp = expansionIds.has(item.id) || item.item_type === 'expansion';
      return { ...item, item_type: isExp ? 'expansion' : 'standalone' };
    }
    // Si l'appel des extensions a échoué, laisser null pour préserver les types existants en DB via coalesce
    return { ...item, item_type: item.item_type === 'expansion' ? 'expansion' : null };
  });

  return {
    games: finalItems,
    excludedForTradeIds: Array.from(forTradeMap.keys()),
    excludedForTradeCount: forTradeMap.size,
    excludedPrevOwnedIds: Array.from(prevOwnedMap.keys()),
    excludedPrevOwnedCount: prevOwnedMap.size,
  };
}

/**
 * Parse le XML de collection BGG retourné par /xmlapi2/collection
 * @param {string} xmlText
 * @returns {Array} Liste des jeux formatés
 */
export function parseBggCollectionXml(xmlText) {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
  });

  const parsed = parser.parse(xmlText);
  if (!parsed || !parsed.items || !parsed.items.item) {
    return [];
  }

  const rawItems = Array.isArray(parsed.items.item) ? parsed.items.item : [parsed.items.item];

  return rawItems.map(item => {
    const id = parseInt(item['@_objectid'], 10);
    const subtype = item['@_subtype'] || 'boardgame';
    const isExpansion = subtype === 'boardgameexpansion';

    let title = '';
    if (typeof item.name === 'object' && item.name !== null) {
      title = item.name['#text'] || '';
    } else {
      title = String(item.name || '');
    }
    title = decodeEntities(title);

    const year_published = item.yearpublished ? parseInt(item.yearpublished, 10) : null;
    const image_url = typeof item.image === 'string' ? item.image : (item.image?.['#text'] || null);
    const thumbnail_url = typeof item.thumbnail === 'string' ? item.thumbnail : (item.thumbnail?.['#text'] || null);

    const stats = item.stats || {};
    const min_players = stats['@_minplayers'] ? parseInt(stats['@_minplayers'], 10) : null;
    const max_players = stats['@_maxplayers'] ? parseInt(stats['@_maxplayers'], 10) : null;
    const min_playtime = stats['@_minplaytime'] ? parseInt(stats['@_minplaytime'], 10) : null;
    const max_playtime = stats['@_maxplaytime'] ? parseInt(stats['@_maxplaytime'], 10) : null;
    const playing_time = stats['@_playingtime'] ? parseInt(stats['@_playingtime'], 10) : null;

    let rating = null;
    if (stats.rating && stats.rating['@_value'] && stats.rating['@_value'] !== 'N/A') {
      rating = parseFloat(stats.rating['@_value']);
    } else if (stats.rating && stats.rating.average && stats.rating.average['@_value']) {
      rating = parseFloat(stats.rating.average['@_value']);
    }

    const num_plays = item.numplays ? parseInt(item.numplays, 10) : 0;

    const statusObj = item.status || null;
    const hasStatus = Boolean(statusObj && typeof statusObj === 'object');
    const status = {
      own: String(statusObj?.['@_own'] ?? '') === '1',
      preordered: String(statusObj?.['@_preordered'] ?? '') === '1',
      prevowned: String(statusObj?.['@_prevowned'] ?? '') === '1',
      fortrade: String(statusObj?.['@_fortrade'] ?? '') === '1',
    };

    return {
      id,
      title,
      item_type: isExpansion ? 'expansion' : 'standalone',
      year_published,
      image_url,
      thumbnail_url,
      min_players,
      max_players,
      min_playtime,
      max_playtime,
      playing_time,
      rating,
      num_plays,
      hasStatus,
      status
    };
  });
}
