package se.onemanstudio.services

import ua_parser.Client
import ua_parser.Parser

/**
 * Browser / OS / device detection backed by uap-java (uap-core regexes, Apache-2.0).
 *
 * Output vocabulary matches the demo data generator and the dashboard icon mapping:
 * browser `"Chrome 120"`, OS `"Windows"` / `"macOS"` / `"iOS"` / `"Android"` / `"Linux"`,
 * device `"Desktop"` / `"Mobile"` / `"Tablet"` / `"Bot"` (a crawler or a headless Chrome), and `"Unknown"` when
 * unparseable.
 * For a native app the browser is the app's own name, version and platform, such as `"CornerShop 2.3 · iOS"`.
 */
object UserAgentParser {
    private val parser = Parser()
    private const val OTHER = "Other"
    private const val UNKNOWN = "Unknown"
    private val DESKTOP_OS = setOf("Windows", "Mac OS X", "Linux", "Ubuntu", "Chrome OS", "Fedora", "Debian", "FreeBSD")
    private val MOBILE_OS = setOf("iOS", "Android")

    // A browser's User-Agent starts with Mozilla/ (Opera/ for Opera before 2013). A native app's starts with its own
    // product token, such as `CornerShop/2.3 (Linux; Android 14; Pixel 8) Mobile`. Name and version are capped, and
    // the name shortened when needed, so that "name version · platform" always fits the 50-character browser column.
    private val BROWSER_PREFIXES = listOf("Mozilla/", "Opera/")
    private val APP_PRODUCT = Regex("^([A-Za-z][A-Za-z0-9._-]{0,29})/(\\d[A-Za-z0-9._-]{0,14})(?=[ ;(]|$)")
    private const val BROWSER_COLUMN = 50

    // Browsers whose variants count as one ("Chrome Mobile iOS", "Mobile Safari"): those the dashboard has an icon for
    private val BROWSER_FAMILIES = listOf("Chrome", "Safari", "Firefox", "Edge", "Opera")
    private val MAJOR_VERSION = Regex(" \\d+$")

    /**
     * Parse browser name and major version from User-Agent string
     * Returns format like "Chrome 120", "Firefox 121", "Safari 17"
     */
    fun parseBrowser(userAgentString: String): String {
        appNameAndVersion(userAgentString)?.let { return it }
        val client = parse(userAgentString) ?: return UNKNOWN
        val family = client.userAgent.family?.takeUnless { it.isBlank() || it == OTHER } ?: return UNKNOWN
        val major = client.userAgent.major
        return if (major.isNullOrBlank()) family else "$family $major"
    }

    /**
     * The browser a website's browser label belongs to, without its version: "Chrome 159", "Chrome Mobile 159" and
     * "HeadlessChrome 159" are "Chrome", "Mobile Safari 26" is "Safari", "Samsung Internet 25" is "Samsung Internet".
     * Not for an app's label ("CornerShop 2.3 · iOS"): there the version is what the list is for.
     */
    fun browserFamily(label: String): String {
        val name = label.replace(MAJOR_VERSION, "")
        return BROWSER_FAMILIES.firstOrNull { name.contains(it) } ?: name
    }

    /**
     * Parse operating system from User-Agent string
     */
    fun parseOS(userAgentString: String): String {
        val family = parse(userAgentString)?.os?.family?.takeUnless { it.isBlank() || it == OTHER } ?: return UNKNOWN
        return if (family == "Mac OS X") "macOS" else family
    }

    /**
     * Parse device type from User-Agent string
     */
    fun parseDevice(userAgentString: String): String {
        val client = parse(userAgentString) ?: return UNKNOWN
        val device = client.device.family.orEmpty()
        val os = client.os.family.orEmpty()
        val ua = userAgentString.lowercase()
        return when {
            device == "Spider" || client.userAgent.family == "HeadlessChrome" -> "Bot" // a script's browser
            device.contains("iPad") || device.contains("Tablet") ||
                (os == "Android" && !ua.contains("mobile")) -> "Tablet"
            device.contains("iPhone") || device.contains("Phone") ||
                ua.contains("mobile") || os in MOBILE_OS -> "Mobile"
            os in DESKTOP_OS -> "Desktop"
            else -> UNKNOWN
        }
    }

    /**
     * `"CornerShop 2.3 · Android"` for an app's User-Agent (`"CornerShop 2.3"` when the platform is neither Android
     * nor iOS); null for a browser's, or when the first token is no name/version. The platform is part of the label
     * because one app on both platforms ships each version on its own schedule.
     */
    private fun appNameAndVersion(userAgentString: String): String? {
        if (BROWSER_PREFIXES.any { userAgentString.startsWith(it, ignoreCase = true) }) return null
        val match = APP_PRODUCT.find(userAgentString) ?: return null
        val (name, version) = match.destructured
        val platform = parseOS(userAgentString).takeIf { it in MOBILE_OS } ?: return "$name $version"
        val suffix = " $version · $platform"
        return name.take(BROWSER_COLUMN - suffix.length) + suffix
    }

    private fun parse(userAgentString: String): Client? {
        if (userAgentString.isBlank()) return null
        return try {
            parser.parse(userAgentString)
        } catch (@Suppress("TooGenericExceptionCaught", "SwallowedException") e: Exception) {
            null
        }
    }
}
