import { NextResponse } from 'next/server';
import { updateGameLocation, updateGameBarcode } from '@/lib/db';

export async function PATCH(request) {
  try {
    const { id, location, barcode } = await request.json();
    
    if (!id) {
      return NextResponse.json({ error: "L'identifiant du jeu (id) est requis." }, { status: 400 });
    }
    
    const gameId = parseInt(id, 10);
    if (isNaN(gameId)) {
      return NextResponse.json({ error: "L'identifiant du jeu doit être un nombre valide." }, { status: 400 });
    }

    if (location === undefined && barcode === undefined) {
      return NextResponse.json({ error: "Aucune donnée à mettre à jour (location ou barcode requis)." }, { status: 400 });
    }
    
    // Mettre à jour dans SQLite uniquement les champs fournis
    if (location !== undefined) {
      const cleanLocation = typeof location === 'string' && location.trim() ? location.trim() : null;
      updateGameLocation(gameId, cleanLocation);
    }

    if (barcode !== undefined) {
      const cleanBarcode = typeof barcode === 'string' && barcode.trim() ? barcode.trim() : null;
      updateGameBarcode(gameId, cleanBarcode);
    }
    
    return NextResponse.json({ 
      success: true, 
      message: "Les informations du jeu ont été mises à jour." 
    });
  } catch (error) {
    console.error("Erreur lors de la mise à jour du jeu:", error);
    return NextResponse.json({ 
      error: "Une erreur est survenue lors de la mise à jour.",
      details: error.message 
    }, { status: 500 });
  }
}
