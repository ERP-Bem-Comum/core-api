import { relative, sep } from 'node:path';

import { readBrandFacts } from './brand-cast-scan.ts';
import { citationsOf, findingsOf, scopeOf, strippedText } from './comment-scan.ts';
import { childOf, childrenOf, nameOf } from './estree.ts';
import type { EsComment, EsNode, EsSource } from './estree.ts';
import { findInsertsAfterLockedRead } from './locked-read-scan.ts';
import { findPlainDateCasts } from './plain-date-scan.ts';

type RuleContext = Readonly<{
  cwd: string;
  filename: string;
  sourceCode: Readonly<{
    text: string;
    ast: EsNode;
    visitorKeys: Readonly<Record<string, readonly string[]>>;
    getAllComments: () => readonly EsComment[];
  }>;
  report: (problem: Readonly<{ loc: unknown; message: string }>) => void;
}>;

const FILE_START = { line: 1, column: 0 } as const;

const factRule = (read: (source: EsSource, path: string) => unknown) => ({
  meta: { type: 'problem', schema: [] },
  create: (context: RuleContext) => ({
    Program: (program: EsNode): void => {
      const { sourceCode } = context;
      const source: EsSource = {
        text: sourceCode.text,
        program,
        comments: sourceCode.getAllComments(),
        visitorKeys: sourceCode.visitorKeys,
      };
      const path = relative(context.cwd, context.filename).split(sep).join('/');
      context.report({ loc: FILE_START, message: JSON.stringify(read(source, path)) });
    },
  }),
});

const reexportedNames = (source: EsSource): readonly string[] =>
  childrenOf(source.program, 'body')
    .filter((statement) => statement.type === 'ExportNamedDeclaration')
    .flatMap((statement) => childrenOf(statement, 'specifiers'))
    .map((specifier) => nameOf(childOf(specifier, 'exported')));

export default {
  meta: { name: 'facts' },
  rules: {
    'brand-casts': factRule(readBrandFacts),
    'comment-findings': factRule((source, path) => findingsOf(source, scopeOf(path))),
    'comment-stripped': factRule((source, path) => strippedText(source, scopeOf(path))),
    'locked-reads': factRule(findInsertsAfterLockedRead),
    'plain-date-casts': factRule(findPlainDateCasts),
    'reexported-names': factRule(reexportedNames),
    'test-citations': factRule(citationsOf),
  },
};
