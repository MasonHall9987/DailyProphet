package expo.modules.kioskserver

import java.io.File

/**
 * Turns a raw upload into something the tablet can loop smoothly. Kept as an interface so the
 * upload pipeline can be tested on the JVM; the real one uses Android's media stack.
 */
interface VideoProcessor {
  /**
   * Reads [input] (any phone video) and writes a small muted H.264 mp4 to [output] plus a
   * jpeg preview to [thumb]. Throws [VideoRejected] when the file isn't a usable video.
   */
  fun process(input: File, output: File, thumb: File)
}

/** The video can't be used; [message] is safe to show to Mom. */
class VideoRejected(message: String, cause: Throwable? = null) : Exception(message, cause)
