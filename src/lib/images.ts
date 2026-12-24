/** Sur l'ordinateur, les images ont une adresse web ordinaire. (Téléphone : src/phone/images.ts) */
export const LOCAL = false;
export const imageSrc = async (url: string): Promise<string | null> => url;
export const pageSrc = async (num: string, b: number, n: number): Promise<string | null> => `/api/manual/${num}/page?b=${b}&n=${n}`;
