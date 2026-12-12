/** Only retrieve the selected saved edit; never copy the surrounding work. */
export function selectedFeedbackEdit(kind, row, index) {
  if (!Number.isInteger(index) || index < 0) return null;
  const entries = kind === 'writing' ? row?.corrections : row?.feedback?.wordsToBetter?.changes;
  const item = Array.isArray(entries) ? entries[index] : null;
  const before = kind === 'writing' ? item?.original : item?.before;
  const after = kind === 'writing' ? (item?.corrected_sentence ?? item?.alternative) : item?.after;
  if (typeof before !== 'string' || typeof after !== 'string' || !before.trim() || !after.trim() || before.length > 300 || after.length > 300) return null;
  return { before, after };
}
