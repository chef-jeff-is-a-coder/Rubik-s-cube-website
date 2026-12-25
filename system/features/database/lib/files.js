/**
 * The migration files over a folder (DB-03; DB-L0-03): `migrationsFrom(dir)`
 * answers the walk's `MigrationFiles` seam over one folder, `list()` the
 * folder's file names and `read(name)` the named file's text as UTF-8,
 * through Node's file-system module. The walk selects and orders the `.sql`
 * names itself. The main entry carries it beside the walk, so a running
 * process reads its migration folder with it, and the test double's module
 * re-exports it, so a test reads the same folder through the same function.
 *
 * The module reads the folder only when its seam is called, reads no
 * environment, names no application (FTR-L0-98), and imports Node's
 * file-system module and the walk's type alone.
 */
import { readdirSync, readFileSync } from 'node:fs';
/** The walk's files seam over `dir`, a path absolute or relative to the
 *  process's working directory. */
export function migrationsFrom(dir) {
    return {
        list: () => readdirSync(dir),
        read: (name) => readFileSync(`${dir}/${name}`, 'utf8'),
    };
}
