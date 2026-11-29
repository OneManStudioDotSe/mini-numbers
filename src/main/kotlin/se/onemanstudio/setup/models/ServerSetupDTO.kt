package se.onemanstudio.setup.models

import kotlinx.serialization.Serializable

/**
 * Server configuration for the first-run setup
 */
@Serializable
data class ServerSetupDTO(
    val port: Int,
    val isDevelopment: Boolean
)
