/**
 * The Kysely table types of the database, one property per table.
 *
 * @remarks
 * The migrations in `./migrations` create the tables; `data-model.md` defines
 * their fields. No table exists until the first migration.
 */
export type Database = Record<never, never>;
