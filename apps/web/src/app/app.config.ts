import {
  type ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';

/**
 * Application-wide providers of the dashboard.
 *
 * @remarks
 * Zoneless change detection is the default; components use signals.
 */
export const appConfig: ApplicationConfig = {
  providers: [provideBrowserGlobalErrorListeners()],
};
