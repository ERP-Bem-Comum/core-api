import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import type {
  XmlDocumentOpener,
  XmlElement,
} from '#src/modules/financial/adapters/document-reader/xml-document.ts';

const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);
const START_OF_HEADING = String.fromCharCode(0x01);

const INVOICE = `${DECLARATION}
<nota xmlns="urn:exemplo" versao="1.00">
  <cabecalho Id="N1">
    <numero>0000000000042</numero>
    <emitente><nome>A &amp; B &lt;LTDA&gt;</nome></emitente>
    <observacao/>
    <item>primeiro</item>
    <item>segundo</item>
  </cabecalho>
</nota>`;

const WELL_FORMED: Readonly<Record<string, string>> = {
  'sem declaração': '<nota><numero>1</numero></nota>',
  'com BOM antes da declaração': `${BYTE_ORDER_MARK}${DECLARATION}<nota/>`,
  'declaração com encoding antes de version': '<?xml encoding="UTF-8" version="1.0"?><nota/>',
  'declaração ISO-8859-1': '<?xml version="1.0" encoding="ISO-8859-1"?><nota/>',
  'seção CDATA': `${DECLARATION}<nota><texto><![CDATA[a < b & c]]></texto></nota>`,
  comentário: `${DECLARATION}<!-- emissor --><nota/>`,
  'espaço em branco depois da raiz': `${DECLARATION}<nota/>\n  \n`,
  'quebra de linha CRLF': `${DECLARATION}\r\n<nota>\r\n<numero>1</numero>\r\n</nota>\r\n`,
};

const MALFORMED: Readonly<Record<string, string>> = {
  'entrada vazia': '',
  'texto que não é XML': 'isto não é xml',
  'tag não fechada': '<nota><numero>1</numero>',
  'tags cruzadas': '<nota><a><b></a></b></nota>',
  'texto depois da raiz': '<nota/>resto',
  'segundo elemento raiz': '<nota/><anexo/>',
  'caractere de controle no conteúdo': `<nota><numero>1${START_OF_HEADING}</numero></nota>`,
  '& solto no texto': '<nota><nome>A & B</nome></nota>',
  'atributo sem aspas': '<nota Id=N1/>',
  'atributo duplicado': '<nota Id="1" Id="2"/>',
  'DOCTYPE com entidade declarada': '<!DOCTYPE nota [<!ENTITY a "b">]><nota><v>&a;</v></nota>',
  'DOCTYPE sem entidade': `${DECLARATION}<!DOCTYPE nota><nota/>`,
};

const DETAILS = `${DECLARATION}
<ns2:nota xmlns:ns2="urn:exemplo">
  <ns2:valor moeda="BRL">10.50</ns2:valor>
  <ns2:descricao><![CDATA[a < b & c]]></ns2:descricao>
</ns2:nota>`;

export const runXmlDocumentOpenerContract = (
  label: string,
  makeOpener: () => XmlDocumentOpener,
): void => {
  const openInvoice = (): XmlElement => {
    const opened = makeOpener().open(INVOICE);
    if (!opened.ok) throw new Error(`fixture: ${opened.error}`);
    return opened.value;
  };

  describe(`XmlDocumentOpener contract — ${label}`, () => {
    describe('navegação', () => {
      it('child devolve o elemento filho que contém outros elementos', () => {
        const header = openInvoice().child('nota')?.child('cabecalho');
        assert.notEqual(header, undefined);
      });

      it('text devolve o texto do filho sem converter número', () => {
        const header = openInvoice().child('nota')?.child('cabecalho');
        assert.equal(header?.text('numero'), '0000000000042');
      });

      it('text decodifica as entidades padrão', () => {
        const issuer = openInvoice().child('nota')?.child('cabecalho')?.child('emitente');
        assert.equal(issuer?.text('nome'), 'A & B <LTDA>');
      });

      it('text de elemento vazio devolve string vazia', () => {
        const header = openInvoice().child('nota')?.child('cabecalho');
        assert.equal(header?.text('observacao'), '');
      });

      it('child de elemento que só tem texto devolve undefined', () => {
        const header = openInvoice().child('nota')?.child('cabecalho');
        assert.equal(header?.child('numero'), undefined);
      });

      it('text de elemento que contém outros elementos devolve undefined', () => {
        const header = openInvoice().child('nota')?.child('cabecalho');
        assert.equal(header?.text('emitente'), undefined);
      });

      it('elemento repetido não é filho único: child e text devolvem undefined', () => {
        const header = openInvoice().child('nota')?.child('cabecalho');
        assert.equal(header?.child('item'), undefined);
        assert.equal(header?.text('item'), undefined);
      });

      it('nome ausente devolve undefined em child e em text', () => {
        const root = openInvoice().child('nota');
        assert.equal(root?.child('inexistente'), undefined);
        assert.equal(root?.text('inexistente'), undefined);
      });

      it('elemento com prefixo de namespace é achado pelo nome com o prefixo', () => {
        const opened = makeOpener().open(DETAILS);
        assert.equal(opened.ok && opened.value.child('ns2:nota') !== undefined, true);
      });

      it('text de folha com atributo devolve só o texto', () => {
        const opened = makeOpener().open(DETAILS);
        assert.equal(opened.ok && opened.value.child('ns2:nota')?.text('ns2:valor'), '10.50');
      });

      it('text de seção CDATA devolve o conteúdo literal', () => {
        const opened = makeOpener().open(DETAILS);
        assert.equal(
          opened.ok && opened.value.child('ns2:nota')?.text('ns2:descricao'),
          'a < b & c',
        );
      });

      it('a mesma instância abre vários documentos, e um mal formado não a estraga', () => {
        const opener = makeOpener();
        assert.equal(opener.open(INVOICE).ok, true);
        assert.equal(opener.open('<nota>').ok, false);
        const again = opener.open(INVOICE);
        assert.equal(
          again.ok && again.value.child('nota')?.child('cabecalho')?.text('numero'),
          '0000000000042',
        );
      });

      it('atributo não aparece como filho nem como texto', () => {
        const root = openInvoice().child('nota');
        assert.equal(root?.text('versao'), undefined);
        assert.equal(root?.child('cabecalho')?.text('Id'), undefined);
      });
    });

    describe('documento bem formado é aberto', () => {
      for (const [name, xml] of Object.entries(WELL_FORMED)) {
        it(name, () => {
          assert.equal(makeOpener().open(xml).ok, true);
        });
      }
    });

    describe('documento mal formado devolve malformed-xml, sem lançar', () => {
      for (const [name, xml] of Object.entries(MALFORMED)) {
        it(name, () => {
          assert.deepEqual(makeOpener().open(xml), { ok: false, error: 'malformed-xml' });
        });
      }
    });
  });
};
