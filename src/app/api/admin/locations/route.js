import { NextResponse } from 'next/server';
import { renameLocation, deleteLocation, getSetting, setSetting } from '@/lib/db';

export const dynamic = 'force-dynamic';

const CUSTOM_LOCATIONS_KEY = 'custom_locations';

function readCustomLocations() {
  try {
    const raw = getSetting(CUSTOM_LOCATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((l) => typeof l === 'string' && l.trim()).map((l) => l.trim()) : [];
  } catch {
    return [];
  }
}

function writeCustomLocations(list) {
  const unique = Array.from(
    new Set(list.filter((l) => typeof l === 'string' && l.trim()).map((l) => l.trim()))
  );
  setSetting(CUSTOM_LOCATIONS_KEY, JSON.stringify(unique));
  return unique;
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawInput = body.names ?? body.name;

    let items = [];
    if (Array.isArray(rawInput)) {
      items = rawInput.map((s) => String(s || '').trim()).filter(Boolean);
    } else if (typeof rawInput === 'string') {
      items = rawInput.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    }

    if (items.length === 0) {
      return NextResponse.json({ error: "Nom de l'emplacement requis." }, { status: 400 });
    }

    const current = readCustomLocations();
    const locations = writeCustomLocations([...current, ...items]);

    return NextResponse.json({
      success: true,
      locations,
    });
  } catch (error) {
    console.error("Erreur création location:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(request) {
  try {
    const { action, oldName, newName } = await request.json();

    if (action === 'rename') {
      if (!oldName || !newName) {
        return NextResponse.json({ error: "Ancien et nouveau nom d'emplacement requis." }, { status: 400 });
      }

      const cleanOld = oldName.trim();
      const cleanNew = newName.trim();
      renameLocation(cleanOld, cleanNew);

      const current = readCustomLocations();
      if (current.includes(cleanOld)) {
        writeCustomLocations(current.map((l) => (l === cleanOld ? cleanNew : l)));
      }

      return NextResponse.json({
        success: true,
        message: `L'emplacement "${cleanOld}" a été renommé en "${cleanNew}".`
      });
    }

    return NextResponse.json({ error: "Action non supportée." }, { status: 400 });
  } catch (error) {
    console.error("Erreur admin locations:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const locationName = searchParams.get('name');

    if (!locationName) {
      return NextResponse.json({ error: "Nom de l'emplacement manquant." }, { status: 400 });
    }

    const cleanName = locationName.trim();
    deleteLocation(cleanName);

    const current = readCustomLocations();
    if (current.includes(cleanName)) {
      writeCustomLocations(current.filter((l) => l !== cleanName));
    }

    return NextResponse.json({
      success: true,
      message: `L'emplacement "${cleanName}" a été supprimé et ses jeux dissociés.`
    });
  } catch (error) {
    console.error("Erreur suppression location:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
