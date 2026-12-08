import type { Result } from '../../../../shared/primitives/result.ts';

export type XmlElement = Readonly<{
  child: (name: string) => XmlElement | undefined;
  text: (name: string) => string | undefined;
}>;

export type XmlDocumentError = 'malformed-xml';

export type XmlDocumentOpener = Readonly<{
  open: (xml: string) => Result<XmlElement, XmlDocumentError>;
}>;
