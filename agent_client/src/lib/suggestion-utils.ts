function normalizeSuggestionText(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];

  const parsedJson = tryParseJson(trimmed);
  if (parsedJson !== undefined && parsedJson !== trimmed) {
    const parsedSuggestions = collectSuggestions(parsedJson);
    if (parsedSuggestions.length > 0) {
      return parsedSuggestions;
    }
  }

  const withoutBrackets = trimmed.replace(/^\[/, "").replace(/\]$/, "").trim();
  const splitParts = withoutBrackets
    .split(/",\s*"|',\s*'|",\s*|',\s*|\?\s*,\s*"|\?\s*,\s*'|\?\s*,\s*/g)
    .map((part) => part.trim().replace(/^["']+|["']+$/g, ""))
    .map((part) => (part && !/[?។៕៖]$/.test(part) ? `${part}?` : part))
    .filter((part) => part.length > 0);

  if (splitParts.length > 1) {
    return splitParts;
  }

  const normalizedLine = trimmed.replace(/^["']+|["']+$/g, "");
  const bulletLines = normalizedLine
    .split(/\r?\n/g)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length > 0);

  if (bulletLines.length > 1) {
    return bulletLines.flatMap((line) => normalizeSuggestionText(line));
  }

  return normalizedLine ? [normalizedLine] : [];
}

function tryParseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function collectSuggestions(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectSuggestions(item));
  }

  if (typeof value === "string") {
    return normalizeSuggestionText(value);
  }

  if (!value || typeof value !== "object") {
    return [];
  }

  const obj = value as Record<string, unknown>;
  const directQuestion = obj.question ?? obj.text ?? obj.title ?? obj.label;
  if (typeof directQuestion === "string") {
    return normalizeSuggestionText(directQuestion);
  }

  const nestedKeys = [
    "suggestions",
    "follow_up_questions",
    "followup_questions",
    "followUpQuestions",
    "questions",
    "items",
    "data",
    "body",
  ] as const;

  for (const key of nestedKeys) {
    const nestedValue = obj[key];
    const nestedSuggestions = collectSuggestions(nestedValue);
    if (nestedSuggestions.length > 0) {
      return nestedSuggestions;
    }
  }

  return [];
}

function dedupeSuggestions(suggestions: string[]): string[] {
  const seen = new Set<string>();
  const deduped: string[] = [];

  for (const suggestion of suggestions) {
    const normalized = suggestion.trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(normalized);
  }

  return deduped;
}

export function extractSuggestions(payload: unknown): string[] | undefined {
  if (!payload || typeof payload !== "object") return undefined;

  const obj = payload as Record<string, any>;
  const rawCandidates = [
    obj.suggestions,
    obj.data?.suggestions,
    obj.body?.suggestions,
    obj.follow_up_questions,
    obj.data?.follow_up_questions,
    obj.body?.follow_up_questions,
    obj.followup_questions,
    obj.data?.followup_questions,
    obj.body?.followup_questions,
    obj.followUpQuestions,
    obj.data?.followUpQuestions,
    obj.body?.followUpQuestions,
  ];

  for (const rawCandidate of rawCandidates) {
    const normalized = dedupeSuggestions(collectSuggestions(rawCandidate));
    if (normalized.length > 0) {
      return normalized;
    }
  }

  return undefined;
}
