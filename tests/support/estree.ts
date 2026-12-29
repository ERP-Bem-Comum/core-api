/** Nó da árvore ESTree que o `bun lint` entrega às regras de plugin. */
export type EsNode = Readonly<{
  type: string;
  start: number;
  end: number;
  parent?: EsNode | null;
}>;

/** Comentário do arquivo, com a posição no texto. */
export type EsComment = Readonly<{ type: string; start: number; end: number }>;

/** Um arquivo aberto pelo `bun lint`: texto, árvore, comentários e chaves de cada tipo de nó. */
export type EsSource = Readonly<{
  text: string;
  program: EsNode;
  comments: readonly EsComment[];
  visitorKeys: Readonly<Record<string, readonly string[]>>;
}>;

const isEsNode = (value: unknown): value is EsNode =>
  typeof value === 'object' && value !== null && typeof Reflect.get(value, 'type') === 'string';

/** Valor bruto de um campo do nó. */
export const field = (node: EsNode | undefined, key: string): unknown =>
  node === undefined ? undefined : Reflect.get(node, key);

/** Nó filho guardado num campo. */
export const childOf = (node: EsNode | undefined, key: string): EsNode | undefined => {
  const value = field(node, key);
  return isEsNode(value) ? value : undefined;
};

/** Nós filhos guardados numa lista. */
export const childrenOf = (node: EsNode | undefined, key: string): readonly EsNode[] => {
  const value = field(node, key);
  return Array.isArray(value) ? value.filter(isEsNode) : [];
};

/** Texto de um identificador ou de um literal de string; vazio para qualquer outro nó. */
export const nameOf = (node: EsNode | undefined): string => {
  const value = field(node, node?.type === 'Identifier' ? 'name' : 'value');
  return typeof value === 'string' ? value : '';
};

/** Filhos diretos de um nó, em qualquer campo. */
export const directChildren = (source: EsSource, node: EsNode): readonly EsNode[] =>
  (source.visitorKeys[node.type] ?? []).flatMap((key) => {
    const single = childOf(node, key);
    return single === undefined ? childrenOf(node, key) : [single];
  });

/** Visita o nó e todos os descendentes, o pai antes dos filhos. */
export const walk = (source: EsSource, node: EsNode, visit: (n: EsNode) => void): void => {
  visit(node);
  for (const child of directChildren(source, node)) walk(source, child, visit);
};

const EXPORT_WRAPPERS: ReadonlySet<string> = new Set([
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
]);

/** A declaração que um `export` embrulha; o próprio nó quando não há `export`. */
export const unwrapExport = (node: EsNode): EsNode =>
  EXPORT_WRAPPERS.has(node.type) ? (childOf(node, 'declaration') ?? node) : node;

/** O `export` que embrulha a declaração, se houver. */
export const exportWrapperOf = (node: EsNode): EsNode | undefined => {
  const parent = node.parent ?? undefined;
  return parent !== undefined && EXPORT_WRAPPERS.has(parent.type) ? parent : undefined;
};

/** O identificador ou a desestruturação de um parâmetro, sem valor padrão nem `...`. */
export const parameterTarget = (param: EsNode): EsNode => {
  if (param.type === 'AssignmentPattern') {
    return parameterTarget(childOf(param, 'left') ?? param);
  }
  if (param.type === 'RestElement') return childOf(param, 'argument') ?? param;
  return param;
};

/** Linha, contada de 1, de uma posição do texto. */
export const lineAt = (source: EsSource, pos: number): number =>
  source.text.slice(0, pos).split('\n').length;

const TYPE_ASSERTIONS: ReadonlySet<string> = new Set(['TSAsExpression', 'TSTypeAssertion']);

/** As asserções de tipo do arquivo, `x as T` e `<T>x`, cada uma com o tipo-alvo. */
export const typeAssertions = (
  source: EsSource,
): readonly Readonly<{ line: number; target: EsNode }>[] => {
  const found: Readonly<{ line: number; target: EsNode }>[] = [];
  walk(source, source.program, (n) => {
    const target = TYPE_ASSERTIONS.has(n.type) ? childOf(n, 'typeAnnotation') : undefined;
    if (target !== undefined) found.push({ line: lineAt(source, n.start), target });
  });
  return found;
};
