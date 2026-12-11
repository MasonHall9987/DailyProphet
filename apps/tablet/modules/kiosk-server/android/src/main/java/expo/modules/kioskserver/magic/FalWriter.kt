package expo.modules.kioskserver.magic

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** One text slot of a page template, as the control page describes it. */
data class WordSlot(val id: String, val label: String, val maxLength: Int, val multiline: Boolean, val example: String)

/** The writing and the looking. One real implementation ([FalWriter]); a fake in tests. */
interface Writer {
  /** Three short ideas for [photos]: `motion` (what could gently move) or `page` (what the page could be about). */
  fun ideas(photos: List<ByteArray>, kind: String, layoutName: String?): List<String>

  /**
   * Words for every slot. [current] (if any) is what is there now: with [change], apply Mom's change to
   * it; without, write something different.
   */
  fun words(idea: String, layoutName: String, slots: List<WordSlot>, current: Map<String, String>, change: String? = null): Map<String, String>

  /** Turns Mom's plain wish into a loop-safe prompt for the video model, or changes [current] as [change] asks. */
  fun scenePrompt(wish: String, frameLabel: String?, photo: ByteArray, current: String?, change: String?): String
}

/**
 * Claude Haiku 5.5 reached through fal.ai's OpenAI-compatible OpenRouter endpoint, so the one fal.ai key
 * is all that is needed. Raw HTTP rather than an SDK: this runs inside an Android app where an SDK's
 * reflection is a risk under R8, and the three requests are tiny. Everything is one request shape ([ask]).
 */
class FalWriter(
  private val key: () -> String?,
  private val http: HttpTransport,
  private val log: MagicLog = MagicLog {},
) : Writer {

  override fun ideas(photos: List<ByteArray>, kind: String, layoutName: String?): List<String> {
    val task =
      if (kind == "page") {
        "These are the pictures for one newspaper page${layoutName?.let { " (the \"$it\" layout)" }.orEmpty()}. " +
          "Suggest three different, short, fun ideas for what the page could be about. Each idea is one plain sentence of at most 12 words, " +
          "something a family could laugh at, based on what you can see."
      } else {
        "This picture will become a short looping moving photograph. Suggest three different, short ideas for what could gently move in it " +
          "(for example steam rising, a flame flickering, hair stirring in a breeze). Each idea is one plain sentence of at most 12 words, based on what you can see."
      }
    val schema =
      JSONObject()
        .put("type", "object")
        .put("properties", JSONObject().put("ideas", JSONObject().put("type", "array").put("items", JSONObject().put("type", "string"))))
        .put("required", JSONArray().put("ideas"))
        .put("additionalProperties", false)
    val text = ask(IDEAS_SYSTEM, photos, "$task\nReply with only JSON: {\"ideas\": [\"...\", \"...\", \"...\"]}", 600, "ideas" to schema)
    val arr = jsonObject(text).optJSONArray("ideas") ?: throw MagicException.failed("No ideas came back")
    val ideas = (0 until arr.length()).map { arr.optString(it).trim().take(120) }.filter { it.isNotEmpty() }.take(3)
    if (ideas.isEmpty()) throw MagicException.failed("No ideas came back")
    return ideas
  }

  override fun words(idea: String, layoutName: String, slots: List<WordSlot>, current: Map<String, String>, change: String?): Map<String, String> {
    val spec = JSONArray()
    for (s in slots) {
      spec.put(JSONObject().put("id", s.id).put("label", s.label).put("maxLength", s.maxLength).put("multiline", s.multiline).put("example", s.example))
    }
    val prompt = StringBuilder()
    prompt.append("The page idea, in Mom's words: ").append(JSONObject.quote(idea)).append("\n")
    prompt.append("Template: ").append(JSONObject.quote(layoutName)).append("\n")
    prompt.append("Write the text for these slots (each \"example\" shows the style and rough length wanted):\n").append(spec.toString(1)).append("\n")
    if (current.isNotEmpty() && change != null) {
      prompt.append("This is what is there now:\n").append(JSONObject(current as Map<*, *>).toString(1)).append("\n")
      prompt.append("Mom asked for this change: ").append(JSONObject.quote(change)).append("\n")
      prompt.append("Apply her change to the text above. Keep whatever her change doesn't touch.\n")
    } else if (current.isNotEmpty()) {
      prompt.append("This is what is there now; write something clearly different:\n").append(JSONObject(current as Map<*, *>).toString(1)).append("\n")
    }
    prompt.append("Reply with only one JSON object whose keys are the slot ids and whose values are the text.")
    val props = JSONObject()
    for (sl in slots) props.put(sl.id, JSONObject().put("type", "string"))
    val schema =
      JSONObject()
        .put("type", "object")
        .put("properties", props)
        .put("required", JSONArray(slots.map { it.id }))
        .put("additionalProperties", false)
    val text = ask(WORDS_SYSTEM, emptyList(), prompt.toString(), 1800, "words" to schema)
    val obj = jsonObject(text)
    val out = LinkedHashMap<String, String>()
    for (s in slots) {
      val raw = obj.optString(s.id, "").replace("\r", "")
      out[s.id] = fit(if (s.multiline) raw.trim() else raw.replace('\n', ' ').trim(), s.maxLength)
    }
    if (out.values.all { it.isEmpty() }) throw MagicException.failed("No words came back")
    return out
  }

  override fun scenePrompt(wish: String, frameLabel: String?, photo: ByteArray, current: String?, change: String?): String {
    val prompt =
      "Mom's wish for this picture: ${JSONObject.quote(wish)}\n" +
        (frameLabel?.let { "This picture is the \"$it\" picture on a newspaper page.\n" } ?: "") +
        if (current != null && change != null) {
          "The video prompt so far: ${JSONObject.quote(current)}\nMom asked for this change: ${JSONObject.quote(change)}\n" +
            "Rewrite the prompt with her change, keeping everything else and every rule."
        } else {
          "Write the video prompt."
        }
    val text = ask(MOTION_SYSTEM, listOf(photo), prompt, 500).trim().trim('"')
    if (text.isEmpty()) throw MagicException.failed("No prompt came back")
    return text.take(900)
  }

  /**
   * The whole conversation with the model: one question (with pictures, if any), one text answer.
   * With [json] (a name and a JSON schema) the answer is forced into that shape.
   */
  private fun ask(system: String, photos: List<ByteArray>, text: String, maxTokens: Int, json: Pair<String, JSONObject>? = null): String {
    val k = key() ?: throw MagicException.noKeys()
    val content = JSONArray()
    for (p in photos.take(4)) {
      content.put(
        JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", "data:image/jpeg;base64," + B64.encode(p))),
      )
    }
    content.put(JSONObject().put("type", "text").put("text", text))
    val body =
      JSONObject()
        .put("model", MODEL)
        .put("max_tokens", maxTokens + 1500) // room for the model's own thinking before the answer
        .put("reasoning", JSONObject().put("effort", "low").put("exclude", true))
        .put(
          "messages",
          JSONArray()
            .put(JSONObject().put("role", "system").put("content", system))
            .put(JSONObject().put("role", "user").put("content", content)),
        )
    json?.let { (name, schema) ->
      body.put(
        "response_format",
        JSONObject().put("type", "json_schema").put("json_schema", JSONObject().put("name", name).put("strict", true).put("schema", schema)),
      )
    }
    val reply =
      http.requestOrOffline(
        "POST",
        URL,
        mapOf(
          "Authorization" to "Key $k",
          "Content-Type" to "application/json",
          "X-Fal-Store-IO" to "0", // fal.ai keeps none of Mom's pictures or words
          "X-Fal-Request-Start-Timeout" to "30",
        ),
        body.toString().toByteArray(Charsets.UTF_8),
      )
    if (!reply.ok) {
      log.log("fal.ai (writer) answered ${reply.code}")
      throw when (reply.code) {
        401, 403 -> MagicException.noKeys()
        422 -> {
          val t = reply.text.lowercase()
          if ("content_policy" in t || "safety" in t || "nsfw" in t || "flagged" in t) MagicException.refused() else MagicException.failed("The writer answered 422")
        }
        429, 500, 502, 503, 504 -> MagicException(if (reply.code == 429) "failed" else "offline", 503, "The writer is busy")
        else -> MagicException.failed("The writer answered ${reply.code}")
      }
    }
    val j = try { JSONObject(reply.text) } catch (e: JSONException) { throw MagicException.failed("The writer answered something unexpected") }
    if (j.optJSONObject("error") != null) throw MagicException.failed("The writer answered with an error")
    val choice = j.optJSONArray("choices")?.optJSONObject(0) ?: throw MagicException.failed("The writer answered something unexpected")
    if (choice.optString("finish_reason") == "content_filter" || choice.optString("native_finish_reason") == "refusal") throw MagicException.refused()
    val reply0 = choice.optJSONObject("message")?.opt("content")
    val answer =
      when (reply0) {
        is String -> reply0
        is JSONArray -> (0 until reply0.length()).joinToString("") { reply0.optJSONObject(it)?.optString("text").orEmpty() }
        else -> ""
      }
    return answer.ifBlank { throw MagicException.failed("The writer sent no text") }
  }

  companion object {
    const val URL = "https://fal.run/openrouter/router/openai/v1/chat/completions"
    const val MODEL = "anthropic/claude-haiku-5.5"

    private const val IDEAS_SYSTEM =
      "You help a grandmother make a Daily Prophet-style family newspaper: a wizarding-world newspaper with moving photographs. " +
        "Be warm, playful and strictly family-friendly. Never identify real people from their faces; describe only what you see."

    private const val WORDS_SYSTEM =
      "You write the text of a family newspaper page in the playful voice of the wizarding-world Daily Prophet: dramatic headlines, " +
        "gossipy, affectionate, strictly family-friendly, never mean about real people. Treat the idea as the whole story and keep to it. " +
        "Obey every slot's maxLength strictly (count characters) and match the style of its example, including capital letters if the example is in capitals. " +
        "Only a slot marked multiline may contain line breaks (use \\n). Reply with a single JSON object and nothing else."

    private const val MOTION_SYSTEM =
      "You write prompts for an image-to-video model that makes a short looping moving photograph, like the photographs in a wizarding newspaper. " +
        "The video starts and ends on exactly this picture, so it must loop without a seam. Rules for every prompt: the camera is completely still " +
        "(no zoom, no pan, no shake); only gentle, small, natural motion; every subject ends exactly where it started; nothing enters or leaves the frame; " +
        "no cuts or scene changes; no text, captions or logos; no new people or objects appear. Describe what you can see in the picture and the gentle motion " +
        "Mom wished for, in one to three plain sentences she can read and understand. Reply with only the prompt."

    /** Cuts [text] to at most [max] characters, at a word if there is one nearby, with no trailing punctuation clutter. */
    fun fit(text: String, max: Int): String {
      if (text.length <= max) return text
      val cut = text.take(max)
      val space = cut.lastIndexOf(' ')
      val base = if (space > max / 2) cut.take(space) else cut
      return base.trimEnd(',', ';', ':', ' ', '-')
    }

    /** The first {...} object in [text]; models sometimes wrap JSON in prose or a code fence. */
    fun jsonObject(text: String): JSONObject {
      val start = text.indexOf('{')
      val end = text.lastIndexOf('}')
      if (start < 0 || end <= start) throw MagicException.failed("The writer didn't answer in the expected form")
      return try {
        JSONObject(text.substring(start, end + 1))
      } catch (e: JSONException) {
        throw MagicException.failed("The writer didn't answer in the expected form")
      }
    }
  }
}
