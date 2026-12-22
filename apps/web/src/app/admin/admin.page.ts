import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { AdminService } from './admin.service';
import { CollectionRunsComponent } from './collection-runs.component';

/** The path that starts the sign-in at GitHub (contracts/dashboard-api.md). */
export const LOGIN_URL = '/api/auth/login';

/**
 * The maintainer page: the sign-in, the manual refresh, and the recent
 * collection runs (FR-024).
 *
 * @remarks
 * The sign-in is a link that leaves the application, because GitHub answers it
 * with a page of its own. A refused sign-in returns with
 * `?error=access_denied`; the page then shows a fixed text and never a value
 * of the URL. With a valid session that parameter has no meaning, so the
 * message appears only while nobody is signed in. The page neither gets nor
 * shows an identity (FR-026).
 */
@Component({
  selector: 'app-admin-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CollectionRunsComponent],
  templateUrl: './admin.page.html',
  providers: [AdminService],
})
export class AdminPage {
  /** The session, the collection runs, and the manual refresh. */
  protected readonly admin = inject(AdminService);

  /** The target of the sign-in link. */
  protected readonly loginUrl = LOGIN_URL;

  /** Whether the page was opened by a refused sign-in. */
  protected readonly accessDenied = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map((params) => params.get('error') === 'access_denied'),
    ),
    { initialValue: false },
  );
}
