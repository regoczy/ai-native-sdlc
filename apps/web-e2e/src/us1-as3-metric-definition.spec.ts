import { expect, test } from '@playwright/test';
import { metricDefinitions } from '@ai-native-sdlc/metrics';
import {
  DELIVERY_GROUPS,
  deliveryGroup,
  metricCard,
} from './support/delivery-page';

test('001/US1-AS3 shows a metric definition without leaving the page', async ({
  page,
}) => {
  // A navigation of the main frame after the first load would mean that the
  // visitor left the page, even if the address came back to the same one.
  let navigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      navigations += 1;
    }
  });
  await page.goto('/');
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
  const loadedUrl = page.url();
  const loadNavigations = navigations;

  for (const group of DELIVERY_GROUPS) {
    const region = deliveryGroup(page, group.title);
    for (const metric of group.metrics) {
      const definition = metricDefinitions[metric.key];
      const card = metricCard(page, region, metric.name);
      const panel = card.locator('.definition-panel');

      await test.step(metric.name, async () => {
        // The definition is closed at first, so that the click below is the
        // one interaction that shows it (FR-006). The toggle is awaited first:
        // a panel that is not rendered yet would also pass as hidden.
        const toggle = panel.getByText('Definition', { exact: true });
        await expect(toggle).toBeVisible();
        await expect(
          panel.locator('.definition-panel__calculation'),
        ).toBeHidden();

        await toggle.click();

        await expect(
          panel.locator('.definition-panel__calculation'),
        ).toBeVisible();
        await expect(
          panel.locator('.definition-panel__calculation'),
        ).toHaveText(definition.calculation);
        await expect(
          panel.locator('.definition-panel__counted-events'),
        ).toHaveText(definition.countedEvents);
        const limitations = panel.locator('.definition-panel__limitations');
        await expect(limitations).toBeVisible();
        if (definition.limitations.length > 0) {
          await expect(limitations.getByRole('listitem')).toHaveText([
            ...definition.limitations,
          ]);
        } else {
          await expect(limitations).toHaveText('None known.');
        }

        expect(page.url(), 'the address of the page').toBe(loadedUrl);
        expect(navigations, 'navigations after the first load').toBe(
          loadNavigations,
        );
      });
    }
  }
});
