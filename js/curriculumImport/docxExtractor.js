/* ==========================================================================
   Pure Zero-Dependency .docx (PKZIP + OOXML) Extractor
   Inspects word/document.xml and word/_rels/document.xml.rels directly
   Preserves tables, gridSpan/vMerge, paragraphs, line breaks, hyperlinks,
   and cell styling (bold, shading, font size). Works in Browser & Node.js.
   ========================================================================== */

/**
 * Decodes XML character entities (&amp;, &lt;, &gt;, &quot;, &apos;, &#...;, &#x...;)
 */
export function decodeXmlEntities(str) {
  if (!str) return '';
  return String(str).replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (match, ent) => {
    switch (ent) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      default:
        if (ent.startsWith('#x') || ent.startsWith('#X')) {
          const code = parseInt(ent.slice(2), 16);
          return !isNaN(code) ? String.fromCodePoint(code) : match;
        }
        if (ent.startsWith('#')) {
          const code = parseInt(ent.slice(1), 10);
          return !isNaN(code) ? String.fromCodePoint(code) : match;
        }
        return match;
    }
  });
}

/**
 * Lightweight, spec-compliant OOXML AST parser.
 * Produces nodes: { type: 'element', name, attrs, children } | { type: 'text', value }
 * Avoids browser DOMParser quirks with xml:space="preserve" and runs identically in Node.js.
 */
export function parseXmlToAst(xmlString) {
  const root = { type: 'element', name: '#document', attrs: {}, children: [] };
  if (!xmlString || typeof xmlString !== 'string') return root;

  const stack = [root];
  // Match comments, CDATA, processing instructions, doctypes, tags, or text chunks
  const tokenRegex = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  const attrRegex = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

  let match;
  while ((match = tokenRegex.exec(xmlString)) !== null) {
    const [, cdataText, closingName, openingName, attrStr, selfClosingSlash, rawText] = match;
    const currentParent = stack[stack.length - 1];

    if (cdataText !== undefined) {
      currentParent.children.push({ type: 'text', value: cdataText });
    } else if (closingName !== undefined) {
      // Pop up to matching tag name
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === closingName) {
          stack.length = i;
          break;
        }
      }
    } else if (openingName !== undefined) {
      const attrs = {};
      if (attrStr) {
        let aMatch;
        attrRegex.lastIndex = 0;
        while ((aMatch = attrRegex.exec(attrStr)) !== null) {
          const val = aMatch[2] !== undefined ? aMatch[2] : aMatch[3];
          attrs[aMatch[1]] = decodeXmlEntities(val);
        }
      }
      const node = {
        type: 'element',
        name: openingName,
        localName: openingName.includes(':') ? openingName.split(':')[1] : openingName,
        attrs,
        children: []
      };
      currentParent.children.push(node);
      if (!selfClosingSlash) {
        stack.push(node);
      }
    } else if (rawText !== undefined) {
      currentParent.children.push({ type: 'text', value: decodeXmlEntities(rawText) });
    }
  }

  return root;
}

/**
 * Decompresses raw DEFLATE bytes using native Web Streams DecompressionStream('deflate-raw').
 */
async function inflateRawBytes(compressedUint8) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedUint8);
    writer.close();

    const reader = ds.readable.getReader();
    const chunks = [];
    let totalLen = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      totalLen += value.byteLength;
    }
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  // Fallback for older Node environments without global DecompressionStream
  const zlib = await import('node:zlib');
  return new Uint8Array(zlib.inflateRawSync(compressedUint8));
}

/**
 * Extracts requested UTF-8 files from a PKZIP (.docx) ArrayBuffer or Uint8Array.
 * Reads the Central Directory for accurate sizes even when data descriptors (bit 3) are used.
 */
export async function unzipDocxEntries(bufferOrBytes, wantedPaths = null) {
  const bytes = bufferOrBytes instanceof Uint8Array
    ? bufferOrBytes
    : new Uint8Array(bufferOrBytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Verify PK signature
  if (bytes.byteLength < 22 || view.getUint16(0, true) !== 0x4b50) {
    throw new Error('Invalid .docx file: Not a valid ZIP archive.');
  }

  // Locate End of Central Directory (EOCD: 0x06054b50) scanning backwards from end
  let eocdOffset = -1;
  const minSearchOffset = Math.max(0, bytes.byteLength - 65558);
  for (let i = bytes.byteLength - 22; i >= minSearchOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid .docx file: ZIP End of Central Directory not found.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const decoder = new TextDecoder('utf-8');
  const wantedSet = wantedPaths ? new Set(wantedPaths) : null;
  const files = {};

  let ptr = cdOffset;
  const cdEnd = Math.min(bytes.byteLength, cdOffset + cdSize);

  for (let idx = 0; idx < totalEntries && ptr + 46 <= cdEnd; idx++) {
    const sig = view.getUint32(ptr, true);
    if (sig !== 0x02014b50) break;

    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen));
    ptr += 46 + fileNameLen + extraLen + commentLen;

    if (wantedSet && !wantedSet.has(fileName)) continue;

    if (localHeaderOffset + 30 > bytes.byteLength || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    let uncompressedBytes;
    if (compressionMethod === 0) {
      uncompressedBytes = rawSlice;
    } else if (compressionMethod === 8) {
      uncompressedBytes = await inflateRawBytes(rawSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${compressionMethod}) in ${fileName}`);
    }

    files[fileName] = decoder.decode(uncompressedBytes);
  }

  return files;
}

/**
 * Parses word/_rels/document.xml.rels into a map of rId -> URL string
 */
export function parseRelationshipsXml(relsXmlString) {
  const relsMap = {};
  if (!relsXmlString) return relsMap;
  const ast = parseXmlToAst(relsXmlString);

  function walk(node) {
    if (!node || node.type !== 'element') return;
    if (node.localName === 'Relationship') {
      const id = node.attrs.Id || node.attrs.id;
      const target = node.attrs.Target || node.attrs.target;
      const type = node.attrs.Type || '';
      if (id && target && (type.includes('/hyperlink') || /^https?:\/\/|^mailto:/i.test(target))) {
        relsMap[id] = target;
      }
    }
    for (const child of node.children) walk(child);
  }

  walk(ast);
  return relsMap;
}

function findChild(node, localName) {
  if (!node || !Array.isArray(node.children)) return null;
  return node.children.find(c => c.type === 'element' && c.localName === localName) || null;
}

function findChildren(node, localName) {
  if (!node || !Array.isArray(node.children)) return [];
  return node.children.filter(c => c.type === 'element' && c.localName === localName);
}

function getAttr(node, localAttrName) {
  if (!node || !node.attrs) return undefined;
  if (node.attrs[`w:${localAttrName}`] !== undefined) return node.attrs[`w:${localAttrName}`];
  if (node.attrs[`r:${localAttrName}`] !== undefined) return node.attrs[`r:${localAttrName}`];
  if (node.attrs[localAttrName] !== undefined) return node.attrs[localAttrName];
  const key = Object.keys(node.attrs).find(k => k.endsWith(`:${localAttrName}`));
  return key ? node.attrs[key] : undefined;
}

function isOnVal(val) {
  if (val === undefined) return true; // <w:b/> with no val means true
  const lower = String(val).toLowerCase();
  return lower !== '0' && lower !== 'false' && lower !== 'off' && lower !== 'none';
}

/**
 * Extracts text, line breaks, run formatting, and hyperlink spans from a <w:p> paragraph node.
 */
function extractParagraphData(pNode, relsMap = {}) {
  const segments = []; // { text: string, url: string|null, bold: boolean, fontSizeHalfPt: number|null }
  let hasNonEmptyRun = false;
  let allRunsBold = true;
  let maxFontSizeHalfPt = 0;

  // Paragraph-level default run properties (<w:pPr><w:rPr>)
  const pPr = findChild(pNode, 'pPr');
  const pStyleNode = pPr ? findChild(pPr, 'pStyle') : null;
  const pStyleVal = pStyleNode ? (getAttr(pStyleNode, 'val') || '') : '';
  const isHeadingStyle = /^Heading[1-4]|^Title|^Subtitle/i.test(pStyleVal);

  function inspectRun(rNode, inheritedUrl = null) {
    const rPr = findChild(rNode, 'rPr');
    let isBold = isHeadingStyle;
    let szVal = 0;
    if (rPr) {
      const bNode = findChild(rPr, 'b');
      if (bNode) isBold = isOnVal(getAttr(bNode, 'val'));
      const szNode = findChild(rPr, 'sz');
      if (szNode) {
        const parsedSz = parseInt(getAttr(szNode, 'val'), 10);
        if (!isNaN(parsedSz)) szVal = parsedSz;
      }
    }
    if (szVal > maxFontSizeHalfPt) maxFontSizeHalfPt = szVal;

    let runText = '';
    for (const child of rNode.children) {
      if (child.type !== 'element') continue;
      if (child.localName === 't') {
        const txt = child.children.filter(c => c.type === 'text').map(c => c.value).join('');
        runText += txt;
      } else if (child.localName === 'br' || child.localName === 'cr') {
        runText += '\n';
      } else if (child.localName === 'tab') {
        runText += '\t';
      }
    }

    if (runText.length > 0) {
      if (runText.trim().length > 0) {
        hasNonEmptyRun = true;
        if (!isBold && !inheritedUrl) {
          allRunsBold = false;
        }
      }
      segments.push({
        text: runText,
        url: inheritedUrl,
        bold: isBold,
        fontSizeHalfPt: szVal || null
      });
    }
  }

  function walkParagraphChildren(container, activeUrl = null) {
    for (const child of container.children) {
      if (child.type !== 'element') continue;
      if (child.localName === 'pPr') continue;
      if (child.localName === 'r') {
        inspectRun(child, activeUrl);
      } else if (child.localName === 'hyperlink') {
        const rId = getAttr(child, 'id');
        const anchor = getAttr(child, 'anchor');
        let resolvedUrl = (rId && relsMap[rId]) ? relsMap[rId] : null;
        if (resolvedUrl && anchor && !resolvedUrl.includes('#')) {
          resolvedUrl = `${resolvedUrl}#${anchor}`;
        }
        walkParagraphChildren(child, resolvedUrl || activeUrl);
      } else if (child.localName === 'sdt' || child.localName === 'sdtContent' || child.localName === 'ins' || child.localName === 'smartTag') {
        walkParagraphChildren(child, activeUrl);
      } else if (child.localName === 'fldSimple') {
        const instr = getAttr(child, 'instr') || '';
        const hlMatch = instr.match(/HYPERLINK\s+"([^"]+)"/i);
        const fldUrl = hlMatch ? hlMatch[1] : activeUrl;
        walkParagraphChildren(child, fldUrl);
      }
    }
  }

  walkParagraphChildren(pNode, null);

  // Merge contiguous segments that share the same URL so multi-run hyperlinks don't fragment
  const mergedSegments = [];
  for (const seg of segments) {
    const prev = mergedSegments[mergedSegments.length - 1];
    if (prev && prev.url === seg.url) {
      prev.text += seg.text;
      prev.bold = prev.bold && seg.bold;
    } else {
      mergedSegments.push({ ...seg });
    }
  }

  const plainText = mergedSegments.map(s => s.text).join('');
  const markdownText = mergedSegments.map(s => {
    if (s.url && s.text.trim()) {
      // Preserve leading/trailing whitespace outside markdown link brackets
      const lead = (s.text.match(/^\s*/) || [''])[0];
      const trail = (s.text.match(/\s*$/) || [''])[0];
      const core = s.text.trim();
      return `${lead}[${core}](${s.url})${trail}`;
    }
    return s.text;
  }).join('');

  const links = mergedSegments
    .filter(s => s.url && s.text.trim())
    .map(s => ({ text: s.text.trim(), url: s.url }));

  // Also split into logical lines (in case <w:br/> soft line breaks were used inside a single <w:p>)
  const lines = splitSegmentsIntoLines(mergedSegments);

  return {
    plainText,
    markdownText,
    links,
    lines,
    isBold: (hasNonEmptyRun && allRunsBold) || isHeadingStyle,
    isHeadingStyle,
    pStyle: pStyleVal,
    maxFontSizeHalfPt
  };
}

/**
 * Splits merged segments by '\n' (<w:br/>) so each visual line retains its own plainText, markdownText, and links[].
 */
function splitSegmentsIntoLines(mergedSegments) {
  const lineBuckets = [[]];
  for (const seg of mergedSegments) {
    const parts = seg.text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) lineBuckets.push([]);
      if (parts[i].length > 0) {
        lineBuckets[lineBuckets.length - 1].push({
          text: parts[i],
          url: seg.url,
          bold: seg.bold
        });
      }
    }
  }

  return lineBuckets.map(bucket => {
    const plainText = bucket.map(s => s.text).join('');
    const markdownText = bucket.map(s => {
      if (s.url && s.text.trim()) {
        const lead = (s.text.match(/^\s*/) || [''])[0];
        const trail = (s.text.match(/\s*$/) || [''])[0];
        const core = s.text.trim();
        return `${lead}[${core}](${s.url})${trail}`;
      }
      return s.text;
    }).join('');
    const links = bucket
      .filter(s => s.url && s.text.trim())
      .map(s => ({ text: s.text.trim(), url: s.url }));
    return { plainText, markdownText, links };
  });
}

/**
 * Extracts cell data from a <w:tc> table cell element, including gridSpan, vMerge, shading, and paragraphs.
 */
function extractCellData(tcNode, relsMap = {}) {
  const tcPr = findChild(tcNode, 'tcPr');
  let gridSpan = 1;
  let vMerge = null; // null | 'restart' | 'continue'
  let shadingFill = null;

  if (tcPr) {
    const gsNode = findChild(tcPr, 'gridSpan');
    if (gsNode) {
      const parsed = parseInt(getAttr(gsNode, 'val'), 10);
      if (!isNaN(parsed) && parsed > 1) gridSpan = parsed;
    }
    const vmNode = findChild(tcPr, 'vMerge');
    if (vmNode) {
      const vmVal = getAttr(vmNode, 'val');
      vMerge = (vmVal && vmVal.toLowerCase() === 'restart') ? 'restart' : 'continue';
    }
    const shdNode = findChild(tcPr, 'shd');
    if (shdNode) {
      const fill = (getAttr(shdNode, 'fill') || '').trim().toUpperCase();
      if (fill && fill !== 'AUTO' && fill !== 'FFFFFF' && fill !== 'CLEAR' && fill !== 'NONE') {
        shadingFill = fill;
      }
    }
  }

  // Collect paragraphs inside <w:tc> (including inside content controls <w:sdtContent>; skip nested tables' text pollution or include paragraphs cleanly)
  const paragraphs = [];
  function collectCellParagraphs(container) {
    for (const child of container.children) {
      if (child.type !== 'element') continue;
      if (child.localName === 'p') {
        paragraphs.push(extractParagraphData(child, relsMap));
      } else if (child.localName === 'sdt' || child.localName === 'sdtContent') {
        collectCellParagraphs(child);
      } else if (child.localName === 'tbl') {
        // Rare nested table inside a cell: collect its paragraphs in order so content isn't lost
        collectCellParagraphs(child);
      } else if (child.localName === 'tr' || child.localName === 'tc') {
        collectCellParagraphs(child);
      }
    }
  }
  collectCellParagraphs(tcNode);

  const lines = [];
  paragraphs.forEach(p => {
    p.lines.forEach(l => lines.push(l));
  });

  const plainText = paragraphs.map(p => p.plainText).join('\n').trim();
  const markdownText = paragraphs.map(p => p.markdownText).join('\n').trim();
  const links = paragraphs.flatMap(p => p.links);

  const nonEmptyParas = paragraphs.filter(p => p.plainText.trim().length > 0);
  const isAllBold = nonEmptyParas.length > 0 && nonEmptyParas.every(p => p.isBold);
  const hasBold = nonEmptyParas.some(p => p.isBold);
  const maxFontSizeHalfPt = nonEmptyParas.reduce((m, p) => Math.max(m, p.maxFontSizeHalfPt || 0), 0);

  return {
    gridSpan,
    vMerge,
    shadingFill,
    hasShading: Boolean(shadingFill),
    isAllBold,
    hasBold,
    maxFontSizeHalfPt,
    paragraphs,
    lines,
    plainText,
    markdownText,
    links
  };
}

/**
 * Extracts structured tables and preamble text from raw word/document.xml and word/_rels/document.xml.rels strings.
 */
export function extractStructuredDocxFromXml(documentXmlString, relsXmlString = '', fileName = '') {
  if (!documentXmlString) {
    throw new Error('Empty or missing word/document.xml in .docx file.');
  }

  const relsMap = parseRelationshipsXml(relsXmlString);
  const ast = parseXmlToAst(documentXmlString);
  const docEl = findChild(ast, 'document');
  const bodyEl = docEl ? findChild(docEl, 'body') : null;
  if (!bodyEl) {
    throw new Error('Malformed word/document.xml: <w:body> element not found.');
  }

  const preambleParagraphs = [];
  const tables = [];

  function walkBody(container) {
    for (const child of container.children) {
      if (child.type !== 'element') continue;
      if (child.localName === 'p') {
        const pData = extractParagraphData(child, relsMap);
        if (pData.plainText.trim()) {
          preambleParagraphs.push(pData.plainText.trim());
        }
      } else if (child.localName === 'tbl') {
        tables.push(extractTable(child, relsMap, tables.length));
      } else if (child.localName === 'sdt' || child.localName === 'sdtContent') {
        walkBody(child);
      }
    }
  }

  walkBody(bodyEl);

  // Optional academicYear & className inference from filename or preamble
  const inferredYear = inferAcademicYear(fileName, preambleParagraphs);
  const inferredClassName = inferClassCode(fileName, preambleParagraphs);

  return {
    fileName,
    inferredYear,
    inferredClassName,
    preambleText: preambleParagraphs.join('\n'),
    tables,
    relsMap
  };
}

function extractTable(tblNode, relsMap, tableIndex) {
  const trNodes = findChildren(tblNode, 'tr');
  const rows = [];
  const activeVMergeByCol = {}; // colIndex -> cell reference from previous row

  trNodes.forEach((trNode, rowIndex) => {
    const trPr = findChild(trNode, 'trPr');
    const isTblHeader = Boolean(trPr && findChild(trPr, 'tblHeader'));

    const tcNodes = [];
    for (const ch of trNode.children) {
      if (ch.type !== 'element') continue;
      if (ch.localName === 'tc') tcNodes.push(ch);
      else if (ch.localName === 'sdt') {
        const sdtContent = findChild(ch, 'sdtContent');
        if (sdtContent) {
          findChildren(sdtContent, 'tc').forEach(tc => tcNodes.push(tc));
        }
      }
    }

    const rawCells = tcNodes.map(tc => extractCellData(tc, relsMap));

    // Map cells onto logical grid columns accounting for gridSpan and vMerge
    const logicalCols = [];
    let colCursor = 0;
    for (const cell of rawCells) {
      let effectiveCell = cell;
      if (cell.vMerge === 'continue' && !cell.plainText && activeVMergeByCol[colCursor]) {
        // Vertically merged continuation cell: keep empty plainText so it doesn't duplicate lessons,
        // while tracking vMerge continuation metadata
        effectiveCell = { ...cell, isVMergeContinuation: true };
      } else if (cell.vMerge === 'restart') {
        activeVMergeByCol[colCursor] = cell;
      } else if (!cell.vMerge) {
        delete activeVMergeByCol[colCursor];
      }

      logicalCols.push({
        ...effectiveCell,
        colStart: colCursor,
        colEnd: colCursor + cell.gridSpan - 1
      });
      colCursor += cell.gridSpan;
    }

    rows.push({
      tableIndex,
      rowIndex,
      isTblHeader,
      totalGridCols: colCursor,
      rawCellCount: rawCells.length,
      cells: logicalCols
    });
  });

  return {
    tableIndex,
    rows
  };
}

function inferAcademicYear(fileName = '', preambleParagraphs = []) {
  const fnameMatch = String(fileName || '').match(/\b(202[0-9]|203[0-5])\b/);
  if (fnameMatch) return parseInt(fnameMatch[1], 10);

  const preambleSample = preambleParagraphs.slice(0, 12).join(' ');
  const preambleMatch = preambleSample.match(/\b(202[0-9]|203[0-5])\b/);
  if (preambleMatch) return parseInt(preambleMatch[1], 10);

  return null;
}

function inferClassCode(fileName = '', preambleParagraphs = []) {
  const fname = String(fileName || '').replace(/\.docx$/i, '');
  const codeMatch = fname.match(/\b(\d{1,2}[A-Z]{2,5}\d?)\b/);
  if (codeMatch) return codeMatch[1];

  const yearSubjMatch = fname.match(/\b(Year\s+\d{1,2}\s+[A-Za-z]+)\b/i);
  if (yearSubjMatch) return yearSubjMatch[1].trim();

  const preambleSample = preambleParagraphs.slice(0, 6).join(' ');
  const pMatch = preambleSample.match(/\b(\d{1,2}[A-Z]{2,5}\d?)\b/);
  if (pMatch) return pMatch[1];

  return null;
}

/**
 * Convenience entry point: takes a File / Blob / ArrayBuffer / Uint8Array and returns structured .docx data.
 */
export async function parseDocxBuffer(input, fileName = '') {
  let bytes;
  let resolvedName = fileName;

  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (input && typeof input.arrayBuffer === 'function') {
    if (!resolvedName && input.name) resolvedName = input.name;
    const ab = await input.arrayBuffer();
    bytes = new Uint8Array(ab);
  } else {
    throw new Error('Unsupported .docx input: expected File, Blob, ArrayBuffer, or Uint8Array.');
  }

  const entries = await unzipDocxEntries(bytes, [
    'word/document.xml',
    'word/_rels/document.xml.rels'
  ]);

  if (!entries['word/document.xml']) {
    throw new Error(`Invalid .docx file "${resolvedName || 'document'}": word/document.xml is missing.`);
  }

  return extractStructuredDocxFromXml(
    entries['word/document.xml'],
    entries['word/_rels/document.xml.rels'] || '',
    resolvedName
  );
}
