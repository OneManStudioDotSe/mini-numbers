package se.onemanstudio

import org.junit.Test
import org.slf4j.LoggerFactory
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Start-up is tried again when the database does not answer yet, and gives up after the last try. */
class StartRetryTest {

    private val logger = LoggerFactory.getLogger("StartRetryTest")

    @Test
    fun `a start that succeeds at once is tried once`() {
        var tries = 0
        assertTrue(retryStart(attempts = 5, waitMs = 0, logger) { tries++; true })
        assertEquals(1, tries)
    }

    @Test
    fun `a start that fails twice succeeds on the third try`() {
        var tries = 0
        assertTrue(retryStart(attempts = 5, waitMs = 0, logger) { ++tries == 3 })
        assertEquals(3, tries)
    }

    @Test
    fun `a start that never succeeds stops after the last try`() {
        var tries = 0
        assertFalse(retryStart(attempts = 4, waitMs = 0, logger) { tries++; false })
        assertEquals(4, tries)
    }

    @Test
    fun `with one try there is no second one`() {
        var tries = 0
        assertFalse(retryStart(attempts = 1, waitMs = 0, logger) { tries++; false })
        assertEquals(1, tries)
    }
}
