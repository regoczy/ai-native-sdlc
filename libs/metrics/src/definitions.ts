/**
 * The entry point of the metrics library for the dashboard page: the metric
 * definitions, without the calculation of the dashboard response.
 *
 * @remarks
 * The index of the library also exports `computeDashboard`, which uses Zod
 * schemas of the contracts library. Through this entry point the page loads
 * the definitions, and the modules they live in, without Zod. A module that
 * this entry point reaches imports values from the contracts library only
 * through `@ai-native-sdlc/contracts/without-zod`.
 *
 * @packageDocumentation
 */
export * from './lib/definition';
export * from './lib/definitions';
