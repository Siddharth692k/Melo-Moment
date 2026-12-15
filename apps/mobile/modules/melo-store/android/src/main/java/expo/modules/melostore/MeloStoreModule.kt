package expo.modules.melostore

import android.app.Activity
import android.app.RecoverableSecurityException
import android.content.ContentResolver
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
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

  private val resolver: ContentResolver
    get() = appContext.reactContext?.contentResolver ?: throw Exceptions.ReactContextLost()

  private val images: Uri
    get() = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)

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
      requireQ()
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg")
        put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val uri = resolver.insert(images, values) ?: throw MeloStoreException("Could not create $name")
      try {
        resolver.openOutputStream(uri, "w")?.use { it.write(bytes) }
          ?: throw MeloStoreException("Could not write $name")
        resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (e: Throwable) {
        resolver.delete(uri, null, null)
        throw e
      }
      mapOf("uri" to uri.toString(), "name" to (displayName(uri) ?: name), "relativePath" to relativePath)
    }

    /** Replaces the whole content of an existing file (used when a memory is edited). */
    AsyncFunction("overwrite") { uri: String, bytes: ByteArray ->
      resolver.openOutputStream(Uri.parse(uri), "wt")?.use { it.write(bytes) }
        ?: throw MeloStoreException("Could not write $uri")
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
     * The music on the phone (needs audio permission): title, artist, length and an address
     * the app can read. Ringtones, alarms and notification sounds are left out.
     */
    AsyncFunction("listMusic") {
      val audio = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
      val out = mutableListOf<Map<String, Any>>()
      val projection = arrayOf(
        MediaStore.Audio.Media._ID,
        MediaStore.Audio.Media.TITLE,
        MediaStore.Audio.Media.ARTIST,
        MediaStore.Audio.Media.DURATION,
        MediaStore.Audio.Media.DISPLAY_NAME,
        MediaStore.Audio.Media.MIME_TYPE,
        MediaStore.Audio.Media.SIZE,
      )
      resolver.query(
        audio,
        projection,
        "${MediaStore.Audio.Media.IS_MUSIC} != 0 AND ${MediaStore.Audio.Media.DURATION} > 5000",
        null,
        "${MediaStore.Audio.Media.TITLE} COLLATE NOCASE ASC",
      )?.use { c ->
        val id = c.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
        val title = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
        val artist = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
        val duration = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
        val name = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
        val mime = c.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
        val size = c.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
        while (c.moveToNext()) {
          out.add(
            mapOf(
              "uri" to Uri.withAppendedPath(audio, c.getLong(id).toString()).toString(),
              "title" to (c.getString(title) ?: c.getString(name) ?: "Song"),
              "artist" to (c.getString(artist)?.takeIf { it != "<unknown>" } ?: ""),
              "durationMs" to c.getLong(duration).toDouble(),
              "name" to (c.getString(name) ?: "song"),
              "mime" to (c.getString(mime) ?: "audio/mpeg"),
              "size" to c.getLong(size).toDouble(),
            )
          )
        }
      }
      out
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
