'use client';

import { useState, useEffect, useRef } from 'react';
import GameCard from './GameCard/GameCard';
import GameDetailModal from './GameDetailModal/GameDetailModal';
import ImportModal from './ImportModal/ImportModal';
import InventorySyncModal from './InventorySyncModal/InventorySyncModal';
import ShelfView from './ShelfView/ShelfView';
import BarcodeScanModal from './BarcodeScanModal/BarcodeScanModal';
import AdminManagerModal from './AdminManagerModal/AdminManagerModal';
import FixTypesModal from './FixTypesModal/FixTypesModal';
import ChallengesView from './ChallengesView/ChallengesView';
import { supabase } from '@/lib/supabase';
import useLockBodyScroll from '@/hooks/useLockBodyScroll';
import LocationBadge from './LocationBadge/LocationBadge';
import styles from './CollectionManager.module.css';

// Supprime les accents, trémas, macrons et signes diacritiques (ex: Gùgōng -> gugong, Château -> chateau)
function stripDiacritics(str) {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getIdKey(g) {
  return String(g?.bgg_id ?? g?.id ?? '');
}

function hasParentId(g) {
  return (
    g?.parent_bgg_id !== null &&
    g?.parent_bgg_id !== undefined &&
    String(g.parent_bgg_id).trim() !== ''
  );
}

function applyExpansionLinks(gamesList, linksMap) {
  if (!linksMap || typeof linksMap !== 'object') return gamesList;
  return gamesList.map(game => {
    const entry = linksMap[getIdKey(game)];
    if (!entry || typeof entry !== 'object') return game;
    const hasExplicitParent =
      entry.p !== undefined && entry.p !== null && String(entry.p).trim() !== '';
    return {
      ...game,
      item_type: entry.t !== undefined && entry.t !== null ? entry.t : game.item_type,
      parent_bgg_id: entry.p !== undefined ? (hasExplicitParent ? entry.p : null) : game.parent_bgg_id,
      parent_name: entry.n !== undefined ? entry.n : game.parent_name,
    };
  });
}

export default function CollectionManager({
  initialGames = [],
  allMechanics = [],
  allThemes = [],
  initialCustomLocations = [],
}) {
  const [games, setGames] = useState(initialGames);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMechanic, setSelectedMechanic] = useState('');
  const [selectedTheme, setSelectedTheme] = useState('');
  const [selectedCustomTag, setSelectedCustomTag] = useState('');
  const [selectedLocation, setSelectedLocation] = useState('');
  const [playerCount, setPlayerCount] = useState('');
  const [sortBy, setSortBy] = useState('title'); // 'title', 'rating', 'plays', 'year', 'location'
  const [viewMode, setViewMode] = useState('grid'); // 'grid' ou 'list'
  const [itemTypeFilter, setItemTypeFilter] = useState('all'); // 'all', 'standalone', 'expansion'

  // États pour les modales et le menu
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isSyncOpen, setIsSyncOpen] = useState(false);
  const [isBarcodeScanOpen, setIsBarcodeScanOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isFixTypesOpen, setIsFixTypesOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [selectedGame, setSelectedGame] = useState(null);
  const [customLocations, setCustomLocations] = useState(initialCustomLocations);
  const [customDefinedTags, setCustomDefinedTags] = useState([]);
  const [challengesData, setChallengesData] = useState(null);
  
  const menuRef = useRef(null);
  const expansionLinksRef = useRef({});
  const expansionLinksSaveTimerRef = useRef(null);
  const excludedBggIdsRef = useRef([]);
  
  // Quick location edit states
  const [quickEditGame, setQuickEditGame] = useState(null);
  const [quickLocation, setQuickLocation] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState(null);

  useLockBodyScroll(Boolean(quickEditGame));

  // Charger les modifications depuis Supabase Cloud et localStorage
  useEffect(() => {
    // 1. Chargement instantané depuis le stockage local du navigateur
    try {
      const savedCustomLocs = localStorage.getItem('geekshelf_custom_locations');
      if (savedCustomLocs) {
        const parsedLocs = JSON.parse(savedCustomLocs);
        if (Array.isArray(parsedLocs)) {
          setCustomLocations(prev => Array.from(new Set([...prev, ...parsedLocs])).filter(Boolean));
        }
      }

      const savedCustomTags = localStorage.getItem('geekshelf_defined_tags');
      if (savedCustomTags) {
        const parsedTags = JSON.parse(savedCustomTags);
        if (Array.isArray(parsedTags)) {
          setCustomDefinedTags(parsedTags.filter(Boolean));
        }
      }

      const savedChallenges = localStorage.getItem('geekshelf_bgstats_challenges');
      if (savedChallenges) {
        const parsedChallenges = JSON.parse(savedChallenges);
        if (parsedChallenges && Array.isArray(parsedChallenges.challenges)) {
          setChallengesData(parsedChallenges);
        }
      }

      const savedExpansionLinks = localStorage.getItem('geekshelf_expansion_links');
      if (savedExpansionLinks) {
        const parsedLinks = JSON.parse(savedExpansionLinks);
        if (parsedLinks && typeof parsedLinks === 'object' && !Array.isArray(parsedLinks)) {
          expansionLinksRef.current = { ...expansionLinksRef.current, ...parsedLinks };
          setGames(prevGames => applyExpansionLinks(prevGames, parsedLinks));
        }
      }

      const savedExcludedBgg =
        localStorage.getItem('geekshelf_excluded_bgg_ids') ||
        localStorage.getItem('geekshelf_excluded_fortrade_ids');
      if (savedExcludedBgg) {
        const parsedExcluded = JSON.parse(savedExcludedBgg);
        if (Array.isArray(parsedExcluded)) {
          const cleanExcluded = parsedExcluded.map(String).filter(Boolean);
          excludedBggIdsRef.current = cleanExcluded;
          if (cleanExcluded.length > 0) {
            const excludedSet = new Set(cleanExcluded);
            setGames(prevGames => prevGames.filter(g => !excludedSet.has(getIdKey(g))));
          }
        }
      }

      const savedOverrides = localStorage.getItem('geekshelf_game_overrides');
      if (savedOverrides) {
        const overrides = JSON.parse(savedOverrides);
        if (overrides && typeof overrides === 'object') {
          setGames(prevGames =>
            prevGames.map(game => {
              if (overrides[game.id] && typeof overrides[game.id] === 'object') {
                return { ...game, ...overrides[game.id] };
              }
              return game;
            })
          );
        }
      }
    } catch (e) {
      console.error("Erreur lecture localStorage:", e);
    }

    // 2. Synchronisation Cloud Supabase (temps réel multi-appareils)
    if (!supabase) return;

    const syncWithCloud = async () => {
      try {
        // Récupérer l'état faisant autorité depuis Supabase Cloud
        const { data, error } = await supabase.from('game_overrides').select('*');
        if (!error && data && data.length > 0) {
          const metaRow = data.find(item => item.game_id === -1);
          if (metaRow && Array.isArray(metaRow.custom_tags)) {
            setCustomLocations(prev => {
              const merged = Array.from(new Set([...prev, ...metaRow.custom_tags])).filter(Boolean);
              localStorage.setItem('geekshelf_custom_locations', JSON.stringify(merged));
              return merged;
            });
          }

          const metaTagsRow = data.find(item => item.game_id === -2);
          if (metaTagsRow && Array.isArray(metaTagsRow.custom_tags)) {
            setCustomDefinedTags(prev => {
              const merged = Array.from(new Set([...prev, ...metaTagsRow.custom_tags])).filter(Boolean);
              localStorage.setItem('geekshelf_defined_tags', JSON.stringify(merged));
              return merged;
            });
          }

          const metaChallengesRow = data.find(item => item.game_id === -3);
          if (metaChallengesRow && typeof metaChallengesRow.location === 'string' && metaChallengesRow.location.trim()) {
            try {
              const parsedChallenges = JSON.parse(metaChallengesRow.location);
              if (parsedChallenges && Array.isArray(parsedChallenges.challenges)) {
                setChallengesData(parsedChallenges);
                localStorage.setItem('geekshelf_bgstats_challenges', JSON.stringify(parsedChallenges));
              }
            } catch (parseErr) {
              console.warn("Impossible de lire les défis BG Stats depuis Supabase:", parseErr);
            }
          }

          const metaExpansionLinksRow = data.find(item => item.game_id === -4);
          if (metaExpansionLinksRow && typeof metaExpansionLinksRow.location === 'string' && metaExpansionLinksRow.location.trim()) {
            try {
              const parsedLinks = JSON.parse(metaExpansionLinksRow.location);
              if (parsedLinks && typeof parsedLinks === 'object' && !Array.isArray(parsedLinks)) {
                const mergedLinks = { ...expansionLinksRef.current, ...parsedLinks };
                expansionLinksRef.current = mergedLinks;
                localStorage.setItem('geekshelf_expansion_links', JSON.stringify(mergedLinks));
                setGames(prevGames => applyExpansionLinks(prevGames, mergedLinks));
              }
            } catch (parseErr) {
              console.warn("Impossible de lire les liens d'extensions depuis Supabase:", parseErr);
            }
          }

          const metaExcludedRow = data.find(item => item.game_id === -5);
          if (metaExcludedRow && typeof metaExcludedRow.location === 'string' && metaExcludedRow.location.trim()) {
            try {
              const parsedExcluded = JSON.parse(metaExcludedRow.location);
              if (Array.isArray(parsedExcluded)) {
                const cleanExcluded = parsedExcluded.map(String).filter(Boolean);
                excludedBggIdsRef.current = cleanExcluded;
                localStorage.setItem('geekshelf_excluded_bgg_ids', JSON.stringify(cleanExcluded));
                localStorage.removeItem('geekshelf_excluded_fortrade_ids');
                if (cleanExcluded.length > 0) {
                  const excludedSet = new Set(cleanExcluded);
                  setGames(prevGames => prevGames.filter(g => !excludedSet.has(getIdKey(g))));
                }
              }
            } catch (parseErr) {
              console.warn("Impossible de lire la liste des jeux exclus depuis Supabase:", parseErr);
            }
          }

          const cloudMap = new Map(
            data.filter(item => item.game_id && item.game_id > 0).map(item => [item.game_id, item])
          );
          
          setGames(prevGames =>
            prevGames.map(game => {
              if (cloudMap.has(game.id)) {
                const cloudItem = cloudMap.get(game.id);
                return {
                  ...game,
                  location: cloudItem.location !== undefined ? cloudItem.location : game.location,
                  barcode: cloudItem.barcode !== undefined ? cloudItem.barcode : game.barcode,
                  customTags: cloudItem.custom_tags || game.customTags
                };
              }
              return game;
            })
          );

          // Mettre à jour le cache local avec le cloud
          const updatedLocal = {};
          data.filter(item => item.game_id && item.game_id > 0).forEach(item => {
            updatedLocal[item.game_id] = {
              location: item.location,
              barcode: item.barcode,
              customTags: item.custom_tags
            };
          });
          localStorage.setItem('geekshelf_game_overrides', JSON.stringify(updatedLocal));
        }
      } catch (err) {
        console.warn("Supabase non accessible ou table en attente:", err);
      }
    };

    syncWithCloud();

    // 3. Écouteur en temps réel (si vous scannez sur votre cell, votre PC se met à jour en direct !)
    const channel = supabase
      .channel('realtime_game_overrides')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_overrides' }, (payload) => {
        const row = payload.new;
        if (row) {
          if (row.game_id === -1 && Array.isArray(row.custom_tags)) {
            setCustomLocations(row.custom_tags);
            localStorage.setItem('geekshelf_custom_locations', JSON.stringify(row.custom_tags));
          } else if (row.game_id === -2 && Array.isArray(row.custom_tags)) {
            setCustomDefinedTags(row.custom_tags);
            localStorage.setItem('geekshelf_defined_tags', JSON.stringify(row.custom_tags));
          } else if (row.game_id === -3 && typeof row.location === 'string' && row.location.trim()) {
            try {
              const parsedChallenges = JSON.parse(row.location);
              if (parsedChallenges && Array.isArray(parsedChallenges.challenges)) {
                setChallengesData(parsedChallenges);
                localStorage.setItem('geekshelf_bgstats_challenges', JSON.stringify(parsedChallenges));
              }
            } catch {}
          } else if (row.game_id === -4 && typeof row.location === 'string' && row.location.trim()) {
            try {
              const parsedLinks = JSON.parse(row.location);
              if (parsedLinks && typeof parsedLinks === 'object' && !Array.isArray(parsedLinks)) {
                const mergedLinks = { ...expansionLinksRef.current, ...parsedLinks };
                expansionLinksRef.current = mergedLinks;
                localStorage.setItem('geekshelf_expansion_links', JSON.stringify(mergedLinks));
                setGames(prevGames => applyExpansionLinks(prevGames, mergedLinks));
              }
            } catch {}
          } else if (row.game_id === -5 && typeof row.location === 'string' && row.location.trim()) {
            try {
              const parsedExcluded = JSON.parse(row.location);
              if (Array.isArray(parsedExcluded)) {
                const cleanExcluded = parsedExcluded.map(String).filter(Boolean);
                excludedBggIdsRef.current = cleanExcluded;
                localStorage.setItem('geekshelf_excluded_bgg_ids', JSON.stringify(cleanExcluded));
                localStorage.removeItem('geekshelf_excluded_fortrade_ids');
                if (cleanExcluded.length > 0) {
                  const excludedSet = new Set(cleanExcluded);
                  setGames(prevGames => prevGames.filter(g => !excludedSet.has(getIdKey(g))));
                }
              }
            } catch {}
          } else if (row.game_id > 0) {
            setGames(prevGames =>
              prevGames.map(game => {
                if (game.id === row.game_id) {
                  return {
                    ...game,
                    location: row.location !== undefined ? row.location : game.location,
                    barcode: row.barcode !== undefined ? row.barcode : game.barcode,
                    customTags: row.custom_tags || game.customTags
                  };
                }
                return game;
              })
            );
          }
        }
      })
      .subscribe();

    return () => {
      if (expansionLinksSaveTimerRef.current) {
        clearTimeout(expansionLinksSaveTimerRef.current);
      }
      supabase.removeChannel(channel);
    };
  }, []);

  // Fermer le menu déroulant si on clique en dehors
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isMenuOpen]);

  // Mettre à jour un jeu dans l'état local, localStorage et Supabase Cloud
  const handleUpdateGame = async (gameId, updatedFields) => {
    setGames(prevGames =>
      prevGames.map(game =>
        game.id === gameId ? { ...game, ...updatedFields } : game
      )
    );

    try {
      const savedOverrides = JSON.parse(localStorage.getItem('geekshelf_game_overrides') || '{}');
      savedOverrides[gameId] = { ...(savedOverrides[gameId] || {}), ...updatedFields };
      localStorage.setItem('geekshelf_game_overrides', JSON.stringify(savedOverrides));
    } catch (e) {
      console.error("Erreur sauvegarde localStorage:", e);
    }

    // Sauvegarde Cloud Supabase
    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: gameId,
          location: updatedFields.location !== undefined ? updatedFields.location : undefined,
          barcode: updatedFields.barcode !== undefined ? updatedFields.barcode : undefined,
          custom_tags: updatedFields.customTags || undefined,
          updated_at: new Date().toISOString()
        });
      } catch (e) {
        // Ignorer si hors-ligne
      }
    }
  };

  // Traiter les mises à jour de synchronisation d'inventaire (Sheet ou Scanner photo IA)
  const handleSyncSuccess = async (updates, gameIdsToClear = []) => {
    const updateMap = new Map(updates.map(u => [u.gameId, u.location]));
    const clearSet = new Set(gameIdsToClear);
    const newLocations = Array.from(
      new Set(updates.map(u => (u.location ? u.location.trim() : '')).filter(Boolean))
    );

    const updatedCustomLocations = Array.from(
      new Set([...customLocations, ...newLocations])
    ).filter(Boolean);

    if (newLocations.some(loc => !customLocations.includes(loc))) {
      setCustomLocations(updatedCustomLocations);
      try {
        localStorage.setItem('geekshelf_custom_locations', JSON.stringify(updatedCustomLocations));
      } catch (e) {}
    }

    setGames(prevGames =>
      prevGames.map(game => {
        if (updateMap.has(game.id)) {
          return { ...game, location: updateMap.get(game.id) };
        }
        if (clearSet.has(game.id)) {
          return { ...game, location: null };
        }
        return game;
      })
    );

    try {
      const savedOverrides = JSON.parse(localStorage.getItem('geekshelf_game_overrides') || '{}');
      updates.forEach(u => {
        savedOverrides[u.gameId] = { ...(savedOverrides[u.gameId] || {}), location: u.location };
      });
      gameIdsToClear.forEach(id => {
        if (savedOverrides[id]) {
          savedOverrides[id].location = null;
        }
      });
      localStorage.setItem('geekshelf_game_overrides', JSON.stringify(savedOverrides));
    } catch (e) {
      console.error("Erreur sauvegarde localStorage:", e);
    }

    if (supabase) {
      try {
        if (newLocations.some(loc => !customLocations.includes(loc))) {
          await supabase.from('game_overrides').upsert({
            game_id: -1,
            custom_tags: updatedCustomLocations,
            updated_at: new Date().toISOString()
          });
        }

        const nowIso = new Date().toISOString();
        const gameMap = new Map(games.map(g => [g.id, g]));
        const batch = [
          ...updates.map(u => {
            const existing = gameMap.get(u.gameId);
            return {
              game_id: u.gameId,
              location: u.location,
              barcode: existing?.barcode || undefined,
              custom_tags: existing?.customTags || undefined,
              updated_at: nowIso
            };
          }),
          ...gameIdsToClear.map(id => {
            const existing = gameMap.get(id);
            return {
              game_id: id,
              location: null,
              barcode: existing?.barcode || undefined,
              custom_tags: existing?.customTags || undefined,
              updated_at: nowIso
            };
          })
        ];

        if (batch.length > 0) {
          await supabase.from('game_overrides').upsert(batch);
        }
      } catch (err) {
        console.warn("Erreur sync Supabase après mise à jour d'inventaire:", err);
      }
    }
  };

  // Persiste durablement la carte légère { [id]: { t, p, n } } dans localStorage + Supabase (meta row game_id: -4)
  // sans jamais toucher aux lignes game_overrides des jeux (game_id > 0)
  const persistExpansionLinks = (entries = []) => {
    if (!Array.isArray(entries) || entries.length === 0) return;

    const nextMap = { ...expansionLinksRef.current };
    let changed = false;

    for (const entry of entries) {
      const idKey = getIdKey(entry);
      if (!idKey) continue;
      const itemType = entry.newType ?? entry.item_type;
      const parentId = hasParentId(entry) ? entry.parent_bgg_id : null;
      const parentName =
        parentId !== null && typeof entry.parent_name === 'string' && entry.parent_name.trim()
          ? entry.parent_name.trim()
          : null;

      if (itemType === 'expansion' || parentId !== null || nextMap[idKey]) {
        const prevEntry = nextMap[idKey];
        const nextEntry = {
          t: itemType ?? prevEntry?.t ?? 'standalone',
          p: parentId,
          n: parentName,
        };
        if (
          !prevEntry ||
          prevEntry.t !== nextEntry.t ||
          String(prevEntry.p ?? '') !== String(nextEntry.p ?? '') ||
          String(prevEntry.n ?? '') !== String(nextEntry.n ?? '')
        ) {
          nextMap[idKey] = nextEntry;
          changed = true;
        }
      }
    }

    if (!changed) return;

    expansionLinksRef.current = nextMap;
    try {
      localStorage.setItem('geekshelf_expansion_links', JSON.stringify(nextMap));
    } catch (e) {
      console.error("Erreur sauvegarde localStorage liens extensions:", e);
    }

    if (supabase) {
      if (expansionLinksSaveTimerRef.current) {
        clearTimeout(expansionLinksSaveTimerRef.current);
      }
      expansionLinksSaveTimerRef.current = setTimeout(async () => {
        try {
          await supabase.from('game_overrides').upsert({
            game_id: -4,
            location: JSON.stringify(expansionLinksRef.current),
            updated_at: new Date().toISOString(),
          });
        } catch (err) {
          console.warn("Erreur sync Supabase liens extensions:", err);
        }
      }, 800);
    }
  };

  // Persiste la liste des IDs BGG retirés/exclus (Prev. Owned, For Trade, absents de BGG)
  // dans localStorage + meta row Supabase game_id: -5 pour éviter leur réapparition sur Vercel
  const persistExcludedBggIds = async (ids = []) => {
    const cleanIds = Array.from(new Set(ids.map(String).filter(Boolean)));
    excludedBggIdsRef.current = cleanIds;

    try {
      localStorage.setItem('geekshelf_excluded_bgg_ids', JSON.stringify(cleanIds));
      localStorage.removeItem('geekshelf_excluded_fortrade_ids');
    } catch (e) {
      console.error("Erreur sauvegarde localStorage exclusions BGG:", e);
    }

    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: -5,
          location: JSON.stringify(cleanIds),
          updated_at: new Date().toISOString(),
        });
      } catch (err) {
        console.warn("Erreur sync Supabase exclusions BGG:", err);
      }
    }
  };

  const handleImportOrSyncSuccess = (refreshedGames, excludedBggIds) => {
    const hasExcludedList = Array.isArray(excludedBggIds);
    const activeExcludedIds = hasExcludedList
      ? Array.from(new Set(excludedBggIds.map(String).filter(Boolean)))
      : excludedBggIdsRef.current;

    if (hasExcludedList) {
      persistExcludedBggIds(activeExcludedIds);
    }
    const excludedSet = new Set(activeExcludedIds);

    if (Array.isArray(refreshedGames) && refreshedGames.length > 0) {
      setGames(prevGames => {
        const prevMap = new Map(prevGames.map(g => [getIdKey(g), g]));
        const nextGames = refreshedGames
          .filter(rg => !excludedSet.has(getIdKey(rg)))
          .map(rg => {
            const existing = prevMap.get(getIdKey(rg));
            const mergedParentId = hasParentId(rg)
              ? rg.parent_bgg_id
              : existing && hasParentId(existing)
                ? existing.parent_bgg_id
                : null;
            const mergedParentName = hasParentId(rg)
              ? rg.parent_name ?? null
              : existing && hasParentId(existing)
                ? existing.parent_name ?? null
                : null;
            return {
              ...rg,
              location: existing?.location !== undefined ? existing.location : rg.location,
              barcode: existing?.barcode !== undefined ? existing.barcode : rg.barcode,
              customTags: existing?.customTags || rg.customTags,
              parent_bgg_id: mergedParentId,
              parent_name: mergedParentName,
            };
          });
        return applyExpansionLinks(nextGames, expansionLinksRef.current);
      });

      // Persister uniquement les liens d'extensions présents dans la réponse sync (sans écraser un parent déjà connu avec null)
      const toPersist = refreshedGames
        .filter(rg => rg.item_type === 'expansion' || hasParentId(rg))
        .map(rg => {
          const prevLink = expansionLinksRef.current[getIdKey(rg)];
          if (!hasParentId(rg) && prevLink && prevLink.p !== null && prevLink.p !== undefined) {
            return {
              ...rg,
              parent_bgg_id: prevLink.p,
              parent_name: prevLink.n ?? rg.parent_name ?? null,
            };
          }
          return rg;
        });
      if (toPersist.length > 0) {
        persistExpansionLinks(toPersist);
      }
    } else {
      window.location.reload();
    }
  };

  // Traiter la mise à jour après un scan de code-barres (synchronisé avec Supabase)
  const handleBarcodeGamePlaced = async (gameId, targetLocation, barcode) => {
    setGames(prevGames =>
      prevGames.map(game => {
        if (game.id === gameId) {
          return { ...game, location: targetLocation, barcode: barcode || game.barcode };
        }
        return game;
      })
    );

    try {
      const savedOverrides = JSON.parse(localStorage.getItem('geekshelf_game_overrides') || '{}');
      savedOverrides[gameId] = { 
        ...(savedOverrides[gameId] || {}), 
        location: targetLocation,
        ...(barcode ? { barcode } : {})
      };
      localStorage.setItem('geekshelf_game_overrides', JSON.stringify(savedOverrides));
    } catch (e) {
      console.error("Erreur sauvegarde localStorage:", e);
    }

    // Synchronisation immédiate vers Supabase Cloud
    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: gameId,
          location: targetLocation,
          barcode: barcode || undefined,
          updated_at: new Date().toISOString()
        });
      } catch (e) {
        console.warn("Erreur sync Supabase:", e);
      }
    }
  };

  // Lancer l'édition rapide de la localisation
  const handleStartQuickEdit = (game) => {
    setQuickEditGame(game);
    setQuickLocation(game.location || '');
    setQuickError(null);
  };

  // Enregistrer la localisation rapide
  const handleSaveQuickLocation = async (e) => {
    e.preventDefault();
    if (!quickEditGame) return;

    const gameId = quickEditGame.id;
    const loc = quickLocation.trim();

    setQuickSaving(true);
    setQuickError(null);

    try {
      // 1. Mise à jour immédiate locale, localStorage et Supabase Cloud
      handleUpdateGame(gameId, { location: loc });
      setQuickEditGame(null);

      // 2. Notification de l'API locale en arrière-plan
      fetch('/api/games/update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: gameId, location: loc }),
      }).catch(err => console.warn(err));
    } catch (err) {
      setQuickError("Impossible de sauvegarder.");
    } finally {
      setQuickSaving(false);
    }
  };

  // Sauvegarde légère des défis BG Stats (localStorage + Supabase Cloud meta row game_id: -3)
  const handleSaveChallenges = async (payload) => {
    setChallengesData(payload);
    try {
      localStorage.setItem('geekshelf_bgstats_challenges', JSON.stringify(payload));
    } catch (e) {
      console.error("Erreur sauvegarde localStorage défis BG Stats:", e);
    }

    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: -3,
          location: JSON.stringify(payload),
          updated_at: new Date().toISOString(),
        });
      } catch (err) {
        console.warn("Erreur sync Supabase défis BG Stats:", err);
      }
    }
  };

  // Mise à jour ciblée du type et du jeu parent sans toucher à location, tags ni aux lignes de jeux Supabase
  const handleTypesUpdated = (updatedList = []) => {
    if (!Array.isArray(updatedList) || updatedList.length === 0) return;
    const updateMap = new Map(updatedList.map(u => [getIdKey(u), u]));
    setGames(prevGames =>
      prevGames.map(game => {
        const entry = updateMap.get(getIdKey(game));
        if (!entry) return game;
        return {
          ...game,
          item_type: entry.newType ?? entry.item_type ?? game.item_type,
          parent_bgg_id: entry.parent_bgg_id !== undefined ? entry.parent_bgg_id : game.parent_bgg_id,
          parent_name: entry.parent_name !== undefined ? entry.parent_name : game.parent_name,
        };
      })
    );
    persistExpansionLinks(updatedList);
  };

  // Actions d'administration globale (synchronisées avec SQLite, localStorage et Supabase Cloud)
  const handleAdminLocationCreated = async (newLoc) => {
    if (!newLoc) return;
    const items = newLoc.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
    if (items.length === 0) return;

    const updatedList = Array.from(new Set([...customLocations, ...items])).filter(Boolean);
    setCustomLocations(updatedList);

    try {
      localStorage.setItem('geekshelf_custom_locations', JSON.stringify(updatedList));
    } catch (e) {}

    fetch('/api/admin/locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ names: items }),
    }).catch(err => console.warn("Erreur sauvegarde SQLite location créée:", err));

    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: -1,
          custom_tags: updatedList,
          updated_at: new Date().toISOString()
        });
      } catch (err) {
        console.warn("Erreur sauvegarde location créée:", err);
      }
    }
  };

  const handleAdminLocationRenamed = async (oldName, newName) => {
    const affectedGames = games.filter(g => g.location === oldName);
    const updatedCustom = Array.from(new Set(customLocations.map(l => l === oldName ? newName : l))).filter(Boolean);

    setCustomLocations(updatedCustom);
    try {
      localStorage.setItem('geekshelf_custom_locations', JSON.stringify(updatedCustom));
    } catch (e) {}

    setGames(prevGames =>
      prevGames.map(game =>
        game.location === oldName ? { ...game, location: newName } : game
      )
    );

    if (selectedLocation === oldName) {
      setSelectedLocation(newName);
    }

    try {
      const savedOverrides = JSON.parse(localStorage.getItem('geekshelf_game_overrides') || '{}');
      if (savedOverrides && typeof savedOverrides === 'object') {
        Object.keys(savedOverrides).forEach(id => {
          if (savedOverrides[id] && savedOverrides[id].location === oldName) {
            savedOverrides[id].location = newName;
          }
        });
        localStorage.setItem('geekshelf_game_overrides', JSON.stringify(savedOverrides));
      }
    } catch (e) {
      console.error(e);
    }

    // Synchroniser vers Supabase Cloud
    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: -1,
          custom_tags: updatedCustom,
          updated_at: new Date().toISOString()
        });

        await supabase
          .from('game_overrides')
          .update({ location: newName, updated_at: new Date().toISOString() })
          .eq('location', oldName);

        if (affectedGames.length > 0) {
          const batch = affectedGames.map(g => ({
            game_id: g.id,
            location: newName,
            barcode: g.barcode || undefined,
            custom_tags: g.customTags || undefined,
            updated_at: new Date().toISOString()
          }));
          await supabase.from('game_overrides').upsert(batch);
        }
      } catch (err) {
        console.warn("Erreur sync Supabase rename location:", err);
      }
    }
  };

  const handleAdminLocationDeleted = async (locationName) => {
    const affectedGames = games.filter(g => g.location === locationName);
    const updatedCustom = Array.from(new Set(customLocations.filter(l => l !== locationName))).filter(Boolean);

    setCustomLocations(updatedCustom);
    try {
      localStorage.setItem('geekshelf_custom_locations', JSON.stringify(updatedCustom));
    } catch (e) {}

    setGames(prevGames =>
      prevGames.map(game =>
        game.location === locationName ? { ...game, location: null } : game
      )
    );

    if (selectedLocation === locationName) {
      setSelectedLocation('');
    }

    try {
      const savedOverrides = JSON.parse(localStorage.getItem('geekshelf_game_overrides') || '{}');
      if (savedOverrides && typeof savedOverrides === 'object') {
        Object.keys(savedOverrides).forEach(id => {
          if (savedOverrides[id] && savedOverrides[id].location === locationName) {
            savedOverrides[id].location = null;
          }
        });
        localStorage.setItem('geekshelf_game_overrides', JSON.stringify(savedOverrides));
      }
    } catch (e) {
      console.error(e);
    }

    // Synchroniser la suppression vers Supabase Cloud
    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: -1,
          custom_tags: updatedCustom,
          updated_at: new Date().toISOString()
        });

        await supabase
          .from('game_overrides')
          .update({ location: null, updated_at: new Date().toISOString() })
          .eq('location', locationName);

        if (affectedGames.length > 0) {
          const batch = affectedGames.map(g => ({
            game_id: g.id,
            location: null,
            barcode: g.barcode || undefined,
            custom_tags: g.customTags || undefined,
            updated_at: new Date().toISOString()
          }));
          await supabase.from('game_overrides').upsert(batch);
        }
      } catch (err) {
        console.warn("Erreur sync Supabase delete location:", err);
      }
    }
  };

  const handleAdminTagCreated = async (newTag) => {
    if (!newTag) return;
    const items = newTag.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
    if (items.length === 0) return;

    let updatedList = [];
    setCustomDefinedTags(prev => {
      updatedList = Array.from(new Set([...prev, ...items])).filter(Boolean);
      return updatedList;
    });

    try {
      localStorage.setItem('geekshelf_defined_tags', JSON.stringify(updatedList));
    } catch (e) {}

    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: -2,
          custom_tags: updatedList,
          updated_at: new Date().toISOString()
        });
      } catch (err) {
        console.warn("Erreur sauvegarde tag créé:", err);
      }
    }
  };

  const handleAdminTagRenamed = async (oldName, newName) => {
    const affectedGames = games.filter(g => Array.isArray(g.customTags) && g.customTags.includes(oldName));
    const updatedCustomTags = Array.from(new Set(customDefinedTags.map(t => t === oldName ? newName : t))).filter(Boolean);

    setCustomDefinedTags(updatedCustomTags);
    try {
      localStorage.setItem('geekshelf_defined_tags', JSON.stringify(updatedCustomTags));
    } catch (e) {}

    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: -2,
          custom_tags: updatedCustomTags,
          updated_at: new Date().toISOString()
        });
      } catch (err) {}
    }

    setGames(prevGames =>
      prevGames.map(game => {
        if (Array.isArray(game.customTags) && game.customTags.includes(oldName)) {
          const newTags = game.customTags.map(t => (t === oldName ? newName : t));
          return { ...game, customTags: newTags };
        }
        return game;
      })
    );

    try {
      const savedOverrides = JSON.parse(localStorage.getItem('geekshelf_game_overrides') || '{}');
      if (savedOverrides && typeof savedOverrides === 'object') {
        Object.keys(savedOverrides).forEach(id => {
          if (savedOverrides[id] && Array.isArray(savedOverrides[id].customTags)) {
            savedOverrides[id].customTags = savedOverrides[id].customTags.map(t => (t === oldName ? newName : t));
          }
        });
        localStorage.setItem('geekshelf_game_overrides', JSON.stringify(savedOverrides));
      }
    } catch (e) {
      console.error(e);
    }

    if (supabase) {
      try {
        if (affectedGames.length > 0) {
          const batch = affectedGames.map(g => {
            const newTags = (g.customTags || []).map(t => (t === oldName ? newName : t));
            return {
              game_id: g.id,
              location: g.location || undefined,
              barcode: g.barcode || undefined,
              custom_tags: newTags,
              updated_at: new Date().toISOString()
            };
          });
          await supabase.from('game_overrides').upsert(batch);
        }
      } catch (err) {
        console.warn("Erreur sync Supabase rename tag:", err);
      }
    }
  };

  const handleAdminTagDeleted = async (tagName) => {
    const affectedGames = games.filter(g => Array.isArray(g.customTags) && g.customTags.includes(tagName));
    const updatedCustomTags = Array.from(new Set(customDefinedTags.filter(t => t !== tagName))).filter(Boolean);

    setCustomDefinedTags(updatedCustomTags);
    try {
      localStorage.setItem('geekshelf_defined_tags', JSON.stringify(updatedCustomTags));
    } catch (e) {}

    if (supabase) {
      try {
        await supabase.from('game_overrides').upsert({
          game_id: -2,
          custom_tags: updatedCustomTags,
          updated_at: new Date().toISOString()
        });
      } catch (err) {}
    }

    setGames(prevGames =>
      prevGames.map(game => {
        if (Array.isArray(game.customTags) && game.customTags.includes(tagName)) {
          return { ...game, customTags: game.customTags.filter(t => t !== tagName) };
        }
        return game;
      })
    );

    if (selectedCustomTag === tagName) {
      setSelectedCustomTag('');
    }

    try {
      const savedOverrides = JSON.parse(localStorage.getItem('geekshelf_game_overrides') || '{}');
      if (savedOverrides && typeof savedOverrides === 'object') {
        Object.keys(savedOverrides).forEach(id => {
          if (savedOverrides[id] && Array.isArray(savedOverrides[id].customTags)) {
            savedOverrides[id].customTags = savedOverrides[id].customTags.filter(t => t !== tagName);
          }
        });
        localStorage.setItem('geekshelf_game_overrides', JSON.stringify(savedOverrides));
      }
    } catch (e) {
      console.error(e);
    }

    if (supabase) {
      try {
        if (affectedGames.length > 0) {
          const batch = affectedGames.map(g => {
            const newTags = (g.customTags || []).filter(t => t !== tagName);
            return {
              game_id: g.id,
              location: g.location || undefined,
              barcode: g.barcode || undefined,
              custom_tags: newTags,
              updated_at: new Date().toISOString()
            };
          });
          await supabase.from('game_overrides').upsert(batch);
        }
      } catch (err) {
        console.warn("Erreur sync Supabase delete tag:", err);
      }
    }
  };

  const handleBarcodeRemoved = async (gameId) => {
    setGames(prevGames =>
      prevGames.map(game =>
        game.id === gameId ? { ...game, barcode: null } : game
      )
    );

    try {
      const savedOverrides = JSON.parse(localStorage.getItem('geekshelf_game_overrides') || '{}');
      if (savedOverrides && typeof savedOverrides === 'object') {
        if (savedOverrides[gameId]) {
          savedOverrides[gameId].barcode = null;
          localStorage.setItem('geekshelf_game_overrides', JSON.stringify(savedOverrides));
        }
      }
    } catch (e) {
      console.error(e);
    }

    try {
      if (supabase) {
        await supabase
          .from('game_overrides')
          .update({ barcode: null, updated_at: new Date().toISOString() })
          .eq('game_id', gameId);
      }

      fetch('/api/games/update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: gameId, barcode: null })
      }).catch(e => console.warn(e));
    } catch (err) {
      console.warn("Erreur suppression barcode Supabase:", err);
    }
  };

  // Sauvegarde complète explicite et commit vers Supabase Cloud
  const handleForceSyncCloud = async () => {
    if (!supabase) {
      throw new Error("Supabase n'est pas configuré. Définissez NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY dans .env.local.");
    }

    // 1. Sauvegarder la liste des emplacements personnalisés
    await supabase.from('game_overrides').upsert({
      game_id: -1,
      custom_tags: customLocations,
      updated_at: new Date().toISOString()
    });

    // 2. Sauvegarder la liste des mots-clés (tags) définis
    await supabase.from('game_overrides').upsert({
      game_id: -2,
      custom_tags: customDefinedTags,
      updated_at: new Date().toISOString()
    });

    // 2b. Sauvegarder la carte légère des liens parent/enfant des extensions si présente
    if (Object.keys(expansionLinksRef.current).length > 0) {
      await supabase.from('game_overrides').upsert({
        game_id: -4,
        location: JSON.stringify(expansionLinksRef.current),
        updated_at: new Date().toISOString()
      });
    }

    // 2c. Sauvegarder la liste des IDs BGG exclus (Prev. Owned / For Trade / absents) si présente
    if (excludedBggIdsRef.current.length > 0) {
      await supabase.from('game_overrides').upsert({
        game_id: -5,
        location: JSON.stringify(excludedBggIdsRef.current),
        updated_at: new Date().toISOString()
      });
    }

    // 3. Sauvegarder toutes les boîtes modifiées (location, barcode, customTags)
    const modifiedGames = games.filter(
      g => (g.location && String(g.location).trim() !== '') || 
           (g.barcode && String(g.barcode).trim() !== '') || 
           (Array.isArray(g.customTags) && g.customTags.length > 0)
    );
    
    if (modifiedGames.length > 0) {
      const batch = modifiedGames.map(g => ({
        game_id: g.id,
        location: g.location || undefined,
        barcode: g.barcode || undefined,
        custom_tags: g.customTags || undefined,
        updated_at: new Date().toISOString()
      }));
      await supabase.from('game_overrides').upsert(batch);
    }

    // Mettre à jour le cache local du navigateur
    const updatedLocal = {};
    modifiedGames.forEach(g => {
      updatedLocal[g.id] = {
        location: g.location,
        barcode: g.barcode,
        customTags: g.customTags
      };
    });
    localStorage.setItem('geekshelf_game_overrides', JSON.stringify(updatedLocal));
    localStorage.setItem('geekshelf_custom_locations', JSON.stringify(customLocations));
    localStorage.setItem('geekshelf_defined_tags', JSON.stringify(customDefinedTags));

    return {
      success: true,
      message: `✅ Sauvegarde Cloud réussie ! ${modifiedGames.length} jeux avec emplacements et ${customLocations.length} tablettes synchronisés.`
    };
  };

  // Réinitialiser tous les filtres
  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedMechanic('');
    setSelectedTheme('');
    setSelectedCustomTag('');
    setSelectedLocation('');
    setPlayerCount('');
    setItemTypeFilter('all');
  };

  // Index rapide des jeux par BGG ID (normalisé en chaîne) pour résoudre les parents/extensions
  const gameById = new Map(games.map(g => [getIdKey(g), g]));
  const activeSelectedGame = selectedGame
    ? gameById.get(getIdKey(selectedGame)) || selectedGame
    : null;

  // Emplacement effectif d'un jeu (propre, ou hérité du parent pour une extension sans emplacement explicite)
  const getEffectiveLocation = (game) => {
    const ownLoc = game.location ? String(game.location).trim() : '';
    if (ownLoc) return ownLoc;
    if (game.item_type === 'expansion' && hasParentId(game)) {
      const parent = gameById.get(String(game.parent_bgg_id));
      const parentLoc = parent?.location ? String(parent.location).trim() : '';
      if (parentLoc) return parentLoc;
    }
    return '';
  };

  // Appliquer les filtres
  const filteredGames = games.filter((game) => {
    // Recherche par texte (insensible à la casse, aux accents et aux signes diacritiques)
    if (searchQuery) {
      const query = stripDiacritics(searchQuery).trim();
      const matchTitle = stripDiacritics(game.title).includes(query);
      const matchDesc = game.description ? stripDiacritics(game.description).includes(query) : false;
      if (!matchTitle && !matchDesc) return false;
    }

    // Filtre par mécanique
    if (selectedMechanic && (!game.mechanics || !game.mechanics.includes(selectedMechanic))) {
      return false;
    }

    // Filtre par thématique
    if (selectedTheme && (!game.themes || !game.themes.includes(selectedTheme))) {
      return false;
    }

    // Filtre par mot-clé personnalisé (tag)
    if (selectedCustomTag && (!game.customTags || !game.customTags.includes(selectedCustomTag))) {
      return false;
    }

    // Filtre par emplacement physique
    if (selectedLocation === '__unplaced__') {
      // Exclure les extensions du filtre "Non placé" (elles sont dans la boîte de leur jeu de base)
      if (game.item_type === 'expansion') return false;
      if (game.location && game.location.trim() !== '') return false;
    } else if (selectedLocation) {
      const gameLoc = game.location ? game.location.trim() : '';
      if (gameLoc !== selectedLocation) return false;
    }

    // Filtre par nombre de joueurs
    if (playerCount) {
      const count = parseInt(playerCount, 10);
      if (!isNaN(count)) {
        if (game.min_players && game.min_players > count) return false;
        if (game.max_players && game.max_players < count) return false;
      }
    }

    // Filtre par type d'élément (jeu de base ou extension)
    if (itemTypeFilter === 'standalone' && game.item_type === 'expansion') {
      return false;
    }
    if (itemTypeFilter === 'expansion' && game.item_type !== 'expansion') {
      return false;
    }

    return true;
  });

  // Appliquer le tri
  const sortedGames = [...filteredGames].sort((a, b) => {
    if (sortBy === 'title') {
      return a.title.localeCompare(b.title);
    }
    if (sortBy === 'rating') {
      const ratingA = a.rating === null ? -1 : a.rating;
      const ratingB = b.rating === null ? -1 : b.rating;
      return ratingB - ratingA; // Ordre décroissant de note
    }
    if (sortBy === 'plays') {
      return b.num_plays - a.num_plays; // Plus joués en premier
    }
    if (sortBy === 'year') {
      const yearA = a.year_published === null ? -1 : a.year_published;
      const yearB = b.year_published === null ? -1 : b.year_published;
      return yearB - yearA; // Plus récents en premier
    }
    if (sortBy === 'location') {
      const locA = getEffectiveLocation(a);
      const locB = getEffectiveLocation(b);
      if (!locA && !locB) {
        return (a.title || '').localeCompare(b.title || '');
      }
      if (!locA) return 1; // Jeux non placés à la fin
      if (!locB) return -1;
      const locCmp = locA.localeCompare(locB, 'fr', { numeric: true, sensitivity: 'base' });
      if (locCmp !== 0) return locCmp;
      return (a.title || '').localeCompare(b.title || '');
    }
    return 0;
  });

  // Nombre total de jeux rangés (les extensions sont exclues du compteur "Non placé")
  const placedCount = games.filter(g => g.location && g.location.trim() !== '').length;
  const unplacedCount = games.filter(
    g => g.item_type !== 'expansion' && (!g.location || g.location.trim() === '')
  ).length;
  const locationCounts = games.reduce((acc, g) => {
    const loc = g.location ? g.location.trim() : '';
    if (loc) {
      acc[loc] = (acc[loc] || 0) + 1;
    }
    return acc;
  }, {});
  const standaloneCount = games.filter(g => g.item_type === 'standalone').length;
  const expansionCount = games.filter(g => g.item_type === 'expansion').length;
  const missingImagesCount = games.filter(g => !g.image_url && !g.thumbnail_url).length;

  // Extraire la liste dynamique de tous les tags personnalisés existants
  const allCustomTags = Array.from(
    new Set([
      ...customDefinedTags,
      ...games.flatMap(g => g.customTags || [])
    ].filter(Boolean))
  ).sort();

  // Extraire la liste de tous les emplacements de rangement existants
  const allExistingLocations = Array.from(
    new Set([
      ...customLocations,
      ...games.map(g => g.location ? g.location.trim() : '')
    ].filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  return (
    <div className={styles.dashboard}>
      {games.length === 0 ? (
        /* Écran d'accueil pour base vide (Onboarding) */
        <div className={styles.onboarding}>
          <div className={styles.onboardingIcon}>🎲</div>
          <h1>Bienvenue sur GeekShelf !</h1>
          <p>
            Votre bibliothèque locale de jeux de société est actuellement vide.
            Importez le fichier <strong>.csv</strong> exporté depuis votre profil BoardGameGeek pour afficher tous vos jeux avec leurs pochettes, thématiques et mécaniques.
          </p>
          <button 
            className={styles.onboardingButton}
            onClick={() => setIsImportOpen(true)}
          >
            📥 Importer ma collection BGG
          </button>
        </div>
      ) : (
        /* Layout principal du Dashboard */
        <div className={styles.layout}>
          
          {/* Panneau de filtres latéral */}
          <aside className={styles.sidebar}>
            <div className={styles.sidebarSection}>
              <h3>Recherche</h3>
              <input
                type="text"
                placeholder="Titre, description..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={styles.searchBar}
              />
            </div>

            <div className={styles.sidebarSection}>
              <h3>Nombre de joueurs</h3>
              <input
                type="number"
                min="1"
                placeholder="Ex: 3"
                value={playerCount}
                onChange={(e) => setPlayerCount(e.target.value)}
                className={styles.numberInput}
              />
            </div>

            <div className={styles.sidebarSection}>
              <h3>Thématique</h3>
              <select
                value={selectedTheme}
                onChange={(e) => setSelectedTheme(e.target.value)}
                className={styles.select}
              >
                <option value="">Toutes les thématiques</option>
                {allThemes.map((theme) => (
                  <option key={theme} value={theme}>
                    {theme}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.sidebarSection}>
              <h3>Mécanique</h3>
              <select
                value={selectedMechanic}
                onChange={(e) => setSelectedMechanic(e.target.value)}
                className={styles.select}
              >
                <option value="">Toutes les mécaniques</option>
                {allMechanics.map((mech) => (
                  <option key={mech} value={mech}>
                    {mech}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.sidebarSection}>
              <h3>Mot-clé (Tag)</h3>
              <select
                value={selectedCustomTag}
                onChange={(e) => setSelectedCustomTag(e.target.value)}
                className={styles.select}
              >
                <option value="">Tous les mots-clés</option>
                {allCustomTags.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.sidebarSection}>
              <h3>Emplacement</h3>
              <select
                value={selectedLocation}
                onChange={(e) => setSelectedLocation(e.target.value)}
                className={styles.select}
              >
                <option value="">Tous les emplacements</option>
                <option value="__unplaced__">Non placé ({unplacedCount})</option>
                {allExistingLocations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc} ({locationCounts[loc] || 0})
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.sidebarSection}>
              <h3>Type de jeu</h3>
              <div className={styles.buttonGroup}>
                <button
                  className={`${styles.filterBtn} ${itemTypeFilter === 'all' ? styles.active : ''}`}
                  onClick={() => setItemTypeFilter('all')}
                >
                  Tous ({games.length})
                </button>
                <button
                  className={`${styles.filterBtn} ${itemTypeFilter === 'standalone' ? styles.active : ''}`}
                  onClick={() => setItemTypeFilter('standalone')}
                >
                  📦 Jeux de base ({standaloneCount})
                </button>
                <button
                  className={`${styles.filterBtn} ${itemTypeFilter === 'expansion' ? styles.active : ''}`}
                  onClick={() => setItemTypeFilter('expansion')}
                >
                  🧩 Extensions ({expansionCount})
                </button>
              </div>
            </div>

            {(searchQuery || selectedTheme || selectedMechanic || selectedCustomTag || selectedLocation || playerCount || itemTypeFilter !== 'all') && (
              <button 
                onClick={handleResetFilters} 
                className={styles.resetButton}
              >
                Réinitialiser les filtres
              </button>
            )}
          </aside>

          {/* Zone principale (Collection + Barre d'outils) */}
          <main className={styles.main}>
            <div className={styles.toolbar}>
              <div className={styles.resultsInfo}>
                <h2>
                  {viewMode === 'challenges' ? 'Mes Défis (BG Stats)' : 'Ma Collection'}
                </h2>
                <span>
                  {viewMode === 'challenges'
                    ? `${challengesData?.challenges?.length || 0} défi${(challengesData?.challenges?.length || 0) > 1 ? 's' : ''} importé${(challengesData?.challenges?.length || 0) > 1 ? 's' : ''}`
                    : `${filteredGames.length} jeu${filteredGames.length > 1 ? 'x' : ''} trouvé${filteredGames.length > 1 ? 's' : ''}`}
                </span>
              </div>

              <div className={styles.actions}>
                <div className={styles.viewToggleGroup}>
                  <button
                    className={`${styles.toggleBtn} ${viewMode === 'grid' ? styles.activeToggle : ''}`}
                    onClick={() => setViewMode('grid')}
                    title="Mode Grille"
                    aria-label="Mode Grille"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="7" height="7"></rect>
                      <rect x="14" y="3" width="7" height="7"></rect>
                      <rect x="14" y="14" width="7" height="7"></rect>
                      <rect x="3" y="14" width="7" height="7"></rect>
                    </svg>
                  </button>
                  <button
                    className={`${styles.toggleBtn} ${viewMode === 'list' ? styles.activeToggle : ''}`}
                    onClick={() => setViewMode('list')}
                    title="Mode Liste"
                    aria-label="Mode Liste"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="8" y1="6" x2="21" y2="6"></line>
                      <line x1="8" y1="12" x2="21" y2="12"></line>
                      <line x1="8" y1="18" x2="21" y2="18"></line>
                      <line x1="3" y1="6" x2="3.01" y2="6"></line>
                      <line x1="3" y1="12" x2="3.01" y2="12"></line>
                      <line x1="3" y1="18" x2="3.01" y2="18"></line>
                    </svg>
                  </button>
                  <button
                    className={`${styles.toggleBtn} ${viewMode === 'shelf' ? styles.activeToggle : ''}`}
                    onClick={() => setViewMode('shelf')}
                    title="Mode Bibliothèque (Tablettes physiques)"
                    aria-label="Mode Bibliothèque"
                  >
                    📚
                  </button>
                  <button
                    className={`${styles.toggleBtn} ${viewMode === 'challenges' ? styles.activeToggle : ''}`}
                    onClick={() => setViewMode('challenges')}
                    title="Mes Défis (BG Stats)"
                    aria-label="Mes Défis (BG Stats)"
                  >
                    🏆
                  </button>
                </div>

                <div className={styles.sortControl}>
                  <label htmlFor="sortBy">Trier par :</label>
                  <select
                    id="sortBy"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className={styles.selectSort}
                  >
                    <option value="title">Nom (A-Z)</option>
                    <option value="rating">Votre Note</option>
                    <option value="plays">Nombre de parties</option>
                    <option value="year">Année de sortie</option>
                    <option value="location">Tablette (A-Z)</option>
                  </select>
                </div>

                {/* Menu déroulant compact pour les outils et actions */}
                <div className={styles.menuDropdownContainer} ref={menuRef}>
                  <button 
                    className={styles.menuTriggerBtn}
                    onClick={() => setIsMenuOpen(prev => !prev)}
                    title="Menu des outils et actions"
                    aria-expanded={isMenuOpen}
                  >
                    <span>⚡ Outils & Actions</span>
                    <span style={{ fontSize: '0.72rem', transition: 'transform 0.2s', transform: isMenuOpen ? 'rotate(180deg)' : 'none' }}>▼</span>
                  </button>

                  {isMenuOpen && (
                    <div className={styles.menuDropdown}>
                      <button 
                        type="button"
                        className={styles.menuItem}
                        onClick={() => { setIsBarcodeScanOpen(true); setIsMenuOpen(false); }}
                      >
                        <span className={styles.menuItemIcon}>📷</span>
                        <span>Scanner Étagère (Photo IA)</span>
                      </button>

                      <button 
                        type="button"
                        className={styles.menuItem}
                        onClick={() => { setIsSyncOpen(true); setIsMenuOpen(false); }}
                      >
                        <span className={styles.menuItemIcon}>📋</span>
                        <span>Synchro Sheet</span>
                      </button>

                      <button 
                        type="button"
                        className={styles.menuItem}
                        onClick={() => { setIsAdminOpen(true); setIsMenuOpen(false); }}
                      >
                        <span className={styles.menuItemIcon}>⚙️</span>
                        <span>Organisation & Admin</span>
                      </button>

                      <div className={styles.menuDivider} />

                      <button 
                        type="button"
                        className={styles.menuItem}
                        onClick={() => { setIsImportOpen(true); setIsMenuOpen(false); }}
                      >
                        <span className={styles.menuItemIcon}>🔄</span>
                        <span>Synchro BGG (API / CSV)</span>
                      </button>

                      <button 
                        type="button"
                        className={styles.menuItem}
                        onClick={() => { setIsFixTypesOpen(true); setIsMenuOpen(false); }}
                      >
                        <span className={styles.menuItemIcon}>🧩</span>
                        <span>Resynchroniser les types (Base / Extension)</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Grille, Liste, Mode Bibliothèque (Tablettes) ou Mes Défis (BG Stats) */}
            {viewMode === 'challenges' ? (
              <ChallengesView
                challengesData={challengesData}
                allGames={games}
                onImportChallenges={handleSaveChallenges}
                onSelectGame={setSelectedGame}
              />
            ) : viewMode === 'shelf' ? (
              <ShelfView 
                games={filteredGames}
                onSelectGame={setSelectedGame}
              />
            ) : sortedGames.length > 0 ? (
              <div className={viewMode === 'grid' ? styles.grid : styles.listLayout}>
                {sortedGames.map((game) => {
                  const parentGameForCard =
                    game.item_type === 'expansion' && hasParentId(game)
                      ? gameById.get(String(game.parent_bgg_id)) || null
                      : null;
                  const explicitLoc = game.location ? String(game.location).trim() : '';
                  const parentLocation =
                    !explicitLoc &&
                    parentGameForCard?.location &&
                    String(parentGameForCard.location).trim()
                      ? String(parentGameForCard.location).trim()
                      : null;
                  return (
                    <GameCard 
                      key={game.id} 
                      game={game} 
                      viewMode={viewMode}
                      parentLocation={parentLocation}
                      parentTitle={parentGameForCard?.title || game.parent_name || null}
                      onClick={setSelectedGame}
                      onEditLocation={handleStartQuickEdit}
                    />
                  );
                })}
              </div>
            ) : (
              <div className={styles.emptyState}>
                <h3>Aucun jeu trouvé</h3>
                <p>Aucun de vos jeux ne correspond à vos filtres actuels. Modifiez vos critères ou réinitialisez les filtres.</p>
                <button onClick={handleResetFilters} className={styles.onboardingButton}>
                  Voir toute la collection
                </button>
              </div>
            )}
          </main>

        </div>
      )}

      {/* Modale d'importation & Synchronisation BGG */}
      {isImportOpen && (
        <ImportModal 
          existingGames={games}
          onClose={() => setIsImportOpen(false)} 
          onImportSuccess={handleImportOrSyncSuccess}
          onExpansionLinksResolved={handleTypesUpdated}
        />
      )}

      {/* Modale de détails de jeu */}
      {activeSelectedGame && (
        <GameDetailModal 
          key={activeSelectedGame.id}
          game={activeSelectedGame} 
          allCustomTags={allCustomTags}
          existingLocations={allExistingLocations}
          parentGame={
            activeSelectedGame.item_type === 'expansion' && hasParentId(activeSelectedGame)
              ? gameById.get(String(activeSelectedGame.parent_bgg_id)) || null
              : null
          }
          attachedExpansions={
            activeSelectedGame.item_type !== 'expansion'
              ? games
                  .filter(
                    g =>
                      hasParentId(g) &&
                      String(g.parent_bgg_id) === getIdKey(activeSelectedGame)
                  )
                  .sort((a, b) => (a.title || '').localeCompare(b.title || ''))
              : []
          }
          onSelectGame={setSelectedGame}
          onLocationCreated={handleAdminLocationCreated}
          onClose={() => setSelectedGame(null)}
          onUpdateGame={(gameId, fields) => {
            handleUpdateGame(gameId, fields);
            setSelectedGame(prev => prev && String(prev.id) === String(gameId) ? { ...prev, ...fields } : prev);
          }}
        />
      )}

      {/* Modale de synchronisation d'inventaire Google Sheet / CSV */}
      {isSyncOpen && (
        <InventorySyncModal 
          allGames={games}
          existingLocations={allExistingLocations}
          onClose={() => setIsSyncOpen(false)}
          onSyncSuccess={handleSyncSuccess}
        />
      )}

      {/* Modale de Scanner d'Étagère (Photo IA) */}
      {isBarcodeScanOpen && (
        <BarcodeScanModal
          allGames={games}
          existingLocations={allExistingLocations}
          onClose={() => setIsBarcodeScanOpen(false)}
          onSaveLocations={handleSyncSuccess}
          onLocationCreated={handleAdminLocationCreated}
        />
      )}

      {/* Modale d'Administration des Emplacements et Mots-Clés */}
      {isAdminOpen && (
        <AdminManagerModal
          games={games}
          existingLocations={allExistingLocations}
          allCustomTags={allCustomTags}
          onClose={() => setIsAdminOpen(false)}
          onLocationRenamed={handleAdminLocationRenamed}
          onLocationDeleted={handleAdminLocationDeleted}
          onLocationCreated={handleAdminLocationCreated}
          onTagRenamed={handleAdminTagRenamed}
          onTagDeleted={handleAdminTagDeleted}
          onTagCreated={handleAdminTagCreated}
          onForceSyncCloud={handleForceSyncCloud}
        />
      )}

      {/* Modale de resynchronisation des types (Base / Extension) */}
      {isFixTypesOpen && (
        <FixTypesModal
          games={games}
          onTypesUpdated={handleTypesUpdated}
          onClose={() => setIsFixTypesOpen(false)}
        />
      )}

      {/* Modale d'édition rapide de la localisation */}
      {quickEditGame && (
        <div className="modal-backdrop" onClick={() => setQuickEditGame(null)}>
          <div className={styles.quickModal} onClick={(e) => e.stopPropagation()}>
            <div className={styles.quickHeader}>
              <div className={styles.quickTitleGroup}>
                <LocationBadge location={quickLocation.trim() || 'A1'} size="md" iconOnly />
                <div>
                  <h3 className={styles.quickTitle}>Emplacement physique</h3>
                  <span className={styles.quickSubtitle}>Organisation de votre bibliothèque</span>
                </div>
              </div>
              <button 
                className={styles.quickClose} 
                onClick={() => setQuickEditGame(null)}
                aria-label="Fermer"
              >
                &times;
              </button>
            </div>

            <div className={styles.quickGamePreview}>
              <div className={styles.quickThumbWrapper}>
                {quickEditGame.image_url || quickEditGame.thumbnail_url ? (
                  <img 
                    src={quickEditGame.image_url || quickEditGame.thumbnail_url} 
                    alt={quickEditGame.title}
                    className={styles.quickThumb}
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className={styles.quickThumbPlaceholder}>🎲</div>
                )}
              </div>
              <div className={styles.quickGameInfo}>
                <span className={styles.quickGameTitle}>{quickEditGame.title}</span>
                <div className={styles.quickGameMeta}>
                  {quickEditGame.year_published && <span>({quickEditGame.year_published})</span>}
                  {quickEditGame.item_type === 'expansion' && (
                    <span className={styles.quickExpansionBadge}>Extension</span>
                  )}
                </div>
              </div>
            </div>
            
            <form onSubmit={handleSaveQuickLocation} className={styles.quickForm}>
              <label className={styles.quickLabel}>
                Tablette / Emplacement de rangement :
              </label>
              
              <input
                type="text"
                placeholder="Ex: A1, Tablette 3, Boîte Kallax..."
                value={quickLocation}
                onChange={(e) => setQuickLocation(e.target.value)}
                className={styles.quickInput}
                autoFocus
                disabled={quickSaving}
              />

              {allExistingLocations.length > 0 && (
                <div className={styles.quickSuggestions}>
                  <span className={styles.quickSuggestionsLabel}>Emplacements existants :</span>
                  <div className={styles.quickSuggestionsList}>
                    {allExistingLocations.map(loc => {
                      const isActive =
                        quickLocation.trim().toLowerCase() === loc.toLowerCase();
                      return (
                        <button
                          type="button"
                          key={loc}
                          className={styles.quickSuggestionPill}
                          onClick={() => setQuickLocation(loc)}
                        >
                          <LocationBadge location={loc} size="sm" active={isActive} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              
              {quickError && <div className={styles.quickError}>{quickError}</div>}
              
              <div className={styles.quickActions}>
                <button 
                  type="button" 
                  onClick={() => setQuickEditGame(null)}
                  className={styles.quickCancel}
                  disabled={quickSaving}
                >
                  Annuler
                </button>
                <button 
                  type="submit" 
                  className={styles.quickSave}
                  disabled={quickSaving}
                >
                  {quickSaving ? 'Sauvegarde...' : '💾 Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
