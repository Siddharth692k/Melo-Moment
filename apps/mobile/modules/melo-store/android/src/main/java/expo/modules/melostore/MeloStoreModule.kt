package expo.modules.melostore

import android.app.Activity
import android.app.RecoverableSecurityException
import android.content.ActivityNotFoundException
import android.content.ContentResolver
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.storage.StorageManager
import android.provider.MediaStore
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.FileInputStream
import java.nio.ByteBuffer
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * The public Melo Moment library on Android: JPEG files in Pictures/Melo Moment/<collection>/,
 * written and moved through MediaStore so the gallery and file managers see them.
 * Needs Android 10 (API 29) or newer for RELATIVE_PATH.
 *
 * Without photo permission MediaStore only returns files this app created, which is
 * exactly the library (ARCHITECTURE.md §4, risk R7 for reinstalls).
 */
private const val DELETE_REQUEST = 6051

class MeloStoreModule : Module() {
  /** Waiting for Android's "Allow Melo Moment to delete these items?" answer. */
  private var pendingDelete: Promise? = null

  private var videoExporter: VideoExporter? = null
  private var clipMaker: ClipMaker? = null

  private fun clips(): ClipMaker =
    clipMaker ?: ClipMaker(appContext.reactContext ?: throw Exceptions.ReactContextLost()).also { clipMaker = it }
  private var taps: android.media.SoundPool? = null
  private var tapId = 0
  @Volatile private var tapReady = false

  private fun tapPool(): android.media.SoundPool? {
    taps?.let { return it }
    val context = appContext.reactContext ?: return null
    val pool = android.media.SoundPool.Builder()
      .setMaxStreams(3)
      .setAudioAttributes(
        android.media.AudioAttributes.Builder()
          .setUsage(android.media.AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
          .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      .build()
    pool.setOnLoadCompleteListener { _, _, status -> tapReady = status == 0 }
    tapId = pool.load(context, R.raw.melo_tap, 1)
    taps = pool
    return pool
  }

  private val resolver: ContentResolver
    get() = appContext.reactContext?.contentResolver ?: throw Exceptions.ReactContextLost()

  private val images: Uri
    get() = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)

  private var focusHeld = false
  private var focusRequest: android.media.AudioFocusRequest? = null
  private var focusListener: android.media.AudioManager.OnAudioFocusChangeListener? = null

  private fun audioManager(): android.media.AudioManager? =
    appContext.reactContext?.getSystemService(android.content.Context.AUDIO_SERVICE) as? android.media.AudioManager

  private fun dropAudioFocus() {
    val audio = audioManager()
    if (audio != null) {
      if (Build.VERSION.SDK_INT >= 26) focusRequest?.let { audio.abandonAudioFocusRequest(it) }
      else focusListener?.let {
        @Suppress("DEPRECATION")
        audio.abandonAudioFocus(it)
      }
    }
    focusRequest = null
    focusListener = null
    focusHeld = false
  }

  override fun definition() = ModuleDefinition {
    Name("MeloStore")

    Constant("isSupported") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }

    /**
     * PBKDF2-HMAC-SHA256 on raw bytes (RFC 8018), for the vault's key stretching. The same
     * maths as the JavaScript version, but native, so 120,000 rounds take a fraction of a second
     * instead of several seconds. Runs on a background thread (AsyncFunction).
     */
    AsyncFunction("pbkdf2Sha256") { secret: ByteArray, salt: ByteArray, iterations: Int, length: Int ->
      pbkdf2Sha256(secret, salt, iterations, length)
    }

    /** Every image under `rootRelativePath` (e.g. "Pictures/Melo Moment/"), one level of folders deep or less. */
    AsyncFunction("list") { rootRelativePath: String ->
      requireQ()
      val out = mutableListOf<Map<String, Any>>()
      val projection = arrayOf(
        MediaStore.MediaColumns._ID,
        MediaStore.MediaColumns.DISPLAY_NAME,
        MediaStore.MediaColumns.RELATIVE_PATH,
        MediaStore.MediaColumns.DATE_MODIFIED,
        MediaStore.MediaColumns.OWNER_PACKAGE_NAME,
      )
      resolver.query(
        images,
        projection,
        "${MediaStore.MediaColumns.RELATIVE_PATH} LIKE ? AND ${MediaStore.MediaColumns.IS_PENDING} = 0",
        arrayOf("$rootRelativePath%"),
        null,
      )?.use { c ->
        val idCol = c.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
        val nameCol = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
        val pathCol = c.getColumnIndexOrThrow(MediaStore.MediaColumns.RELATIVE_PATH)
        val modCol = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_MODIFIED)
        val ownerCol = c.getColumnIndexOrThrow(MediaStore.MediaColumns.OWNER_PACKAGE_NAME)
        val me = appContext.reactContext?.packageName
        while (c.moveToNext()) {
          val uri = Uri.withAppendedPath(images, c.getLong(idCol).toString())
          out.add(
            mapOf(
              "uri" to uri.toString(),
              "name" to (c.getString(nameCol) ?: ""),
              "relativePath" to (c.getString(pathCol) ?: ""),
              "modified" to c.getLong(modCol).toDouble(),
              // False for files another app (or an earlier install of this app) created:
              // they're only visible with photo permission, and can't be changed without asking.
              "owned" to (c.getString(ownerCol) == me),
            )
          )
        }
      }
      out
    }

    /** Exact byte size of the file (MediaStore's SIZE column can lag behind after a rewrite). */
    AsyncFunction("size") { uri: String ->
      resolver.openFileDescriptor(Uri.parse(uri), "r")?.use { it.statSize.toDouble() }
        ?: throw MeloStoreException("Could not open $uri")
    }

    /** Reads `length` bytes starting at `offset`, without loading the rest of the file. */
    AsyncFunction("readRange") { uri: String, offset: Double, length: Int ->
      resolver.openFileDescriptor(Uri.parse(uri), "r")?.use { pfd ->
        FileInputStream(pfd.fileDescriptor).channel.use { ch ->
          ch.position(offset.toLong())
          val buf = ByteBuffer.allocate(length)
          while (buf.hasRemaining()) {
            if (ch.read(buf) < 0) break
          }
          if (buf.position() != length) throw MeloStoreException("File ended early: wanted $length bytes at $offset")
          buf.array()
        }
      } ?: throw MeloStoreException("Could not open $uri")
    }

    /** Creates a new JPEG in `relativePath` (e.g. "Pictures/Melo Moment/Goa 2024/"). Returns uri and final name. */
    AsyncFunction("create") { relativePath: String, name: String, bytes: ByteArray ->
      createImage(relativePath, name) { it.write(bytes) }
    }

    /** Like create, copied from a file://, so a big memory is never loaded as a whole. */
    AsyncFunction("createFromFile") { relativePath: String, name: String, from: String ->
      java.io.File(Uri.parse(from).path!!).inputStream().use { input -> createImage(relativePath, name) { input.copyTo(it, 1 shl 16) } }
    }

    /** Replaces the whole content of an existing file (used when a memory is edited). */
    AsyncFunction("overwrite") { uri: String, bytes: ByteArray ->
      resolver.openOutputStream(Uri.parse(uri), "wt")?.use { it.write(bytes) }
        ?: throw MeloStoreException("Could not write $uri")
      Unit
    }

    /** Like overwrite, copied from a file://. */
    AsyncFunction("overwriteFromFile") { uri: String, from: String ->
      java.io.File(Uri.parse(from).path!!).inputStream().use { input ->
        resolver.openOutputStream(Uri.parse(uri), "wt")?.use { input.copyTo(it, 1 shl 16) }
          ?: throw MeloStoreException("Could not write $uri")
      }
      Unit
    }

    /** Moves a file to another folder (another collection). The bytes don't change. */
    AsyncFunction("move") { uri: String, relativePath: String ->
      requireQ()
      val n = resolver.update(
        Uri.parse(uri),
        ContentValues().apply { put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath) },
        null,
        null,
      )
      if (n != 1) throw MeloStoreException("Could not move $uri")
      Unit
    }

    AsyncFunction("remove") { uri: String ->
      resolver.delete(Uri.parse(uri), null, null) > 0
    }

    /**
     * Every audio file in the phone's media library, each with a category, so the song picker
     * can show songs, recordings, WhatsApp audio, podcasts, ringtones and the rest in tabs.
     */
    AsyncFunction("listAudio") {
      val audio = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
      val out = mutableListOf<Map<String, Any>>()
      val sdk = android.os.Build.VERSION.SDK_INT
      @Suppress("DEPRECATION")
      val pathColumn = if (sdk >= 29) MediaStore.Audio.Media.RELATIVE_PATH else MediaStore.Audio.Media.DATA
      val columns = mutableListOf(
        MediaStore.Audio.Media._ID,
        MediaStore.Audio.Media.TITLE,
        MediaStore.Audio.Media.ARTIST,
        MediaStore.Audio.Media.DURATION,
        MediaStore.Audio.Media.DISPLAY_NAME,
        MediaStore.Audio.Media.MIME_TYPE,
        MediaStore.Audio.Media.SIZE,
        MediaStore.Audio.Media.DATE_ADDED,
        MediaStore.Audio.Media.IS_MUSIC,
        MediaStore.Audio.Media.IS_PODCAST,
        MediaStore.Audio.Media.IS_RINGTONE,
        MediaStore.Audio.Media.IS_ALARM,
        MediaStore.Audio.Media.IS_NOTIFICATION,
        pathColumn,
      )
      if (sdk >= 29) columns.add(MediaStore.Audio.Media.IS_AUDIOBOOK)
      if (sdk >= 31) columns.add(MediaStore.Audio.Media.IS_RECORDING)
      resolver.query(audio, columns.toTypedArray(), null, null, null)?.use { c ->
        fun col(name: String) = c.getColumnIndex(name)
        fun flag(i: Int) = i >= 0 && c.getInt(i) != 0
        val id = col(MediaStore.Audio.Media._ID)
        val title = col(MediaStore.Audio.Media.TITLE)
        val artist = col(MediaStore.Audio.Media.ARTIST)
        val duration = col(MediaStore.Audio.Media.DURATION)
        val name = col(MediaStore.Audio.Media.DISPLAY_NAME)
        val mime = col(MediaStore.Audio.Media.MIME_TYPE)
        val size = col(MediaStore.Audio.Media.SIZE)
        val added = col(MediaStore.Audio.Media.DATE_ADDED)
        val isMusic = col(MediaStore.Audio.Media.IS_MUSIC)
        val isPodcast = col(MediaStore.Audio.Media.IS_PODCAST)
        val isRingtone = col(MediaStore.Audio.Media.IS_RINGTONE)
        val isAlarm = col(MediaStore.Audio.Media.IS_ALARM)
        val isNotification = col(MediaStore.Audio.Media.IS_NOTIFICATION)
        val isAudiobook = if (sdk >= 29) col(MediaStore.Audio.Media.IS_AUDIOBOOK) else -1
        val isRecording = if (sdk >= 31) col(MediaStore.Audio.Media.IS_RECORDING) else -1
        val path = col(pathColumn)
        while (c.moveToNext()) {
          val where = (c.getString(path) ?: "").lowercase()
          val category = when {
            "whatsapp" in where -> "whatsapp"
            flag(isRingtone) || flag(isAlarm) || flag(isNotification) -> "alert"
            flag(isRecording) || "record" in where || "/call" in where || "voice" in where -> "recording"
            flag(isPodcast) || flag(isAudiobook) -> "podcast"
            flag(isMusic) -> "music"
            else -> "other"
          }
          out.add(
            mapOf(
              "uri" to Uri.withAppendedPath(audio, c.getLong(id).toString()).toString(),
              "title" to (c.getString(title) ?: c.getString(name) ?: "Audio"),
              "artist" to (c.getString(artist)?.takeIf { it != "<unknown>" } ?: ""),
              "durationMs" to c.getLong(duration).toDouble(),
              "name" to (c.getString(name) ?: "audio"),
              "mime" to (c.getString(mime) ?: "audio/mpeg"),
              "size" to c.getLong(size).toDouble(),
              "addedMs" to (c.getLong(added) * 1000).toDouble(),
              "category" to category,
            )
          )
        }
      }
      out
    }

    /**
     * Melo Moment's tap sound (res/raw/melo_tap.wav, a short clap made for the app) at `volume`
     * 0..1. SoundPool on the sonification channel: it doesn't take audio focus, so a memory's
     * song keeps playing, it follows the system volume, and it's silent on silent or vibrate.
     */
    // Audio focus for a playing memory, held here instead of by expo-audio (which plays without
    // asking). Outside a call it pauses other music; during a phone or VoIP call it asks for
    // nothing, so the memory plays mixed over the call. Losing focus (a call starts, another
    // app plays) sends onAudioFocusLost so the memory pauses.
    // The loudness of a song in `buckets` slices (0..1, the loudest slice is 1), for the
    // clip picker's waveform. Decoding takes seconds, so it runs on its own thread: the default
    // queue is one thread shared by every module, and the gallery couldn't open until it was done.
    // The first 12 minutes at most.
    AsyncFunction("waveform") { uri: String, buckets: Int ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val extractor = android.media.MediaExtractor()
      var codec: android.media.MediaCodec? = null
      try {
        if (uri.startsWith("content://")) extractor.setDataSource(context, Uri.parse(uri), null)
        else extractor.setDataSource(Uri.parse(uri).path ?: uri)
        var format: android.media.MediaFormat? = null
        for (i in 0 until extractor.trackCount) {
          val f = extractor.getTrackFormat(i)
          if (f.getString(android.media.MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
            extractor.selectTrack(i)
            format = f
            break
          }
        }
        val fmt = format ?: return@AsyncFunction emptyList<Double>()
        val durationUs = if (fmt.containsKey(android.media.MediaFormat.KEY_DURATION)) fmt.getLong(android.media.MediaFormat.KEY_DURATION) else 0L
        if (durationUs <= 0 || buckets <= 0) return@AsyncFunction emptyList<Double>()
        val limitUs = minOf(durationUs, 12L * 60 * 1_000_000)
        val decoder = android.media.MediaCodec.createDecoderByType(fmt.getString(android.media.MediaFormat.KEY_MIME)!!)
        codec = decoder
        decoder.configure(fmt, null, null, 0)
        decoder.start()
        val peaks = FloatArray(buckets)
        val info = android.media.MediaCodec.BufferInfo()
        var inputDone = false
        var outputDone = false
        while (!outputDone) {
          if (!inputDone) {
            val inIndex = decoder.dequeueInputBuffer(10_000)
            if (inIndex >= 0) {
              val input = decoder.getInputBuffer(inIndex)!!
              val size = extractor.readSampleData(input, 0)
              if (size < 0 || extractor.sampleTime > limitUs) {
                decoder.queueInputBuffer(inIndex, 0, 0, 0, android.media.MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                inputDone = true
              } else {
                decoder.queueInputBuffer(inIndex, 0, size, extractor.sampleTime, 0)
                extractor.advance()
              }
            }
          }
          val outIndex = decoder.dequeueOutputBuffer(info, 10_000)
          if (outIndex >= 0) {
            if (info.size > 0) {
              val out = decoder.getOutputBuffer(outIndex)!!
              out.position(info.offset)
              out.limit(info.offset + info.size)
              val samples = out.order(java.nio.ByteOrder.nativeOrder()).asShortBuffer()
              var peak = 0
              while (samples.hasRemaining()) {
                val v = kotlin.math.abs(samples.get().toInt())
                if (v > peak) peak = v
              }
              val b = ((info.presentationTimeUs.toDouble() / limitUs) * buckets).toInt().coerceIn(0, buckets - 1)
              val level = peak / 32768f
              if (level > peaks[b]) peaks[b] = level
            }
            decoder.releaseOutputBuffer(outIndex, false)
            if (info.flags and android.media.MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
          }
        }
        val loudest = peaks.maxOrNull() ?: 0f
        peaks.map { if (loudest > 0f) (it / loudest).toDouble() else 0.0 }
      } finally {
        try {
          codec?.stop()
        } catch (_: Exception) {
        }
        codec?.release()
        extractor.release()
      }
    }.runOnQueue(appContext.backgroundCoroutineScope)

    Function("holdAudioFocus") {
      val audio = audioManager() ?: return@Function false
      if (audio.mode == android.media.AudioManager.MODE_IN_CALL || audio.mode == android.media.AudioManager.MODE_IN_COMMUNICATION) {
        return@Function false
      }
      if (focusHeld) return@Function true
      val listener = android.media.AudioManager.OnAudioFocusChangeListener { change ->
        if (change == android.media.AudioManager.AUDIOFOCUS_LOSS || change == android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
          dropAudioFocus()
          sendEvent("onAudioFocusLost", mapOf<String, Any>())
        }
      }
      val granted = if (Build.VERSION.SDK_INT >= 26) {
        val request = android.media.AudioFocusRequest.Builder(android.media.AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .setAudioAttributes(
            android.media.AudioAttributes.Builder()
              .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
              .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC)
              .build(),
          )
          .setOnAudioFocusChangeListener(listener)
          .build()
        focusRequest = request
        audio.requestAudioFocus(request)
      } else {
        focusListener = listener
        @Suppress("DEPRECATION")
        audio.requestAudioFocus(listener, android.media.AudioManager.STREAM_MUSIC, android.media.AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      }
      focusHeld = granted == android.media.AudioManager.AUDIOFOCUS_REQUEST_GRANTED
      focusHeld
    }

    Function("releaseAudioFocus") { dropAudioFocus() }

    Function("playClick") { volume: Double ->
      val pool = tapPool() ?: return@Function
      if (!tapReady) return@Function
      val v = volume.toFloat().coerceIn(0f, 1f)
      pool.play(tapId, v, v, 1, 0, 1f)
    }

    /** Loads the tap sound ahead of time, so the first tap isn't silent. */
    Function("prepareClick") {
      tapPool()
      Unit
    }

    OnDestroy {
      taps?.release()
      taps = null
      tapReady = false
    }

    /**
     * Copies an audio file's AAC sound into an M4A file, without re-encoding. Raw AAC (".aac",
     * ADTS) has no index, so players can't tell its length or seek in it; in an M4A they can.
     * Returns false if the sound isn't AAC (nothing is written then).
     */
    AsyncFunction("remuxToM4a") { from: String, to: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val extractor = android.media.MediaExtractor()
      try {
        extractor.setDataSource(context, Uri.parse(from), null)
        var track = -1
        var format: android.media.MediaFormat? = null
        for (i in 0 until extractor.trackCount) {
          val f = extractor.getTrackFormat(i)
          if (f.getString(android.media.MediaFormat.KEY_MIME) == android.media.MediaFormat.MIMETYPE_AUDIO_AAC) {
            track = i
            format = f
            break
          }
        }
        if (track < 0 || format == null) return@AsyncFunction false
        extractor.selectTrack(track)
        val outPath = Uri.parse(to).path ?: to
        java.io.File(outPath).delete()
        val muxer = android.media.MediaMuxer(outPath, android.media.MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        try {
          val out = muxer.addTrack(format)
          muxer.start()
          val buffer = ByteBuffer.allocate(1 shl 18)
          val info = android.media.MediaCodec.BufferInfo()
          while (true) {
            val size = extractor.readSampleData(buffer, 0)
            if (size < 0) break
            info.set(0, size, extractor.sampleTime, if (extractor.sampleFlags and android.media.MediaExtractor.SAMPLE_FLAG_SYNC != 0) android.media.MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
            muxer.writeSampleData(out, buffer, info)
            extractor.advance()
          }
          muxer.stop()
        } finally {
          muxer.release()
        }
        true
      } finally {
        extractor.release()
      }
    }

    Events("onVideoProgress", "onAudioFocusLost")

    /** Makes an MP4 of a memory (see VideoExporter). Resolves with the file's path. */
    // Places matching typed words, from the phone's own address lookup (Google's on most
    // phones). Only the names are returned; coordinates are not.
    AsyncFunction("searchPlaces") { query: String, max: Int, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      if (!android.location.Geocoder.isPresent()) {
        promise.resolve(emptyList<Map<String, String?>>())
        return@AsyncFunction
      }
      val geocoder = android.location.Geocoder(context, java.util.Locale.getDefault())
      fun names(list: List<android.location.Address>) = list.map { a ->
        mapOf(
          "name" to a.featureName,
          "street" to a.thoroughfare,
          "streetNumber" to a.subThoroughfare,
          "district" to a.subLocality,
          "city" to a.locality,
          "subregion" to a.subAdminArea,
          "region" to a.adminArea,
          "country" to a.countryName,
        )
      }
      try {
        if (Build.VERSION.SDK_INT >= 33) {
          geocoder.getFromLocationName(query, max, object : android.location.Geocoder.GeocodeListener {
            override fun onGeocode(addresses: MutableList<android.location.Address>) = promise.resolve(names(addresses))
            override fun onError(errorMessage: String?) = promise.reject("ERR_PLACES", errorMessage ?: "Place search failed", null)
          })
        } else {
          @Suppress("DEPRECATION")
          promise.resolve(names(geocoder.getFromLocationName(query, max) ?: emptyList()))
        }
      } catch (e: Exception) {
        promise.reject("ERR_PLACES", e.message ?: "Place search failed", e)
      }
    }

    AsyncFunction("exportVideo") { spec: String, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val exporter = videoExporter ?: VideoExporter(context).also { videoExporter = it }
      exporter.start(
        spec,
        { progress -> sendEvent("onVideoProgress", mapOf("progress" to progress)) },
        { path, error ->
          if (path != null) promise.resolve(path) else promise.reject(MeloStoreException(error ?: "Couldn’t make the video."))
        },
      )
    }

    /** Cuts and shrinks a part of a video for a memory (see ClipMaker). */
    AsyncFunction("makeClip") { uri: String, startMs: Double, endMs: Double, promise: Promise ->
      clips().make(uri, startMs.toLong(), endMs.toLong()) { result, error ->
        if (result != null) promise.resolve(result) else promise.reject(MeloStoreException(error ?: "This video couldn’t be prepared."))
      }
    }

    AsyncFunction("videoFrames") { uri: String, count: Int, height: Int -> clips().frames(uri, count, height) }

    /** Stops the video being made. */
    Function("cancelVideo") {
      videoExporter?.cancel()
      Unit
    }

    /** Renames a file this app owns (its folder doesn't change). */
    AsyncFunction("rename") { uri: String, name: String ->
      val n = resolver.update(
        Uri.parse(uri),
        ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, name) },
        null,
        null,
      )
      if (n != 1) throw MeloStoreException("Could not rename $uri")
      Unit
    }

    /**
     * Deletes files this app doesn't own, after Android's own confirmation dialog
     * ("Allow Melo Moment to delete these items?"). Resolves true when the user allowed it.
     * Android 11+; on Android 10 each file is asked about separately.
     */
    AsyncFunction("deleteWithConsent") { uris: List<String>, promise: Promise ->
      requireQ()
      if (pendingDelete != null) throw MeloStoreException("Already waiting for an answer.")
      val parsed = uris.map { Uri.parse(it) }
      val activity = appContext.throwingActivity
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val request = MediaStore.createDeleteRequest(resolver, parsed)
        pendingDelete = promise
        activity.startIntentSenderForResult(request.intentSender, DELETE_REQUEST, null, 0, 0, 0)
      } else {
        // Android 10: delete what we may; ask for the first one that needs consent.
        for (u in parsed) {
          try {
            resolver.delete(u, null, null)
          } catch (e: RecoverableSecurityException) {
            pendingDelete = promise
            activity.startIntentSenderForResult(e.userAction.actionIntent.intentSender, DELETE_REQUEST, null, 0, 0, 0)
            return@AsyncFunction
          }
        }
        promise.resolve(true)
      }
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode != DELETE_REQUEST) return@OnActivityResult
      val p = pendingDelete ?: return@OnActivityResult
      pendingDelete = null
      p.resolve(payload.resultCode == Activity.RESULT_OK)
    }

    /**
     * Removes a folder under shared storage if it is empty (MediaStore leaves empty folders
     * behind after a move). Best effort: returns false if Android doesn't allow it.
     */
    AsyncFunction("removeEmptyFolder") { relativePath: String ->
      val dir = java.io.File(Environment.getExternalStorageDirectory(), relativePath)
      dir.isDirectory && (dir.list()?.isEmpty() == true) && dir.delete()
    }

    /** "All files access" (Android 11+): needed to see files other apps saved, such as a .melo from a chat. */
    Function("hasAllFilesAccess") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()
    }

    /** Opens Android's "All files access" switch for this app. */
    AsyncFunction("openAllFilesSettings") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) throw MeloStoreException("This needs Android 11 or newer.")
      val activity = appContext.throwingActivity
      try {
        activity.startActivity(
          Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${activity.packageName}"))
        )
      } catch (e: ActivityNotFoundException) {
        activity.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)) // the list of all apps
      }
      Unit
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)

    /** The processor types this phone's Android runs apps for. */
    Function("abis") { Build.SUPPORTED_ABIS.toList() }

    Function("canInstallApks") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()
    }

    /**
     * Opens Android's installer for a downloaded update. Android asks the user, asks once for
     * "install unknown apps", and refuses an APK signed with another key.
     */
    AsyncFunction("installApk") { contentUri: String, mime: String ->
      try {
        appContext.throwingActivity.startActivity(
          Intent(Intent.ACTION_VIEW)
            .setDataAndType(Uri.parse(contentUri), mime)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        )
      } catch (e: ActivityNotFoundException) {
        throw MeloStoreException("This phone has no app installer.")
      }
      Unit
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)

    /** Memories and backups anywhere in shared storage outside the library folder. Only reads. */
    AsyncFunction("findMeloFiles") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !Environment.isExternalStorageManager()) {
        throw MeloStoreException("Melo Moment isn’t allowed to look through this phone’s files.")
      }
      val storage = appContext.reactContext?.getSystemService(StorageManager::class.java) ?: throw Exceptions.ReactContextLost()
      storage.storageVolumes
        .filter { it.state == Environment.MEDIA_MOUNTED }
        .mapNotNull { it.directory }
        .flatMap { findMeloFiles(it) }
    }.runOnQueue(appContext.backgroundCoroutineScope)
  }

  private fun createImage(relativePath: String, name: String, write: (java.io.OutputStream) -> Unit): Map<String, String> {
    requireQ()
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg")
      put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = resolver.insert(images, values) ?: throw MeloStoreException("Could not create $name")
    try {
      resolver.openOutputStream(uri, "w")?.use(write)
        ?: throw MeloStoreException("Could not write $name")
      resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (e: Throwable) {
      resolver.delete(uri, null, null)
      throw e
    }
    return mapOf("uri" to uri.toString(), "name" to (displayName(uri) ?: name), "relativePath" to relativePath)
  }

  private fun displayName(uri: Uri): String? =
    resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { c ->
      if (c.moveToFirst()) c.getString(0) else null
    }

  private fun requireQ() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      throw MeloStoreException("The public Melo Moment folder needs Android 10 or newer.")
    }
  }
}

class MeloStoreException(message: String) : CodedException(message)

internal fun pbkdf2Sha256(secret: ByteArray, salt: ByteArray, iterations: Int, length: Int): ByteArray {
  require(iterations > 0 && length > 0)
  val mac = Mac.getInstance("HmacSHA256")
  // An empty key is not allowed by SecretKeySpec; HMAC pads short keys with zeros anyway.
  mac.init(SecretKeySpec(if (secret.isEmpty()) ByteArray(1) else secret, "HmacSHA256"))
  val hLen = mac.macLength
  val out = ByteArray(length)
  var block = 1
  var pos = 0
  while (pos < length) {
    mac.update(salt)
    mac.update(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
    var u = mac.doFinal()
    val t = u.copyOf()
    for (i in 1 until iterations) {
      u = mac.doFinal(u)
      for (j in t.indices) t[j] = (t[j].toInt() xor u[j].toInt()).toByte()
    }
    val n = minOf(hLen, length - pos)
    System.arraycopy(t, 0, out, pos, n)
    pos += n
    block++
  }
  return out
}
