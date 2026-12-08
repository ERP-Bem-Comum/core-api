import { SyntaxKind, getTokenPosOfNode, lineOf } from './ts-ast.ts';
import type { Node, SourceFile } from './ts-ast.ts';

export type InsertAfterLockedRead = Readonly<{
  table: string;
  lockedReadLine: number;
  insertLine: number;
}>;

type NodeView = Node &
  Readonly<{
    expression?: Node;
    name?: Node;
    text?: string;
    arguments?: readonly Node[];
    parameters?: readonly Node[];
  }>;

const view = (node: Node): NodeView => node as NodeView;

const FUNCTION_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.ArrowFunction,
  SyntaxKind.FunctionExpression,
  SyntaxKind.FunctionDeclaration,
]);

const walk = (node: Node, visit: (n: Node) => void): void => {
  visit(node);
  node.forEachChild((child) => {
    walk(child, visit);
    return undefined;
  });
};

const methodNameOf = (node: Node): string | undefined => {
  if (node.kind !== SyntaxKind.CallExpression) return undefined;
  const callee = view(node).expression;
  if (callee?.kind !== SyntaxKind.PropertyAccessExpression) return undefined;
  const name = view(callee).name;
  return name === undefined ? undefined : view(name).text;
};

const receiverOf = (call: Node): Node | undefined => {
  const callee = view(call).expression;
  return callee === undefined ? undefined : view(callee).expression;
};

const tableNameOf = (sf: SourceFile, arg: Node): string => {
  const text = sf.text.slice(getTokenPosOfNode(arg, sf), arg.end);
  return text.slice(text.lastIndexOf('.') + 1);
};

const isBlockingLockedRead = (call: Node): boolean => {
  if (methodNameOf(call) !== 'for') return false;
  const args = view(call).arguments ?? [];
  const mode = args[0];
  return (
    args.length === 1 &&
    mode !== undefined &&
    mode.kind === SyntaxKind.StringLiteral &&
    view(mode).text === 'update'
  );
};

const lockedTableOf = (sf: SourceFile, lockedRead: Node): string | undefined => {
  let current = receiverOf(lockedRead);
  while (current !== undefined && current.kind === SyntaxKind.CallExpression) {
    if (methodNameOf(current) === 'from') {
      const table = view(current).arguments?.[0];
      return table === undefined ? undefined : tableNameOf(sf, table);
    }
    current = receiverOf(current);
  }
  return undefined;
};

const takesTransactionHandle = (fn: Node): boolean =>
  (view(fn).parameters ?? []).some((parameter) => {
    const name = view(parameter).name;
    return name !== undefined && view(name).text === 'tx';
  });

const transactionScopeOf = (sf: SourceFile, lockedRead: Node): Node => {
  let innermostFunction: Node | undefined;
  let current = lockedRead.parent;
  while (current !== undefined) {
    if (FUNCTION_KINDS.has(current.kind)) {
      innermostFunction ??= current;
      const parent = current.parent;
      if (parent !== undefined && methodNameOf(parent) === 'transaction') return current;
      if (takesTransactionHandle(current)) return current;
    }
    current = current.parent;
  }
  return innermostFunction ?? sf;
};

/**
 * Acha todo `INSERT` numa tabela que vem depois de uma leitura travada da mesma tabela.
 *
 * @param sf - o arquivo a varrer.
 * @returns um achado por par de leitura travada e `INSERT` posterior na mesma transação.
 * @see tests/support/locked-read-scan.test.ts
 */
export const findInsertsAfterLockedRead = (sf: SourceFile): readonly InsertAfterLockedRead[] => {
  const findings: InsertAfterLockedRead[] = [];
  walk(sf, (node) => {
    if (!isBlockingLockedRead(node)) return;
    const table = lockedTableOf(sf, node);
    if (table === undefined) return;

    walk(transactionScopeOf(sf, node), (candidate) => {
      if (methodNameOf(candidate) !== 'insert') return;
      const target = view(candidate).arguments?.[0];
      if (target === undefined || tableNameOf(sf, target) !== table) return;
      if (candidate.end <= node.end) return;
      findings.push({
        table,
        lockedReadLine: lineOf(sf, node),
        insertLine: lineOf(sf, candidate),
      });
    });
  });
  return findings;
};
