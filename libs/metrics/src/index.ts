/**
 * Public API of the metrics library: pure metric calculations and their
 * definitions.
 *
 * @remarks
 * No I/O and no framework dependency; it may import only the contracts
 * library. The calculations are added by later tasks of spec 001.
 *
 * @packageDocumentation
 */
export * from './lib/ai-workflow/ai-assisted-share';
export * from './lib/ai-workflow/ai-review-escape-rate';
export * from './lib/ai-workflow/ai-review-findings';
export * from './lib/ai-workflow/follow-up-fix-rate';
export * from './lib/ai-workflow/review-fix-rounds';
export * from './lib/comparison';
export * from './lib/dashboard';
export * from './lib/definition';
export * from './lib/definitions';
export * from './lib/delivery/change-fail-rate';
export * from './lib/delivery/change-lead-time';
export * from './lib/delivery/deployment-frequency';
export * from './lib/delivery/deployment-rework-rate';
export * from './lib/delivery/failed-deployment-recovery-time';
export * from './lib/derived-delivery';
export * from './lib/derived-review';
export * from './lib/facts';
export * from './lib/median';
export * from './lib/traceability/scenario-coverage';
export * from './lib/traceability/spec-reference-share';
export * from './lib/windows';
