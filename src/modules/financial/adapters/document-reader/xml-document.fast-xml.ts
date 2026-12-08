import { XMLParser } from 'fast-xml-parser';
import { SyntaxValidator } from 'fast-xml-validator';
import { ok, err } from '../../../../shared/primitives/result.ts';
import type { XmlDocumentOpener, XmlElement } from './xml-document.ts';

type ParsedNode = Readonly<Record<string, unknown>>;

const DOCTYPE_DECLARATION = /<!DOCTYPE/i;

const isParsedNode = (value: unknown): value is ParsedNode =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toElement = (node: ParsedNode): XmlElement => ({
  child: (name) => {
    const value = node[name];
    return isParsedNode(value) ? toElement(value) : undefined;
  },
  text: (name) => {
    const value = node[name];
    return typeof value === 'string' ? value : undefined;
  },
});

export const createFastXmlDocumentOpener = (): XmlDocumentOpener => {
  const parser = new XMLParser({
    ignoreAttributes: true,
    parseTagValue: false,
    processEntities: true,
  });
  const validator = new SyntaxValidator({
    xmlDeclaration: { argPosition: false },
    multipleRoots: false,
  });

  return {
    open: (xml) => {
      if (DOCTYPE_DECLARATION.test(xml)) return err('malformed-xml');
      try {
        validator.validate(xml);
        const parsed: unknown = parser.parse(xml);
        return isParsedNode(parsed) ? ok(toElement(parsed)) : err('malformed-xml');
      } catch {
        return err('malformed-xml');
      }
    },
  };
};
