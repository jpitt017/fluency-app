import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../../', import.meta.url);

// The production TypeScript uses extensionless relative imports and "@/lib/…",
// as Next does.
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/lib/')) {
    const url = new URL(specifier.slice(2), ROOT);
    return nextResolve(existsSync(fileURLToPath(url)) ? url.href : `${url.href}.ts`, context);
  }
  if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
    const url = new URL(specifier, context.parentURL);
    if (existsSync(fileURLToPath(url) + '.ts')) return nextResolve(`${specifier}.ts`, context);
  }
  return nextResolve(specifier, context);
}
