const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const {
  brotliCompressSync,
  constants: zlibConstants,
} = require('node:zlib');

const localeFilter = /[\\/]src[\\/]i18n[\\/]locales[\\/][^\\/]+\.json$/;
const sqlWasmFilter = /[\\/]node_modules[\\/]sql\.js[\\/]dist[\\/]sql-wasm\.wasm$/;
const localeCatalogSpecifier = 'claudian:compressed-locale-catalog';
const localeCatalogNamespace = 'compressed-locale-catalog';

function compress(contents, mode) {
  return brotliCompressSync(contents, {
    params: {
      [zlibConstants.BROTLI_PARAM_MODE]: mode,
      [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
    },
  }).toString('base64');
}

function decodeExpression(base64) {
  return `brotliDecompressSync(Buffer.from(${JSON.stringify(base64)}, "base64"))`;
}

function createCompressedStaticAssetsPlugin({ root = process.cwd() } = {}) {
  const localeDirectory = path.join(root, 'src', 'i18n', 'locales');

  return {
    name: 'compressed-static-assets',
    setup(build) {
      build.onResolve({ filter: /^claudian:compressed-locale-catalog$/ }, () => ({
        namespace: localeCatalogNamespace,
        path: 'all',
      }));

      build.onLoad({ filter: /.*/, namespace: localeCatalogNamespace }, () => {
        const catalog = Object.fromEntries(
          readdirSync(localeDirectory)
            .filter(fileName => fileName.endsWith('.json'))
            .sort()
            .map(fileName => [
              path.basename(fileName, '.json'),
              compress(
                Buffer.from(JSON.stringify(JSON.parse(readFileSync(path.join(localeDirectory, fileName), 'utf8')))),
                zlibConstants.BROTLI_MODE_TEXT,
              ),
            ]),
        );
        // Keep one catalog in the bundle, but inflate only dictionaries actually used.
        return {
          contents: [
            'import { brotliDecompressSync } from "node:zlib";',
            `const compressedCatalog = ${JSON.stringify(catalog)};`,
            'export function loadCompressedLocale(locale) {',
            '  const encoded = compressedCatalog[locale];',
            '  if (typeof encoded !== "string") throw new Error(`Unsupported compressed locale: ${locale}`);',
            '  return JSON.parse(brotliDecompressSync(Buffer.from(encoded, "base64")).toString("utf8"));',
            '}',
          ].join('\n'),
          loader: 'js',
        };
      });

      build.onLoad({ filter: sqlWasmFilter }, (args) => {
        const base64 = compress(
          readFileSync(args.path),
          zlibConstants.BROTLI_MODE_GENERIC,
        );
        return {
          contents: [
            'import { brotliDecompressSync } from "node:zlib";',
            `const wasmBinary = ${decodeExpression(base64)};`,
            'export default wasmBinary;',
          ].join('\n'),
          loader: 'js',
        };
      });

      build.onLoad({ filter: localeFilter }, (args) => {
        const dictionary = JSON.parse(readFileSync(args.path, 'utf8'));
        const exportNames = Object.keys(dictionary);
        if (!exportNames.every(name => /^[$A-Z_a-z][$\w]*$/.test(name))) {
          throw new Error(`Locale ${args.path} has a top-level key that cannot be exported`);
        }
        const locale = path.basename(args.path, '.json');
        return {
          contents: [
            `import { loadCompressedLocale } from ${JSON.stringify(localeCatalogSpecifier)};`,
            `const dictionary = loadCompressedLocale(${JSON.stringify(locale)});`,
            ...exportNames.map(name => `const ${name} = dictionary.${name};`),
            `export { ${exportNames.join(', ')} };`,
            'export default dictionary;',
          ].join('\n'),
          loader: 'js',
        };
      });
    },
  };
}

module.exports = { createCompressedStaticAssetsPlugin };
