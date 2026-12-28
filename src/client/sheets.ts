/** Sheets of drawings taken from the SWF files: a JSON file that says where each drawing is, and its images. */

/** Page, position and size in the sheet, then offset from the drawing's origin. */
export type Cut = [page: number, x: number, y: number, width: number, height: number, left: number, top: number];
export type Sheet = { pages: number; sprites: Record<string, { k: number; f: (Cut | null)[] }> };

export async function readSheet(url: string): Promise<Sheet> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`planche absente : ${url}`);
  return (await response.json()) as Sheet;
}
