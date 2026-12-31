package expo.modules.melostore

import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference

/**
 * Whatever lies behind the glass. Its children are drawn as usual, through a render node that the
 * glass draws a second time: the phone's graphics chip does both, so nothing is copied, and a
 * photo being swiped or a video playing is live in the glass.
 */
class GlassBackdrop(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var name: String = ""
    set(value) {
      if (field == value) return
      if (isAttachedToWindow) leave()
      field = value
      if (isAttachedToWindow) join()
    }

  /** The children's picture (Android 10+). */
  @get:RequiresApi(Build.VERSION_CODES.Q)
  val node: RenderNode by lazy(LazyThreadSafetyMode.NONE) { RenderNode("MeloBackdrop") }
  private var ready = false
  val usable get() = active && ready

  /** Off in the Classic style: then it draws its children like any other view. */
  var active = true
    set(value) {
      if (field == value) return
      field = value
      ready = false
      invalidate()
    }

  init {
    clipChildren = false
    clipToPadding = false
  }

  /** React Native places the children; Android's own row layout would put them side by side. */
  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit

  private fun join() {
    backdrops[name] = WeakReference(this)
    invalidate()
    changed()
  }

  private fun leave() {
    if (backdrops[name]?.get() === this) backdrops.remove(name)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    join()
  }

  override fun onDetachedFromWindow() {
    leave()
    ready = false
    super.onDetachedFromWindow()
  }

  /** Anything inside changed (a swipe, a scroll, a video's next picture): the glass follows in the same frame. */
  override fun onDescendantInvalidated(child: View, target: View) {
    super.onDescendantInvalidated(child, target)
    changed()
  }

  private fun changed() {
    if (!active) return
    for (g in glasses) if (g.backdrop == name) g.backdropChanged()
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (!active || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !canvas.isHardwareAccelerated || width == 0 || height == 0) {
      super.dispatchDraw(canvas)
      return
    }
    node.setPosition(0, 0, width, height)
    val into = node.beginRecording()
    try {
      super.dispatchDraw(into)
    } finally {
      node.endRecording()
    }
    ready = true
    // Redrawn as a whole (a photo added or taken away): the glass comes after it in this frame.
    changed()
    canvas.drawRenderNode(node)
  }

  companion object {
    private val backdrops = HashMap<String, WeakReference<GlassBackdrop>>()
    /** The glass on screen now (main thread only). */
    internal val glasses = LinkedHashSet<GlassView>()

    fun find(name: String): GlassBackdrop? = backdrops[name]?.get()
  }
}
