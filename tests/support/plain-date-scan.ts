import { childOf, childrenOf, nameOf, typeAssertions, walk } from './estree.ts';
import type { EsNode, EsSource } from './estree.ts';

/** Especificador de import que aponta para o módulo do VO, por alias `#src` ou caminho relativo. */
const PLAIN_DATE_SPECIFIER = /(^|\/)plain-date(\.ts)?$/;

/** Nomes locais que denotam o tipo `PlainDate` e nomes locais do namespace do módulo. */
type PlainDateNames = Readonly<{ types: ReadonlySet<string>; namespaces: ReadonlySet<string> }>;

const collectImports = (source: EsSource, types: Set<string>, namespaces: Set<string>): void => {
  walk(source, source.program, (n) => {
    if (n.type === 'ImportSpecifier') {
      if (nameOf(childOf(n, 'imported')) === 'PlainDate') types.add(nameOf(childOf(n, 'local')));
      return;
    }
    if (n.type !== 'ImportDeclaration') return;
    if (!PLAIN_DATE_SPECIFIER.test(nameOf(childOf(n, 'source')))) return;
    for (const specifier of childrenOf(n, 'specifiers')) {
      if (specifier.type === 'ImportNamespaceSpecifier') {
        namespaces.add(nameOf(childOf(specifier, 'local')));
      }
    }
  });
};

const hasPlainDateBrandArgument = (ref: EsNode): boolean =>
  childrenOf(childOf(ref, 'typeArguments'), 'params').some(
    (arg) => arg.type === 'TSLiteralType' && nameOf(childOf(arg, 'literal')) === 'PlainDate',
  );

const denotesPlainDate = (type: EsNode, names: PlainDateNames): boolean => {
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
    return childrenOf(type, 'types').some((member) => denotesPlainDate(member, names));
  }
  const typeName = childOf(type, 'typeName');
  if (type.type !== 'TSTypeReference' || typeName === undefined) return false;
  if (hasPlainDateBrandArgument(type)) return true;
  if (typeName.type === 'Identifier') return names.types.has(nameOf(typeName));
  return (
    typeName.type === 'TSQualifiedName' &&
    nameOf(childOf(typeName, 'right')) === 'PlainDate' &&
    names.namespaces.has(nameOf(childOf(typeName, 'left')))
  );
};

const collectAliases = (source: EsSource, types: Set<string>, namespaces: Set<string>): void => {
  const aliases: Readonly<{ name: string; type: EsNode }>[] = [];
  walk(source, source.program, (n) => {
    const type = n.type === 'TSTypeAliasDeclaration' ? childOf(n, 'typeAnnotation') : undefined;
    if (type !== undefined) aliases.push({ name: nameOf(childOf(n, 'id')), type });
  });
  let grew = true;
  while (grew) {
    const found = aliases.filter(
      (a) => !types.has(a.name) && denotesPlainDate(a.type, { types, namespaces }),
    );
    for (const a of found) types.add(a.name);
    grew = found.length > 0;
  }
};

/**
 * Linhas em que uma asserção de tipo tem como alvo o tipo `PlainDate`: pelo nome, por alias de
 * import ou de `type`, por `Namespace.PlainDate` do módulo do VO, por `Brand<…, 'PlainDate'>` ou por
 * união e interseção que contenha um desses.
 *
 * @param source - Arquivo a varrer.
 * @returns As linhas, em ordem, uma por asserção.
 * @see tests/cleanup/plain-date-no-cast.test.ts
 */
export const findPlainDateCasts = (source: EsSource): readonly number[] => {
  const types = new Set<string>(['PlainDate']);
  const namespaces = new Set<string>();
  collectImports(source, types, namespaces);
  collectAliases(source, types, namespaces);
  return typeAssertions(source)
    .filter(({ target }) => denotesPlainDate(target, { types, namespaces }))
    .map(({ line }) => line);
};
