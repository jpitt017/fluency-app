import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { COVERAGE_EXCLUDED_TABLES, USER_TABLES, ownerColumn } from '../../scripts/lib/test-user.mjs';

const MIGRATIONS = 'supabase-b1-b2/migrations';

function migrationSql() {
  return readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => readFileSync(path.join(MIGRATIONS, name), 'utf8'));
}

/**
 * Public BASE tables that own learner rows: a `user_id` column, or (since 0101)
 * an `owner_id` one. `teacher_feedback` is written by a teacher and owned by a
 * learner, so `user_id` would be the wrong person.
 */
function publicUserIdTables(sqlFiles) {
  const tables = new Set();
  const startRe = /create table (?:if not exists )?public\.([a-z][a-z0-9_]*)\s*\(/gi;
  for (const sql of sqlFiles) {
    let match;
    while ((match = startRe.exec(sql))) {
      const name = match[1];
      let depth = 0;
      let end = match.index + match[0].length - 1;
      for (; end < sql.length; end += 1) {
        if (sql[end] === '(') depth += 1;
        else if (sql[end] === ')') {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      if (/\b(user_id|owner_id)\b/.test(sql.slice(match.index, end + 1))) tables.add(name);
    }
  }
  return tables;
}

function deleteMyLearningDataSource(sqlFiles) {
  const chunks = [];
  for (const sql of sqlFiles) {
    const start = sql.search(/create or replace function public\.delete_my_learning_data\s*\(/i);
    if (start >= 0) {
      const rest = sql.slice(start);
      const end = rest.search(/\n\$\$;/);
      chunks.push(end >= 0 ? rest.slice(0, end) : rest);
    } else if (/delete_my_learning_data/.test(sql)) {
      chunks.push(sql);
    }
  }
  return chunks.join('\n');
}

function rpcCovers(source, table) {
  return source.includes(`public.${table}`) || source.includes(`'${table}'`);
}

test('USER_TABLES matches every public user_id table the coverage check would see, both ways', () => {
  const sqlFiles = migrationSql();
  const schema = publicUserIdTables(sqlFiles);
  const coverage = [...schema].filter((table) => !COVERAGE_EXCLUDED_TABLES.includes(table)).sort();
  const reset = USER_TABLES.filter((table) => !COVERAGE_EXCLUDED_TABLES.includes(table)).sort();

  assert.deepEqual(
    [...USER_TABLES].sort(),
    [...schema].sort(),
    `USER_TABLES extra: ${USER_TABLES.filter((table) => !schema.has(table)).join(', ') || 'none'}; `
    + `schema extra: ${[...schema].filter((table) => !USER_TABLES.includes(table)).join(', ') || 'none'}`,
  );
  assert.deepEqual(reset, coverage);

  const rpc = deleteMyLearningDataSource(sqlFiles);
  const uncovered = coverage.filter((table) => !rpcCovers(rpc, table));
  assert.deepEqual(uncovered, [], `delete_my_learning_data() does not mention ${uncovered.join(', ')}`);
  const extraRpc = [...new Set([...rpc.matchAll(/public\.([a-z][a-z0-9_]*)/gi)].map((match) => match[1]))]
    .filter((table) => schema.has(table) && !USER_TABLES.includes(table));
  assert.deepEqual(extraRpc, [], `delete_my_learning_data() names owner tables missing from USER_TABLES: ${extraRpc.join(', ')}`);
});

test('a learner-owned table with an owner_id column is reset and verified by that column', () => {
  // 0101: teacher_feedback records the learner in owner_id and the teacher in
  // teacher_id. A reset that filtered on user_id would clear nothing and the
  // borrowed account would keep another test's feedback.
  assert.equal(ownerColumn('teacher_feedback'), 'owner_id');
  assert.equal(ownerColumn('writing_submissions'), 'user_id');
  assert.ok(USER_TABLES.includes('teacher_feedback'));
  const source = readFileSync('scripts/lib/test-user.mjs', 'utf8');
  assert.match(source, /admin\.from\(table\)\.delete\(\)\.in\(ownerColumn\(table\), chunk\)/);
  assert.match(source, /admin\.from\(table\)\.select\(column\)\.in\(column, chunk\)\.limit\(1\)/);
  assert.doesNotMatch(source, /\.from\(table\)\.delete\(\)\.in\('user_id'/);
});
