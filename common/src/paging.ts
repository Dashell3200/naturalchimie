/** Number of pages of a list: there is always at least one, even empty. */
export const pageCount = (total: number | string, perPage: number) => Math.max(1, Math.ceil(Number(total) / perPage));
