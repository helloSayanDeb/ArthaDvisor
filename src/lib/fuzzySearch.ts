function compactAlphaNum(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function diceBigramScore(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0;
  const aBigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    aBigrams.set(bg, (aBigrams.get(bg) ?? 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = aBigrams.get(bg) ?? 0;
    if (count > 0) {
      matches++;
      aBigrams.set(bg, count - 1);
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

function subsequenceScore(needle: string, haystack: string): number {
  if (!needle || !haystack || needle.length > haystack.length) return 0;
  let ni = 0;
  let consecutive = 0;
  let maxConsecutive = 0;
  let firstMatchIdx = -1;

  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) {
      if (firstMatchIdx === -1) firstMatchIdx = hi;
      ni++;
      consecutive++;
      if (consecutive > maxConsecutive) maxConsecutive = consecutive;
    } else {
      consecutive = 0;
    }
  }

  if (ni !== needle.length) return 0;
  const density = needle.length / Math.max(1, haystack.length);
  const startBonus = firstMatchIdx === 0 ? 15 : 0;
  return 25 + maxConsecutive * 6 + density * 20 + startBonus;
}

/**
 * Scores a query against an ordered list of text fields (`[primaryLabel, category, keywords]`).
 * Returns `0` when the item does not match.
 */
export function fuzzyScoreFields(query: string, fields: string[]): number {
  const qRaw = query.trim().toLowerCase();
  if (!qRaw) return 1;

  const qCompact = compactAlphaNum(qRaw);
  const qTokens = qRaw.split(/\s+/).filter(Boolean);
  const joined = fields.join(' ').toLowerCase();
  const joinedCompact = compactAlphaNum(joined);

  let best = 0;

  fields.forEach((field, fieldIdx) => {
    const text = field.toLowerCase();
    const fieldWeight = fieldIdx === 0 ? 1.4 : fieldIdx === 1 ? 1.0 : 0.85;
    const compactText = compactAlphaNum(text);

    if (text === qRaw) {
      best = Math.max(best, 1000 * fieldWeight);
    } else if (text.startsWith(qRaw)) {
      best = Math.max(best, 700 * fieldWeight);
    } else if (text.includes(qRaw)) {
      best = Math.max(best, 480 * fieldWeight);
    }

    if (qCompact.length >= 2 && compactText.includes(qCompact)) {
      best = Math.max(best, 440 * fieldWeight);
    }
  });

  if (qCompact.length >= 2 && joinedCompact.includes(qCompact)) {
    best = Math.max(best, 360);
  }

  // Multi-token check: e.g. "roll ret" -> "rolling" & "returns" across all fields
  if (qTokens.length > 0) {
    const words = joined.split(/[^a-z0-9]+/).filter(Boolean);
    let tokenMatchedCount = 0;
    let tokenScore = 0;

    for (const tok of qTokens) {
      const tokCompact = compactAlphaNum(tok);
      let tokBest = 0;

      for (const word of words) {
        if (word === tok) {
          tokBest = Math.max(tokBest, 160);
        } else if (word.startsWith(tok)) {
          tokBest = Math.max(tokBest, 125);
        } else if (word.includes(tok)) {
          tokBest = Math.max(tokBest, 90);
        } else if (tokCompact.length >= 3) {
          const sub = subsequenceScore(tokCompact, word);
          if (sub > 0 && word.length <= tokCompact.length * 3) {
            tokBest = Math.max(tokBest, sub);
          }
          const dice = diceBigramScore(tokCompact, word);
          if (dice >= 0.52) {
            tokBest = Math.max(tokBest, dice * 80);
          }
        }
      }

      if (tokBest === 0 && tokCompact.length >= 2 && joinedCompact.includes(tokCompact)) {
        tokBest = 75;
      }

      if (tokBest > 0) {
        tokenMatchedCount++;
        tokenScore += tokBest;
      }
    }

    if (tokenMatchedCount === qTokens.length) {
      best = Math.max(best, tokenScore + (qTokens.length > 1 ? 80 : 0));
    }
  }

  // Single-string compact subsequence fallback for abbreviations like "xray" or "mdd"
  if (best === 0 && qCompact.length >= 3) {
    const primaryWords = (fields[0] ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    for (const w of primaryWords) {
      const sub = subsequenceScore(qCompact, w);
      if (sub > 0 && w.length <= qCompact.length * 3) {
        best = Math.max(best, sub);
      }
      const dice = diceBigramScore(qCompact, w);
      if (dice >= 0.55) {
        best = Math.max(best, dice * 85);
      }
    }
    const initials = primaryWords.map((w) => w[0]).join('');
    if (initials.includes(qCompact)) {
      best = Math.max(best, 140);
    }
  }

  return best;
}

export function fuzzyFilterSort<T>(
  items: readonly T[],
  query: string,
  getFields: (item: T) => string[],
): T[] {
  const q = query.trim();
  if (!q) return [...items];

  const scored: Array<{ item: T; score: number; index: number }> = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const score = fuzzyScoreFields(q, getFields(item));
    if (score > 0) {
      scored.push({ item, score, index: i });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  return scored.map((s) => s.item);
}
