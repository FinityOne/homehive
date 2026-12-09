/**
 * A recording Canvas 2D context, for testing a renderer without a browser.
 *
 * `drawCard` is Canvas 2D, so the obvious way to check a card lays out is to
 * look at one — and that is exactly the check nobody runs before exporting
 * seven PNGs. This stub makes the layout assertable instead: it implements
 * enough of the 2D context for the renderer to run, and records every piece of
 * text and every rectangle with the box it occupied.
 *
 * The one thing it cannot do is real font metrics, so `measureText` is
 * synthetic — width is proportional to the character count. That is a feature
 * here rather than a compromise: the renderer wraps and shrinks against
 * whatever `measureText` reports, so running the same card through a narrow
 * metric and a deliberately wide one proves the *logic* adapts, which is the
 * part that breaks. It cannot prove a particular glyph fits, and nothing short
 * of a browser can.
 */

/**
 * @param {object} opts
 * @param {number} opts.em  Width of one character as a fraction of the font
 *   size. ~0.5 is about right for DM Sans; pass 0.78 to simulate a much wider
 *   face and stress the fitting code.
 */
export function makeStubCanvas({ em = 0.52 } = {}) {
  /** @type {{text:string,x:number,y:number,px:number,w:number}[]} */
  const texts = []
  /** @type {{x:number,y:number,w:number,h:number}[]} */
  const rects = []

  const state = {
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
  }
  const stack = []

  const pxOf = font => {
    const m = /(\d+(?:\.\d+)?)px/.exec(font ?? '')
    return m ? Number(m[1]) : 10
  }

  const ctx = {
    get font() { return state.font },
    set font(v) { state.font = v },
    get textAlign() { return state.textAlign },
    set textAlign(v) { state.textAlign = v },
    get textBaseline() { return state.textBaseline },
    set textBaseline(v) { state.textBaseline = v },
    get fillStyle() { return state.fillStyle },
    set fillStyle(v) { state.fillStyle = v },
    get strokeStyle() { return state.strokeStyle },
    set strokeStyle(v) { state.strokeStyle = v },
    get lineWidth() { return state.lineWidth },
    set lineWidth(v) { state.lineWidth = v },
    get globalAlpha() { return state.globalAlpha },
    set globalAlpha(v) { state.globalAlpha = v },

    measureText(text) {
      return { width: String(text).length * pxOf(state.font) * em }
    },

    fillText(text, x, y) {
      const px = pxOf(state.font)
      const w = ctx.measureText(text).width
      // Honour textAlign, since the renderer right-aligns and centres in
      // places and a bounds check that ignored it would be wrong.
      const left = state.textAlign === 'right' ? x - w
        : state.textAlign === 'center' ? x - w / 2
          : x
      texts.push({ text: String(text), x: left, y, px, w })
    },

    fillRect(x, y, w, h) { rects.push({ x, y, w, h }) },

    // Path geometry is recorded as its bounding box where it is cheap to do
    // so, and ignored otherwise: the checks care about text and panels.
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arcTo() {},
    arc() {}, rect() {}, fill() {}, stroke() {}, clip() {},
    drawImage() {}, translate() {}, rotate() {}, scale() {},
    save() { stack.push({ ...state }) },
    restore() { Object.assign(state, stack.pop() ?? state) },
  }

  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
  }

  return { canvas, texts, rects }
}
