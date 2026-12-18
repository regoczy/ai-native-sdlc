import type { AuthorType } from '@ai-native-sdlc/metrics';

/** The account type GitHub gives to bots and GitHub Apps. */
const BOT_ACCOUNT_TYPE = 'Bot';

/** What the collector reads of a GitHub account to classify it. */
export interface AccountInput {
  /** The numeric account ID. */
  readonly id: number;
  /** The account type as GitHub returns it, for example `User` or `Bot`. */
  readonly type: string;
}

/** The configured accounts, by numeric ID (`AGENT_ACCOUNT_ID`, `AI_REVIEWER_ACCOUNT_ID`). */
export interface KnownAccounts {
  /** The numeric account ID of the coding agent. */
  readonly agentAccountId: number;
  /** The numeric account ID of the AI reviewer. */
  readonly aiReviewerAccountId: number;
}

/**
 * The role of the author of a review.
 *
 * @remarks
 * A review of the `ai-reviewer` is an AI review round; a "request changes"
 * review of a `person` holds human findings; the reviews of the `agent` and
 * of a `bot` are not counted.
 */
export type ReviewerRole = 'ai-reviewer' | AuthorType;

/**
 * Classifies the author of a pull request.
 *
 * @remarks
 * contracts/repository-conventions.md, "Accounts": the roles are checked in
 * the order agent account, bot, person. Only the type is returned, never the
 * ID of the account (docs/adr/0005-author-type-only.md).
 *
 * @param account - The author; `null` or `undefined` if GitHub reports none,
 * which falls under "everything else" and gives `person`.
 * @param known - The configured accounts.
 * @returns The author type (data-model.md `change.author_type`).
 */
export function classifyAuthor(
  account: AccountInput | null | undefined,
  known: Pick<KnownAccounts, 'agentAccountId'>,
): AuthorType {
  if (account?.id === known.agentAccountId) {
    return 'agent';
  }
  return account?.type === BOT_ACCOUNT_TYPE ? 'bot' : 'person';
}

/**
 * Classifies the author of a review.
 *
 * @remarks
 * contracts/repository-conventions.md, "Accounts": the roles are checked in
 * the order AI reviewer account, agent account, bot, person. The AI reviewer
 * is therefore recognized also when its account is a bot. Only the role is
 * returned, never the ID of the account.
 *
 * @param account - The author; `null` or `undefined` if GitHub reports none,
 * which falls under "everything else" and gives `person`.
 * @param known - The configured accounts.
 * @returns The role of the review.
 */
export function classifyReviewer(
  account: AccountInput | null | undefined,
  known: KnownAccounts,
): ReviewerRole {
  return account?.id === known.aiReviewerAccountId
    ? 'ai-reviewer'
    : classifyAuthor(account, known);
}
