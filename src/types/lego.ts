export interface LegoPart {
  partNum: string;
  name: string;
  colorId: number;
  colorName: string;
  colorRgb: string;
  quantity: number;
  missingQty: number;
  /** Dernier changement du nombre manquant */
  at?: string;
  imgUrl: string;
  elementId?: string;
  /** Tous les numéros d'élément LEGO (forme + couleur) connus pour cette pièce */
  elementIds?: string[];
}

export interface LegoSet {
  setNum: string;
  name: string;
  year: number;
  numParts: number;
  imgUrl: string;
  manualUrl: string;
  parts: LegoPart[];
  addedAt: string;
  source: "rebrickable" | "catalog" | "custom";
}

export interface SetSearchResult {
  setNum: string;
  name: string;
  year: number;
  numParts: number;
  imgUrl: string;
  manualUrl: string;
  source: "rebrickable" | "catalog";
}

export interface MissingPartEntry {
  key: string; // `${partNum}_${colorId}`
  partNum: string;
  name: string;
  colorId: number;
  colorName: string;
  colorRgb: string;
  imgUrl: string;
  totalMissing: number;
  sets: Array<{
    setNum: string;
    setName: string;
    missingQty: number;
  }>;
}

export interface FloorScanMatch {
  partNum: string;
  partName: string;
  colorName: string;
  confidence: number;
  locationHint: string;
  box?: [number, number, number, number]; // [ymin, xmin, ymax, xmax] 0-1000
}
