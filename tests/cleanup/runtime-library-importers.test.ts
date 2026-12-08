import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, importSpecifiers, readSource, walkFiles } from '../support/source-scan.ts';

const LAYER_FRAMEWORKS: ReadonlySet<string> = new Set([
  '@fastify/cors',
  '@fastify/helmet',
  '@fastify/rate-limit',
  '@fastify/swagger',
  '@fastify/swagger-ui',
  'drizzle-orm',
  'fastify',
  'fastify-zod-openapi',
  'mysql2',
  'zod',
  'zod-openapi',
]);

const LIBRARY_IMPORTERS: Readonly<Record<string, readonly string[]>> = {
  '@aws-sdk/client-s3': [
    'src/modules/auth/adapters/storage/profile-photo-storage.s3.ts',
    'src/modules/contracts/adapters/storage/document-storage.s3.ts',
    'src/modules/financial/adapters/storage/source-file-storage.s3.ts',
    'src/modules/financial/adapters/van/van-storage.s3.ts',
    'src/modules/programs/adapters/storage/logo-storage.s3.ts',
  ],
  '@aws-sdk/s3-request-presigner': [
    'src/modules/contracts/adapters/storage/document-storage.s3.ts',
  ],
  'fast-xml-parser': ['src/modules/financial/adapters/document-reader/xml-document.fast-xml.ts'],
  'fast-xml-validator': ['src/modules/financial/adapters/document-reader/xml-document.fast-xml.ts'],
  'hash-wasm': ['src/modules/auth/adapters/crypto/password-hasher.argon2.ts'],
  jose: [
    'src/modules/auth/adapters/crypto/token-issuer.es256.ts',
    'src/modules/auth/adapters/http/composition.ts',
    'src/modules/auth/adapters/http/jwt-key-config.ts',
  ],
  nodemailer: ['src/modules/notifications/adapters/email/nodemailer.ts'],
  resend: ['src/modules/notifications/adapters/email/resend.ts'],
  unpdf: [
    'src/modules/financial/adapters/document-reader/unpdf-reader.ts',
    'src/modules/financial/adapters/statement-parsers/bank-statement-parser.ts',
  ],
};

type Manifest = Readonly<{ dependencies?: Readonly<Record<string, string>> }>;

const runtimeDependencies = (): readonly string[] => {
  const manifest = JSON.parse(readSource('package.json')) as Manifest;
  return Object.keys(manifest.dependencies ?? {}).toSorted();
};

const importsLibrary = (specifier: string, library: string): boolean =>
  specifier === library || specifier.startsWith(`${library}/`);

const sourceFiles = walkFiles(join(PROJECT_ROOT, 'src'), { ext: '.ts' });

const importersOf = (library: string): readonly string[] =>
  sourceFiles
    .filter((file) => importSpecifiers(file).some((spec) => importsLibrary(spec, library)))
    .toSorted();

describe('RUNTIME-LIBRARY-IMPORTERS — biblioteca de runtime só entra pelos importadores registrados', () => {
  it('toda dependência de runtime é framework da camada ou tem os importadores registrados', () => {
    const unclassified = runtimeDependencies().filter(
      (dep) => !LAYER_FRAMEWORKS.has(dep) && !(dep in LIBRARY_IMPORTERS),
    );
    assert.deepEqual(
      unclassified,
      [],
      'Dependência de runtime nova: registre em LIBRARY_IMPORTERS o arquivo que a importa, que ' +
        'deve ser o serviço atrás de uma abstração nossa. O resto do código chama a abstração.',
    );
  });

  it('nenhuma biblioteca registrada saiu do package.json sem sair do registro', () => {
    const declared = new Set(runtimeDependencies());
    const stale = Object.keys(LIBRARY_IMPORTERS).filter((library) => !declared.has(library));
    assert.deepEqual(stale, []);
  });

  for (const [library, registered] of Object.entries(LIBRARY_IMPORTERS)) {
    it(`${library} só é importada pelos arquivos registrados`, () => {
      assert.deepEqual(
        importersOf(library),
        registered.toSorted(),
        `Importador novo de ${library}: chame a abstração que já existe em vez de importar a ` +
          'biblioteca, ou mova o uso para o arquivo registrado.',
      );
    });
  }

  it('contraprova: o detector acha importação por subcaminho e ignora nome parecido', () => {
    assert.equal(importsLibrary('jose/errors', 'jose'), true);
    assert.equal(importsLibrary('jose', 'jose'), true);
    assert.equal(importsLibrary('josefina', 'jose'), false);
  });
});
