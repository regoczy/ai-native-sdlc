import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AppComponent } from './app.component';
import { routes } from './app.routes';
import { DASHBOARD_URL } from './dashboard/dashboard.service';

describe('AppComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it.each(['/', '/unknown/path'])(
    'shows the dashboard page at %s',
    async (url) => {
      const fixture = TestBed.createComponent(AppComponent);
      const router = TestBed.inject(Router);

      await router.navigateByUrl(url);
      fixture.detectChanges();

      expect(router.url).toBe('/');
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          'app-dashboard-page',
        ),
      ).not.toBeNull();
      http.expectOne((request) => request.url === DASHBOARD_URL).flush(null);
      await fixture.whenStable();
    },
  );
});
