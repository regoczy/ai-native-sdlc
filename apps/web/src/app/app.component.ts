import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Root of the dashboard.
 *
 * @remarks
 * The page shell replaces this content (tasks.md T037).
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.component.html',
})
export class AppComponent {}
