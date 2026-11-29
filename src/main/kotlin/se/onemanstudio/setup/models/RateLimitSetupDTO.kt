package se.onemanstudio.setup.models

import kotlinx.serialization.Serializable

/**
 * Rate limiting configuration for the first-run setup
 */
@Serializable
data class RateLimitSetupDTO(
    val perIp: Int,
    val perApiKey: Int
)
