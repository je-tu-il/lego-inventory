import { LegoPart, SetSearchResult } from "@/types/lego";

export function getLegoManualUrl(setNum: string): string {
  const baseNum = setNum.split("-")[0].trim();
  return `https://www.lego.com/fr-fr/service/buildinginstructions/${encodeURIComponent(baseNum)}`;
}

export interface FallbackSet extends SetSearchResult {
  parts: LegoPart[];
}

export const FALLBACK_SETS: FallbackSet[] = [
  {
    setNum: "75192-1",
    name: "Millennium Falcon (UCS)",
    year: 2017,
    numParts: 7541,
    imgUrl: "https://cdn.rebrickable.com/media/sets/75192-1.jpg",
    manualUrl: getLegoManualUrl("75192-1"),
    source: "catalog",
    parts: [
      { partNum: "3023", name: "Plate 1 x 2", colorId: 71, colorName: "Light Bluish Gray", colorRgb: "A0A5A9", quantity: 142, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4211398.jpg" },
      { partNum: "3020", name: "Plate 2 x 4", colorId: 72, colorName: "Dark Bluish Gray", colorRgb: "6C6E68", quantity: 96, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4210751.jpg" },
      { partNum: "3004", name: "Brick 1 x 2", colorId: 71, colorName: "Light Bluish Gray", colorRgb: "A0A5A9", quantity: 64, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4211388.jpg" },
      { partNum: "2780", name: "Technic Pin with Friction Ridges", colorId: 0, colorName: "Black", colorRgb: "05131D", quantity: 180, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/6133207.jpg" },
      { partNum: "3069b", name: "Tile 1 x 2 with Groove", colorId: 72, colorName: "Dark Bluish Gray", colorRgb: "6C6E68", quantity: 88, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4210755.jpg" },
      { partNum: "3070b", name: "Tile 1 x 1 with Groove", colorId: 4, colorName: "Red", colorRgb: "C91A09", quantity: 16, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/307021.jpg" },
    ],
  },
  {
    setNum: "75355-1",
    name: "X-Wing Starfighter (UCS)",
    year: 2023,
    numParts: 1949,
    imgUrl: "https://cdn.rebrickable.com/media/sets/75355-1.jpg",
    manualUrl: getLegoManualUrl("75355-1"),
    source: "catalog",
    parts: [
      { partNum: "3022", name: "Plate 2 x 2", colorId: 15, colorName: "White", colorRgb: "FFFFFF", quantity: 48, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/302201.jpg" },
      { partNum: "3023", name: "Plate 1 x 2", colorId: 4, colorName: "Red", colorRgb: "C91A09", quantity: 32, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/302321.jpg" },
      { partNum: "3005", name: "Brick 1 x 1", colorId: 15, colorName: "White", colorRgb: "FFFFFF", quantity: 24, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/300501.jpg" },
      { partNum: "3068b", name: "Tile 2 x 2 with Groove", colorId: 71, colorName: "Light Bluish Gray", colorRgb: "A0A5A9", quantity: 22, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4211413.jpg" },
      { partNum: "3700", name: "Technic Brick 1 x 2 with Hole", colorId: 72, colorName: "Dark Bluish Gray", colorRgb: "6C6E68", quantity: 18, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4210633.jpg" },
    ],
  },
  {
    setNum: "42143-1",
    name: "Ferrari Daytona SP3",
    year: 2022,
    numParts: 3778,
    imgUrl: "https://cdn.rebrickable.com/media/sets/42143-1.jpg",
    manualUrl: getLegoManualUrl("42143-1"),
    source: "catalog",
    parts: [
      { partNum: "2780", name: "Technic Pin with Friction Ridges", colorId: 0, colorName: "Black", colorRgb: "05131D", quantity: 450, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/6133207.jpg" },
      { partNum: "6558", name: "Technic Pin Long with Friction Ridges", colorId: 1, colorName: "Blue", colorRgb: "0055BF", quantity: 120, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4514553.jpg" },
      { partNum: "32524", name: "Technic Beam 1 x 7 Thick", colorId: 4, colorName: "Red", colorRgb: "C91A09", quantity: 28, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4495931.jpg" },
      { partNum: "32062", name: "Technic Axle 2 Notched", colorId: 4, colorName: "Red", colorRgb: "C91A09", quantity: 65, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4142865.jpg" },
    ],
  },
  {
    setNum: "10294-1",
    name: "Titanic",
    year: 2021,
    numParts: 9090,
    imgUrl: "https://cdn.rebrickable.com/media/sets/10294-1.jpg",
    manualUrl: getLegoManualUrl("10294-1"),
    source: "catalog",
    parts: [
      { partNum: "3004", name: "Brick 1 x 2", colorId: 0, colorName: "Black", colorRgb: "05131D", quantity: 220, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/300426.jpg" },
      { partNum: "3023", name: "Plate 1 x 2", colorId: 15, colorName: "White", colorRgb: "FFFFFF", quantity: 190, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/302301.jpg" },
      { partNum: "3005", name: "Brick 1 x 1", colorId: 19, colorName: "Tan", colorRgb: "E4CD9E", quantity: 110, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4113915.jpg" },
      { partNum: "3069b", name: "Tile 1 x 2 with Groove", colorId: 4, colorName: "Red", colorRgb: "C91A09", quantity: 84, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/306921.jpg" },
    ],
  },
  {
    setNum: "71043-1",
    name: "Hogwarts Castle",
    year: 2018,
    numParts: 6020,
    imgUrl: "https://cdn.rebrickable.com/media/sets/71043-1.jpg",
    manualUrl: getLegoManualUrl("71043-1"),
    source: "catalog",
    parts: [
      { partNum: "3005", name: "Brick 1 x 1", colorId: 19, colorName: "Tan", colorRgb: "E4CD9E", quantity: 260, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4113915.jpg" },
      { partNum: "3023", name: "Plate 1 x 2", colorId: 72, colorName: "Dark Bluish Gray", colorRgb: "6C6E68", quantity: 150, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4210719.jpg" },
      { partNum: "54200", name: "Slope 30° 1 x 1 x 2/3", colorId: 71, colorName: "Light Bluish Gray", colorRgb: "A0A5A9", quantity: 95, missingQty: 0, imgUrl: "https://cdn.rebrickable.com/media/parts/elements/4504379.jpg" },
    ],
  },
];
