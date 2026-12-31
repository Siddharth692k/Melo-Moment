package expo.modules.melostore

import android.content.Context
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import kotlin.math.max
import kotlin.math.roundToInt

/** Bit rate of a shared video with short videos in it: clear at 720p, and small enough to send. */
private const val MOVING_BIT_RATE = 4_000_000

/**
 * Volume over time for one track, as the app's player plays it: fades, the track's own gain,
 * and the song dipping under a voice note. Points are (ms from the clip's start, gain 0..1);
 * between points the gain changes in a straight line.
 */
@OptIn(UnstableApi::class)
class GainEnvelope(private val timesMs: DoubleArray, private val gains: FloatArray) : BaseAudioProcessor() {
  private var frames = 0L
  private var at = 0

  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
    if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT && inputAudioFormat.encoding != C.ENCODING_PCM_FLOAT) {
      throw AudioProcessor.UnhandledAudioFormatException(inputAudioFormat)
    }
    return inputAudioFormat
  }

  private fun gainAt(ms: Double): Float {
    if (timesMs.isEmpty()) return 1f
    if (ms <= timesMs[0]) return gains[0]
    val last = timesMs.size - 1
    if (ms >= timesMs[last]) return gains[last]
    if (ms < timesMs[at]) at = 0
    while (at < last - 1 && timesMs[at + 1] <= ms) at++
    val t0 = timesMs[at]
    val t1 = timesMs[at + 1]
    val f = if (t1 > t0) ((ms - t0) / (t1 - t0)).toFloat() else 0f
    return gains[at] + (gains[at + 1] - gains[at]) * f
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    val bytes = inputBuffer.remaining()
    if (bytes == 0) return
    val format = inputAudioFormat
    val channels = format.channelCount
    val rate = format.sampleRate.toDouble()
    val out = replaceOutputBuffer(bytes)
    if (format.encoding == C.ENCODING_PCM_16BIT) {
      val n = bytes / (2 * channels)
      for (i in 0 until n) {
        val g = gainAt((frames + i) * 1000.0 / rate)
        for (c in 0 until channels) {
          val v = (inputBuffer.short * g).roundToInt().coerceIn(-32768, 32767)
          out.putShort(v.toShort())
        }
      }
      frames += n
    } else {
      val n = bytes / (4 * channels)
      for (i in 0 until n) {
        val g = gainAt((frames + i) * 1000.0 / rate)
        for (c in 0 until channels) out.putFloat(inputBuffer.float * g)
      }
      frames += n
    }
    inputBuffer.position(inputBuffer.limit())
    out.flip()
  }

  override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
    frames = 0
    at = 0
  }

  override fun onReset() {
    frames = 0
    at = 0
  }
}

/**
 * Makes an MP4 of a memory with Media3 Transformer: its photos and short videos as slides for
 * the length of the sound (each fitted to the first one's shape, with black bars if needed), and every track
 * placed at its start, trimmed, and mixed with its volume envelope. H.264 video, AAC sound.
 *
 * The spec is JSON: { output, maxEdge, fps, durationMs, shape: uri of the first photo,
 * pieces: [{ uri, durationMs, fromMs (only for a part of a video) }], tracks: [{ uri,
 * trimStartMs, trimEndMs, startAtMs, envelope: [[ms, gain], …] }] }.
 */
@OptIn(UnstableApi::class)
class VideoExporter(private val context: Context) {
  private val main = Handler(Looper.getMainLooper())
  private var transformer: Transformer? = null
  private var poll: Runnable? = null
  private var finish: ((String?, String?) -> Unit)? = null

  fun start(specJson: String, onProgress: (Int) -> Unit, done: (path: String?, error: String?) -> Unit) {
    main.post {
      try {
        if (transformer != null) return@post done(null, "A video is already being made.")
        val spec = JSONObject(specJson)
        val output = Uri.parse(spec.getString("output")).path ?: spec.getString("output")
        File(output).delete()
        val durationMs = spec.getLong("durationMs")
        val fps = spec.optInt("fps", 10)
        val pieces = spec.getJSONArray("pieces").let { a -> List(a.length()) { a.getJSONObject(it) } }
        require(pieces.isNotEmpty()) { "This memory has no photo." }
        require(durationMs > 0) { "This memory has no sound." }

        val (width, height) = outputSize(spec.getString("shape"), spec.optInt("maxEdge", 1280))
        val fit = Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT)

        val moves = pieces.any { it.has("fromMs") }
        val slides = pieces.map { piece ->
          val ms = max(1L, piece.getLong("durationMs"))
          val item = MediaItem.Builder().setUri(piece.getString("uri"))
          if (piece.has("fromMs")) {
            // A part of a short video; its sound, when used, is one of the tracks.
            val from = piece.getLong("fromMs")
            item.setClippingConfiguration(
              MediaItem.ClippingConfiguration.Builder().setStartPositionMs(from).setEndPositionMs(from + ms).build()
            )
            EditedMediaItem.Builder(item.build())
              .setRemoveAudio(true)
              .setEffects(Effects(listOf(), listOf(fit)))
              .build()
          } else {
            EditedMediaItem.Builder(item.setMimeType(MimeTypes.IMAGE_JPEG).setImageDurationMs(ms).build())
              .setFrameRate(fps)
              .setEffects(Effects(listOf(), listOf(fit)))
              .build()
          }
        }
        val sequences = mutableListOf(
          EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_VIDEO)).addItems(slides).build()
        )

        val tracks = spec.getJSONArray("tracks")
        for (i in 0 until tracks.length()) {
          val t = tracks.getJSONObject(i)
          val env = t.getJSONArray("envelope")
          val times = DoubleArray(env.length()) { env.getJSONArray(it).getDouble(0) }
          val gains = FloatArray(env.length()) { env.getJSONArray(it).getDouble(1).toFloat() }
          val clip = MediaItem.ClippingConfiguration.Builder()
            .setStartPositionMs(t.getLong("trimStartMs"))
            .setEndPositionMs(t.getLong("trimEndMs"))
            .build()
          val item = MediaItem.Builder().setUri(t.getString("uri")).setClippingConfiguration(clip).build()
          val edited = EditedMediaItem.Builder(item)
            .setRemoveVideo(true)
            .setEffects(Effects(listOf(GainEnvelope(times, gains)), listOf()))
            .build()
          val seq = EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_AUDIO))
          val startAt = t.getLong("startAtMs")
          if (startAt > 0) seq.addGap(startAt * 1000)
          seq.addItem(edited)
          sequences.add(seq.build())
        }

        finish = done
        // Moving pictures need more than the default, which goes by the photos' low frame rate.
        val settings = VideoEncoderSettings.Builder().apply { if (moves) setBitrate(MOVING_BIT_RATE) }.build()
        val t = Transformer.Builder(context)
          .setEncoderFactory(DefaultEncoderFactory.Builder(context).setRequestedVideoEncoderSettings(settings).build())
          .setVideoMimeType(MimeTypes.VIDEO_H264)
          .setAudioMimeType(MimeTypes.AUDIO_AAC)
          .addListener(object : Transformer.Listener {
            override fun onCompleted(composition: Composition, exportResult: ExportResult) = end(output, null)
            override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) =
              end(null, "Couldn’t make the video (${exportException.errorCodeName}).")
          })
          .build()
        transformer = t
        t.start(Composition.Builder(sequences).build(), output)

        val holder = ProgressHolder()
        val tick = object : Runnable {
          override fun run() {
            val current = transformer ?: return
            if (current.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) onProgress(holder.progress)
            main.postDelayed(this, 300)
          }
        }
        poll = tick
        main.postDelayed(tick, 300)
      } catch (e: Exception) {
        // Whatever went wrong, answer exactly once.
        if (finish == null) finish = done
        end(null, e.message ?: "Couldn’t make the video.")
      }
    }
  }

  /** Stops the video being made; its promise ends with "cancelled". */
  fun cancel() {
    main.post {
      val t = transformer ?: return@post
      t.cancel()
      end(null, "cancelled")
    }
  }

  private fun end(path: String?, error: String?) {
    poll?.let { main.removeCallbacks(it) }
    poll = null
    transformer = null
    val f = finish
    finish = null
    f?.invoke(path, error)
  }

  /** The cover's shape (turned upright using its EXIF), with its long side at most maxEdge; even numbers for H.264. */
  private fun outputSize(uri: String, maxEdge: Int): Pair<Int, Int> {
    val resolver = context.contentResolver
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(Uri.parse(uri))?.use { BitmapFactory.decodeStream(it, null, opts) }
    var w = if (opts.outWidth > 0) opts.outWidth else 1080
    var h = if (opts.outHeight > 0) opts.outHeight else 1920
    val rotation = try {
      resolver.openInputStream(Uri.parse(uri))?.use {
        ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
      } ?: ExifInterface.ORIENTATION_NORMAL
    } catch (e: Exception) {
      ExifInterface.ORIENTATION_NORMAL
    }
    if (rotation == ExifInterface.ORIENTATION_ROTATE_90 || rotation == ExifInterface.ORIENTATION_ROTATE_270 ||
      rotation == ExifInterface.ORIENTATION_TRANSPOSE || rotation == ExifInterface.ORIENTATION_TRANSVERSE) {
      val s = w; w = h; h = s
    }
    val scale = minOf(1.0, maxEdge.toDouble() / max(w, h))
    fun even(n: Int) = max(2, ((n * scale) / 2).roundToInt() * 2)
    return Pair(even(w), even(h))
  }
}
