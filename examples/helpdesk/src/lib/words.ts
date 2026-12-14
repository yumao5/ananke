const segmenter = new Intl.Segmenter("en", { granularity: "word" });

/** The different words of a text, for the search. Also splits languages that have no spaces. */
export function words(text: string): string[] {
  const segments = segmenter.segment(text.normalize("NFKC").toLowerCase());
  const found = new Set<string>();
  for (const { segment, isWordLike } of segments) if (isWordLike === true) found.add(segment);
  return [...found];
}
