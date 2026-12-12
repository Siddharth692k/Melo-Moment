package expo.modules.melostore

import android.content.ContentResolver
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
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
class MeloStoreModule : Module() {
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
        while (c.moveToNext()) {
          val uri = Uri.withAppendedPath(images, c.getLong(idCol).toString())
          out.add(
            mapOf(
              "uri" to uri.toString(),
              "name" to (c.getString(nameCol) ?: ""),
              "relativePath" to (c.getString(pathCol) ?: ""),
              "modified" to c.getLong(modCol).toDouble(),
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
