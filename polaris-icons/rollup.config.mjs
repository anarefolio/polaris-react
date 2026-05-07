import {fileURLToPath} from 'node:url';
import * as fs from 'fs';
import * as path from 'path';

import {createFilter} from '@rollup/pluginutils';
import {babel} from '@rollup/plugin-babel';
import virtual from '@rollup/plugin-virtual';
import globby from 'globby';
import jsYaml from 'js-yaml';
import svgr from '@svgr/core';

const convert = svgr.default;

// Windows Fix: Ensure paths use forward slashes for globby and path comparison
const toPosix = (p) => p.replace(/\\/g, '/');
const iconBasePath = fileURLToPath(new URL('./icons', import.meta.url));
const posixBasePath = toPosix(iconBasePath);

const iconPaths = globby.sync(toPosix(path.join(iconBasePath, '*.yml')));

const iconExports = [];
const iconTypes = [];
const iconMetadata = {};
const ommitedKeys = [
  'version',
  'exclusive_use',
  'authors',
  'date_modified',
  'date_added',
];

iconPaths.forEach((filename) => {
  const iconData = jsYaml.load(fs.readFileSync(filename), {
    schema: jsYaml.JSON_SCHEMA,
  });

  ommitedKeys.forEach((key) => delete iconData[key]);

  const exportName = toPosix(filename)
    .replace(`${posixBasePath}/`, '')
    .replace('.yml', '');

  iconMetadata[exportName] = {
    id: exportName,
    ...iconData,
  };
  iconExports.push(
    `export {default as ${exportName}} from '../icons/${exportName}.svg';`,
  );
  iconTypes.push(
    `export declare const ${exportName}: React.FunctionComponent<React.SVGProps<SVGSVGElement>>;`,
  );
});

const entrypointContent = iconExports.join('\n');
const entrypointTypes = iconTypes.join('\n');

const metadataContent = `
const metadata = ${JSON.stringify(iconMetadata, null, 2)};
export default metadata;
`.trim();
const metadataTypes = `export interface Icon {
  id: string;
  name: string;
  description: string;
  keywords: string[];
}

declare const metadata: {
  [iconId: string]: Icon;
};

export default metadata;
`.trim();

const interop = (id) => (id === 'react' ? 'defaultOnly' : 'auto');

function customTypes({fileName, source}) {
  return {
    name: 'custom-types',
    buildEnd() {
      if (source.length === 0) {
        this.warn('source content is empty');
      }

      this.emitFile({type: 'asset', fileName, source});
    },
  };
}

function svgBuild(options = {}) {
  const filter = createFilter(options.include || '**/*.svg', options.exclude);
  const svgs = [];

  return {
    name: 'svgBuild',
    async transform(source, id) {
      if (!filter(id) || id.slice(-4) !== '.svg') {
        return null;
      }

      const svg = fs.readFileSync(id, 'utf8');
      svgs.push({id, svg});

      const svgrState = {filePath: id, caller: {name: 'svgBuild'}};
      const jsCode = await convert(svg, {}, svgrState);

      return {
        code: jsCode,
        ast: {
          type: 'Program',
          sourceType: 'module',
          start: 0,
          end: null,
          body: [],
        },
        map: {mappings: ''},
      };
    },
    buildEnd() {
      svgs.forEach(({id, svg}) => {
        this.emitFile({
          type: 'asset',
          fileName: `svg/${path.basename(id)}`,
          source: svg,
        });
      });
    },
  };
}

/** @type {import('rollup').RollupOptions} */
export default [
  {
    input: 'src/index.ts',
    output: [
      {
        dir: 'dist',
        format: 'cjs',
        interop,
        entryFileNames: '[name].js',
        chunkFileNames: '[name].js',
        manualChunks: (id) => {
          const posixId = toPosix(id);
          if (posixId.startsWith(posixBasePath)) {
            return posixId.replace(`${posixBasePath}/`, 'icons/');
          }
        },
      },
      {
        dir: 'dist',
        format: 'esm',
        interop,
        entryFileNames: '[name].mjs',
        chunkFileNames: '[name].mjs',
        manualChunks: (id) => {
          const posixId = toPosix(id);
          if (posixId.startsWith(posixBasePath)) {
            return posixId.replace(`${posixBasePath}/`, 'icons/');
          }
        },
      },
    ],

    external: ['react'],
    onwarn: (warning, warn) => {
      if (warning.code === 'UNRESOLVED_IMPORT') {
        throw new Error(warning.message);
      }
      warn(warning);
    },
    plugins: [
      virtual({
        'src/index.ts': entrypointContent,
      }),
      svgBuild({include: `${posixBasePath}/*.svg`}),
      babel({
        rootMode: 'upward',
        exclude: 'node_modules/**',
        extensions: ['.js', '.jsx', '.ts', '.tsx', '.svg'],
        envName: 'production',
        babelHelpers: 'bundled',
      }),
      customTypes({fileName: `index.d.ts`, source: entrypointTypes}),
    ],
  },
  {
    input: 'src/metadata.ts',
    output: [
      {
        dir: 'dist',
        format: 'cjs',
        entryFileNames: '[name].js',
        exports: 'default',
      },
      {
        dir: 'dist',
        format: 'esm',
        entryFileNames: '[name].mjs',
      },
    ],
    plugins: [
      virtual({
        'src/metadata.ts': metadataContent,
      }),
      customTypes({fileName: `metadata.d.ts`, source: metadataTypes}),
    ],
  },
];