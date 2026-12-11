package expo.modules.kioskserver

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class PresetInstallerTest {
  @get:Rule val tmp = TemporaryFolder()

  private fun bundle(vararg files: Pair<String, String>): DirAssets {
    val root = tmp.newFolder()
    File(root, "web/media").mkdirs()
    files.forEach { (n, c) -> File(root, "web/media/$n").also { it.parentFile?.mkdirs() }.writeText(c) }
    return DirAssets(root)
  }

  @Test fun copiesEveryBundledClip() {
    val presets = File(tmp.root, "presets")
    assertTrue(PresetInstaller.install(bundle("a.mp4" to "AAA", "b.mp4" to "BB"), presets, "v1"))
    assertEquals("AAA", File(presets, "a.mp4").readText())
    assertEquals("BB", File(presets, "b.mp4").readText())
  }

  @Test fun skipsWhenTheBuildIsUnchanged() {
    val presets = File(tmp.root, "presets")
    val assets = bundle("a.mp4" to "AAA")
    PresetInstaller.install(assets, presets, "v1")
    File(presets, "a.mp4").writeText("edited")
    assertFalse(PresetInstaller.install(assets, presets, "v1"))
    assertEquals("edited", File(presets, "a.mp4").readText())
  }

  @Test fun reinstallsAndDropsStaleClipsOnANewBuild() {
    val presets = File(tmp.root, "presets")
    PresetInstaller.install(bundle("old.mp4" to "OLD"), presets, "v1")
    assertTrue(PresetInstaller.install(bundle("new.mp4" to "NEW"), presets, "v2"))
    assertFalse(File(presets, "old.mp4").exists())
    assertEquals("NEW", File(presets, "new.mp4").readText())
  }

  @Test fun toleratesABuildWithNoClips() {
    val presets = File(tmp.root, "presets")
    assertTrue(PresetInstaller.install(DirAssets(tmp.newFolder()), presets, "v1"))
    assertEquals(emptyList<String>(), presets.listFiles { f -> f.name != ".installed" }?.toList())
  }

  @Test fun copiesTemplateFoldersOneLevelDeep() {
    val presets = File(tmp.root, "presets")
    val assets = bundle("top.mp4" to "T", "front-page/a.mp4" to "A", "wanted-poster/b.mp4" to "B", "front-page/deeper/c.mp4" to "C")
    assertTrue(PresetInstaller.install(assets, presets, "v1"))
    assertEquals("T", File(presets, "top.mp4").readText())
    assertEquals("A", File(presets, "front-page/a.mp4").readText())
    assertEquals("B", File(presets, "wanted-poster/b.mp4").readText())
    assertFalse(File(presets, "front-page/deeper").exists())
  }

  @Test fun dropsStaleTemplateFoldersOnANewBuild() {
    val presets = File(tmp.root, "presets")
    PresetInstaller.install(bundle("front-page/old.mp4" to "OLD"), presets, "v1")
    PresetInstaller.install(bundle("front-page/new.mp4" to "NEW"), presets, "v2")
    assertFalse(File(presets, "front-page/old.mp4").exists())
    assertEquals("NEW", File(presets, "front-page/new.mp4").readText())
  }

  @Test fun ignoresFoldersThatAreNotTemplateIds() {
    val presets = File(tmp.root, "presets")
    PresetInstaller.install(bundle("Not A Template/a.mp4" to "A", ".hidden/b.mp4" to "B"), presets, "v1")
    assertEquals(listOf(".installed"), presets.list()?.toList())
  }
}
