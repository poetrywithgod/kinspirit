// Opens a PDF for the in-app reader. The PDF library and its background worker are loaded only when a PDF is opened.
import type { PDFDocumentProxy } from 'pdfjs-dist'

export type PdfHandle = { doc: PDFDocumentProxy; destroy: () => void }

export async function openPdf(data: Uint8Array, askPassword: (answer: (password: string) => void, wrong: boolean) => void): Promise<PdfHandle> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  // Every opened file gets its own background worker. With one shared worker, closing a file also shut down the
  // engine for the next one (or for the one being read aloud), and that next file showed "could not be opened".
  const port = new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url), { type: 'module' })
  let worker: InstanceType<typeof lib.PDFWorker> | undefined
  const stop = () => {
    worker?.destroy()
    port.terminate()
  }
  try {
    worker = new lib.PDFWorker({ port: port as unknown as null }) // the library's type wrongly says port is always null
    // No scripts from inside the file, no forms that run code.
    const task = lib.getDocument({ data, worker, isEvalSupported: false, enableXfa: false })
    task.onPassword = (update: (password: string) => void, reason: number) => askPassword(update, reason === lib.PasswordResponses.INCORRECT_PASSWORD)
    const doc = await task.promise
    return { doc, destroy: () => void task.destroy().catch(() => undefined).then(stop) }
  } catch (e) {
    stop()
    throw e
  }
}
