/**
 * Scripts run in GitHub Actions: the producer side of the workflow contracts
 * (AI review body, deployment record, deploy input check, traceability report,
 * Fixes-change check).
 *
 * @remarks
 * Each command is added by a task of spec 001 and has its entry point in
 * `src/<command>/main.ts`. The deploy input check belongs to the deployment
 * record and has its entry point in
 * `src/deployment-record/validate-inputs-main.ts`.
 *
 * @packageDocumentation
 */
export * from './ai-review-body/ai-review-body';
export * from './check-fixes-change/check-fixes-change';
export * from './deployment-record/deployment-record';
export * from './deployment-record/validate-inputs';
export * from './traceability-report/scenarios';
export * from './traceability-report/test-reports';
export * from './traceability-report/traceability-report';
