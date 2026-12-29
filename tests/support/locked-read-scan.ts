import { childOf, childrenOf, field, lineAt, nameOf, parameterTarget, walk } from './estree.ts';
import type { EsNode, EsSource } from './estree.ts';

export type InsertAfterLockedRead = Readonly<{
  table: string;
  lockedReadLine: number;
  insertLine: number;
}>;

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

const isMethodBody = (fn: EsNode): boolean => {
  const owner = fn.parent ?? undefined;
  return (
    owner?.type === 'MethodDefinition' ||
    (owner?.type === 'Property' &&
      (field(owner, 'method') === true || field(owner, 'kind') !== 'init'))
  );
};

const methodNameOf = (node: EsNode): string | undefined => {
  if (node.type !== 'CallExpression') return undefined;
  const callee = childOf(node, 'callee');
  if (callee?.type !== 'MemberExpression' || field(callee, 'computed') === true) return undefined;
  return nameOf(childOf(callee, 'property'));
};

const receiverOf = (call: EsNode): EsNode | undefined => childOf(childOf(call, 'callee'), 'object');

const tableNameOf = (source: EsSource, arg: EsNode): string => {
  const text = source.text.slice(arg.start, arg.end);
  return text.slice(text.lastIndexOf('.') + 1);
};

const isBlockingLockedRead = (call: EsNode): boolean => {
  if (methodNameOf(call) !== 'for') return false;
  const [mode, ...rest] = childrenOf(call, 'arguments');
  return rest.length === 0 && mode?.type === 'Literal' && nameOf(mode) === 'update';
};

const lockedTableOf = (source: EsSource, lockedRead: EsNode): string | undefined => {
  let current = receiverOf(lockedRead);
  while (current?.type === 'CallExpression') {
    if (methodNameOf(current) === 'from') {
      const table = childrenOf(current, 'arguments')[0];
      return table === undefined ? undefined : tableNameOf(source, table);
    }
    current = receiverOf(current);
  }
  return undefined;
};

const takesTransactionHandle = (fn: EsNode): boolean =>
  childrenOf(fn, 'params').some((param) => nameOf(parameterTarget(param)) === 'tx');

const transactionScopeOf = (source: EsSource, lockedRead: EsNode): EsNode => {
  let innermostFunction: EsNode | undefined;
  let current = lockedRead.parent ?? undefined;
  while (current !== undefined) {
    if (FUNCTION_TYPES.has(current.type) && !isMethodBody(current)) {
      innermostFunction ??= current;
      const parent = current.parent ?? undefined;
      if (parent !== undefined && methodNameOf(parent) === 'transaction') return current;
      if (takesTransactionHandle(current)) return current;
    }
    current = current.parent ?? undefined;
  }
  return innermostFunction ?? source.program;
};

/**
 * Acha todo `INSERT` numa tabela que vem depois de uma leitura travada da mesma tabela.
 *
 * @param source - o arquivo a varrer.
 * @returns um achado por par de leitura travada e `INSERT` posterior na mesma transação.
 * @see tests/support/locked-read-scan.test.ts
 */
export const findInsertsAfterLockedRead = (source: EsSource): readonly InsertAfterLockedRead[] => {
  const findings: InsertAfterLockedRead[] = [];
  walk(source, source.program, (node) => {
    if (!isBlockingLockedRead(node)) return;
    const table = lockedTableOf(source, node);
    if (table === undefined) return;

    walk(source, transactionScopeOf(source, node), (candidate) => {
      if (methodNameOf(candidate) !== 'insert') return;
      const target = childrenOf(candidate, 'arguments')[0];
      if (target === undefined || tableNameOf(source, target) !== table) return;
      if (candidate.end <= node.end) return;
      findings.push({
        table,
        lockedReadLine: lineAt(source, node.start),
        insertLine: lineAt(source, candidate.start),
      });
    });
  });
  return findings;
};
