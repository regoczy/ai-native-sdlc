import { deliverySchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import { metricDefinitions } from './definitions';

describe('metricDefinitions', () => {
  it('has one definition per delivery metric of the response, under the same name', () => {
    expect(Object.keys(metricDefinitions).sort()).toEqual(
      Object.keys(deliverySchema.shape).sort(),
    );
  });

  it.each(Object.entries(metricDefinitions))(
    '%s is a DORA metric attributed by deployment time',
    (_name, definition) => {
      expect(definition.origin).toBe('dora');
      expect(definition.attribution.basis).toBe('deployment_time');
    },
  );
});
