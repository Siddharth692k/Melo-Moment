package expo.modules.melostore

import android.net.Uri
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile

private const val FOOTER_SIZE = 32
private val FOOTER_START = "MELOMOMT".toByteArray(Charsets.US_ASCII)
private val FOOTER_END = "MELO".toByteArray(Charsets.US_ASCII)
private val BACKUP_START = "MELOBAK1".toByteArray(Charsets.US_ASCII)

/** Memories are JPEGs (.jpg) or shared as .melo; chat apps sometimes add .bin or a number. */
private val NAMES = Regex("""\.(jpe?g|melo|melobackup|bin)$|\.melo""", RegexOption.IGNORE_CASE)

/**
 * Every memory and backup file under `root`, recognised by its contents (a few bytes at the end
 * or the start), not by its name. Hidden folders (caches, the bin), other apps' private folders
 * and the Melo Moment library are left out.
 */
internal fun findMeloFiles(root: File): List<Map<String, Any>> {
  val skip = setOf(File(root, "Android/data"), File(root, "Android/obb"), File(root, "Pictures/Melo Moment"))
  return root.walkTopDown()
    .onEnter { it == root || (!it.name.startsWith(".") && it !in skip) }
    .filter { !it.name.startsWith(".") && NAMES.containsMatchIn(it.name) && it.isFile }
    .mapNotNull { file ->
      kindOf(file)?.let {
        mapOf(
          "uri" to Uri.fromFile(file).toString(),
          "path" to file.path,
          "name" to file.name,
          "size" to file.length().toDouble(),
          "modified" to file.lastModified().toDouble(),
          "kind" to it,
        )
      }
    }
    .toList()
}

private fun kindOf(file: File): String? =
  try {
    RandomAccessFile(file, "r").use { f ->
      val length = f.length()
      if (length < FOOTER_SIZE + 4) return null
      val tail = ByteArray(FOOTER_SIZE)
      f.seek(length - FOOTER_SIZE)
      f.readFully(tail)
      if (tail.startsWith(FOOTER_START) && tail.copyOfRange(FOOTER_SIZE - FOOTER_END.size, FOOTER_SIZE).contentEquals(FOOTER_END)) {
        return "memory"
      }
      if (file.extension.lowercase().startsWith("jp")) return null
      val head = ByteArray(BACKUP_START.size)
      f.seek(0)
      f.readFully(head)
      if (head.contentEquals(BACKUP_START)) "backup" else null
    }
  } catch (e: IOException) {
    null // not readable: leave it out
  }

private fun ByteArray.startsWith(start: ByteArray) = size >= start.size && start.indices.all { this[it] == start[it] }
