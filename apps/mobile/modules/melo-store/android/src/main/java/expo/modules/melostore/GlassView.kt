package expo.modules.melostore

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.view.MotionEvent
import android.view.View
import android.view.ViewTreeObserver
import android.view.animation.DecelerateInterpolator
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.min

/** How a piece of glass looks. Sizes in dp. */
class GlassLook {
  /** Never rounder than a pill, so a round button can grow into a menu. */
  var corner = 999f
  var blur = 6f
  /** How far in from the edge the glass is curved, and how strongly the curve bends what's behind. */
  var bevel = 20f
  var bend = 26f
  /** Colours part a little where the light bends most. */
  var split = 0.06f
  var zoom = 1f
  var saturation = 1.4f
  var tint = Color.WHITE
  var tintAmount = 0.5f
  /** Behind everything, where the backdrop is empty. */
  var base = Color.WHITE
  var rim = 0.7f
  var shadow = 0.16f
}

/**
 * A piece of glass over a GlassBackdrop: blurs what's behind it, bends it along the rounded edge
 * like a lens, and catches light on the rim. Its children are drawn on top, untouched.
 */
class GlassView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  val look = GlassLook()
  var glows = false
  var backdrop: String = ""

  private val dp = resources.displayMetrics.density
  /** Room around the glass for its shadow, and so the blur has something to take in. */
  private val pad = 36f * dp
  private val glass: Glass? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) Glass() else null
  private val plain = Paint(Paint.ANTI_ALIAS_FLAG)

  private var glowX = 0f
  private var glowY = 0f
  private var glow = 0f
  private var glowMove: ValueAnimator? = null

  private val mine = Matrix()
  private val theirs = Matrix()
  private val map = Matrix()
  private val lastMap = Matrix()
  private var visible = true

  /** Moving glass (a drag, a spring) shows what's behind its new place in that same frame. */
  private val beforeDraw = ViewTreeObserver.OnPreDrawListener {
    val now = seen()
    if (now != visible) {
      visible = now
      invalidate()
    } else if (now && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val from = GlassBackdrop.find(backdrop)
      if (from != null && from.usable && findMap(from) && map != lastMap) glass?.record(from)
    }
    true
  }

  init {
    clipChildren = false
    clipToPadding = false
    setWillNotDraw(true)
  }

  /** React Native places the children; Android's own row layout would put them side by side. */
  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    GlassBackdrop.glasses.add(this)
    viewTreeObserver.addOnPreDrawListener(beforeDraw)
  }

  override fun onDetachedFromWindow() {
    GlassBackdrop.glasses.remove(this)
    viewTreeObserver.removeOnPreDrawListener(beforeDraw)
    glowMove?.cancel()
    super.onDetachedFromWindow()
  }

  fun backdropChanged() {
    if (visible) invalidate()
  }

  fun lookChanged() {
    glass?.stale = true
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    lookChanged()
  }

  /** Faded out completely, it does no work. */
  private fun seen(): Boolean {
    var v: View? = this
    while (v != null) {
      if (v.alpha <= 0.004f || v.visibility != VISIBLE) return false
      v = v.parent as? View
    }
    return true
  }

  /** From the backdrop's coordinates to this view's, whatever either is moved or scaled by. */
  private fun findMap(from: GlassBackdrop): Boolean {
    mine.reset()
    theirs.reset()
    transformMatrixToGlobalCompat(this, mine)
    transformMatrixToGlobalCompat(from, theirs)
    if (!mine.invert(map)) return false
    map.preConcat(theirs)
    return true
  }

  private fun transformMatrixToGlobalCompat(v: View, m: Matrix) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) v.transformMatrixToGlobal(m)
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (width > 0 && height > 0 && visible) {
      val from = GlassBackdrop.find(backdrop)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && canvas.isHardwareAccelerated && glass != null && from != null && from.usable && findMap(from)) {
        glass.record(from)
        canvas.drawRenderNode(glass.node)
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && canvas.isHardwareAccelerated && glass != null && backdrop.isEmpty()) {
        // Coloured glass that lies on the page (a main button): the light on it, nothing behind it.
        glass.record(null)
        canvas.drawRenderNode(glass.node)
      } else {
        // Older phones: the same shape, nearly solid, so what's on it stays readable.
        val r = min(look.corner * dp, min(width, height) / 2f)
        plain.color = Color.argb(236, Color.red(look.tint), Color.green(look.tint), Color.blue(look.tint))
        canvas.drawRoundRect(0f, 0f, width.toFloat(), height.toFloat(), r, r, plain)
      }
    }
    super.dispatchDraw(canvas)
  }

  /** Light gathers under the finger and fades when it lifts. The touch itself goes on as usual. */
  override fun dispatchTouchEvent(e: MotionEvent): Boolean {
    if (glows) {
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> glowTo(1f, 140)
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> glowTo(0f, 420)
      }
      if (e.actionMasked == MotionEvent.ACTION_DOWN || e.actionMasked == MotionEvent.ACTION_MOVE) {
        glowX = e.x
        glowY = e.y
        lookChanged()
      }
    }
    return super.dispatchTouchEvent(e)
  }

  /** Stays with the touch to its end, or the light would never be told to go out. */
  @android.annotation.SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(e: MotionEvent): Boolean = glows || super.onTouchEvent(e)

  private fun glowTo(to: Float, ms: Long) {
    glowMove?.cancel()
    glowMove = ValueAnimator.ofFloat(glow, to).apply {
      duration = ms
      interpolator = DecelerateInterpolator()
      addUpdateListener {
        glow = it.animatedValue as Float
        lookChanged()
      }
      start()
    }
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private inner class Glass {
    val node = RenderNode("MeloGlass")
    private val shader = RuntimeShader(GLASS)
    var stale = true

    fun record(from: GlassBackdrop?) {
      val p = pad.toInt()
      node.setPosition(-p, -p, width + p, height + p)
      if (stale) {
        node.setRenderEffect(effect())
        stale = false
      }
      val c = node.beginRecording()
      try {
        if (from == null) {
          // Something has to be drawn, or Android leaves the light out too.
          c.drawColor(look.base)
          return
        }
        c.translate(p.toFloat(), p.toFloat())
        if (look.zoom != 1f) c.scale(look.zoom, look.zoom, width / 2f, height / 2f)
        c.concat(map)
        c.drawRenderNode(from.node)
      } finally {
        node.endRecording()
      }
      lastMap.set(map)
    }

    private fun effect(): RenderEffect {
      val half = min(width, height) / 2f
      val r = min(look.corner * dp, half)
      shader.setFloatUniform("size", width.toFloat(), height.toFloat())
      shader.setFloatUniform("pad", pad.toInt().toFloat())
      shader.setFloatUniform("radius", r)
      // Pills are true half circles; larger pieces get Apple-like corners that ease into the sides.
      shader.setFloatUniform("ease", 2f + 0.55f * (1f - r / half).coerceIn(0f, 0.5f) * 2f)
      shader.setFloatUniform("bevel", min(look.bevel * dp, half))
      shader.setFloatUniform("bend", look.bend * dp)
      shader.setFloatUniform("split", look.split)
      shader.setFloatUniform("saturation", look.saturation)
      shader.setFloatUniform("tint", Color.red(look.tint) / 255f, Color.green(look.tint) / 255f, Color.blue(look.tint) / 255f, look.tintAmount)
      shader.setFloatUniform("base", Color.red(look.base) / 255f, Color.green(look.base) / 255f, Color.blue(look.base) / 255f)
      shader.setFloatUniform("rim", look.rim)
      shader.setFloatUniform("shadow", look.shadow)
      shader.setFloatUniform("glow", glowX, glowY, glow)
      shader.setFloatUniform("dp", dp)
      val bent = RenderEffect.createRuntimeShaderEffect(shader, "content")
      if (look.blur <= 0f) return bent
      val b = look.blur * dp
      return RenderEffect.createChainEffect(bent, RenderEffect.createBlurEffect(b, b, Shader.TileMode.CLAMP))
    }
  }
}

/** Runs for every pixel of the glass and its shadow. `d` is the distance to the edge, negative inside. */
private const val GLASS = """
uniform shader content;
uniform float2 size;
uniform float pad;
uniform float radius;
uniform float ease;
uniform float bevel;
uniform float bend;
uniform float split;
uniform float saturation;
uniform float4 tint;
uniform float3 base;
uniform float rim;
uniform float shadow;
uniform float3 glow;
uniform float dp;

float edge(float2 p) {
  float2 q = abs(p) - size * 0.5 + radius;
  float2 o = max(q, 0.0) + 0.0001;
  return pow(pow(o.x, ease) + pow(o.y, ease), 1.0 / ease) + min(max(q.x, q.y), 0.0) - radius;
}

float2 outward(float2 p) {
  float2 e = float2(1.0, 0.0);
  float2 g = float2(edge(p + e.xy) - edge(p - e.xy), edge(p + e.yx) - edge(p - e.yx));
  return g / max(length(g), 0.0001);
}

float3 behind(float2 at) {
  float4 c = content.eval(at);
  return c.rgb + base * (1.0 - c.a);
}

half4 main(float2 xy) {
  float2 p = xy - pad - size * 0.5;
  float d = edge(p);
  float cover = clamp(0.5 - d, 0.0, 1.0);

  // Two shadows: a wide soft one that lifts the glass, and a thin one that draws its edge.
  float wide = 1.0 - smoothstep(-10.0 * dp, 26.0 * dp, edge(p - float2(0.0, 7.0 * dp)));
  float thin = 1.0 - smoothstep(0.0, 2.5 * dp, edge(p - float2(0.0, 0.5 * dp)));
  float shade = shadow * (wide * wide * 0.85 + thin * 0.35);
  if (cover <= 0.0) return half4(0.0, 0.0, 0.0, shade);

  float2 n = outward(p);
  float t = clamp(1.0 + d / bevel, 0.0, 1.0);
  float curve = 1.0 - sqrt(max(1.0 - t * t, 0.0));
  float2 off = -n * curve * bend;
  float3 c;
  if (split > 0.0 && curve > 0.01) {
    c = float3(behind(xy + off * (1.0 + split)).r, behind(xy + off).g, behind(xy + off * (1.0 - split)).b);
  } else {
    c = behind(xy + off);
  }

  float grey = dot(c, float3(0.2126, 0.7152, 0.0722));
  c = mix(float3(grey), c, saturation);
  c = mix(clamp(c, 0.0, 1.0), tint.rgb, tint.a);

  // Light comes from the upper left and leaves at the lower right, so those rims are brightest.
  float facing = abs(dot(n, float2(-0.55, -0.835)));
  float lit = 0.22 + 0.78 * facing * facing * facing;
  float line = smoothstep(-1.5 * dp, -0.35 * dp, d);
  c += rim * lit * line;
  c += rim * 0.16 * facing * t * t * t * t;

  if (glow.z > 0.0) {
    float2 g = (p + size * 0.5 - glow.xy) / (46.0 * dp);
    c += glow.z * (0.06 + 0.2 * exp(-dot(g, g)));
  }

  c = clamp(c, 0.0, 1.0);
  return half4(half3(c * cover), cover + (1.0 - cover) * shade);
}
"""
