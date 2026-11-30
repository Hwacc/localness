import type {
  KeyEvent,
  DragEvent as LeaferDragEvent,
  IScreenSizeData,
  IUI,
  LeaferEvent,
  PropertyEvent,
  ImageEvent,
} from 'leafer-ui'
import { PointerEvent, Image, DragEvent, Text, Group } from 'leafer-ui'
import '@leafer-in/view'
import '@leafer-in/viewport'
import '@leafer-in/export'
import '@leafer-in/editor'
import { debounce, isEmpty } from 'lodash-es'
import { DotMatrix } from 'leafer-x-dot-matrix'
import EditorInteraction, { type EditorMode } from './EditorInteraction'
import type {
  EditorMoveEvent,
  EditorRotateEvent,
  EditorScaleEvent,
  EditorSkewEvent,
} from '@leafer-in/editor'
import ImageClipper from './ImageClipper'
import FuncBtnGroup from './buttons/FuncBtnGroup'
import { FuncBtnType } from './buttons/FuncBtn'
import EditorTag from './EditorTag'
import GhostTag from './GhostTag'
import { DEFAULT_LINE_COLOR, DEFAULT_LINE_WIDTH } from '#shared/constants'
import type { ID } from '#shared/types'

class Editor extends EditorInteraction {
  private tempTag: EditorTag | null = null
  private imageSrcSize: { width: number; height: number } = {
    width: 0,
    height: 0,
  }

  private funcBtnGroup: FuncBtnGroup
  private groupGhost: Group
  private lineWidth = DEFAULT_LINE_WIDTH
  private lineColor = DEFAULT_LINE_COLOR
  private dotMatrix: DotMatrix
  private debounceTagChangeEvent: (action: string, target: EditorTag) => void

  public static imageClipper: ImageClipper

  constructor(view: HTMLDivElement, mode: EditorMode) {
    super(view, mode)

    // Above the tag frame so its buttons are reachable; the outlines themselves are not hittable.
    this.groupGhost = new Group({ zIndex: 11 })
    this.groupTree.add(this.groupGhost)

    this.funcBtnGroup = new FuncBtnGroup()
    this.funcBtnGroup.on(
      'btn-click',
      ({ type, payload }: { type: FuncBtnType; payload?: any }) => {
        switch (type) {
          case FuncBtnType.INFO:
            this.onInfoClick()
            break
          case FuncBtnType.OCR:
            this.onOCRClick()
            break
          case FuncBtnType.DELETE:
            this.onDeleteClick()
            break
          case FuncBtnType.LOCK:
            this.onLockClick(payload)
            break
          case FuncBtnType.LINK:
            this.onLinkClick()
            break
        }
      }
    )

    this.app.editor?.buttons.add(this.funcBtnGroup)

    this.app.on(PointerEvent.DOUBLE_TAP, (e: PointerEvent) => {
      this.onTagDoubleTap(e)
    })
    this.app.editor?.on(PointerEvent.DOUBLE_TAP, (e: PointerEvent) => {
      this.onTagDoubleTap(e)
    })

    this.dotMatrix = new DotMatrix(this.app)
    this.dotMatrix.enableDotMatrix(true)

    this.debounceTagChangeEvent = debounce(
      (action: string, target: EditorTag) => {
        if (action === 'scale') {
          ;(target as EditorTag).updateLabelAlign({
            width: target.width ?? 0,
            height: target.height ?? 0,
          })
        }
        this.emit('tag-change', {
          action,
          tag: (target as EditorTag).toTagJSON(),
        })
      },
      200,
      {
        leading: false,
        trailing: true,
      }
    ).bind(this)

    Editor.imageClipper = new ImageClipper()
  }

  override onReady(_: LeaferEvent): void {
    this.emit('ready')
  }
  override onPropertyChange(e: PropertyEvent): void {
    if (e.attrName === 'scaleX') {
      this.emit('scale-change', parseFloat((e.newValue as number).toFixed(2)))
    }
  }

  override onImageLoad(e: ImageEvent) {
    this.emit('image-load', e)
  }
  override onImageLoaded(e: ImageEvent) {
    this.imageSrcSize = {
      width: e.image.width,
      height: e.image.height,
    }
    const initElementsSize = () => {
      this.groupTree.set({
        width: e.image.width,
        height: e.image.height,
        draggable: this.mode === 'drag',
      })

      this.image.set({
        width: e.image.width,
        height: e.image.height,
      })

      this.groupTag.set({
        width: e.image.width,
        height: e.image.height,
        fill: 'transparent',
        zIndex: 10,
      })
      this.layoutReleaseWatermark()
      this.autoFitImage()
    }
    if (!this.app.tree.ready) {
      this.app.tree.waitReady(initElementsSize)
    } else {
      initElementsSize()
    }
    this.emit('image-loaded', e)
  }
  override onImageError(e: ImageEvent): void {
    console.error('image load error', e)
    this.emit('image-error', e)
  }

  override onGroupDragStart() {
    if (this.mode !== 'draw') return
    this.app.editor.cancel()
    this.tempTag = new EditorTag(
      {
        tagID: `Tag_${Date.now()}`,
        className: 'tag',
      },
      {
        locked: false,
        style: {
          stroke: this.lineColor,
          strokeWidth: this.lineWidth,
        },
        labelStyle: {},
      }
    )
    this.tempTag.set({ editable: false, hittable: false })
    this.registerTagEvents(this.tempTag)
    this.groupTag.add(this.tempTag)
  }

  override onGroupDrag(e: LeaferDragEvent) {
    if (this.mode !== 'draw') return
    if (this.tempTag) {
      let { x, y, width, height } = e.getPageBounds()

      const {
        x: imageX,
        y: imageY,
        width: imageWidth,
        height: imageHeight,
      } = this.image.getBounds('box', 'local')

      // 减去groupTree的偏移量
      x = x - (this.groupTree.x ?? 0)
      y = y - (this.groupTree.y ?? 0)

      if (x < imageX) {
        width = width - Math.abs(x)
        x = imageX
      } else if (x + width > imageWidth) {
        width = imageWidth - x
      }
      if (y < imageY) {
        height = height - Math.abs(y)
        y = imageY
      } else if (y + height > imageHeight) {
        height = imageHeight - y
      }
      this.tempTag.set({ x, y, width, height })
    }
  }
  override async onGroupDragEnd() {
    if (this.mode !== 'draw') return
    if (this.tempTag) {
      const { width = 0, height = 0 } = this.tempTag
      if (width <= 10 || height <= 10) {
        this.tempTag.destroy()
      } else {
        this.tempTag.set({ editable: true, hittable: true })
        try {
          const remoteTag = await this.asyncEmit<'async-tag-add', ITag>(
            'async-tag-add',
            this.tempTag.toTagJSON()
          )
          this.tempTag.update(remoteTag)
          this.tempTag.set({ hittable: (this.mode as EditorMode) !== 'drag' })
        } catch (error) {
          console.error('tag add error', error)
          this.tempTag.destroy()
        }
      }
    }
    this.tempTag = null
  }

  override onKeyDown(e: KeyEvent) {
    if (e.ctrlKey && e.code === 'KeyS') {
      e.origin.preventDefault()
      e.origin.stopPropagation()
      this.emit('save')
    }
  }
  override onKeyHold(_: KeyEvent) {}
  override onKeyUp(e: KeyEvent) {
    const key = e.key
    if (key === 'Delete') {
      this.onDeleteClick()
    }
  }
  override onEditorMove(e: EditorMoveEvent) {
    this.debounceTagChangeEvent('move', e.target as IUI as EditorTag)
  }
  override onEditorScale(e: EditorScaleEvent) {
    this.debounceTagChangeEvent('scale', e.target as IUI as EditorTag)
  }
  override onEditorRotate(e: EditorRotateEvent) {
    this.debounceTagChangeEvent('rotate', e.target as IUI as EditorTag)
  }
  override onEditorSkew(e: EditorSkewEvent) {
    this.debounceTagChangeEvent('skew', e.target as IUI as EditorTag)
  }

  override onEditorSelect() {
    if (isEmpty(this.app.editor.list)) return
    const selectedOne = this.app.editor.list[0] as EditorTag
    this.funcBtnGroup.lockBtn.slocked = selectedOne.isLocked // update lock btn
    this.emit('tag-edit-select', selectedOne.toTagJSON())
  }

  private async onDeleteClick() {
    if (isEmpty(this.app.editor.list)) return
    const selectedOne = this.app.editor.list[0] as EditorTag
    try {
      await this.asyncEmit('async-tag-remove', selectedOne?.toTagJSON())
      selectedOne?.destroy()
      this.app.editor.target = undefined
    } catch (error) {
      console.error('tag remove error', error)
    }
  }

  private findEditorTag(node: unknown): EditorTag | null {
    let current = node as { parent?: unknown } | null | undefined
    while (current) {
      if (current instanceof EditorTag) return current
      current = current.parent as { parent?: unknown } | null | undefined
    }
    return null
  }

  private onTagDoubleTap(e: PointerEvent) {
    if (this.mode === 'drag') return
    const target = e.target as IUI | undefined
    const name = typeof target?.name === 'string' ? target.name : ''
    switch (name) {
      case 'resize-point':
      case 'rotate-point':
      case 'resize-line':
      case 'circle':
        return
      default:
        break
    }
    const hitTag = this.findEditorTag(target)
    const selected = this.app.editor?.list?.[0]
    const selectedTag = selected instanceof EditorTag ? selected : null
    const tagToOpen =
      hitTag ?? (name === 'rect' && selectedTag ? selectedTag : null)
    if (!tagToOpen) return
    if (this.app.editor) this.app.editor.target = tagToOpen
    void this.onInfoClick(tagToOpen)
  }

  private lastInfoClickAt = 0

  private async onInfoClick(tag?: EditorTag) {
    const now = Date.now()
    if (now - this.lastInfoClickAt < 400) return
    this.lastInfoClickAt = now
    const selectedOne =
      tag ??
      (this.app.editor?.list?.[0] instanceof EditorTag
        ? this.app.editor.list[0]
        : undefined)
    if (!selectedOne) return
    try {
      const { receive } = this.connectEmit<
        'connect-tag-info',
        ITag,
        ITag | undefined
      >('connect-tag-info', selectedOne.toTagJSON())
      receive((remoteTag) => {
        console.log('remoteTag', remoteTag)
        if (!remoteTag) return
        selectedOne.update(remoteTag)
      })
    } catch (error) {
      console.error('tag info error', error)
    }
  }

  private async onOCRClick() {
    if (isEmpty(this.app.editor.list)) return
    const selectedOne = this.app.editor.list[0] as EditorTag
    const { x, y, width, height } = selectedOne
    const image = await Editor.imageClipper.clipForOcr({
      x: x ?? 0,
      y: y ?? 0,
      width: width ?? 0,
      height: height ?? 0,
    })
    const tag = await this.asyncEmit<'async-tag-ocr', ITag>('async-tag-ocr', {
      image,
      tag: selectedOne.toTagJSON(),
    })
    if (tag) {
      selectedOne.update(tag)
    }
  }

  private async onLockClick({ locked = false }: { locked: boolean }) {
    if (isEmpty(this.app.editor.list)) return
    const selectedOne = this.app.editor.list[0] as EditorTag
    try {
      const current = selectedOne.toTagJSON()
      await this.asyncEmit('async-tag-update', {
        id: selectedOne.remoteTag.id,
        update: {
          settings: {
            ...current.settings,
            locked,
          },
        },
      })
      selectedOne.lock(locked)
    } catch (error) {
      console.error('tag update locked error', error)
    }
  }

  private async onLinkClick() {
    if (isEmpty(this.app.editor.list)) return
    const selectedOne = this.app.editor.list[0] as EditorTag
    try {
      const remoteTag = await this.asyncEmit<
        'async-tag-link',
        ITag | undefined
      >('async-tag-link', selectedOne.toTagJSON())
      if (!remoteTag) return
      selectedOne.update(remoteTag)
    } catch (error) {
      console.error('tag link error', error)
    }
  }

  private registerTagEvents(tag: EditorTag) {
    tag.on(DragEvent.DRAG, (e: DragEvent) => {
      if (this.mode === 'drag') {
        this.groupTree.set({
          x: (this.groupTree?.x ?? 0) + e.getInnerMove(this.app.tree).x,
          y: (this.groupTree?.y ?? 0) + e.getInnerMove(this.app.tree).y,
        })
      }
    })
    tag.on(PointerEvent.TAP, () => {
      this.emit('tag-click', tag.toTagJSON())
    })
    tag.on('custom-lock', (e: { locked: boolean }) => {
      // tag lock state change, update lock btn state
      this.funcBtnGroup.lockBtn.slocked = e.locked
    })
  }

  private releaseWatermark: Text | null = null
  private releaseWatermarkText = ''

  private renderTags(tags: ITag[]) {
    this.groupTag.clear()
    if (isEmpty(tags)) return
    tags.forEach((tag) => {
      const graphicTag = new EditorTag(tag, tag.settings)
      graphicTag.set({ hittable: this.mode !== 'drag' })
      this.groupTag.add(graphicTag)
      this.registerTagEvents(graphicTag)
    })
  }

  public resize(size: IScreenSizeData) {
    this.app.resize(size)
  }

  public setImage(url: string) {
    if (!url) {
      this.emit('image-error', new Error('image url is empty'))
      return
    }
    this.image.set({ url })
    Editor.imageClipper.setImage(url)
  }

  public async autoFitImage() {
    const containerWidth = this.app.tree.width ?? this.view.offsetWidth
    const imageWidth = this.image.width ?? this.imageSrcSize.width
    await sleep(0) // 等待下个渲染周期
    if (imageWidth > containerWidth) {
      this.app.tree.set({
        origin: 'top-left',
      })
      const zoom = (containerWidth - 50) / imageWidth
      this.app.tree.zoom(zoom, { origin: 'top-left' })
      this.app.tree.set({
        x: 25,
        y: 50,
      })
    } else {
      this.app.tree.set({
        x: (containerWidth - imageWidth) / 2,
        y: 50,
        origin: 'top-left',
      })
      this.app.tree.set({ scale: 1 })
    }
  }

  public setScale(scale: number) {
    if (!this.app.tree.ready) {
      this.app.tree.waitReady(() => this.app.tree.set({ scale }))
      return
    }
    this.app.tree.set({ scale })
  }

  public setLineWidth(width: number) {
    this.lineWidth = width
  }

  public setLineColor(color: string) {
    this.lineColor = color
  }

  public setTags(tags: ITag[]) {
    if (!this.app.tree.ready) {
      this.app.tree.waitReady(() => this.renderTags(tags))
      return
    }
    this.renderTags(tags)
  }

  /** Boxes the release filter hides; each offers to file its entry under the viewed release. */
  public setGhostTags(tags: ITag[]) {
    const render = () => {
      this.groupGhost.clear()
      for (const tag of tags) {
        const ghost = new GhostTag(tag, (target) => this.onGhostRelease(target))
        ghost.setActive(this.mode !== 'drag')
        this.groupGhost.add(ghost)
      }
    }
    if (!this.app.tree.ready) {
      this.app.tree.waitReady(render)
      return
    }
    render()
  }

  private async onGhostRelease(tag: ITag) {
    try {
      await this.asyncEmit('async-tag-release', tag)
    } catch (error) {
      console.error('tag release error', error)
    }
  }

  protected override setExistingTagsHittable(hittable: boolean) {
    super.setExistingTagsHittable(hittable)
    this.groupGhost?.children.forEach((child) =>
      (child as GhostTag).setActive(hittable)
    )
  }

  /**
   * The release being viewed, in the screenshot's bottom-right corner. Not a
   * tag: it is not selectable, and it is absent for All releases.
   */
  public setReleaseWatermark(text: string) {
    this.releaseWatermarkText = text.trim()
    this.layoutReleaseWatermark()
  }

  private layoutReleaseWatermark() {
    const text = this.releaseWatermarkText
    if (!text) {
      this.releaseWatermark?.remove()
      this.releaseWatermark = null
      return
    }
    const width = this.imageSrcSize.width || this.image.width || 0
    const height = this.imageSrcSize.height || this.image.height || 0
    if (!width || !height) return
    const fontSize = Math.max(12, Math.round(Math.min(width, height) / 40))
    const pad = Math.max(12, Math.round(fontSize * 0.6))
    const options = {
      text,
      x: width - pad,
      y: height - pad,
      around: 'bottom-right' as const,
      rotation: 0,
      fontSize,
      fontWeight: 'bold' as const,
      fill: 'rgba(255,255,255,0.72)',
      stroke: 'rgba(0,0,0,0.45)',
      strokeWidth: Math.max(1, fontSize / 18),
      textAlign: 'right' as const,
      hittable: false,
      editable: false,
      zIndex: 1,
    }
    if (!this.releaseWatermark) {
      this.releaseWatermark = new Text(options)
      this.groupTree.add(this.releaseWatermark)
    } else {
      this.releaseWatermark.set(options)
    }
  }

  public selectTagById(id: ID) {
    const found = this.groupTag.children.find(
      (child) => String((child as EditorTag).remoteTag.id) === String(id)
    )
    if (!found) return
    this.app.editor.target = found
  }

  public waitReady(callback: () => void) {
    this.app.tree.waitReady(callback)
  }

  // clear canvas
  public clear() {
    // clear image
    this.image.destroy()
    this.image = new Image({ x: 0, y: 0 })
    this.registerImageEvents() // register image events
    this.groupTree.add(this.image)

    // clear tag group
    this.groupTag.clear()
    this.groupGhost.clear()
  }

  public destroy(sync: boolean = false) {
    Editor.imageClipper.destroy()
    this.app.destroy(sync)
  }

  public get ready() {
    return this.app.tree.ready
  }
}

export { Editor, type EditorMode }
