// Saving text as a file on the device: a download of a Blob, which is all a browser lets a page do.

/** A file name the device accepts: no path separators or characters most file systems refuse. */
export function safeFileName(name: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what a name must not carry
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : fallback
}

export function downloadText(fileName: string, text: string, mediaType = 'text/markdown'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mediaType};charset=utf-8` }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  // The browser starts reading the Blob after the click: revoking at once can cancel the download.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
