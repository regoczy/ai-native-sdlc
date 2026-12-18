import { describe, expect, it } from 'vitest';
import { classifyAuthor, classifyReviewer } from './account.classifier';

const KNOWN = { agentAccountId: 1001, aiReviewerAccountId: 1002 };

describe('classifyAuthor', () => {
  it.each([
    ['the agent account', { id: 1001, type: 'User' }, 'agent'],
    ['the agent account of type Bot', { id: 1001, type: 'Bot' }, 'agent'],
    ['another account of type Bot', { id: 2001, type: 'Bot' }, 'bot'],
    ['the AI reviewer of type Bot', { id: 1002, type: 'Bot' }, 'bot'],
    ['the AI reviewer of type User', { id: 1002, type: 'User' }, 'person'],
    ['any other user', { id: 3001, type: 'User' }, 'person'],
    ['an account of another type', { id: 3002, type: 'Mannequin' }, 'person'],
    ['a missing account (null)', null, 'person'],
    ['a missing account (undefined)', undefined, 'person'],
  ])('classifies %s', (_name, account, expected) => {
    expect(classifyAuthor(account, KNOWN)).toBe(expected);
  });
});

describe('classifyReviewer', () => {
  it.each([
    ['the AI reviewer of type Bot', { id: 1002, type: 'Bot' }, 'ai-reviewer'],
    ['the AI reviewer of type User', { id: 1002, type: 'User' }, 'ai-reviewer'],
    ['the agent account', { id: 1001, type: 'User' }, 'agent'],
    ['the agent account of type Bot', { id: 1001, type: 'Bot' }, 'agent'],
    ['another account of type Bot', { id: 2001, type: 'Bot' }, 'bot'],
    ['any other user', { id: 3001, type: 'User' }, 'person'],
    ['a missing account (null)', null, 'person'],
    ['a missing account (undefined)', undefined, 'person'],
  ])('classifies %s', (_name, account, expected) => {
    expect(classifyReviewer(account, KNOWN)).toBe(expected);
  });

  it('checks the AI reviewer before the agent when both are one account', () => {
    const shared = { agentAccountId: 1001, aiReviewerAccountId: 1001 };

    expect(classifyReviewer({ id: 1001, type: 'User' }, shared)).toBe(
      'ai-reviewer',
    );
    expect(classifyAuthor({ id: 1001, type: 'User' }, shared)).toBe('agent');
  });
});

describe('matching by numeric ID', () => {
  it('ignores the name of an account', () => {
    const impostor = { id: 3001, type: 'User', login: 'known-agent' };
    const renamed = { id: 1001, type: 'User', login: 'new-name' };

    expect(classifyAuthor(impostor, KNOWN)).toBe('person');
    expect(classifyAuthor(renamed, KNOWN)).toBe('agent');
  });
});
