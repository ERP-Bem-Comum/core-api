import {
  childOf,
  childrenOf,
  directChildren,
  field,
  nameOf,
  typeAssertions,
  unwrapExport,
  walk,
} from './estree.ts';
import type { EsNode, EsSource } from './estree.ts';

/** Nome dado ao alvo `Brand<…>` escrito direto no cast, que não tem arquivo dono. */
export const INLINE_BRAND = 'Brand<…>';

/** Nome dado ao alvo que é interseção com membro-marcador escrita direto no cast. */
export const INLINE_MARKER = '& { readonly __… }';

/** Tipos brandados que um arquivo declara e os nomes de tipo que cada cast dele alcança. */
export type BrandFacts = Readonly<{
  declared: readonly string[];
  casts: readonly Readonly<{ line: number; targets: readonly string[] }>[];
}>;

const referencedName = (ref: EsNode): string => {
  const typeName = childOf(ref, 'typeName');
  return nameOf(typeName?.type === 'TSQualifiedName' ? childOf(typeName, 'right') : typeName);
};

const isBrandReference = (node: EsNode): boolean =>
  node.type === 'TSTypeReference' && referencedName(node) === 'Brand';

const isReadonlyMarker = (member: EsNode): boolean =>
  member.type === 'TSPropertySignature' &&
  field(member, 'readonly') === true &&
  nameOf(childOf(member, 'key')).startsWith('__');

const isMarkerLiteral = (node: EsNode): boolean =>
  node.type === 'TSTypeLiteral' && childrenOf(node, 'members').some(isReadonlyMarker);

const isBrandDefinition = (type: EsNode): boolean =>
  isBrandReference(type) ||
  (type.type === 'TSIntersectionType' &&
    childrenOf(type, 'types').some((m) => isBrandReference(m) || isMarkerLiteral(m)));

/** Declarações de tipo de um arquivo e os nomes que ele importa, já desfeito o alias. */
type LocalScope = Readonly<{
  brands: readonly string[];
  aliases: ReadonlyMap<string, EsNode>;
  shadowed: ReadonlySet<string>;
  imports: ReadonlyMap<string, string>;
}>;

const localScope = (source: EsSource): LocalScope => {
  const brands: string[] = [];
  const aliases = new Map<string, EsNode>();
  const shadowed = new Set<string>();
  const imports = new Map<string, string>();
  for (const statement of childrenOf(source.program, 'body')) {
    const node = unwrapExport(statement);
    const name = nameOf(childOf(node, 'id'));
    const type = childOf(node, 'typeAnnotation');
    if (node.type === 'TSTypeAliasDeclaration' && type !== undefined) {
      if (isBrandDefinition(type)) brands.push(name);
      else aliases.set(name, type);
    } else if (node.type === 'TSInterfaceDeclaration') {
      shadowed.add(name);
    }
  }
  walk(source, source.program, (n) => {
    if (n.type !== 'ImportSpecifier') return;
    imports.set(nameOf(childOf(n, 'local')), nameOf(childOf(n, 'imported')));
  });
  return { brands, aliases, shadowed, imports };
};

/** Nós de tipo que embrulham outros tipos e cujos filhos o detector percorre. */
const WRAPPER_TYPES: ReadonlySet<string> = new Set([
  'TSArrayType',
  'TSTypeOperator',
  'TSTupleType',
  'TSNamedTupleMember',
  'TSRestType',
  'TSOptionalType',
]);

const targetsOf = (
  source: EsSource,
  type: EsNode,
  scope: LocalScope,
  seen: ReadonlySet<string>,
): readonly string[] => {
  const recurse = (nodes: readonly EsNode[]): readonly string[] =>
    nodes.flatMap((m) => targetsOf(source, m, scope, seen));
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
    const members = childrenOf(type, 'types');
    const inner = recurse(members);
    const marker = type.type === 'TSIntersectionType' && members.some(isMarkerLiteral);
    return marker ? [...inner, INLINE_MARKER] : inner;
  }
  if (WRAPPER_TYPES.has(type.type)) return recurse(directChildren(source, type));
  if (type.type !== 'TSTypeReference') return [];
  if (isBrandReference(type)) return [INLINE_BRAND];
  const fromArguments = recurse(childrenOf(childOf(type, 'typeArguments'), 'params'));
  const name = referencedName(type);
  if (childOf(type, 'typeName')?.type === 'TSQualifiedName') return [name, ...fromArguments];
  if (scope.shadowed.has(name)) return fromArguments;
  const alias = scope.aliases.get(name);
  if (alias === undefined) return [scope.imports.get(name) ?? name, ...fromArguments];
  if (seen.has(name)) return fromArguments;
  return [...targetsOf(source, alias, scope, new Set([...seen, name])), ...fromArguments];
};

/**
 * Lê de um arquivo os tipos brandados que ele declara e o alvo de cada cast.
 *
 * @param source - Arquivo a varrer.
 * @returns Os nomes declarados no nível do módulo e, por cast, os nomes de tipo alcançados.
 * @see tests/cleanup/brand-cast-ownership.test.ts
 */
export const readBrandFacts = (source: EsSource): BrandFacts => {
  const scope = localScope(source);
  return {
    declared: scope.brands,
    casts: typeAssertions(source)
      .map(({ line, target }) => ({ line, targets: targetsOf(source, target, scope, new Set()) }))
      .filter((c) => c.targets.length > 0),
  };
};
