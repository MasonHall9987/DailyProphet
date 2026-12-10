package expo.modules.kioskserver

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class StateStoreTest {
  @get:Rule val tmp = TemporaryFolder()

  @Test fun readsNullBeforeFirstWrite() = assertNull(StateStore(File(tmp.root, "s.json")).read())

  @Test fun writeThenReadRoundTrips() {
    val store = StateStore(File(tmp.root, "s.json"))
    store.write("""{"a":1}""")
    assertEquals("""{"a":1}""", store.read())
  }

  @Test fun secondWriteReplacesTheFirst() {
    val store = StateStore(File(tmp.root, "s.json"))
    store.write("""{"a":1}""")
    store.write("""{"a":2}""")
    assertEquals("""{"a":2}""", store.read())
  }

  @Test fun survivesAFreshInstanceAndLeavesNoTempFile() {
    val f = File(tmp.root, "dir/s.json")
    StateStore(f).write("""{"ok":true}""")
    assertEquals("""{"ok":true}""", StateStore(f).read())
    assertFalse(File(f.parentFile, "s.json.tmp").exists())
  }

  @Test fun keepsNonAsciiText() {
    val store = StateStore(File(tmp.root, "s.json"))
    store.write("""{"t":"Café £5 — ✓"}""")
    assertEquals("""{"t":"Café £5 — ✓"}""", store.read())
  }
}
