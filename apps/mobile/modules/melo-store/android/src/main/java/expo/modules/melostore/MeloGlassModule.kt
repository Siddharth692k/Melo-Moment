package expo.modules.melostore

import android.graphics.Color
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The glass theme's two views: what lies behind (GlassBackdrop) and the glass itself (GlassView). */
class MeloGlassModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MeloGlass")

    /** Bending light needs Android 13; older phones get a plain see-through surface. */
    Constant("bends") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU }

    View(GlassBackdrop::class) {
      Name("GlassBackdrop")
      Prop("name") { v: GlassBackdrop, name: String -> v.name = name }
      Prop("active") { v: GlassBackdrop, on: Boolean -> v.active = on }
    }

    View(GlassView::class) {
      Name("GlassView")
      Prop("backdrop") { v: GlassView, name: String -> v.backdrop = name }
      Prop("corner") { v: GlassView, x: Float -> v.look.corner = x }
      Prop("blur") { v: GlassView, x: Float -> v.look.blur = x }
      Prop("bevel") { v: GlassView, x: Float -> v.look.bevel = x }
      Prop("bend") { v: GlassView, x: Float -> v.look.bend = x }
      Prop("split") { v: GlassView, x: Float -> v.look.split = x }
      Prop("zoom") { v: GlassView, x: Float -> v.look.zoom = x }
      Prop("saturation") { v: GlassView, x: Float -> v.look.saturation = x }
      Prop("tint") { v: GlassView, hex: String -> v.look.tint = Color.parseColor(hex) }
      Prop("tintAmount") { v: GlassView, x: Float -> v.look.tintAmount = x }
      Prop("base") { v: GlassView, hex: String -> v.look.base = Color.parseColor(hex) }
      Prop("rim") { v: GlassView, x: Float -> v.look.rim = x }
      Prop("shadow") { v: GlassView, x: Float -> v.look.shadow = x }
      Prop("glows") { v: GlassView, on: Boolean -> v.glows = on }
      OnViewDidUpdateProps { v: GlassView -> v.lookChanged() }
    }
  }
}
