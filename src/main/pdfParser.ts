import { readFile, stat } from 'fs/promises'
import { extname } from 'path'

type PdfParseFn = (dataBuffer: Buffer) => Promise<{ text: string }>

const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024 // 20 MB safety ceiling

export async function parseDocumentFile(filePath: string): Promise<string> {
  const info = await stat(filePath)
  if (!info.isFile()) {
    throw new Error('所选路径不是有效文件。')
  }
  if (info.size > MAX_DOCUMENT_BYTES) {
    throw new Error('文件体积超过 20 MB 限制，请精简后再导入。')
  }

  const ext = extname(filePath).toLowerCase()

  if (ext === '.pdf') {
    const buffer = await readFile(filePath)
    // Use internal path to avoid pdf-parse's index.js test-file side effect
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse: PdfParseFn = require('pdf-parse/lib/pdf-parse.js')
    const data = await pdfParse(buffer)
    const cleaned = (data.text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()

    if (!cleaned) {
      throw new Error('该 PDF 未提取到可读文本（可能是纯图片扫描件），请转为文本或直接粘贴内容。')
    }
    return cleaned
  }

  const text = await readFile(filePath, 'utf-8')
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim()
}
