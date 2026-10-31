import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DATA = join(ROOT, "data");
export const WORK = join(DATA, "work");
export const SITE = join(ROOT, "site");
export const OUT = join(SITE, "data");
