package se.onemanstudio.setup.models

import kotlinx.serialization.Serializable

/**
 * GeoIP configuration for the first-run setup
 */
@Serializable
data class GeoIPSetupDTO(
    val databasePath: String
)
