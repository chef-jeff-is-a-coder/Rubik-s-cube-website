import type { MigrationFiles } from './migrations.js';
/** The walk's files seam over `dir`, a path absolute or relative to the
 *  process's working directory. */
export declare function migrationsFrom(dir: string): MigrationFiles;
