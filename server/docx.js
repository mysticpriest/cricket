'use strict';
// Minimal offline WordprocessingML export: literal user text only, no macros, external relationships or executable fields.
const {zip,esc}=require('./xlsx');
const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const clean=s=>Array.from(String(s??'')).filter(ch=>{const c=ch.codePointAt(0);return c===9||c===10||c===13||c>=32&&c<=0xd7ff||c>=0xe000&&c<=0xfffd||c>=0x10000&&c<=0x10ffff;}).join('');
function run(value){return clean(value).split('\t').map((part,i)=>(i?'<w:tab/>':'')+'<w:t xml:space="preserve">'+esc(part)+'</w:t>').join('');}
function documentDocx(doc){const title='<w:p><w:pPr><w:spacing w:after="240"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="36"/></w:rPr>'+run(doc.title.replace(/[\r\n]+/g,' '))+'</w:r></w:p>';const body=doc.body.replace(/\r\n?/g,'\n').split('\n').map(line=>'<w:p><w:r>'+run(line)+'</w:r></w:p>').join('');return zip([
['[Content_Types].xml',XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
['_rels/.rels',XML+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
['word/document.xml',XML+'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+title+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>']
]);}
module.exports={documentDocx};
