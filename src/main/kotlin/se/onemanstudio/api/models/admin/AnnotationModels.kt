package se.onemanstudio.api.models.admin

import kotlinx.serialization.Serializable

@Serializable
data class AnnotationRequest(
    val date: String,
    val text: String
)

@Serializable
data class AnnotationResponse(
    val id: String,
    val date: String,
    val text: String
)
