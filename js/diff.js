// A simple word-level comparison for the conflict review panel.
//
// A word is marked "changed" when it does not appear anywhere in the other
// version. It is not a full diff algorithm, but it is easy to follow and good
// enough to highlight what each side typed in a short block.

function splitWords(text) {
  return text.split(/\s+/).filter((word) => word.length > 0);
}

export function diffWords(leftText, rightText) {
  const leftWords = splitWords(leftText);
  const rightWords = splitWords(rightText);
  return {
    left: leftWords.map((word) => ({ word, changed: !rightWords.includes(word) })),
    right: rightWords.map((word) => ({ word, changed: !leftWords.includes(word) })),
  };
}

export function plainWords(text) {
  return splitWords(text).map((word) => ({ word, changed: false }));
}
