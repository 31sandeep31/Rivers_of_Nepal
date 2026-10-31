/** River detail records are packed into 256 bundles by the last two characters of the river id (6 hex digits at the end). */
export const bucketOf = (id: string) => id.slice(-2);
