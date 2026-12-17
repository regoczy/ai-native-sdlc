/**
 * The entry point of the contracts library for code that must not load Zod:
 * the plain values of the window and the metric status.
 *
 * @remarks
 * The index of the library also exports these values, next to the Zod
 * schemas, which are built from them. An import from the index keeps the
 * schema modules and Zod in a browser bundle, because their top-level schema
 * definitions are not free of side effects for the bundler. The dashboard
 * page and the metric definitions therefore import values from this entry
 * point; types may still come from the index.
 *
 * @packageDocumentation
 */
export * from './lib/dashboard/window-and-status';
