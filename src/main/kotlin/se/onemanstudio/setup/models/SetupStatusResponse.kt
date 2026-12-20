package se.onemanstudio.setup.models

import kotlinx.serialization.Serializable

/**
 * Setup status response
 * Includes both setup status and service readiness
 */
@Serializable
data class SetupStatusResponse(
    val setupNeeded: Boolean,
    val servicesReady: Boolean,
    val setupOpen: Boolean,
    val message: String,
    /** SQLITE or POSTGRESQL when the server's environment sets DB_TYPE (as Docker Compose does), which the setup page cannot change. */
    val storageSetByEnvironment: String? = null
)
