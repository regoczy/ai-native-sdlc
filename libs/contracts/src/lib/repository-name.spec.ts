import { describe, expect, it } from 'vitest';
import { dashboardMetaSchema } from './dashboard/metric';
import { repositoryNameSchema } from './repository-name';

describe('repositoryNameSchema', () => {
  it.each([
    'regoczy/ai-native-sdlc',
    'owner/name',
    'a/b',
    'my-org/repo.name_2',
    'Owner9/.github',
  ])('accepts %j', (value) => {
    expect(repositoryNameSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    'owner',
    'owner/name/extra',
    '-owner/name',
    'owner-/name',
    'a_b/name',
    'a.b/name',
    'owner/',
    '/name',
    'owner/na me',
  ])('rejects %j', (value) => {
    const result = repositoryNameSchema.safeParse(value);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      'must have the form owner/name',
    );
  });

  it('is the rule of meta.repository in the dashboard response', () => {
    expect(dashboardMetaSchema.shape.repository).toBe(repositoryNameSchema);
  });
});
