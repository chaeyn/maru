const FAMILIES: readonly { readonly rank: number; readonly test: (id: string) => boolean }[] = [
  { rank: 100, test: (id) => id.startsWith("claude-mythos") },
  { rank: 97, test: (id) => id.startsWith("claude-fable") },
  { rank: 90, test: (id) => /^claude-(?:\d+-)?opus(?:-|$)/.test(id) },
  { rank: 88, test: (id) => id.startsWith("gpt-6") },
  { rank: 22, test: (id) => id.startsWith("o4-mini") },
  { rank: 84, test: (id) => id.startsWith("o4") },
  { rank: 18, test: (id) => id.startsWith("o3-mini") },
  { rank: 80, test: (id) => id === "o3" || id.startsWith("o3-") },
  { rank: 72, test: (id) => id.startsWith("gpt-5") },
  { rank: 14, test: (id) => id.startsWith("o1-mini") },
  { rank: 68, test: (id) => id.startsWith("o1") },
  { rank: 60, test: (id) => /^claude-(?:\d+-)?sonnet(?:-|$)/.test(id) },
  { rank: 50, test: (id) => id.startsWith("gpt-4.1") },
  { rank: 16, test: (id) => id.startsWith("gpt-4o-mini") },
  { rank: 40, test: (id) => id.startsWith("gpt-4o") },
  { rank: 24, test: (id) => /^claude-(?:\d+-)?haiku(?:-|$)/.test(id) },
  { rank: 12, test: (id) => id.startsWith("gpt-4") },
  { rank: 8, test: (id) => id.startsWith("gpt-3.5") },
];

export const EFFORT_LADDER: readonly string[] = ["min", "low", "medium", "high", "xhigh", "max"];

type RankedModel = {
  readonly id: string;
  readonly images: boolean;
};

type RolePick = {
  readonly deep: string | null;
  readonly standard: string | null;
  readonly fast: string | null;
  readonly visual: string | null;
};

export function familyRank(id: string): number {
  return FAMILIES.find((family) => family.test(id))?.rank ?? 0;
}

function versionScore(id: string): number {
  const numbers = [...id.matchAll(/\d+/g)].map((match) => Number(match[0])).slice(0, 3);
  let score = 0;
  let place = 10_000;
  for (const value of numbers) {
    score += Math.min(value, 99) * place;
    place = Math.floor(place / 100);
  }
  if (/(?:^|-)(?:mini|nano|flash|lite)(?:-|$)/.test(id)) score -= 500_000;
  return score;
}

export function strengthOf(id: string): number {
  return familyRank(id) * 1_000_000 + versionScore(id);
}

export function closestEffort(levels: readonly string[], wanted = "medium"): string | null {
  if (levels.length === 0) return null;
  if (levels.includes(wanted)) return wanted;
  const target = EFFORT_LADDER.indexOf(wanted);
  const indexed = levels
    .map((level) => ({ level, index: EFFORT_LADDER.indexOf(level) }))
    .filter((item) => item.index >= 0);
  if (indexed.length === 0) return levels[Math.floor((levels.length - 1) / 2)] ?? null;
  indexed.sort((left, right) => Math.abs(left.index - target) - Math.abs(right.index - target) || left.index - right.index);
  return indexed[0]?.level ?? null;
}

export function pickRoles(models: readonly RankedModel[]): RolePick {
  if (models.length === 0) return { deep: null, standard: null, fast: null, visual: null };
  const bestByFamily = new Map<number, string>();
  for (const model of models) {
    const rank = familyRank(model.id);
    const current = bestByFamily.get(rank);
    if (current === undefined || strengthOf(model.id) > strengthOf(current)) bestByFamily.set(rank, model.id);
  }
  const families = [...bestByFamily.entries()].sort((left, right) => right[0] - left[0] || left[1].localeCompare(right[1]));
  const strongest = families[0]?.[1] ?? null;
  const mid = families[Math.floor((families.length - 1) / 2)]?.[1] ?? strongest;
  const lightest = families[families.length - 1]?.[1] ?? strongest;
  const visual = models
    .filter((model) => model.images)
    .map((model) => model.id)
    .sort((left, right) => strengthOf(right) - strengthOf(left) || left.localeCompare(right))[0] ?? null;
  return { deep: strongest, standard: mid, fast: lightest, visual };
}
