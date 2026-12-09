import type { Reviewer } from './reviewers';

// Generic external rule packs supplied to buildApp() by host callers.
// Packs may contribute rules for built-in or custom reviewers and optional custom reviewers.

const DEFAULT_EXTERNAL_MODEL = 'sonnet';
export const REVIEWER_KEY = /^[a-z0-9][a-z0-9_-]*$/;

export interface ExternalRule {
  /** Opaque public rule identifier (cited in findings and rulesUsed). */
  id: string;
  /** Rule instructions injected into the reviewer prompt. */
  content: string;
}

export interface ExternalReviewer {
  /** Unique lowercase key (letters, digits, "-" or "_"). */
  key: string;
  /** Display name shown on runs and findings. */
  name: string;
  /** Model alias or identifier; defaults to 'sonnet'. */
  model?: string;
  /** Reviewer-specific focus prompt. */
  focus: string;
}

export interface ExternalRulePack {
  /** Unique pack identifier. */
  id: string;
  /** When true, rules and custom reviewers cannot be shadowed or overridden by local repo files. */
  mandatory: boolean;
  /** When true, rule prose and custom reviewer prompts are marked confidential. */
  confidential: boolean;
  /** Rules keyed by reviewer key (built-in or custom). */
  rules: Record<string, ExternalRule[]>;
  /** Optional custom reviewers contributed by this pack. */
  reviewers?: ExternalReviewer[];
}

export interface RulePackContext {
  repo: string;
  baseSha: string;
}

export type RulePackProvider =
  | readonly ExternalRulePack[]
  | ((
      context: RulePackContext,
    ) => readonly ExternalRulePack[] | Promise<readonly ExternalRulePack[]>);

export async function resolveRulePacks(
  provider: RulePackProvider | undefined,
  context: RulePackContext,
): Promise<readonly ExternalRulePack[]> {
  if (provider === undefined) return [];
  return typeof provider === 'function' ? provider(context) : provider;
}

export function sortPacksMandatoryFirst(packs: readonly ExternalRulePack[]): ExternalRulePack[] {
  return [...packs.filter((p) => p.mandatory), ...packs.filter((p) => !p.mandatory)];
}

// Extracts validated custom reviewers from external packs. Mandatory packs take precedence over
// non-mandatory packs on duplicate keys; built-in agent keys are rejected.
export function extractExternalReviewers(
  packs: readonly ExternalRulePack[],
  builtInKeys: readonly string[],
): Reviewer[] {
  const reserved = new Set(builtInKeys);
  const byKey = new Map<string, Reviewer>();
  for (const pack of sortPacksMandatoryFirst(packs)) {
    const reviewers = pack.reviewers ?? [];
    for (const r of reviewers) {
      if (!REVIEWER_KEY.test(r.key))
        throw new Error(
          `External rule pack "${pack.id}" has invalid reviewer key "${r.key}" (must be lowercase letters, digits, "-" or "_")`,
        );
      if (reserved.has(r.key))
        throw new Error(
          `External rule pack "${pack.id}" cannot define built-in agent key "${r.key}"`,
        );
      if (r.focus.trim() === '')
        throw new Error(`External rule pack "${pack.id}" reviewer "${r.key}" has an empty focus`);
      if (byKey.has(r.key)) continue;
      byKey.set(r.key, {
        key: r.key,
        name: r.name,
        model: r.model ?? DEFAULT_EXTERNAL_MODEL,
        focus: r.focus,
        packId: pack.id,
        mandatory: pack.mandatory,
        confidential: pack.confidential,
      });
    }
  }
  return [...byKey.values()];
}
