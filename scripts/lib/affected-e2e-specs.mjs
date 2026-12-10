import path from 'node:path';

/**
 * Choose the Playwright specs a pull request can affect.
 *
 * Each job-local E2E stack contains shared schema and global fixtures, so
 * parallel shards inside one run would reset state another shard is using. PRs therefore run the specs
 * whose dependency graph contains a changed file, while pushes to main, the
 * nightly schedule and manual dispatches always run the whole suite.
 *
 * The graph starts at each spec, follows relative and `@/` imports, then adds
 * the App Router entry files for every URL the spec (or its helpers) visits.
 * A change that cannot be attributed to any spec fails safe to the full suite.
 */

export const FULL_SUITE_PREFIXES = [
  'supabase-b1-b2/migrations/',
  'supabase-b1-b2/content/',
  'tests/e2e/helpers/',
  'tests/fixtures/',
  'public/',
];

export const FULL_SUITE_FILES = new Set([
  'package.json',
  'package-lock.json',
  'playwright.config.mjs',
  'playwright-rollout.config.mjs',
  'playwright-deletion-fence.config.mjs',
  'next.config.ts',
  'next-env.d.ts',
  'tsconfig.json',
  'eslint.config.mjs',
  'postcss.config.mjs',
  'vercel.json',
  'src/proxy.ts',
  'src/middleware.ts',
]);

export const IGNORED_PREFIXES = [
  '.github/',
  'docs/',
  'tests/unit/',
  'supabase-b1-b2/scripts/',
];

// CI-only files may be imported by a spec (test helpers), in which case the
// dependency graph selects it. When they are not imported they must not force
// the full suite: a workflow or cleanup-script change does not alter the app.
export const CI_ONLY_PREFIXES = ['.github/', 'scripts/'];

export const IGNORED_FILES = new Set([
  '.gitignore',
  '.gitattributes',
  '.vercelignore',
  'AGENTS.md',
  'README.md',
]);

const ENTRY_BASENAME = /^(?:page|route|layout|template|error|loading|not-found|default)\.(?:[cm]?[jt]sx?)$/;
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '.jsx', '.json', '.css'];

const posix = (value) => value.split(path.sep).join('/').replace(/^\.\//, '');

export function isE2ESpec(file) {
  return /^tests\/e2e\/[^/]+\.spec\.mjs$/.test(file);
}

function isIgnored(file) {
  if (IGNORED_FILES.has(file)) return true;
  if (file.endsWith('.md')) return true;
  return IGNORED_PREFIXES.some((prefix) => file.startsWith(prefix));
}

function isFullSuiteTrigger(file) {
  if (FULL_SUITE_FILES.has(file)) return true;
  return FULL_SUITE_PREFIXES.some((prefix) => file.startsWith(prefix));
}

export function extractImportSpecifiers(code) {
  const specifiers = new Set();
  const patterns = [
    /(?:^|[\s;])import\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm,
    /(?:^|[\s;])export\s+[^'";]*?\s+from\s+['"]([^'"]+)['"]/gm,
    /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) specifiers.add(match[1]);
  }
  return [...specifiers];
}

export function extractRouteUrls(code) {
  const urls = new Set();
  const patterns = [
    /['"](\/[^'"\s]*)['"]/g,
    /`(\/[^`]*)`/g,
  ];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) {
      let url = match[1];
      if (url.startsWith('//')) continue;
      url = url.split('#')[0].split('?')[0];
      if (!url.startsWith('/')) continue;
      // Template interpolation stands for one dynamic segment.
      url = url.replace(/\$\{[^}]+\}/g, '[^/]+');
      urls.add(url);
    }
  }
  return [...urls];
}

function routePathForAppFile(file) {
  if (!file.startsWith('src/app/')) return null;
  const base = path.posix.basename(file);
  if (!ENTRY_BASENAME.test(base)) return null;
  const relativeDir = path.posix.dirname(file.slice('src/app/'.length));
  const segments = relativeDir === '.'
    ? []
    : relativeDir.split('/').filter((segment) => segment && !/^\(.*\)$/.test(segment));
  return `/${segments.join('/')}`.replace(/\/$/, '') || '/';
}

function routePattern(routePath) {
  if (routePath === '/') return /^\/?$/;
  const source = routePath
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      if (/^\[\[?\.\.\..*\]\]?$/.test(segment)) return '.+';
      if (/^\[.*\]$/.test(segment)) return '[^/]+';
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return new RegExp(`^/${source}/?$`);
}

function canonicalRoute(value) {
  return value
    .split('#')[0]
    .split('?')[0]
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      if (segment === '[^/]+' || segment === '*' || /^\[.*\]$/.test(segment)) return ':param';
      return segment;
    })
    .join('/');
}

/**
 * Build a route table from the App Router files. Each page/route entry also
 * carries the layouts/templates/error boundaries in its directory and every
 * ancestor directory, because those files render for the route too.
 */
export function buildRouteTable(appFiles) {
  const files = appFiles.map(posix);
  const routeDirs = new Map();
  const specialByDir = new Map();

  for (const file of files) {
    const routePath = routePathForAppFile(file);
    if (!routePath) continue;
    const base = path.posix.basename(file);
    if (/^(?:page|route)\./.test(base)) routeDirs.set(routePath, path.posix.dirname(file));
    const dir = path.posix.dirname(file);
    if (!specialByDir.has(dir)) specialByDir.set(dir, []);
    specialByDir.get(dir).push(file);
  }

  const table = [];
  for (const [routePath, routeDir] of routeDirs) {
    const isApi = routePath === '/api' || routePath.startsWith('/api/');
    const entryFiles = new Set();
    for (const file of files) {
      if (routePathForAppFile(file) !== routePath) continue;
      const base = path.posix.basename(file);
      if (/^(?:page|route)\./.test(base)) entryFiles.add(file);
    }
    if (!isApi) {
      // Add layouts/templates/error boundaries from the route directory and
      // every ancestor up to src/app.
      const dirs = [];
      let dir = routeDir;
      while (dir.startsWith('src/app')) {
        dirs.push(dir);
        if (dir === 'src/app') break;
        dir = path.posix.dirname(dir);
      }
      for (const ancestor of dirs) {
        for (const file of specialByDir.get(ancestor) ?? []) {
          if (!/^(?:page|route)\./.test(path.posix.basename(file))) entryFiles.add(file);
        }
      }
    }
    table.push({ routePath, pattern: routePattern(routePath), canonical: canonicalRoute(routePath), files: [...entryFiles] });
  }
  return table;
}

function resolveImport(specifier, fromFile, fileExists) {
  let base;
  if (specifier.startsWith('@/')) base = specifier.slice(2);
  else if (specifier.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  else return null;

  const candidates = [base];
  if (base.endsWith('.js')) candidates.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), base.replace(/\.js$/, '.mjs'));
  for (const extension of SOURCE_EXTENSIONS) candidates.push(`${base}${extension}`);
  for (const extension of SOURCE_EXTENSIONS) candidates.push(`${base}/index${extension}`);
  for (const candidate of candidates) {
    if (fileExists(candidate)) return candidate;
  }
  return null;
}

export function collectImportGraph(entryFiles, { readFile, fileExists }) {
  const seen = new Set();
  const queue = [...entryFiles];
  while (queue.length) {
    const file = queue.shift();
    if (!file || seen.has(file)) continue;
    seen.add(file);
    let code;
    try {
      code = readFile(file);
    } catch {
      continue;
    }
    for (const specifier of extractImportSpecifiers(code)) {
      const resolved = resolveImport(specifier, file, fileExists);
      if (resolved && !seen.has(resolved)) queue.push(resolved);
    }
  }
  return seen;
}

function matchingRouteFiles(url, routeTable) {
  const files = new Set();
  const canonical = canonicalRoute(url);
  for (const route of routeTable) {
    if (route.pattern.test(url) || (canonical && route.canonical === canonical)) {
      for (const file of route.files) files.add(file);
    }
  }
  return files;
}

/**
 * @returns {{ full: boolean, specs: string[], reason: string, matched: string[] }}
 */
export function selectAffectedE2ESpecs({
  changedFiles,
  specFiles,
  appFiles,
  readFile,
  fileExists,
}) {
  const changed = [...new Set(changedFiles.map(posix))].filter(Boolean);
  const specs = [...new Set(specFiles.map(posix))].sort();
  if (changed.length === 0) return { full: false, specs: [], reason: 'no changed files', matched: [] };

  for (const file of changed) {
    if (isFullSuiteTrigger(file)) {
      return { full: true, specs, reason: `shared E2E/runtime file changed: ${file}`, matched: [] };
    }
  }

  const changedSpecs = new Set(changed.filter(isE2ESpec));
  const relevant = changed.filter((file) => !isE2ESpec(file) && !isIgnored(file));
  if (relevant.length === 0) {
    return {
      full: false,
      specs: specs.filter((spec) => changedSpecs.has(spec)),
      reason: 'only specs/ignored files changed',
      matched: [],
    };
  }

  const routeTable = buildRouteTable(appFiles);
  const selected = new Set();
  const matchedRelevant = new Set();

  for (const spec of specs) {
    const graph = collectImportGraph([spec], { readFile, fileExists });
    const routeFiles = new Set();
    for (const file of graph) {
      let code;
      try {
        code = readFile(file);
      } catch {
        continue;
      }
      for (const url of extractRouteUrls(code)) {
        for (const routeFile of matchingRouteFiles(url, routeTable)) routeFiles.add(routeFile);
      }
    }
    for (const routeFile of routeFiles) {
      for (const file of collectImportGraph([routeFile], { readFile, fileExists })) graph.add(file);
    }

    if (changedSpecs.has(spec)) selected.add(spec);
    for (const file of relevant) {
      if (graph.has(file)) {
        selected.add(spec);
        matchedRelevant.add(file);
      }
    }
  }

  const unmatched = relevant.filter((file) => !matchedRelevant.has(file));
  const appUnmatched = unmatched.filter(
    (file) => !CI_ONLY_PREFIXES.some((prefix) => file.startsWith(prefix)),
  );
  if (appUnmatched.length) {
    return {
      full: true,
      specs,
      reason: `changed file is not in any E2E dependency graph: ${appUnmatched.join(', ')}`,
      matched: [...matchedRelevant],
    };
  }

  return {
    full: false,
    specs: specs.filter((spec) => selected.has(spec)),
    reason: 'dependency-graph selection',
    matched: [...matchedRelevant],
  };
}

export function deletionFenceRelevant(changedFiles) {
  return changedFiles.some((file) => /(?:^|\/)(?:deletion|delete-|retryable|week-speaking|speaking-feedback|speaking-part3|part3|account\/delete-data|cron\/deletion)/.test(file));
}