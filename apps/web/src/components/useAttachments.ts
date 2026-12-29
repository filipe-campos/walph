import { useCallback, useState } from 'react'
import { t } from '@shared/i18n'
import { addChips, chipFromFile, imageChip, type Chip } from '@ui/claude/lib/claudeAttachments'
import { basename } from '@ui/lib/path'
import { prepareImage } from '../lib/image'
import { notify } from '../toasts'

const dragHasFiles = (e: React.DragEvent): boolean => e.dataTransfer.types.includes('Files')

/** Prompt attachments: images (camera, gallery, paste, drop) and the files of the workspace picked from the `@` menu. */
export function useAttachments() {
  const [chips, setChips] = useState<Chip[]>([])
  const [dragging, setDragging] = useState(false)

  const removeChips = useCallback(
    (keys: ReadonlySet<number>) => setChips((list) => list.filter((chip) => !keys.has(chip.key))),
    []
  )

  const addImages = useCallback((files: Iterable<File>): void => {
    for (const file of files) {
      void prepareImage(file).then((image) => {
        if (image)
          setChips((list) =>
            addChips(list, [imageChip(image, file.name || t().claude.useAttachments.image, file.size)])
          )
        else notify(t().web.prompt.imageFailed(file.name || t().claude.useAttachments.image), 'error')
      })
    }
  }, [])

  /** A file or folder of the workspace (`path` relative to it); the chip carries no size, the computer reads the file. */
  const addWorkspaceFile = useCallback((path: string, isDir: boolean): void => {
    const clean = path.replace(/\/+$/, '')
    setChips((list) =>
      addChips(list, [chipFromFile({ path: clean, name: `${basename(clean)}${isDir ? '/' : ''}`, size: 0 })])
    )
  }, [])

  const onPaste = (e: React.ClipboardEvent): void => {
    const images = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
    if (images.length === 0) return
    // An image pasted along with text (a spreadsheet cell, a page): the text still goes into the field.
    if (!e.clipboardData.getData('text/plain')) e.preventDefault()
    addImages(images)
  }

  const dropZone = {
    onDragEnter: (e: React.DragEvent): void => {
      if (dragHasFiles(e)) setDragging(true)
    },
    onDragOver: (e: React.DragEvent): void => {
      if (!dragHasFiles(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (e: React.DragEvent): void => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
    },
    onDrop: (e: React.DragEvent): void => {
      setDragging(false)
      if (!dragHasFiles(e)) return
      e.preventDefault()
      addImages(e.dataTransfer.files)
    }
  }

  return { chips, dragging, dropZone, onPaste, addImages, addWorkspaceFile, removeChips }
}
