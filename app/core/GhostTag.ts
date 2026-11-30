import {
  Box,
  DragEvent,
  Group,
  Platform,
  PointerEvent,
  Rect,
} from 'leafer-ui'

const tagIcon = Platform.toURL(
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24"><!-- Icon from Lucide by Lucide Contributors - https://github.com/lucide-icons/lucide/blob/main/LICENSE --><g fill="none" stroke="#787878" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="#787878"/></g></svg>',
  'svg'
)

const BUTTON_SIZE = 20

/**
 * A box the release filter hides, drawn as a faint outline so it can still be
 * found. It is not an `EditorTag`: the editor never selects, moves or deletes
 * it — its only action is the button that files its entry under the viewed
 * release, after which the real box takes its place.
 */
class GhostTag extends Group {
  public readonly remoteTag: ITag
  private readonly releaseButton: Box

  constructor(tag: ITag, onRelease: (tag: ITag) => void) {
    super()
    this.remoteTag = tag
    const x = tag.x ?? 0
    const y = tag.y ?? 0
    const width = tag.width ?? 0

    this.add(
      new Rect({
        x,
        y,
        width,
        height: tag.height ?? 0,
        stroke: 'rgba(120,120,120,0.9)',
        strokeWidth: 1.5,
        dashPattern: [6, 4],
        fill: 'rgba(120,120,120,0.06)',
        opacity: 0.6,
        hittable: false,
        editable: false,
      })
    )

    // Above the box, or inside it when there is no room at the top edge.
    const buttonY = y >= BUTTON_SIZE + 2 ? y - BUTTON_SIZE - 2 : y + 2
    this.releaseButton = new Box({
      x: Math.max(x, x + width - BUTTON_SIZE),
      y: buttonY,
      width: BUTTON_SIZE,
      height: BUTTON_SIZE,
      fill: 'rgba(0,0,0,0)',
      stroke: 'rgba(120,120,120,0.9)',
      strokeWidth: 1,
      cornerRadius: 3,
      cursor: 'pointer',
      button: true,
      editable: false,
      children: [
        {
          tag: 'Image',
          url: tagIcon,
          x: (BUTTON_SIZE - 14) / 2,
          y: (BUTTON_SIZE - 14) / 2,
          width: 14,
          height: 14,
          hittable: false,
        },
      ],
    })
    this.releaseButton.on(PointerEvent.TAP, () => onRelease(tag))
    // Without this a press on the button would start drawing a new box.
    for (const type of [DragEvent.START, DragEvent.DRAG, DragEvent.END]) {
      this.releaseButton.on(type, (e: DragEvent) => e.stop())
    }
    this.add(this.releaseButton)
  }

  /** Dragging the canvas around must not trip over the buttons. */
  public setActive(active: boolean) {
    this.releaseButton.set({ hittable: active })
  }
}

export default GhostTag
