package expo.modules.kioskserver

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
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
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/**
 * Shrinks phone videos for the tablet: H.264, short side 720 px (frames are ~630 px wide on
 * screen), at most 30 fps, no audio (the page plays muted), HDR tone-mapped to SDR. Clips that
 * already fit are copied as they are instead of being re-encoded.
 */
class AndroidVideoProcessor(private val context: Context) : VideoProcessor {
  private val main = Handler(Looper.getMainLooper())

  override fun process(input: File, output: File, thumb: File) {
    val info = probe(input) ?: throw VideoRejected("That file doesn't look like a video")
    if (info.fitsAsIs) input.copyTo(output, overwrite = true) else transcode(input, output)
    makeThumbnail(output, thumb)
  }

  private data class Probe(val mime: String, val shortSide: Int, val fps: Float, val isMp4: Boolean) {
    val fitsAsIs get() = isMp4 && mime == MediaFormat.MIMETYPE_VIDEO_AVC && shortSide <= TARGET_SHORT_SIDE && fps <= MAX_FPS + 0.5f
  }

  private fun probe(file: File): Probe? {
    val ex = MediaExtractor()
    return try {
      ex.setDataSource(file.absolutePath)
      val track = (0 until ex.trackCount).map { ex.getTrackFormat(it) }.firstOrNull { it.getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true } ?: return null
      val w = track.getInteger(MediaFormat.KEY_WIDTH)
      val h = track.getInteger(MediaFormat.KEY_HEIGHT)
      val fps = if (track.containsKey(MediaFormat.KEY_FRAME_RATE)) track.getInteger(MediaFormat.KEY_FRAME_RATE).toFloat() else 30f
      val mime = track.getString(MediaFormat.KEY_MIME) ?: return null
      val hasAudio = (0 until ex.trackCount).any { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true }
      // Audio-carrying clips are re-encoded too, to drop the sound and save space.
      Probe(mime, minOf(w, h), fps, isMp4 = !hasAudio && file.readHeader().isMp4())
    } catch (e: Exception) {
      null
    } finally {
      ex.release()
    }
  }

  private fun ByteArray.isMp4() = size >= 12 && String(this, 4, 4, Charsets.ISO_8859_1) == "ftyp"

  private fun File.readHeader(): ByteArray = inputStream().use { it.readNBytes(12) }

  private fun transcode(input: File, output: File) {
    val done = CompletableFuture<Unit>()
    output.delete()
    main.post {
      try {
        val effects = Effects(emptyList(), listOf<Effect>(Presentation.createForShortSide(TARGET_SHORT_SIDE), FrameDropEffect.createDefaultFrameDropEffect(MAX_FPS)))
        val item = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(input))).setRemoveAudio(true).setEffects(effects).build()
        val composition =
          Composition.Builder(EditedMediaItemSequence.Builder(item).build())
            .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
            .build()
        val encoder =
          DefaultEncoderFactory.Builder(context)
            .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(VIDEO_BITRATE).build())
            .build()
        val transformer =
          Transformer.Builder(context)
            .setVideoMimeType(MimeTypes.VIDEO_H264)
            .setEncoderFactory(encoder)
            .addListener(
              object : Transformer.Listener {
                override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                  done.complete(Unit)
                }

                override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
                  done.completeExceptionally(exportException)
                }
              },
            )
            .build()
        transformer.start(composition, output.absolutePath)
      } catch (e: Exception) {
        done.completeExceptionally(e)
      }
    }
    try {
      done.get(TRANSCODE_TIMEOUT_MIN, TimeUnit.MINUTES)
    } catch (e: TimeoutException) {
      throw VideoRejected("That video took too long to prepare", e)
    } catch (e: Exception) {
      throw VideoRejected("This tablet couldn't convert that video", e)
    }
    if (!output.isFile || output.length() == 0L) throw VideoRejected("This tablet couldn't convert that video")
  }

  private fun makeThumbnail(video: File, thumb: File) {
    val r = MediaMetadataRetriever()
    try {
      r.setDataSource(video.absolutePath)
      val frame = r.getFrameAtTime(1_000_000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: r.getFrameAtTime(0) ?: throw VideoRejected("Couldn't read that video")
      val scale = THUMB_WIDTH.toFloat() / frame.width
      val small = Bitmap.createScaledBitmap(frame, THUMB_WIDTH, maxOf(1, (frame.height * scale).toInt()), true)
      thumb.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 80, it) }
    } catch (e: VideoRejected) {
      throw e
    } catch (e: Exception) {
      throw VideoRejected("Couldn't read that video", e)
    } finally {
      r.release()
    }
  }

  companion object {
    const val TARGET_SHORT_SIDE = 720
    const val MAX_FPS = 30f
    const val VIDEO_BITRATE = 4_000_000
    const val THUMB_WIDTH = 360
    const val TRANSCODE_TIMEOUT_MIN = 20L
  }
}
