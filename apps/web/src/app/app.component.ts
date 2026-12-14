import { ChangeDetectionStrategy, Component } from '@angular/core';

// Root of the dashboard. The page shell replaces this content (tasks.md T037).
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Delivery metrics</h1>
    </main>
  `,
})
export class AppComponent {}
