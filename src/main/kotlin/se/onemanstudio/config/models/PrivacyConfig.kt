package se.onemanstudio.config.models

/**
 * Privacy-related configuration
 * Controls hash rotation, privacy mode levels, and data retention
 */
data class PrivacyConfig(
    val hashRotationHours: Int = 24,
    val privacyMode: PrivacyMode = PrivacyMode.STANDARD,
    val dataRetentionDays: Int = 0 // 0 = keep forever
)

/**
 * Privacy mode levels controlling what data is collected
 */
/**
 * The privacy mode in force right now. It starts as the configured one and an admin can change it from Settings
 * (PUT /admin/privacy); /collect reads it for every event, so a change applies to the next visit.
 */
object RunningPrivacy {
    @Volatile
    var mode: PrivacyMode = PrivacyMode.STANDARD
}

enum class PrivacyMode {
    STANDARD,  // Default: collects all analytics (country, city, browser, OS, device)
    STRICT,    // Country-only geolocation (no city/region/coordinates), full browser/OS/device
    PARANOID   // No geolocation at all, no user agent parsing, minimal data
}
