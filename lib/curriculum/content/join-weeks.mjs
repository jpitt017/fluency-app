/**
 * Joins the course files of all week groups (Weeks 1–4, later Weeks 5–8, …) into
 * one. Each kind of content has its own loader in this folder, and app code reads
 * the loader, never a course file. To add a week group, add its file to the
 * loader of that kind. Nothing else changes.
 *
 * The loaders hold answers, model texts and weeks in preparation, so browser code
 * must not import them. The browser uses the lists that
 * scripts/build-browser-content.mjs writes. Loading a week does not open it:
 * checkWeekOpen() and canViewWeek() do that.
 */

/** The week of an entry. Sentence items have it only in their id: "V1-S2". */
function weekOf(entry) {
  const week = entry?.week ?? entry?.number ?? Number(/^V(\d+)-/.exec(entry?.id)?.[1]);
  return Number.isInteger(week) ? week : null;
}

const listAt = (content, path) => path.split('.').reduce((value, key) => value?.[key], content);

/** A copy of `content` with another list at `path`; the order of the fields stays. */
function withList(content, [key, ...rest], list) {
  return { ...content, [key]: rest.length ? withList(content[key], rest, list) : list };
}

/**
 * @template {object} T
 * @param {string[]} lists Where the lists of weeks are, such as "reading.weeks".
 * @param {[[string, T], ...[string, object][]]} files [file name, content], in week order.
 * @returns {T} Text that belongs to no week, such as the version, comes from the first file.
 */
export function joinWeekFiles(lists, files) {
  let joined = files[0][1];
  for (const path of lists) {
    const fileOfWeek = new Map();
    const entries = files.flatMap(([file, content]) => {
      const list = listAt(content, path) ?? [];
      for (const entry of list) {
        const week = weekOf(entry);
        if (week === null) throw new Error(`${file}: an entry in "${path}" has no week number.`);
        const other = fileOfWeek.get(week) ?? file;
        if (other !== file) throw new Error(`Week ${week} is in two files: ${other} and ${file} ("${path}"). Keep each week in one file.`);
        fileOfWeek.set(week, file);
      }
      return list;
    });
    joined = withList(joined, path.split('.'), entries);
  }
  return joined;
}
