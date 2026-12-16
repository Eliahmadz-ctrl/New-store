// Existing catalogues may contain duplicate names. Preserve those counts while
// preventing new duplicates (including case and surrounding whitespace).
export function variantNamesAllowed(variants: readonly { color: string }[], previous?: unknown): boolean {
  const counts = (items: unknown) => {
    const result = new Map<string, number>();
    if (Array.isArray(items)) for (const item of items) {
      if (item && typeof item === "object" && typeof item.color === "string") {
        const name = item.color.trim().toLowerCase();
        if (name) result.set(name, (result.get(name) || 0) + 1);
      }
    }
    return result;
  };
  const oldCounts = counts(previous);
  return [...counts(variants)].every(([name, count]) => count <= Math.max(1, oldCounts.get(name) || 0));
}
