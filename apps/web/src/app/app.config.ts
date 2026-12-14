import {
  type ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';

// Zoneless change detection is the default; components use signals.
export const appConfig: ApplicationConfig = {
  providers: [provideBrowserGlobalErrorListeners()],
};
