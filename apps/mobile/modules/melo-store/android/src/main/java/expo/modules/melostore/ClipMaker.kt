package expo.modules.melostore

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.FrameDropEffect
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.roundToInt

/** Longest side, frame rate and bit rate of a short video: sharp on a phone, about 0.75 MB a second. */
private const val MAX_EDGE = 1920
private const val MAX_FPS = 30f
private const val BIT_RATE = 6_000_000

/**
 * Makes a memory's short video from any video on the phone: the chosen part, H.264, at most
 * 1080p, normal colours (HDR is converted), without sound. The sound goes into a file of its
 * own (M4A), so it is only kept when it is used, and the first frame into a JPEG: the photo
 * shown wherever the video can't play.
 */
@OptIn(UnstableApi::class)
class ClipMaker(private val context: Context) {
  private val main = Handler(Looper.getMainLooper())
  private val background = Executors.newSingleThreadExecutor()
  /** Kept so a running export isn't garbage collected. */
  private val running = mutableSetOf<Transformer>()

  fun make(uri: String, startMs: Long, endMs: Long, done: (result: Map<String, Any?>?, error: String?) -> Unit) {
    background.execute {
      val dir = File(context.cacheDir, "clips").apply { mkdirs() }
      val name = UUID.randomUUID().toString()
      val video = File(dir, "$name.mp4")
      val sound = File(dir, "$name.m4a")
      val photo = File(dir, "$name.jpg")
      fun fail(message: String) {
        listOf(video, sound, photo).forEach { it.delete() }
        done(null, message)
      }
      try {
        val info = read(uri) {
          Triple(
            extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes",
            extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) == "yes",
            extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE),
          ) to displaySize(this)
        }
        val (facts, size) = info
        val (hasVideo, hasAudio, date) = facts
        if (!hasVideo || size == null) return@execute fail("This file has no video in it.")

        val scale = minOf(1.0, MAX_EDGE.toDouble() / max(size.first, size.second))
        fun even(n: Int) = max(2, ((n * scale) / 2).roundToInt() * 2)
        val picture = Effects(
          listOf(),
          listOf(
            FrameDropEffect.createDefaultFrameDropEffect(MAX_FPS),
            Presentation.createForWidthAndHeight(even(size.first), even(size.second), Presentation.LAYOUT_SCALE_TO_FIT),
          ),
        )
        export(item(uri, startMs, endMs).setRemoveAudio(true).setEffects(picture).build(), C.TRACK_TYPE_VIDEO, video) { videoError ->
          if (videoError != null) return@export fail(videoError)
          val finish = { withSound: Boolean ->
            background.execute {
              try {
                val length = read(Uri.fromFile(video).toString()) {
                  // The video's own first frame, so nothing jumps when it starts to move.
                  val frame = getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST) ?: throw IllegalStateException("no frame")
                  photo.outputStream().use { frame.compress(Bitmap.CompressFormat.JPEG, 92, it) }
                  extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
                }
                if (length <= 0) throw IllegalStateException("no length")
                val soundLength = if (!withSound) 0L else read(Uri.fromFile(sound).toString()) {
                  extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
                }
                done(
                  mapOf(
                    "video" to Uri.fromFile(video).toString(),
                    "photo" to Uri.fromFile(photo).toString(),
                    "sound" to if (soundLength > 0) Uri.fromFile(sound).toString() else null,
                    "soundMs" to soundLength.toDouble(),
                    "durationMs" to length.toDouble(),
                    "size" to video.length().toDouble(),
                    "width" to even(size.first),
                    "height" to even(size.second),
                    "date" to date,
                  ),
                  null,
                )
              } catch (e: Exception) {
                Log.w("MeloStore", "Could not read the short video", e)
                fail("This video couldn’t be read.")
              }
            }
          }
          if (!hasAudio) finish(false)
          // A video whose sound can't be read is still worth keeping, silent.
          else export(item(uri, startMs, endMs).setRemoveVideo(true).build(), C.TRACK_TYPE_AUDIO, sound) { finish(it == null) }
        }
      } catch (e: Exception) {
        Log.w("MeloStore", "Could not make a short video", e)
        fail("This video couldn’t be read. It may be damaged, or still downloading from the cloud.")
      }
    }
  }

  /** Small pictures along a video, for choosing a part. Ones that can't be read are left out. */
  fun frames(uri: String, count: Int, height: Int): List<String> = read(uri) {
    val dir = File(context.cacheDir, "clips").apply { mkdirs() }
    val total = extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
    val size = displaySize(this) ?: return@read emptyList()
    val width = max(1, size.first * height / max(1, size.second))
    (0 until count).mapNotNull { i ->
      val at = total * 1000 * (2 * i + 1) / (2 * count)
      try {
        val frame = getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, width, height) ?: return@mapNotNull null
        val out = File(dir, "frame-${UUID.randomUUID()}.jpg")
        out.outputStream().use { frame.compress(Bitmap.CompressFormat.JPEG, 75, it) }
        Uri.fromFile(out).toString()
      } catch (e: Exception) {
        null
      }
    }
  }

  private fun item(uri: String, startMs: Long, endMs: Long): EditedMediaItem.Builder {
    val part = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(startMs).setEndPositionMs(endMs).build()
    return EditedMediaItem.Builder(MediaItem.Builder().setUri(uri).setClippingConfiguration(part).build())
  }

  private fun export(item: EditedMediaItem, type: Int, out: File, done: (error: String?) -> Unit) {
    main.post {
      try {
        lateinit var t: Transformer
        val encoders = DefaultEncoderFactory.Builder(context)
          .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(BIT_RATE).build())
          .build()
        t = Transformer.Builder(context)
          .setVideoMimeType(MimeTypes.VIDEO_H264)
          .setAudioMimeType(MimeTypes.AUDIO_AAC)
          .setEncoderFactory(encoders)
          .addListener(object : Transformer.Listener {
            override fun onCompleted(composition: Composition, exportResult: ExportResult) {
              running.remove(t)
              done(null)
            }

            override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
              running.remove(t)
              Log.w("MeloStore", "Could not cut a video", exportException)
              done(message(exportException))
            }
          })
          .build()
        running.add(t)
        val sequence = EditedMediaItemSequence.Builder(setOf(type)).addItem(item).build()
        val composition = Composition.Builder(sequence)
          .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
          .build()
        t.start(composition, out.path)
      } catch (e: Exception) {
        done("This video couldn’t be prepared.")
      }
    }
  }

  private fun message(e: ExportException): String = when (e.errorCode) {
    ExportException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
    ExportException.ERROR_CODE_DECODER_INIT_FAILED,
    ExportException.ERROR_CODE_DECODING_FAILED -> "This phone can’t open this kind of video."
    ExportException.ERROR_CODE_IO_FILE_NOT_FOUND,
    ExportException.ERROR_CODE_IO_UNSPECIFIED -> "This video couldn’t be read. Check that the phone has free space."
    else -> "This video couldn’t be prepared. Try again, or choose another one."
  }

  /** Width and height as shown (turned upright). */
  private fun displaySize(r: MediaMetadataRetriever): Pair<Int, Int>? {
    val w = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: return null
    val h = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: return null
    if (w <= 0 || h <= 0) return null
    val turn = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    return if (turn % 180 != 0) Pair(h, w) else Pair(w, h)
  }

  private fun <T> read(uri: String, use: MediaMetadataRetriever.() -> T): T {
    val r = MediaMetadataRetriever()
    try {
      r.setDataSource(context, Uri.parse(uri))
      return r.use()
    } finally {
      r.release()
    }
  }
}
