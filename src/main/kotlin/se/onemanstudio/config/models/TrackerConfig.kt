package se.onemanstudio.config.models

/**
 * Tracker script configuration, served at `/tracker/config`.
 * The tracker script does not read it: it takes its options from `data-` attributes on its script tag.
 */
data class TrackerConfig(
    val heartbeatIntervalSeconds: Int = 30,
    val spaTrackingEnabled: Boolean = true
)
