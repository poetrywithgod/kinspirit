// Opens a PDF for the in-app reader. The PDF library and its background worker are loaded only when a PDF is opened.
import type { PDFDocumentProxy } from 'pdfjs-dist'

export type PdfHandle = { doc: PDFDocumentProxy; destroy: () => void }

export async function openPdf(data: Uint8Array, askPassword: (answer: (password: string) => void, wrong: boolean) => void): Promise<PdfHandle> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  if (!lib.GlobalWorkerOptions.workerPort) {
    lib.GlobalWorkerOptions.workerPort = new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url), { type: 'module' })
  }
  // No scripts from inside the file, no forms that run code.
  const task = lib.getDocument({ data, isEvalSupported: false, enableXfa: false })
  task.onPassword = (update: (password: string) => void, reason: number) => askPassword(update, reason === lib.PasswordResponses.INCORRECT_PASSWORD)
  const doc = await task.promise
  return { doc, destroy: () => void task.destroy() }
}
