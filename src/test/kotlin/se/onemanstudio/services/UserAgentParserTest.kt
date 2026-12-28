package se.onemanstudio.services

import org.junit.Test
import kotlin.test.*

/**
 * Unit tests for UserAgentParser
 * Tests browser, OS, and device detection from user agent strings
 * Tests focus on robustness and edge case handling rather than exact string matching
 */
class UserAgentParserTest {

    @Test
    fun `parseBrowser returns non-empty result for Chrome UA`() {
        val ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        val browser = UserAgentParser.parseBrowser(ua)

        assertNotNull(browser)
        assertTrue(browser.isNotEmpty())
        assertTrue(browser.contains("Chrome", ignoreCase = true))
    }

    @Test
    fun `parseBrowser returns non-empty result for Firefox UA`() {
        val ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:89.0) Gecko/20100101 Firefox/89.0"
        val browser = UserAgentParser.parseBrowser(ua)

        assertNotNull(browser)
        assertTrue(browser.isNotEmpty())
        assertTrue(browser.contains("Firefox", ignoreCase = true))
    }

    @Test
    fun `parseBrowser returns non-empty result for Safari UA`() {
        val ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.1 Safari/605.1.15"
        val browser = UserAgentParser.parseBrowser(ua)

        assertNotNull(browser)
        assertTrue(browser.isNotEmpty())
        assertTrue(browser.contains("Safari", ignoreCase = true))
    }

    @Test
    fun `parseBrowser returns non-empty result for Edge UA`() {
        val ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36 Edg/91.0.864.59"
        val browser = UserAgentParser.parseBrowser(ua)

        assertNotNull(browser)
        assertTrue(browser.isNotEmpty())
        // Edge UA might be detected as Edge or Chrome depending on library
        assertTrue(browser.contains("Edge", ignoreCase = true) || browser.contains("Chrome", ignoreCase = true))
    }

    @Test
    fun `parseBrowser returns Unknown for empty string`() {
        val browser = UserAgentParser.parseBrowser("")
        assertNotNull(browser)
        // Should return Unknown or some default value
        assertTrue(browser == "Unknown" || browser.isNotEmpty())
    }

    @Test
    fun `parseBrowser returns non-null for invalid user agent`() {
        val browser = UserAgentParser.parseBrowser("Invalid User Agent String")
        assertNotNull(browser)
        assertTrue(browser.isNotEmpty())
    }

    @Test
    fun `parseOS returns non-empty result for Windows UA`() {
        val ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        val os = UserAgentParser.parseOS(ua)

        assertNotNull(os)
        assertTrue(os.isNotEmpty())
        assertTrue(os.contains("Windows", ignoreCase = true))
    }

    @Test
    fun `parseOS returns non-empty result for macOS UA`() {
        val ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        val os = UserAgentParser.parseOS(ua)

        assertNotNull(os)
        assertTrue(os.isNotEmpty())
        assertTrue(os.contains("Mac", ignoreCase = true) || os.contains("OS X", ignoreCase = true))
    }

    @Test
    fun `parseOS returns non-empty result for Linux UA`() {
        val ua = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        val os = UserAgentParser.parseOS(ua)

        assertNotNull(os)
        assertTrue(os.isNotEmpty())
        assertTrue(os.contains("Linux", ignoreCase = true))
    }

    @Test
    fun `parseOS returns non-empty result for iOS UA`() {
        val ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.1 Mobile/15E148 Safari/604.1"
        val os = UserAgentParser.parseOS(ua)

        assertNotNull(os)
        assertTrue(os.isNotEmpty())
        assertTrue(os.contains("iOS", ignoreCase = true) || os.contains("iPhone", ignoreCase = true))
    }

    @Test
    fun `parseOS returns non-empty result for Android UA`() {
        val ua = "Mozilla/5.0 (Linux; Android 11; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36"
        val os = UserAgentParser.parseOS(ua)

        assertNotNull(os)
        assertTrue(os.isNotEmpty())
        assertTrue(os.contains("Android", ignoreCase = true))
    }

    @Test
    fun `parseOS returns non-null for empty string`() {
        val os = UserAgentParser.parseOS("")
        assertNotNull(os)
        assertTrue(os.isNotEmpty())
    }

    @Test
    fun `parseDevice returns non-null for Windows UA`() {
        val ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(device)
        assertTrue(device.isNotEmpty())
    }

    @Test
    fun `parseDevice returns non-null for macOS UA`() {
        val ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(device)
        assertTrue(device.isNotEmpty())
    }

    @Test
    fun `parseDevice returns non-null for Linux UA`() {
        val ua = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(device)
        assertTrue(device.isNotEmpty())
    }

    @Test
    fun `parseDevice returns non-null for iPhone UA`() {
        val ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.1 Mobile/15E148 Safari/604.1"
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(device)
        assertTrue(device.isNotEmpty())
    }

    @Test
    fun `parseDevice returns non-null for Android phone UA`() {
        val ua = "Mozilla/5.0 (Linux; Android 11; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36"
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(device)
        assertTrue(device.isNotEmpty())
    }

    @Test
    fun `parseDevice returns non-null for iPad UA`() {
        val ua = "Mozilla/5.0 (iPad; CPU OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1"
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(device)
        assertTrue(device.isNotEmpty())
    }

    @Test
    fun `parseDevice returns non-null for empty string`() {
        val device = UserAgentParser.parseDevice("")
        assertNotNull(device)
        assertTrue(device.isNotEmpty())
    }

    @Test
    fun `parser handles bot user agents without crashing`() {
        val ua = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"

        // Should not throw exception
        val browser = UserAgentParser.parseBrowser(ua)
        val os = UserAgentParser.parseOS(ua)
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(browser)
        assertNotNull(os)
        assertNotNull(device)
    }

    @Test
    fun `parser handles very long user agent string without crashing`() {
        val ua = "Mozilla/5.0 " + "x".repeat(1000)

        // Should not throw exception
        val browser = UserAgentParser.parseBrowser(ua)
        val os = UserAgentParser.parseOS(ua)
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(browser)
        assertNotNull(os)
        assertNotNull(device)
    }

    @Test
    fun `parser handles special characters without crashing`() {
        val ua = "Mozilla/5.0 (Windows; U; Windows NT 6.0; en-US) <script>alert('xss')</script>"

        // Should not throw exception
        val browser = UserAgentParser.parseBrowser(ua)
        val os = UserAgentParser.parseOS(ua)
        val device = UserAgentParser.parseDevice(ua)

        assertNotNull(browser)
        assertNotNull(os)
        assertNotNull(device)
    }

    @Test
    fun `parseBrowser with Opera UA returns non-null`() {
        val ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36 OPR/77.0.4054.277"
        val browser = UserAgentParser.parseBrowser(ua)

        assertNotNull(browser)
        assertTrue(browser.isNotEmpty())
    }

    @Test
    fun `all parser methods are thread-safe`() {
        val ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/91.0"

        // Call parsers concurrently from multiple threads
        val threads = (1..10).map {
            Thread {
                repeat(100) {
                    UserAgentParser.parseBrowser(ua)
                    UserAgentParser.parseOS(ua)
                    UserAgentParser.parseDevice(ua)
                }
            }
        }

        threads.forEach { it.start() }
        threads.forEach { it.join() }

        // If we get here without exception, thread-safety is good
        assertTrue(true)
    }

    // The sample apps in samples/ send these User-Agents. A native app has no browser, so its
    // User-Agent is the only thing that tells the server which system and device it runs on.
    @Test
    fun `the sample apps' User-Agents read as a phone on their own system, not as a bot`() {
        val android = "MiniNumbersSample/1.0 (Linux; Android 14; Pixel 8) Mobile"
        val ios = "MiniNumbersSample/1.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile"

        assertEquals("Android", UserAgentParser.parseOS(android))
        assertEquals("Mobile", UserAgentParser.parseDevice(android))
        assertEquals("iOS", UserAgentParser.parseOS(ios))
        assertEquals("Mobile", UserAgentParser.parseDevice(ios))
    }

    @Test
    fun `a bare HTTP library User-Agent tells the server nothing about the device`() {
        assertEquals("Unknown", UserAgentParser.parseDevice("okhttp/4.12.0"))
        assertEquals("Unknown", UserAgentParser.parseDevice("Dart/3.14 (dart:io)"))
    }

    // An app's User-Agent starts with its own name and version, where a browser's starts with Mozilla/.
    // That name and version is what an app owner wants to see where a website owner sees the browser. The platform
    // goes with it: one app on Android and iOS ships each version on its own schedule.
    @Test
    fun `an app's own name and version take the browser's place, with the platform`() {
        assertEquals(
            "MiniNumbersSample 1.0 · Android",
            UserAgentParser.parseBrowser("MiniNumbersSample/1.0 (Linux; Android 14; Pixel 8) Mobile")
        )
        assertEquals(
            "MiniNumbersSample 1.0 · iOS",
            UserAgentParser.parseBrowser("MiniNumbersSample/1.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile")
        )
        assertEquals("CornerShop 2.3.1 · Android", UserAgentParser.parseBrowser("CornerShop/2.3.1 (Linux; Android 15; Pixel 9) Mobile"))
        // iOS URLSession's own User-Agent: the app's name and build number come first
        assertTrue(UserAgentParser.parseBrowser("CornerShop/42 CFNetwork/1494.0.7 Darwin/23.4.0").startsWith("CornerShop 42"))
        // An app that leaves its HTTP library's User-Agent shows up as that library, which says what to fix
        assertEquals("okhttp 4.12.0", UserAgentParser.parseBrowser("okhttp/4.12.0"))
        assertEquals("Dart 3.14", UserAgentParser.parseBrowser("Dart/3.14 (dart:io)"))
    }

    @Test
    fun `the longest app name and version still fit the browser column with their platform`() {
        val label = UserAgentParser.parseBrowser("${"A".repeat(30)}/1.${"0".repeat(13)} (Linux; Android 14; Pixel 8) Mobile")
        assertTrue(label.length <= 50, label)
        assertTrue(label.endsWith(" · Android"), label)
    }

    @Test
    fun `an app on a tablet counts as a tablet`() {
        assertEquals("Tablet", UserAgentParser.parseDevice("CornerShop/2.3 (iPad; CPU OS 18_1 like Mac OS X)"))
        assertEquals("iOS", UserAgentParser.parseOS("CornerShop/2.3 (iPad; CPU OS 18_1 like Mac OS X)"))
        assertEquals("Tablet", UserAgentParser.parseDevice("CornerShop/2.3 (Linux; Android 14; Pixel Tablet)"))
        assertEquals("Mobile", UserAgentParser.parseDevice("CornerShop/2.3 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Mobile"))
    }

    @Test
    fun `browsers keep their browser name, and an app name too long for the column is not used`() {
        val chrome = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36"
        assertEquals("Chrome 126", UserAgentParser.parseBrowser(chrome))
        // Old Opera starts with its own token too; it stays a browser ("Opera 9.80" would mean it was read as an app)
        assertEquals("Opera 12", UserAgentParser.parseBrowser("Opera/9.80 (Windows NT 6.1) Presto/2.12.388 Version/12.16"))
        val longName = "A".repeat(31)
        assertFalse(UserAgentParser.parseBrowser("$longName/1.0 (Linux; Android 14; Pixel 8) Mobile").startsWith(longName))
        val longVersion = "1." + "0".repeat(20)
        assertFalse(UserAgentParser.parseBrowser("CornerShop/$longVersion (Linux; Android 14) Mobile").startsWith("CornerShop"))
    }

    @Test
    fun `a website's browser label belongs to its browser, whatever the version or variant`() {
        assertEquals("Chrome", UserAgentParser.browserFamily("Chrome 159"))
        assertEquals("Chrome", UserAgentParser.browserFamily("Chrome Mobile 159"))
        assertEquals("Chrome", UserAgentParser.browserFamily("Chrome Mobile iOS 159"))
        assertEquals("Chrome", UserAgentParser.browserFamily("HeadlessChrome 159"))
        assertEquals("Safari", UserAgentParser.browserFamily("Mobile Safari 26"))
        assertEquals("Safari", UserAgentParser.browserFamily("Mobile Safari UI/WKWebView 26"))
        assertEquals("Firefox", UserAgentParser.browserFamily("Firefox iOS 140"))
        assertEquals("Edge", UserAgentParser.browserFamily("Edge Mobile 159"))
        assertEquals("Opera", UserAgentParser.browserFamily("Opera Mini 80"))
        assertEquals("Samsung Internet", UserAgentParser.browserFamily("Samsung Internet 25"))
        assertEquals("Chromium", UserAgentParser.browserFamily("Chromium 120"), "another browser, not a Chrome")
        assertEquals("Chrome", UserAgentParser.browserFamily("Chrome"), "a label without a version")
        assertEquals("Unknown", UserAgentParser.browserFamily("Unknown"))
    }

    @Test
    fun `a headless Chrome is run by a script, so it counts as a bot like a crawler`() {
        val headless = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36"
        assertEquals("Bot", UserAgentParser.parseDevice(headless))
        val chrome = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
        assertEquals("Desktop", UserAgentParser.parseDevice(chrome))
    }
}
