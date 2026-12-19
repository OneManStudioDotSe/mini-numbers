package se.onemanstudio.api.models.dashboard

import kotlinx.serialization.Serializable

/** Ping test: the project's newest page view and heartbeat, or null when none has arrived yet. */
@Serializable
data class PingTestResponse(
    val pageview: PingTestEvent?,
    val heartbeat: PingTestEvent?
)

/** One received event; secondsAgo is counted on the server's clock, so the browser's clock does not matter. */
@Serializable
data class PingTestEvent(
    val secondsAgo: Long,
    val path: String,
    val browser: String?,
    val os: String?
)
