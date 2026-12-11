import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The production TypeScript uses extensionless relative imports, as Next does.
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
    const url = new URL(specifier, context.parentURL);
    if (existsSync(fileURLToPath(url) + '.ts')) return nextResolve(`${specifier}.ts`, context);
  }
  return nextResolve(specifier, context);
}
